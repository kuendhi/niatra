import uuid
from datetime import date
from decimal import Decimal, ROUND_HALF_UP
from typing import Dict, List, Optional

from fastapi import APIRouter, Depends, HTTPException, Query, Request, Response, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.controllers.customer_controller import serialize_customer
from app.core.database import get_db
from app.middlewares.auth_guard import require_permission
from app.models.accounting import ChartOfAccount
from app.models.customer_recurring import Customer, RecurringInvoice, RecurringSchedule
from app.models.payment_account import PaymentAccount
from app.models.tenant import Tenant
from app.models.tenant_setting import normalize_universal_receipt_footer
from app.models.user import User
from app.schemas.auth_schema import SignerInfoResponse
from app.schemas.customer_recurring_schema import (
    DocumentCompanyInfo,
    DocumentPaymentAccountItem,
    RecurringInvoiceDocumentResponse,
    RecurringInvoiceListResponse,
    RecurringInvoicePayPayload,
    RecurringInvoiceResponse,
    RecurringInvoiceStatus,
    RecurringScheduleCreate,
    RecurringScheduleListResponse,
    RecurringScheduleResponse,
    RecurringScheduleUpdate,
    RecurringUnpaidSummary,
    ScheduleType,
)
from app.services.accounting_service import (
    NON_POS_REVENUE_CODES,
    RECURRING_EXPENSE_CODES,
    ZERO_MONEY,
    ensure_tenant_coa,
    post_recurring_invoice_payment_journal,
    to_decimal,
)
from app.services.audit_service import log_audit
from app.services.pos_finance_helpers import (
    client_ip,
    get_or_create_tenant_setting,
    require_user_tenant_id,
    resolve_effective_logo_url,
    resolve_payment_account,
    resolve_tenant_branch,
    resolve_tenant_branch_optional,
    resolve_tenant_signer,
)
from app.services.recurring_service import (
    generate_due_recurring_invoices,
    generate_single_schedule_invoice_now,
)
from app.services.security_utils import ensure_utc, utcnow, wib_today

router = APIRouter(prefix="/api/v1/finance", tags=["RecurringFinance"])


def _validate_recurring_category(schedule_type: str, code: str) -> str:
    clean = code.strip()
    if schedule_type == "income":
        if clean not in NON_POS_REVENUE_CODES:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Kategori Pemasukan Tetap wajib salah satu: {', '.join(NON_POS_REVENUE_CODES)}.",
            )
    elif schedule_type == "expense":
        if clean not in RECURRING_EXPENSE_CODES:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Kategori Pengeluaran Tetap wajib salah satu: {', '.join(RECURRING_EXPENSE_CODES)}.",
            )
    return clean


def _serialize_schedule(
    sched: RecurringSchedule,
    *,
    coa_map: Dict[str, ChartOfAccount],
    customer_map: Dict[int, Customer],
) -> RecurringScheduleResponse:
    cust = customer_map.get(sched.customer_id) if sched.customer_id is not None else None
    acc = coa_map.get(sched.category_account_code)
    return RecurringScheduleResponse(
        public_id=sched.public_id,
        branch_id=sched.branch_id,
        schedule_type=sched.schedule_type,  # type: ignore[arg-type]
        customer_public_id=cust.public_id if cust else None,
        customer_name=cust.name if cust else None,
        counterparty_name=sched.counterparty_name,
        title=sched.title,
        description=sched.description,
        category_account_code=sched.category_account_code,
        category_name=acc.name if acc else None,
        amount=sched.amount,
        apply_tax_if_pkp=sched.apply_tax_if_pkp,
        billing_cycle=sched.billing_cycle,  # type: ignore[arg-type]
        billing_day=sched.billing_day,
        due_days=sched.due_days,
        start_date=sched.start_date,
        next_run_date=sched.next_run_date,
        last_run_date=sched.last_run_date,
        is_active=sched.is_active,
        created_at=ensure_utc(sched.created_at) or utcnow(),
    )


