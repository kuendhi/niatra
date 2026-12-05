from decimal import Decimal, ROUND_HALF_UP
from typing import Callable, Dict, List, Optional

from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from sqlalchemy import and_, func, or_, select
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.middlewares.auth_guard import get_current_user
from app.models.core_operations import SalesTransaction
from app.models.customer_recurring import Customer, RecurringInvoice, RecurringSchedule
from app.models.user import User
from app.schemas.customer_recurring_schema import (
    CustomerCreate,
    CustomerDetailResponse,
    CustomerListResponse,
    CustomerPosSaleHistoryItem,
    CustomerResponse,
    CustomerSuggestionItem,
    CustomerSuggestionListResponse,
    CustomerSummaryStats,
    CustomerUpdate,
    RecurringInvoiceResponse,
    RecurringScheduleResponse,
)
from app.services.accounting_service import ZERO_MONEY, ensure_tenant_coa
from app.services.audit_service import log_audit
from app.services.customer_service import (
    clean_customer_display_name,
    is_customer_profile_incomplete,
    normalize_customer_name,
)
from app.services.entitlement_service import get_effective_permissions
from app.services.pos_finance_helpers import (
    client_ip,
    require_user_tenant_id,
    resolve_tenant_branch,
)
from app.services.security_utils import ensure_utc, utcnow

router = APIRouter(prefix="/api/v1/customers", tags=["Customers"])


def _require_customer_permission(action: str) -> Callable[..., User]:
    """Izinkan akses pelanggan bagi user dengan izin 'pos' ATAU 'finance_sak'."""
    action_key = f"can_{action}" if not action.startswith("can_") else action

    def checker(
        current_user: User = Depends(get_current_user),
        db: Session = Depends(get_db),
    ) -> User:
        if current_user.role in ("superadmin", "owner"):
            return current_user
        perms, _ = get_effective_permissions(db, current_user)
        has_pos = bool(perms.get("pos", {}).get(action_key, False))
        has_fin = bool(perms.get("finance_sak", {}).get(action_key, False))
        if not (has_pos or has_fin):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Peran Anda tidak memiliki izin mengelola data pelanggan.",
            )
        return current_user

    return checker


def serialize_customer(
    cust: Customer,
    *,
    total_orders: int = 0,
    total_spent: Decimal = ZERO_MONEY,
    active_recurring_count: int = 0,
    unpaid_recurring_total: Decimal = ZERO_MONEY,
) -> CustomerResponse:
    return CustomerResponse(
        public_id=cust.public_id,
        branch_id=cust.branch_id,
        name=cust.name,
        company_name=cust.company_name,
        whatsapp=cust.whatsapp,
        phone=cust.whatsapp,
        email=cust.email,
        address=cust.address,
        city=cust.city,
        notes=cust.notes,
        is_active=cust.is_active,
        total_orders=total_orders,
        total_spent=total_spent.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP),
        is_incomplete=is_customer_profile_incomplete(cust),
        active_recurring_count=active_recurring_count,
        unpaid_recurring_total=unpaid_recurring_total.quantize(
            Decimal("0.01"), rounding=ROUND_HALF_UP
        ),
        created_at=ensure_utc(cust.created_at) or utcnow(),
        updated_at=ensure_utc(cust.updated_at) or utcnow(),
    )


@router.get("/suggestions", response_model=CustomerSuggestionListResponse)
def get_customer_suggestions(
    q: Optional[str] = Query(default=None, max_length=100),
    limit: int = Query(default=200, ge=1, le=200),
    current_user: User = Depends(_require_customer_permission("view")),
    db: Session = Depends(get_db),
) -> CustomerSuggestionListResponse:
    """Endpoint ringan saran nama pembeli khusus Smart Search per tenant."""
    tenant_id = require_user_tenant_id(current_user)
    filters = [Customer.tenant_id == tenant_id, Customer.is_active.is_(True)]
    if q and q.strip():
        kw = f"%{q.strip()}%"
        filters.append(
            or_(
                Customer.name.ilike(kw),
                Customer.normalized_name.ilike(kw),
                Customer.company_name.ilike(kw),
                Customer.whatsapp.ilike(kw),
            )
        )

    rows = (
        db.execute(
            select(Customer)
            .where(*filters)
            .order_by(Customer.name.asc(), Customer.id.desc())
            .limit(limit)
        )
        .scalars()
        .all()
    )
    return CustomerSuggestionListResponse(
        items=[
            CustomerSuggestionItem(
                public_id=c.public_id,
                name=c.name,
                company_name=c.company_name,
                phone=c.whatsapp,
                whatsapp=c.whatsapp,
                address=c.address,
            )
            for c in rows
        ]
    )


