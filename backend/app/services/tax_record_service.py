import calendar
from datetime import date, datetime
from decimal import Decimal, ROUND_HALF_UP
from typing import Dict, List, Optional, Tuple

from fastapi import HTTPException, status
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.database import TenantScopedRepository
from app.models.branch import Branch
from app.models.core_operations import TaxRecord
from app.models.tenant_setting import TenantSetting
from app.models.user import User
from app.schemas.finance_schema import TaxPaymentConfirmPayload, TaxRecordItemResponse
from app.services.accounting_service import ZERO_MONEY, post_tax_payment_journal, to_decimal
from app.services.audit_service import log_audit
from app.services.media_service import save_transaction_proof_base64
from app.services.pos_finance_helpers import resolve_payment_account
from app.services.security_utils import ensure_utc, utcnow, wib_today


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
    ref_day = today_date or wib_today()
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

    # Cegah duplikat periode tumpang tindih pada bulan kalender yang sama
    if period_start.year == period_end.year and period_start.month == period_end.month:
        month_start = date(period_start.year, period_start.month, 1)
        last_dom = calendar.monthrange(period_start.year, period_start.month)[1]
        month_end = date(period_start.year, period_start.month, last_dom)
        same_month_rows = (
            db.execute(
                select(TaxRecord)
                .where(
                    TaxRecord.tenant_id == tenant_id,
                    TaxRecord.tax_type == normalized_type,
                    TaxRecord.period_start >= month_start,
                    TaxRecord.period_end <= month_end,
                )
                .order_by(TaxRecord.is_paid.desc(), TaxRecord.period_end.desc(), TaxRecord.id.desc())
            )
            .scalars()
            .all()
        )
        paid_same_month = next((r for r in same_month_rows if r.is_paid), None)
        if paid_same_month is not None:
            return paid_same_month
        unpaid_same_month = next((r for r in same_month_rows if not r.is_paid), None)
        if unpaid_same_month is not None:
            unpaid_same_month.period_key = period_key
            unpaid_same_month.period_start = period_start
            unpaid_same_month.period_end = period_end
            unpaid_same_month.due_date = due_day
            unpaid_same_month.taxable_turnover = turnover_dec
            unpaid_same_month.tax_due_amount = due_dec
            db.flush()
            return unpaid_same_month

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
    """Ambil daftar riwayat kewajiban & pembayaran pajak milik tenant tanpa duplikasi periode sebulan."""
    rows = (
        db.execute(
            select(TaxRecord)
            .where(TaxRecord.tenant_id == tenant_id)
            .order_by(TaxRecord.period_end.desc(), TaxRecord.id.desc())
            .limit(max(limit * 2, limit))
        )
        .scalars()
        .all()
    )
    deduped: List[TaxRecord] = []
    seen_unpaid_months: Dict[Tuple[str, int, int], bool] = {}
    for row in rows:
        if row.is_paid:
            deduped.append(row)
        else:
            month_sig = (row.tax_type, row.period_start.year, row.period_start.month)
            same_month_span = (
                row.period_start.year == row.period_end.year
                and row.period_start.month == row.period_end.month
            )
            if same_month_span and month_sig in seen_unpaid_months:
                continue
            if same_month_span:
                seen_unpaid_months[month_sig] = True
            deduped.append(row)
        if len(deduped) >= limit:
            break

    ref_day = today_date or wib_today()
    return [serialize_tax_record(row, ref_day) for row in deduped]


def reconcile_tax_records_task46b(
    db: Session,
    *,
    tenant_id: Optional[str] = None,
) -> Dict[str, int]:
    """
    Rekonsiliasi & pembersihan idempoten TASK_46B:
    1. Aktifkan umkm_final_tax_enabled=True untuk TenantSetting Non-PKP dengan tarif UMKM > 0.
    2. Hapus catatan TaxRecord belum lunas yang tumpang tindih di bulan kalender sama.
    3. Hitung ulang tax_due_amount (0.50% x taxable_turnover) untuk TaxRecord UMKM yang sempat 0.00.
    Bila `tenant_id` diberikan, hanya memproses data milik tenant tersebut.
    """
    stats: Dict[str, int] = {
        "settings_umkm_enabled": 0,
        "overlapping_records_removed": 0,
        "umkm_due_recomputed": 0,
    }

    settings_stmt = select(TenantSetting)
    if tenant_id is not None:
        settings_stmt = settings_stmt.where(TenantSetting.tenant_id == tenant_id)
    settings_rows = db.execute(settings_stmt).scalars().all()
    settings_by_tenant: Dict[str, TenantSetting] = {}
    for ts in settings_rows:
        settings_by_tenant[ts.tenant_id] = ts
        if (
            (not ts.is_pkp)
            and (not ts.umkm_final_tax_enabled)
            and to_decimal(ts.umkm_final_tax_percent) > ZERO_MONEY
        ):
            ts.umkm_final_tax_enabled = True
            stats["settings_umkm_enabled"] += 1
    db.flush()

    rec_stmt = select(TaxRecord)
    if tenant_id is not None:
        rec_stmt = rec_stmt.where(TaxRecord.tenant_id == tenant_id)
    all_records = (
        db.execute(
            rec_stmt.order_by(
                TaxRecord.tenant_id.asc(),
                TaxRecord.tax_type.asc(),
                TaxRecord.is_paid.desc(),
                TaxRecord.period_end.desc(),
                TaxRecord.id.desc(),
            )
        )
        .scalars()
        .all()
    )

    seen_month_unpaid: Dict[Tuple[str, str, int, int], TaxRecord] = {}
    paid_months: set = set()
    for rec in all_records:
        same_month = (
            rec.period_start.year == rec.period_end.year
            and rec.period_start.month == rec.period_end.month
        )
        if not same_month:
            continue
        m_key = (rec.tenant_id, rec.tax_type, rec.period_start.year, rec.period_start.month)
        if rec.is_paid:
            paid_months.add(m_key)
            continue
        if m_key in paid_months or m_key in seen_month_unpaid:
            db.delete(rec)
            stats["overlapping_records_removed"] += 1
            continue
        seen_month_unpaid[m_key] = rec

        if rec.tax_type == "UMKM":
            ts = settings_by_tenant.get(rec.tenant_id)
            if ts is not None and (not ts.is_pkp) and ts.umkm_final_tax_enabled:
                pct = to_decimal(ts.umkm_final_tax_percent)
                turnover_dec = to_decimal(rec.taxable_turnover)
                curr_due = to_decimal(rec.tax_due_amount)
                if pct > ZERO_MONEY and turnover_dec > ZERO_MONEY and curr_due == ZERO_MONEY:
                    rec.tax_due_amount = (
                        turnover_dec * pct / Decimal("100")
                    ).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
                    stats["umkm_due_recomputed"] += 1

    db.flush()
    return stats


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
