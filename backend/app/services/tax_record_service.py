import calendar
from datetime import date, datetime
from decimal import Decimal
from typing import List, Optional

from fastapi import HTTPException, status
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.database import TenantScopedRepository
from app.models.branch import Branch
from app.models.core_operations import TaxRecord
from app.models.user import User
from app.schemas.finance_schema import TaxPaymentConfirmPayload, TaxRecordItemResponse
from app.services.accounting_service import ZERO_MONEY, post_tax_payment_journal, to_decimal
from app.services.audit_service import log_audit
from app.services.media_service import save_transaction_proof_base64
from app.services.pos_finance_helpers import resolve_payment_account
from app.services.security_utils import ensure_utc, utcnow


def compute_tax_due_date(period_end: date, tax_type: str) -> date:
    """Hitung batas jatuh tempo setor pajak (PPN akhir bulan berikut, UMKM tanggal 15 bulan berikut)."""
    next_year = period_end.year + (1 if period_end.month == 12 else 0)
    next_month = 1 if period_end.month == 12 else period_end.month + 1
    if tax_type == "PPN":
        last_day = calendar.monthrange(next_year, next_month)[1]
        return date(next_year, next_month, last_day)
    return date(next_year, next_month, 15)


def serialize_tax_record(
    record: TaxRecord, today_date: Optional[date] = None
) -> TaxRecordItemResponse:
    """Serialisasi TaxRecord beserta flag jatuh tempo & hari keterlambatan."""
    ref_day = today_date or utcnow().date()
    due_amount = to_decimal(record.tax_due_amount)
    is_overdue = bool(
        (not record.is_paid) and due_amount > ZERO_MONEY and record.due_date < ref_day
    )
    overdue_days = (ref_day - record.due_date).days if is_overdue else 0
    return TaxRecordItemResponse(
        public_id=record.public_id,
        period_key=record.period_key,
        tax_type=record.tax_type,
        period_start=record.period_start,
        period_end=record.period_end,
        due_date=record.due_date,
        taxable_turnover=to_decimal(record.taxable_turnover),
        tax_due_amount=due_amount,
        is_paid=bool(record.is_paid),
        paid_at=ensure_utc(record.paid_at) if record.paid_at is not None else None,
        paid_amount=to_decimal(record.paid_amount) if record.paid_amount is not None else None,
        payment_method=record.payment_method,
        payment_account_id=record.payment_account_id,
        payment_notes=record.payment_notes,
        payment_proof_url=record.payment_proof_url,
        journal_entry_id=record.journal_entry_id,
        is_overdue=is_overdue,
        overdue_days=overdue_days,
    )


def upsert_tax_record(
    db: Session,
    *,
    tenant_id: str,
    period_start: date,
    period_end: date,
    tax_type: str,
    taxable_turnover: Decimal,
    tax_due_amount: Decimal,
) -> Optional[TaxRecord]:
    """Pastikan TaxRecord periode tersedia di DB; jangan timpa record yang sudah lunas."""
    normalized_type = "PPN" if tax_type == "PPN" else "UMKM"
    period_key = f"{period_start.isoformat()}_{period_end.isoformat()}"
    turnover_dec = to_decimal(taxable_turnover)
    due_dec = to_decimal(tax_due_amount)
    due_day = compute_tax_due_date(period_end, normalized_type)

    existing = db.execute(
        select(TaxRecord).where(
            TaxRecord.tenant_id == tenant_id,
            TaxRecord.period_key == period_key,
            TaxRecord.tax_type == normalized_type,
        )
    ).scalar_one_or_none()
    if existing is not None:
        if not existing.is_paid:
            existing.period_start = period_start
            existing.period_end = period_end
            existing.due_date = due_day
            existing.taxable_turnover = turnover_dec
            existing.tax_due_amount = due_dec
            db.flush()
        return existing

    branch_repo = TenantScopedRepository(db, Branch, tenant_id)
    main_branch = db.execute(
        branch_repo.base_query().order_by(Branch.is_main.desc(), Branch.id.asc())
    ).scalars().first()
    if main_branch is None:
        return None

    record = TaxRecord(
        tenant_id=tenant_id,
        branch_id=main_branch.public_id,
        period_key=period_key,
        tax_type=normalized_type,
        period_start=period_start,
        period_end=period_end,
        due_date=due_day,
        taxable_turnover=turnover_dec,
        tax_due_amount=due_dec,
        is_paid=False,
    )
    try:
        with db.begin_nested():
            db.add(record)
            db.flush()
        return record
    except IntegrityError:
        return db.execute(
            select(TaxRecord).where(
                TaxRecord.tenant_id == tenant_id,
                TaxRecord.period_key == period_key,
                TaxRecord.tax_type == normalized_type,
            )
        ).scalar_one_or_none()