@router.get("", response_model=CustomerListResponse)
def list_customers(
    q: Optional[str] = Query(default=None, max_length=100),
    search: Optional[str] = Query(default=None, max_length=100),
    incomplete_only: bool = Query(default=False),
    include_inactive: bool = Query(default=False),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=50, ge=1, le=200),
    current_user: User = Depends(_require_customer_permission("view")),
    db: Session = Depends(get_db),
) -> CustomerListResponse:
    """Daftar pelanggan milik tenant beserta ringkasan transaksi POS & jadwal rutin aktif."""
    tenant_id = require_user_tenant_id(current_user)

    filters = [Customer.tenant_id == tenant_id]
    if not include_inactive:
        filters.append(Customer.is_active.is_(True))
    query_text = q.strip() if (q and q.strip()) else (search.strip() if search else "")
    if query_text:
        kw = f"%{query_text}%"
        filters.append(
            or_(
                Customer.name.ilike(kw),
                Customer.normalized_name.ilike(kw),
                Customer.company_name.ilike(kw),
                Customer.whatsapp.ilike(kw),
                Customer.email.ilike(kw),
                Customer.city.ilike(kw),
            )
        )
    if incomplete_only:
        filters.append(
            and_(
                or_(Customer.whatsapp.is_(None), func.trim(Customer.whatsapp) == ""),
                or_(Customer.email.is_(None), func.trim(Customer.email) == ""),
                or_(Customer.address.is_(None), func.trim(Customer.address) == ""),
                or_(Customer.company_name.is_(None), func.trim(Customer.company_name) == ""),
            )
        )

    total = int(db.execute(select(func.count(Customer.id)).where(*filters)).scalar_one() or 0)
    rows = (
        db.execute(
            select(Customer)
            .where(*filters)
            .order_by(Customer.is_active.desc(), Customer.name.asc(), Customer.id.desc())
            .offset((page - 1) * page_size)
            .limit(page_size)
        )
        .scalars()
        .all()
    )

    cust_ids = [c.id for c in rows]
    sched_counts: Dict[int, int] = {}
    unpaid_totals: Dict[int, Decimal] = {}
    pos_order_counts: Dict[int, int] = {}
    pos_order_totals: Dict[int, Decimal] = {}

    if cust_ids:
        sched_rows = db.execute(
            select(RecurringSchedule.customer_id, func.count(RecurringSchedule.id))
            .where(
                RecurringSchedule.tenant_id == tenant_id,
                RecurringSchedule.customer_id.in_(cust_ids),
                RecurringSchedule.is_active.is_(True),
            )
            .group_by(RecurringSchedule.customer_id)
        ).all()
        for cid, cnt in sched_rows:
            if cid is not None:
                sched_counts[int(cid)] = int(cnt or 0)

        inv_rows = db.execute(
            select(
                RecurringInvoice.customer_id,
                func.coalesce(func.sum(RecurringInvoice.grand_total), 0),
            )
            .where(
                RecurringInvoice.tenant_id == tenant_id,
                RecurringInvoice.customer_id.in_(cust_ids),
                RecurringInvoice.status == "unpaid",
            )
            .group_by(RecurringInvoice.customer_id)
        ).all()
        for cid, amt in inv_rows:
            if cid is not None:
                unpaid_totals[int(cid)] = Decimal(str(amt or 0)).quantize(
                    Decimal("0.01"), rounding=ROUND_HALF_UP
                )

        pos_agg_rows = db.execute(
            select(
                SalesTransaction.customer_id,
                func.count(SalesTransaction.id),
                func.coalesce(func.sum(SalesTransaction.grand_total), 0),
            )
            .where(
                SalesTransaction.tenant_id == tenant_id,
                SalesTransaction.customer_id.in_(cust_ids),
            )
            .group_by(SalesTransaction.customer_id)
        ).all()
        for cid, cnt, amt in pos_agg_rows:
            if cid is not None:
                pos_order_counts[int(cid)] = int(cnt or 0)
                pos_order_totals[int(cid)] = Decimal(str(amt or 0)).quantize(
                    Decimal("0.01"), rounding=ROUND_HALF_UP
                )

    items = [
        serialize_customer(
            c,
            total_orders=pos_order_counts.get(c.id, 0),
            total_spent=pos_order_totals.get(c.id, ZERO_MONEY),
            active_recurring_count=sched_counts.get(c.id, 0),
            unpaid_recurring_total=unpaid_totals.get(c.id, ZERO_MONEY),
        )
        for c in rows
    ]

    return CustomerListResponse(items=items, total=total, page=page, page_size=page_size)