def _serialize_invoice(
    inv: RecurringInvoice,
    *,
    coa_map: Dict[str, ChartOfAccount],
    sched_pub_map: Dict[int, str],
    cust_pub_map: Dict[int, str],
) -> RecurringInvoiceResponse:
    acc = coa_map.get(inv.category_account_code)
    return RecurringInvoiceResponse(
        public_id=inv.public_id,
        branch_id=inv.branch_id,
        schedule_public_id=sched_pub_map.get(inv.schedule_id, ""),
        customer_public_id=cust_pub_map.get(inv.customer_id) if inv.customer_id else None,
        invoice_type=inv.invoice_type,  # type: ignore[arg-type]
        invoice_number=inv.invoice_number,
        period_key=inv.period_key,
        period_label=inv.period_label,
        counterparty_name=inv.counterparty_name,
        title=inv.title,
        description=inv.description,
        category_account_code=inv.category_account_code,
        category_name=acc.name if acc else None,
        issue_date=inv.issue_date,
        due_date=inv.due_date,
        subtotal_amount=inv.subtotal_amount,
        is_pkp_applied=inv.is_pkp_applied,
        tax_percent=inv.tax_percent,
        tax_amount=inv.tax_amount,
        grand_total=inv.grand_total,
        status=inv.status,  # type: ignore[arg-type]
        paid_at=ensure_utc(inv.paid_at),
        payment_method=inv.payment_method,  # type: ignore[arg-type]
        payment_account_id=inv.payment_account_id,
        payment_notes=inv.payment_notes,
        attachment_url=inv.attachment_url,
        created_at=ensure_utc(inv.created_at) or utcnow(),
    )


def _resolve_customer_for_tenant(
    db: Session, tenant_id: str, customer_public_id: Optional[str]
) -> Optional[Customer]:
    if not customer_public_id:
        return None
    cust = db.execute(
        select(Customer).where(
            Customer.tenant_id == tenant_id,
            Customer.public_id == customer_public_id.strip(),
        )
    ).scalar_one_or_none()
    if cust is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Pelanggan tidak ditemukan pada farm Anda.",
        )
    return cust


@router.get("/recurring", response_model=RecurringScheduleListResponse)
def list_recurring_schedules(
    schedule_type: Optional[ScheduleType] = Query(default=None),
    include_inactive: bool = Query(default=True),
    customer_public_id: Optional[str] = Query(default=None, max_length=36),
    current_user: User = Depends(require_permission("finance_sak", "view")),
    db: Session = Depends(get_db),
) -> RecurringScheduleListResponse:
    """Daftar jadwal Pemasukan/Pengeluaran Tetap + auto-generate tagihan jatuh tempo."""
    tenant_id = require_user_tenant_id(current_user)
    newly_created = generate_due_recurring_invoices(
        db, tenant_id, created_by=current_user.id
    )
    coa_map = ensure_tenant_coa(db, tenant_id)
    db.commit()

    stmt = select(RecurringSchedule).where(RecurringSchedule.tenant_id == tenant_id)
    if schedule_type:
        stmt = stmt.where(RecurringSchedule.schedule_type == schedule_type)
    if not include_inactive:
        stmt = stmt.where(RecurringSchedule.is_active.is_(True))
    if customer_public_id:
        cust = _resolve_customer_for_tenant(db, tenant_id, customer_public_id)
        if cust is not None:
            stmt = stmt.where(RecurringSchedule.customer_id == cust.id)

    schedules = (
        db.execute(
            stmt.order_by(RecurringSchedule.is_active.desc(), RecurringSchedule.id.desc())
        )
        .scalars()
        .all()
    )

    cust_ids = [s.customer_id for s in schedules if s.customer_id is not None]
    customer_map: Dict[int, Customer] = {}
    if cust_ids:
        custs = db.execute(
            select(Customer).where(Customer.tenant_id == tenant_id, Customer.id.in_(cust_ids))
        ).scalars().all()
        customer_map = {c.id: c for c in custs}

    unpaid_rows = db.execute(
        select(RecurringInvoice).where(
            RecurringInvoice.tenant_id == tenant_id,
            RecurringInvoice.status == "unpaid",
        )
    ).scalars().all()

    unpaid_income_cnt = 0
    unpaid_income_tot = ZERO_MONEY
    unpaid_expense_cnt = 0
    unpaid_expense_tot = ZERO_MONEY
    for inv in unpaid_rows:
        if inv.invoice_type == "income":
            unpaid_income_cnt += 1
            unpaid_income_tot += inv.grand_total
        else:
            unpaid_expense_cnt += 1
            unpaid_expense_tot += inv.grand_total

    return RecurringScheduleListResponse(
        items=[
            _serialize_schedule(s, coa_map=coa_map, customer_map=customer_map)
            for s in schedules
        ],
        unpaid_summary=RecurringUnpaidSummary(
            unpaid_income_count=unpaid_income_cnt,
            unpaid_income_total=unpaid_income_tot.quantize(
                Decimal("0.01"), rounding=ROUND_HALF_UP
            ),
            unpaid_expense_count=unpaid_expense_cnt,
            unpaid_expense_total=unpaid_expense_tot.quantize(
                Decimal("0.01"), rounding=ROUND_HALF_UP
            ),
            newly_generated_count=len(newly_created),
        ),
    )