def list_tenant_tax_records(
    db: Session,
    tenant_id: str,
    *,
    limit: int = 24,
    today_date: Optional[date] = None,
) -> List[TaxRecordItemResponse]:
    """Ambil daftar riwayat kewajiban & pembayaran pajak milik tenant."""
    rows = (
        db.execute(
            select(TaxRecord)
            .where(TaxRecord.tenant_id == tenant_id)
            .order_by(TaxRecord.period_end.desc(), TaxRecord.id.desc())
            .limit(limit)
        )
        .scalars()
        .all()
    )
    ref_day = today_date or utcnow().date()
    return [serialize_tax_record(row, ref_day) for row in rows]


def confirm_tax_payment(
    db: Session,
    *,
    tenant_id: str,
    tax_id: str,
    payload: TaxPaymentConfirmPayload,
    current_user: User,
    ip_address: Optional[str] = None,
) -> TaxRecord:
    """Tandai kewajiban pajak sudah dibayar, simpan bukti <= 200 KB, & posting Jurnal SAK."""
    record = db.execute(
        select(TaxRecord).where(
            TaxRecord.tenant_id == tenant_id,
            TaxRecord.public_id == tax_id,
        )
    ).scalar_one_or_none()
    if record is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Catatan kewajiban pajak tidak ditemukan pada farm Anda.",
        )
    clean_req_id = (
        payload.client_request_id.strip()
        if payload.client_request_id and payload.client_request_id.strip()
        else None
    )
    if record.is_paid:
        if clean_req_id is not None and record.client_request_id == clean_req_id:
            return record
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Kewajiban pajak periode ini sudah ditandai lunas sebelumnya.",
        )

    resolved_proof_url = payload.payment_proof_url
    if not resolved_proof_url and payload.payment_proof_base64:
        resolved_proof_url = save_transaction_proof_base64(
            payload.payment_proof_base64,
            tenant_id,
        )

    pay_account = resolve_payment_account(
        db,
        tenant_id,
        payment_account_public_id=payload.payment_account_public_id,
        payment_account_id=payload.payment_account_id,
    )
    paid_amount = to_decimal(payload.paid_amount)
    paid_at_dt: datetime = ensure_utc(payload.paid_at) or utcnow()

    before_snapshot = {
        "is_paid": record.is_paid,
        "tax_due_amount": record.tax_due_amount,
        "paid_at": record.paid_at,
        "paid_amount": record.paid_amount,
        "payment_proof_url": record.payment_proof_url,
    }

    record.is_paid = True
    record.paid_at = paid_at_dt
    record.paid_amount = paid_amount
    record.payment_method = payload.payment_method
    record.payment_account_id = pay_account.id if pay_account is not None else None
    record.payment_notes = payload.payment_notes
    record.payment_proof_url = resolved_proof_url
    record.paid_by = current_user.id
    record.client_request_id = clean_req_id
    db.flush()

    try:
        journal = post_tax_payment_journal(
            db,
            tax_record=record,
            payment_method=payload.payment_method,
            payment_account_id=record.payment_account_id,
            created_by=current_user.id,
        )
    except (ValueError, TypeError) as exc:
        db.rollback()
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc

    record.journal_entry_id = journal.id
    log_audit(
        db,
        user_id=current_user.id,
        tenant_id=tenant_id,
        action="tax_payment_confirmed",
        entity_type="tax_record",
        entity_public_id=record.public_id,
        before_data=before_snapshot,
        after_data={
            "is_paid": record.is_paid,
            "tax_type": record.tax_type,
            "period_key": record.period_key,
            "paid_at": record.paid_at,
            "paid_amount": record.paid_amount,
            "payment_method": record.payment_method,
            "payment_notes": record.payment_notes,
            "payment_proof_url": record.payment_proof_url,
            "journal_entry_id": record.journal_entry_id,
        },
        ip_address=ip_address,
    )
    db.commit()
    db.refresh(record)
    return record