@router.post("", response_model=CustomerResponse, status_code=status.HTTP_201_CREATED)
def create_customer(
    payload: CustomerCreate,
    request: Request,
    current_user: User = Depends(_require_customer_permission("create_edit")),
    db: Session = Depends(get_db),
) -> CustomerResponse:
    """Tambah pelanggan baru milik tenant secara anti-duplikat."""
    tenant_id = require_user_tenant_id(current_user)
    branch = resolve_tenant_branch(db, tenant_id, current_user, payload.branch_public_id)
    clean_name = clean_customer_display_name(payload.name)
    norm_name = normalize_customer_name(clean_name)
    if len(norm_name) < 2:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Nama pelanggan wajib minimal 2 karakter.",
        )

    dup = db.execute(
        select(Customer.id).where(
            Customer.tenant_id == tenant_id,
            Customer.normalized_name == norm_name,
            Customer.is_active.is_(True),
        )
    ).scalar_one_or_none()
    if dup is not None:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Pelanggan dengan nama '{clean_name}' sudah terdaftar.",
        )

    raw_wa = payload.whatsapp if payload.whatsapp is not None else payload.phone
    customer = Customer(
        tenant_id=tenant_id,
        branch_id=branch.public_id,
        name=clean_name,
        normalized_name=norm_name,
        company_name=payload.company_name.strip() if payload.company_name else None,
        whatsapp=raw_wa.strip() if raw_wa else None,
        email=payload.email.strip() if payload.email else None,
        address=payload.address.strip() if payload.address else None,
        city=payload.city.strip() if payload.city else None,
        notes=payload.notes.strip() if payload.notes else None,
        is_active=True,
    )
    db.add(customer)
    db.flush()

    log_audit(
        db,
        user_id=current_user.id,
        tenant_id=tenant_id,
        action="CUSTOMER_CREATE",
        entity_type="customer",
        entity_public_id=customer.public_id,
        after_data={
            "name": customer.name,
            "company_name": customer.company_name,
            "whatsapp": customer.whatsapp,
            "city": customer.city,
        },
        ip_address=client_ip(request),
    )
    db.commit()
    db.refresh(customer)
    return serialize_customer(customer)