@router.post("/recurring", response_model=RecurringScheduleResponse, status_code=status.HTTP_201_CREATED)
def create_recurring_schedule(
    payload: RecurringScheduleCreate,
    request: Request,
    current_user: User = Depends(require_permission("finance_sak", "create_edit")),
    db: Session = Depends(get_db),
) -> RecurringScheduleResponse:
    """Buat jadwal rutin Pemasukan Tetap atau Pengeluaran Tetap."""
    tenant_id = require_user_tenant_id(current_user)
    coa_map = ensure_tenant_coa(db, tenant_id)
    cat_code = _validate_recurring_category(payload.schedule_type, payload.category_account_code)
    branch = resolve_tenant_branch(db, tenant_id, current_user, payload.branch_public_id)
    amount = to_decimal(payload.amount)

    customer: Optional[Customer] = None
    if payload.schedule_type == "income":
        if not payload.customer_public_id:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Pemasukan Tetap wajib memilih pelanggan.",
            )
        customer = _resolve_customer_for_tenant(db, tenant_id, payload.customer_public_id)
        counterparty = customer.name if customer else (payload.counterparty_name or "").strip()
    else:
        customer = (
            _resolve_customer_for_tenant(db, tenant_id, payload.customer_public_id)
            if payload.customer_public_id
            else None
        )
        counterparty = (payload.counterparty_name or "").strip()
        if not counterparty:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Nama vendor/penerima pengeluaran tetap wajib diisi.",
            )

    start_dt = payload.start_date or wib_today()
    next_dt = payload.next_run_date or start_dt

    sched = RecurringSchedule(
        tenant_id=tenant_id,
        branch_id=branch.public_id,
        schedule_type=payload.schedule_type,
        customer_id=customer.id if customer else None,
        counterparty_name=counterparty[:120] if counterparty else None,
        title=payload.title.strip(),
        description=payload.description.strip() if payload.description else None,
        category_account_code=cat_code,
        amount=amount,
        apply_tax_if_pkp=bool(payload.apply_tax_if_pkp)
        if payload.schedule_type == "income"
        else False,
        billing_cycle=payload.billing_cycle,
        billing_day=payload.billing_day,
        due_days=payload.due_days,
        start_date=start_dt,
        next_run_date=next_dt,
        is_active=True,
        created_by=current_user.id,
    )
    db.add(sched)
    db.flush()

    log_audit(
        db,
        user_id=current_user.id,
        tenant_id=tenant_id,
        action="RECURRING_SCHEDULE_CREATE",
        entity_type="recurring_schedule",
        entity_public_id=sched.public_id,
        after_data={
            "schedule_type": sched.schedule_type,
            "title": sched.title,
            "category_account_code": sched.category_account_code,
            "amount": sched.amount,
            "billing_cycle": sched.billing_cycle,
            "next_run_date": sched.next_run_date,
        },
        ip_address=client_ip(request),
    )
    db.commit()
    db.refresh(sched)

    cust_map = {customer.id: customer} if customer else {}
    return _serialize_schedule(sched, coa_map=coa_map, customer_map=cust_map)


@router.put("/recurring/{public_id}", response_model=RecurringScheduleResponse)
def update_recurring_schedule(
    public_id: str,
    payload: RecurringScheduleUpdate,
    request: Request,
    current_user: User = Depends(require_permission("finance_sak", "create_edit")),
    db: Session = Depends(get_db),
) -> RecurringScheduleResponse:
    """Perbarui jadwal rutin Pemasukan/Pengeluaran Tetap."""
    tenant_id = require_user_tenant_id(current_user)
    coa_map = ensure_tenant_coa(db, tenant_id)
    sched = db.execute(
        select(RecurringSchedule).where(
            RecurringSchedule.tenant_id == tenant_id,
            RecurringSchedule.public_id == public_id,
        )
    ).scalar_one_or_none()
    if sched is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Jadwal berulang tidak ditemukan.",
        )

    before = {"title": sched.title, "amount": sched.amount, "is_active": sched.is_active}
    if payload.category_account_code is not None:
        sched.category_account_code = _validate_recurring_category(
            sched.schedule_type, payload.category_account_code
        )
    if payload.customer_public_id is not None:
        cust = _resolve_customer_for_tenant(db, tenant_id, payload.customer_public_id)
        if cust is not None:
            sched.customer_id = cust.id
            if sched.schedule_type == "income":
                sched.counterparty_name = cust.name[:120]
    if payload.counterparty_name is not None:
        sched.counterparty_name = payload.counterparty_name.strip()[:120] or None
    if payload.title is not None:
        sched.title = payload.title.strip()
    if payload.description is not None:
        sched.description = payload.description.strip() or None
    if payload.amount is not None:
        sched.amount = to_decimal(payload.amount)
    if payload.apply_tax_if_pkp is not None and sched.schedule_type == "income":
        sched.apply_tax_if_pkp = payload.apply_tax_if_pkp
    if payload.billing_cycle is not None:
        sched.billing_cycle = payload.billing_cycle
    if payload.billing_day is not None:
        sched.billing_day = payload.billing_day
    if payload.due_days is not None:
        sched.due_days = payload.due_days
    if payload.next_run_date is not None:
        sched.next_run_date = payload.next_run_date
    if payload.is_active is not None:
        sched.is_active = payload.is_active

    log_audit(
        db,
        user_id=current_user.id,
        tenant_id=tenant_id,
        action="RECURRING_SCHEDULE_UPDATE",
        entity_type="recurring_schedule",
        entity_public_id=sched.public_id,
        before_data=before,
        after_data={"title": sched.title, "amount": sched.amount, "is_active": sched.is_active},
        ip_address=client_ip(request),
    )
    db.commit()
    db.refresh(sched)

    cust_map: Dict[int, Customer] = {}
    if sched.customer_id is not None:
        cust = db.execute(
            select(Customer).where(Customer.tenant_id == tenant_id, Customer.id == sched.customer_id)
        ).scalar_one_or_none()
        if cust:
            cust_map[cust.id] = cust
    return _serialize_schedule(sched, coa_map=coa_map, customer_map=cust_map)