@router.put("/{public_id}", response_model=CustomerResponse)
def update_customer(
    public_id: str,
    payload: CustomerUpdate,
    request: Request,
    current_user: User = Depends(_require_customer_permission("create_edit")),
    db: Session = Depends(get_db),
) -> CustomerResponse:
    """Lengkapi atau perbarui profil pelanggan milik tenant aktif."""
    tenant_id = require_user_tenant_id(current_user)
    customer = db.execute(
        select(Customer).where(Customer.tenant_id == tenant_id, Customer.public_id == public_id)
    ).scalar_one_or_none()
    if customer is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Data pelanggan tidak ditemukan.",
        )

    before = {
        "name": customer.name,
        "company_name": customer.company_name,
        "whatsapp": customer.whatsapp,
        "email": customer.email,
        "address": customer.address,
        "is_active": customer.is_active,
    }
    if payload.name is not None:
        clean_name = clean_customer_display_name(payload.name)
        norm_name = normalize_customer_name(clean_name)
        if len(norm_name) < 2:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Nama pelanggan wajib minimal 2 karakter.",
            )
        dup_other = db.execute(
            select(Customer.id).where(
                Customer.tenant_id == tenant_id,
                Customer.normalized_name == norm_name,
                Customer.id != customer.id,
                Customer.is_active.is_(True),
            )
        ).scalar_one_or_none()
        if dup_other is not None:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Pelanggan lain dengan nama '{clean_name}' sudah terdaftar.",
            )
        customer.name = clean_name
        customer.normalized_name = norm_name
    if payload.company_name is not None:
        customer.company_name = payload.company_name.strip() or None
    if payload.whatsapp is not None or payload.phone is not None:
        raw_wa = payload.whatsapp if payload.whatsapp is not None else payload.phone
        customer.whatsapp = raw_wa.strip() if raw_wa and raw_wa.strip() else None
    if payload.email is not None:
        customer.email = payload.email.strip() or None
    if payload.address is not None:
        customer.address = payload.address.strip() or None
    if payload.city is not None:
        customer.city = payload.city.strip() or None
    if payload.notes is not None:
        customer.notes = payload.notes.strip() or None
    if payload.is_active is not None:
        customer.is_active = payload.is_active

    log_audit(
        db,
        user_id=current_user.id,
        tenant_id=tenant_id,
        action="customer_updated",
        entity_type="customer",
        entity_public_id=customer.public_id,
        before_data=before,
        after_data={
            "name": customer.name,
            "company_name": customer.company_name,
            "whatsapp": customer.whatsapp,
            "email": customer.email,
            "address": customer.address,
            "is_active": customer.is_active,
        },
        ip_address=client_ip(request),
    )
    db.commit()
    db.refresh(customer)
    return serialize_customer(customer)


@router.delete("/{public_id}")
def delete_customer(
    public_id: str,
    request: Request,
    current_user: User = Depends(_require_customer_permission("delete")),
    db: Session = Depends(get_db),
) -> Dict[str, object]:
    """Soft-delete pelanggan agar riwayat nota & tagihan lama tetap utuh."""
    tenant_id = require_user_tenant_id(current_user)
    customer = db.execute(
        select(Customer).where(Customer.tenant_id == tenant_id, Customer.public_id == public_id)
    ).scalar_one_or_none()
    if customer is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Data pelanggan tidak ditemukan.",
        )

    customer.is_active = False
    log_audit(
        db,
        user_id=current_user.id,
        tenant_id=tenant_id,
        action="customer_deactivated",
        entity_type="customer",
        entity_public_id=public_id,
        before_data={"name": customer.name, "is_active": True},
        after_data={"is_active": False},
        ip_address=client_ip(request),
    )
    db.commit()
    return {
        "message": "Pelanggan dinonaktifkan agar riwayat transaksi tetap utuh.",
        "soft_deactivated": True,
    }