@router.patch("/recurring/{public_id}/toggle", response_model=RecurringScheduleResponse)
def toggle_recurring_schedule(
    public_id: str,
    request: Request,
    current_user: User = Depends(require_permission("finance_sak", "create_edit")),
    db: Session = Depends(get_db),
) -> RecurringScheduleResponse:
    """Aktifkan atau jeda jadwal berulang tanpa menghapus histori invoice."""
    tenant_id = require_user_tenant_id(current_user)
    coa_map = ensure_tenant_coa(db, tenant_id)
    sched = db.execute(
        select(RecurringSchedule).where(
            RecurringSchedule.tenant_id == tenant_id,
            RecurringSchedule.public_id == public_id,
        )
    ).scalar_one_or_none()
    if sched is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Jadwal berulang tidak ditemukan.",
        )

    before_active = sched.is_active
    sched.is_active = not sched.is_active
    log_audit(
        db,
        user_id=current_user.id,
        tenant_id=tenant_id,
        action="RECURRING_SCHEDULE_TOGGLE",
        entity_type="recurring_schedule",
        entity_public_id=sched.public_id,
        before_data={"is_active": before_active},
        after_data={"is_active": sched.is_active},
        ip_address=client_ip(request),
    )
    db.commit()
    db.refresh(sched)

    cust_map: Dict[int, Customer] = {}
    if sched.customer_id is not None:
        cust = db.execute(
            select(Customer).where(Customer.tenant_id == tenant_id, Customer.id == sched.customer_id)
        ).scalar_one_or_none()
        if cust:
            cust_map[cust.id] = cust
    return _serialize_schedule(sched, coa_map=coa_map, customer_map=cust_map)


@router.post(
    "/recurring/{public_id}/generate-now",
    response_model=RecurringInvoiceResponse,
    status_code=status.HTTP_201_CREATED,
)
def generate_recurring_invoice_now(
    public_id: str,
    request: Request,
    current_user: User = Depends(require_permission("finance_sak", "create_edit")),
    db: Session = Depends(get_db),
) -> RecurringInvoiceResponse:
    """Terbitkan tagihan periode saat ini secara manual & buat Jurnal Akrual SAK."""
    tenant_id = require_user_tenant_id(current_user)
    coa_map = ensure_tenant_coa(db, tenant_id)
    sched = db.execute(
        select(RecurringSchedule).where(
            RecurringSchedule.tenant_id == tenant_id,
            RecurringSchedule.public_id == public_id,
        )
    ).scalar_one_or_none()
    if sched is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Jadwal berulang tidak ditemukan.",
        )

    try:
        inv = generate_single_schedule_invoice_now(
            db, schedule=sched, created_by=current_user.id
        )
    except ValueError as exc:
        db.rollback()
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc

    log_audit(
        db,
        user_id=current_user.id,
        tenant_id=tenant_id,
        action="RECURRING_INVOICE_GENERATE",
        entity_type="recurring_invoice",
        entity_public_id=inv.public_id,
        after_data={
            "invoice_number": inv.invoice_number,
            "period_key": inv.period_key,
            "grand_total": inv.grand_total,
        },
        ip_address=client_ip(request),
    )
    db.commit()
    db.refresh(inv)

    cust_pub_map: Dict[int, str] = {}
    if inv.customer_id is not None:
        cust = db.execute(
            select(Customer).where(Customer.tenant_id == tenant_id, Customer.id == inv.customer_id)
        ).scalar_one_or_none()
        if cust:
            cust_pub_map[cust.id] = cust.public_id

    return _serialize_invoice(
        inv,
        coa_map=coa_map,
        sched_pub_map={sched.id: sched.public_id},
        cust_pub_map=cust_pub_map,
    )


@router.get("/recurring-invoices", response_model=RecurringInvoiceListResponse)
def list_recurring_invoices(
    invoice_type: Optional[ScheduleType] = Query(default=None),
    invoice_status: Optional[RecurringInvoiceStatus] = Query(default=None, alias="status"),
    customer_public_id: Optional[str] = Query(default=None, max_length=36),
    start_date: Optional[date] = Query(default=None),
    end_date: Optional[date] = Query(default=None),
    current_user: User = Depends(require_permission("finance_sak", "view")),
    db: Session = Depends(get_db),
) -> RecurringInvoiceListResponse:
    """Daftar tagihan & bukti pengeluaran/pemasukan tetap milik tenant."""
    tenant_id = require_user_tenant_id(current_user)
    generate_due_recurring_invoices(db, tenant_id, created_by=current_user.id)
    coa_map = ensure_tenant_coa(db, tenant_id)
    db.commit()

    stmt = select(RecurringInvoice).where(RecurringInvoice.tenant_id == tenant_id)
    if invoice_type:
        stmt = stmt.where(RecurringInvoice.invoice_type == invoice_type)
    if invoice_status:
        stmt = stmt.where(RecurringInvoice.status == invoice_status)
    if customer_public_id:
        cust = _resolve_customer_for_tenant(db, tenant_id, customer_public_id)
        if cust is not None:
            stmt = stmt.where(RecurringInvoice.customer_id == cust.id)
    if start_date is not None:
        stmt = stmt.where(RecurringInvoice.issue_date >= start_date)
    if end_date is not None:
        stmt = stmt.where(RecurringInvoice.issue_date <= end_date)

    rows = (
        db.execute(
            stmt.order_by(RecurringInvoice.issue_date.desc(), RecurringInvoice.id.desc())
        )
        .scalars()
        .all()
    )

    sched_ids = list({r.schedule_id for r in rows})
    cust_ids = list({r.customer_id for r in rows if r.customer_id is not None})

    sched_pub_map: Dict[int, str] = {}
    if sched_ids:
        for sid, spub in db.execute(
            select(RecurringSchedule.id, RecurringSchedule.public_id).where(
                RecurringSchedule.tenant_id == tenant_id,
                RecurringSchedule.id.in_(sched_ids),
            )
        ).all():
            sched_pub_map[int(sid)] = str(spub)

    cust_pub_map: Dict[int, str] = {}
    if cust_ids:
        for cid, cpub in db.execute(
            select(Customer.id, Customer.public_id).where(
                Customer.tenant_id == tenant_id, Customer.id.in_(cust_ids)
            )
        ).all():
            cust_pub_map[int(cid)] = str(cpub)

    total_unpaid = ZERO_MONEY
    total_paid = ZERO_MONEY
    items: List[RecurringInvoiceResponse] = []
    for inv in rows:
        items.append(
            _serialize_invoice(
                inv,
                coa_map=coa_map,
                sched_pub_map=sched_pub_map,
                cust_pub_map=cust_pub_map,
            )
        )
        if inv.status == "unpaid":
            total_unpaid += inv.grand_total
        elif inv.status == "paid":
            total_paid += inv.grand_total

    return RecurringInvoiceListResponse(
        items=items,
        total_unpaid=total_unpaid.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP),
        total_paid=total_paid.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP),
        total_count=len(items),
    )