@router.get("/{public_id}", response_model=CustomerDetailResponse)
def get_customer_detail(
    public_id: str,
    current_user: User = Depends(_require_customer_permission("view")),
    db: Session = Depends(get_db),
) -> CustomerDetailResponse:
    """Detail lengkap pelanggan: profil, jadwal pemasukan tetap, tagihan, & histori POS."""
    tenant_id = require_user_tenant_id(current_user)
    customer = db.execute(
        select(Customer).where(Customer.tenant_id == tenant_id, Customer.public_id == public_id)
    ).scalar_one_or_none()
    if customer is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Data pelanggan tidak ditemukan.",
        )

    coa_map = ensure_tenant_coa(db, tenant_id)
    db.flush()

    schedules = (
        db.execute(
            select(RecurringSchedule)
            .where(
                RecurringSchedule.tenant_id == tenant_id,
                RecurringSchedule.customer_id == customer.id,
            )
            .order_by(RecurringSchedule.is_active.desc(), RecurringSchedule.id.desc())
        )
        .scalars()
        .all()
    )
    sched_pub_map = {s.id: s.public_id for s in schedules}

    invoices = (
        db.execute(
            select(RecurringInvoice)
            .where(
                RecurringInvoice.tenant_id == tenant_id,
                RecurringInvoice.customer_id == customer.id,
            )
            .order_by(RecurringInvoice.issue_date.desc(), RecurringInvoice.id.desc())
        )
        .scalars()
        .all()
    )

    sales_filters = [SalesTransaction.customer_id == customer.id]
    if customer.whatsapp and customer.whatsapp.strip():
        sales_filters.append(
            and_(
                SalesTransaction.customer_id.is_(None),
                SalesTransaction.customer_whatsapp == customer.whatsapp.strip(),
            )
        )
    sales_filters.append(
        and_(
            SalesTransaction.customer_id.is_(None),
            SalesTransaction.customer_name == customer.name,
        )
    )

    pos_rows = (
        db.execute(
            select(SalesTransaction)
            .where(SalesTransaction.tenant_id == tenant_id, or_(*sales_filters))
            .order_by(SalesTransaction.sale_date.desc(), SalesTransaction.id.desc())
            .limit(50)
        )
        .scalars()
        .all()
    )

    total_pos_spent = sum((s.grand_total for s in pos_rows), ZERO_MONEY).quantize(
        Decimal("0.01"), rounding=ROUND_HALF_UP
    )
    active_sched_count = sum(1 for s in schedules if s.is_active)
    unpaid_invs = [i for i in invoices if i.status == "unpaid"]
    unpaid_total = sum((i.grand_total for i in unpaid_invs), ZERO_MONEY).quantize(
        Decimal("0.01"), rounding=ROUND_HALF_UP
    )

    cust_resp = serialize_customer(
        customer,
        total_orders=len(pos_rows),
        total_spent=total_pos_spent,
        active_recurring_count=active_sched_count,
        unpaid_recurring_total=unpaid_total,
    )

    schedule_items = [
        RecurringScheduleResponse(
            public_id=s.public_id,
            branch_id=s.branch_id,
            schedule_type=s.schedule_type,  # type: ignore[arg-type]
            customer_public_id=customer.public_id,
            customer_name=customer.name,
            counterparty_name=s.counterparty_name,
            title=s.title,
            description=s.description,
            category_account_code=s.category_account_code,
            category_name=coa_map[s.category_account_code].name
            if s.category_account_code in coa_map
            else None,
            amount=s.amount,
            apply_tax_if_pkp=s.apply_tax_if_pkp,
            billing_cycle=s.billing_cycle,  # type: ignore[arg-type]
            billing_day=s.billing_day,
            due_days=s.due_days,
            start_date=s.start_date,
            next_run_date=s.next_run_date,
            last_run_date=s.last_run_date,
            is_active=s.is_active,
            created_at=ensure_utc(s.created_at) or utcnow(),
        )
        for s in schedules
    ]

    invoice_items = [
        RecurringInvoiceResponse(
            public_id=inv.public_id,
            branch_id=inv.branch_id,
            schedule_public_id=sched_pub_map.get(inv.schedule_id, ""),
            customer_public_id=customer.public_id,
            invoice_type=inv.invoice_type,  # type: ignore[arg-type]
            invoice_number=inv.invoice_number,
            period_key=inv.period_key,
            period_label=inv.period_label,
            counterparty_name=inv.counterparty_name,
            title=inv.title,
            description=inv.description,
            category_account_code=inv.category_account_code,
            category_name=coa_map[inv.category_account_code].name
            if inv.category_account_code in coa_map
            else None,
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
            created_at=ensure_utc(inv.created_at) or utcnow(),
        )
        for inv in invoices
    ]

    pos_items = [
        CustomerPosSaleHistoryItem(
            public_id=s.public_id,
            invoice_number=s.invoice_number,
            sale_date=ensure_utc(s.sale_date) or utcnow(),
            grand_total=s.grand_total,
            paid_amount=s.paid_amount,
            remaining_debt=s.remaining_debt,
            payment_status=s.payment_status,
            has_shipping=bool(getattr(s, "has_shipping", False)),
            shipping_provider=getattr(s, "shipping_provider", None),
            shipping_date=getattr(s, "shipping_date", None),
        )
        for s in pos_rows
    ]

    return CustomerDetailResponse(
        customer=cust_resp,
        summary=CustomerSummaryStats(
            total_pos_spent=total_pos_spent,
            pos_transaction_count=len(pos_rows),
            active_recurring_count=active_sched_count,
            unpaid_recurring_count=len(unpaid_invs),
            unpaid_recurring_total=unpaid_total,
        ),
        recurring_schedules=schedule_items,
        recurring_invoices=invoice_items,
        pos_sales=pos_items,
    )