@router.get("/recurring-invoices/{public_id}", response_model=RecurringInvoiceDocumentResponse)
def get_recurring_invoice_document(
    public_id: str,
    current_user: User = Depends(require_permission("finance_sak", "view")),
    db: Session = Depends(get_db),
) -> RecurringInvoiceDocumentResponse:
    """Data lengkap dokumen Invoice / Kuitansi A4 beserta info farm, pelanggan, & rekening bank."""
    tenant_id = require_user_tenant_id(current_user)
    coa_map = ensure_tenant_coa(db, tenant_id)
    db.flush()

    inv = db.execute(
        select(RecurringInvoice).where(
            RecurringInvoice.tenant_id == tenant_id,
            RecurringInvoice.public_id == public_id,
        )
    ).scalar_one_or_none()
    if inv is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Dokumen tagihan tidak ditemukan.",
        )

    sched = db.execute(
        select(RecurringSchedule).where(
            RecurringSchedule.tenant_id == tenant_id,
            RecurringSchedule.id == inv.schedule_id,
        )
    ).scalar_one_or_none()

    customer_obj: Optional[Customer] = None
    if inv.customer_id is not None:
        customer_obj = db.execute(
            select(Customer).where(
                Customer.tenant_id == tenant_id,
                Customer.id == inv.customer_id,
            )
        ).scalar_one_or_none()

    tenant = db.execute(
        select(Tenant).where(Tenant.public_id == tenant_id)
    ).scalar_one_or_none()
    setting = get_or_create_tenant_setting(db, tenant_id)
    db.commit()

    bank_rows = (
        db.execute(
            select(PaymentAccount)
            .where(PaymentAccount.tenant_id == tenant_id, PaymentAccount.is_active.is_(True))
            .order_by(PaymentAccount.sort_order.asc(), PaymentAccount.id.asc())
        )
        .scalars()
        .all()
    )
    if (
        not bank_rows
        and tenant is not None
        and (tenant.bank_name or "").strip()
        and (tenant.bank_account_number or "").strip()
    ):
        fallback_bank = PaymentAccount(
            tenant_id=tenant_id,
            bank_name=tenant.bank_name.strip(),
            account_number=tenant.bank_account_number.strip(),
            account_holder=(tenant.bank_account_holder or tenant.name or "").strip(),
            is_active=True,
            sort_order=0,
        )
        db.add(fallback_bank)
        db.commit()
        db.refresh(fallback_bank)
        bank_rows = [fallback_bank]

    active_branch = resolve_tenant_branch_optional(
        db,
        tenant_id,
        current_user,
        sched.branch_id if sched is not None else None,
    )
    logo_url = resolve_effective_logo_url(tenant, active_branch)
    display_name = (
        f"{tenant.name} — {active_branch.name}"
        if (tenant and active_branch is not None and not active_branch.is_main and active_branch.name)
        else (tenant.name if tenant else "Usaha Niatra")
    )
    company = DocumentCompanyInfo(
        farm_name=display_name,
        logo_url=logo_url,
        address=(
            (active_branch.address if active_branch and active_branch.address else None)
            or (tenant.farm_address or tenant.address if tenant else None)
        ),
        city=(tenant.store_city or tenant.city) if tenant else None,
        whatsapp=(
            (active_branch.phone if active_branch and active_branch.phone else None)
            or (tenant.store_whatsapp or tenant.phone_wa if tenant else None)
        ),
        npwp_number=setting.npwp_number,
        is_pkp=setting.is_pkp,
        receipt_header_note=setting.receipt_header_note,
        receipt_footer_note=normalize_universal_receipt_footer(setting.receipt_footer_note),
    )

    inv_resp = _serialize_invoice(
        inv,
        coa_map=coa_map,
        sched_pub_map={inv.schedule_id: sched.public_id if sched else ""},
        cust_pub_map={inv.customer_id: customer_obj.public_id}
        if (inv.customer_id and customer_obj)
        else {},
    )

    return RecurringInvoiceDocumentResponse(
        invoice=inv_resp,
        company=company,
        customer=serialize_customer(customer_obj) if customer_obj else None,
        payment_accounts=[
            DocumentPaymentAccountItem(
                public_id=b.public_id,
                bank_name=b.bank_name,
                account_number=b.account_number,
                account_holder=b.account_holder,
            )
            for b in bank_rows
        ],
        signer_info=SignerInfoResponse(
            **resolve_tenant_signer(
                db,
                tenant_id,
                staff_user_id=inv.created_by,
                staff_user=None if inv.created_by is not None else current_user,
                tenant=tenant,
                doc_type="recurring_invoice",
                doc_number=inv.invoice_number,
                doc_public_id=inv.public_id,
                doc_date=inv.issue_date.isoformat() if inv.issue_date else None,
                branch_id=inv.branch_id,
            )
        ),
    )


@router.post("/recurring-invoices/{public_id}/pay", response_model=RecurringInvoiceResponse)
def pay_recurring_invoice(
    public_id: str,
    payload: RecurringInvoicePayPayload,
    request: Request,
    response: Response,
    current_user: User = Depends(require_permission("finance_sak", "create_edit")),
    db: Session = Depends(get_db),
) -> RecurringInvoiceResponse:
    """Lunasi tagihan Pemasukan/Pengeluaran Tetap secara idempoten & buat Jurnal Pelunasan SAK."""
    tenant_id = require_user_tenant_id(current_user)
    coa_map = ensure_tenant_coa(db, tenant_id)

    if payload.client_request_id:
        existing_paid = db.execute(
            select(RecurringInvoice).where(
                RecurringInvoice.tenant_id == tenant_id,
                RecurringInvoice.client_request_id == payload.client_request_id.strip(),
            )
        ).scalar_one_or_none()
        if existing_paid is not None:
            response.status_code = status.HTTP_200_OK
            sched = db.execute(
                select(RecurringSchedule.public_id).where(
                    RecurringSchedule.tenant_id == tenant_id,
                    RecurringSchedule.id == existing_paid.schedule_id,
                )
            ).scalar_one_or_none()
            cust_pub: Optional[str] = None
            if existing_paid.customer_id is not None:
                cust_pub = db.execute(
                    select(Customer.public_id).where(
                        Customer.tenant_id == tenant_id,
                        Customer.id == existing_paid.customer_id,
                    )
                ).scalar_one_or_none()
            return _serialize_invoice(
                existing_paid,
                coa_map=coa_map,
                sched_pub_map={existing_paid.schedule_id: str(sched or "")},
                cust_pub_map={existing_paid.customer_id: str(cust_pub)}
                if (existing_paid.customer_id and cust_pub)
                else {},
            )

    inv = db.execute(
        select(RecurringInvoice).where(
            RecurringInvoice.tenant_id == tenant_id,
            RecurringInvoice.public_id == public_id,
        )
    ).scalar_one_or_none()
    if inv is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Tagihan tidak ditemukan.",
        )
    if inv.status != "unpaid":
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Tagihan berstatus '{inv.status}' dan tidak dapat dilunasi ulang.",
        )

    pay_account = resolve_payment_account(
        db,
        tenant_id,
        payment_account_public_id=payload.payment_account_public_id,
        payment_account_id=payload.payment_account_id,
    )
    pay_dt = utcnow()
    pay_day = payload.payment_date or pay_dt.date()
    client_req_id = (
        payload.client_request_id.strip() if payload.client_request_id else str(uuid.uuid4())
    )

    inv.status = "paid"
    inv.paid_at = pay_dt
    inv.payment_method = payload.payment_method
    inv.payment_account_id = pay_account.id if pay_account else None
    inv.payment_notes = payload.payment_notes.strip() if payload.payment_notes else None
    inv.attachment_url = payload.attachment_url
    inv.client_request_id = client_req_id
    db.flush()

    try:
        post_recurring_invoice_payment_journal(
            db,
            invoice=inv,
            payment_method=payload.payment_method,
            payment_account_id=inv.payment_account_id,
            payment_date=pay_day,
            created_by=current_user.id,
        )
    except (ValueError, TypeError) as exc:
        db.rollback()
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc

    log_audit(
        db,
        user_id=current_user.id,
        tenant_id=tenant_id,
        action="RECURRING_INVOICE_PAY",
        entity_type="recurring_invoice",
        entity_public_id=inv.public_id,
        before_data={"status": "unpaid", "invoice_number": inv.invoice_number},
        after_data={
            "status": "paid",
            "payment_method": inv.payment_method,
            "grand_total": inv.grand_total,
            "attachment_url": inv.attachment_url,
        },
        ip_address=client_ip(request),
    )
    db.commit()
    db.refresh(inv)

    sched = db.execute(
        select(RecurringSchedule.public_id).where(
            RecurringSchedule.tenant_id == tenant_id,
            RecurringSchedule.id == inv.schedule_id,
        )
    ).scalar_one_or_none()
    cust_pub: Optional[str] = None
    if inv.customer_id is not None:
        cust_pub = db.execute(
            select(Customer.public_id).where(
                Customer.tenant_id == tenant_id,
                Customer.id == inv.customer_id,
            )
        ).scalar_one_or_none()

    response.status_code = status.HTTP_200_OK
    return _serialize_invoice(
        inv,
        coa_map=coa_map,
        sched_pub_map={inv.schedule_id: str(sched or "")},
        cust_pub_map={inv.customer_id: str(cust_pub)}
        if (inv.customer_id and cust_pub)
        else {},
    )
