from datetime import date, datetime, timedelta, timezone
from decimal import Decimal, ROUND_HALF_UP
from typing import Callable, Dict, List, Optional

from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from sqlalchemy import and_, func, or_, select
from sqlalchemy.orm import Session, selectinload

from app.core.database import get_db
from app.middlewares.auth_guard import get_current_user
from app.models.accounting import JournalEntry, JournalLine
from app.models.branch import Branch
from app.models.core_operations import OperationalIncome, SalesTransaction
from app.models.customer_invoice import CustomerInvoice
from app.models.customer_recurring import Customer, RecurringInvoice, RecurringSchedule
from app.models.tenant import Tenant
from app.models.user import User
from app.schemas.auth_schema import SignerInfoResponse
from app.schemas.customer_recurring_schema import (
    CustomerCreate,
    CustomerDetailResponse,
    CustomerInvoiceHistoryItem,
    CustomerInvoicePaymentBrief,
    CustomerListResponse,
    CustomerOperationalIncomeItem,
    CustomerPosSaleHistoryItem,
    CustomerPosSaleItemDetail,
    CustomerPosVendorInfo,
    CustomerReceivableDetailRow,
    CustomerReceivableInvoiceItem,
    CustomerReceivableInvoiceItemSummary,
    CustomerReceivablesGlobalFinancials,
    CustomerReceivablesResponse,
    CustomerReceivablesSummary,
    CustomerResponse,
    CustomerSuggestionItem,
    CustomerSuggestionListResponse,
    CustomerSummaryStats,
    CustomerUpdate,
    ReceivableBranchOption,
    ReceivablesKolBreakdownItem,
    RecurringInvoiceResponse,
    RecurringScheduleResponse,
)
from app.services.accounting_service import ZERO_MONEY, ensure_tenant_coa
from app.services.audit_service import log_audit
from app.services.customer_credit_service import (
    CustomerCreditMetrics,
    _build_credit_metrics,
    compute_credit_from_sales,
    evaluate_customer_credit_status,
    evaluate_customers_credit_bulk,
    normalize_phone_digits,
)
from app.services.customer_service import (
    GENERIC_BUYER_NAMES,
    clean_customer_display_name,
    is_customer_profile_incomplete,
    normalize_customer_name,
)
from app.services.entitlement_service import get_effective_permissions
from app.services.pos_finance_helpers import (
    client_ip,
    load_tenant_signer_context,
    require_user_tenant_id,
    resolve_effective_logo_url,
    resolve_signer_from_loaded,
    resolve_tenant_branch,
    resolve_tenant_branch_optional,
    resolve_tenant_signer,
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
    credit: Optional[CustomerCreditMetrics] = None,
    active_recurring_count: int = 0,
    unpaid_recurring_total: Decimal = ZERO_MONEY,
) -> CustomerResponse:
    resolved_orders = credit.total_orders if credit is not None else total_orders
    resolved_spent = credit.total_spent if credit is not None else total_spent.quantize(
        Decimal("0.01"), rounding=ROUND_HALF_UP
    )
    resolved_paid = credit.total_paid if credit is not None else ZERO_MONEY
    resolved_debt = credit.total_debt if credit is not None else ZERO_MONEY
    resolved_unpaid_cnt = credit.unpaid_orders_count if credit is not None else 0
    resolved_due = credit.nearest_due_date if credit is not None else None
    resolved_overdue = credit.max_overdue_days if credit is not None else 0
    resolved_until_due = credit.days_until_due if credit is not None else None
    resolved_status = credit.credit_status if credit is not None else "NEW"
    resolved_badge = credit.credit_badge if credit is not None else "Pelanggan Baru"
    resolved_label = credit.credit_label if credit is not None else "PELANGGAN BARU"
    resolved_level = credit.credit_level if credit is not None else "normal"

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
        total_orders=resolved_orders,
        total_spent=resolved_spent,
        total_paid=resolved_paid,
        total_debt=resolved_debt,
        unpaid_orders_count=resolved_unpaid_cnt,
        nearest_due_date=resolved_due,
        max_overdue_days=resolved_overdue,
        days_until_due=resolved_until_due,
        credit_status=resolved_status,
        credit_badge=resolved_badge,
        credit_label=resolved_label,
        credit_level=resolved_level,  # type: ignore[arg-type]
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
    credit_map = evaluate_customers_credit_bulk(db, tenant_id, [c.id for c in rows])
    items: List[CustomerSuggestionItem] = []
    for c in rows:
        cr = credit_map.get(c.id)
        items.append(
            CustomerSuggestionItem(
                public_id=c.public_id,
                name=c.name,
                company_name=c.company_name,
                phone=c.whatsapp,
                whatsapp=c.whatsapp,
                address=c.address,
                total_orders=cr.total_orders if cr is not None else 0,
                total_debt=cr.total_debt if cr is not None else ZERO_MONEY,
                unpaid_orders_count=cr.unpaid_orders_count if cr is not None else 0,
                nearest_due_date=cr.nearest_due_date if cr is not None else None,
                max_overdue_days=cr.max_overdue_days if cr is not None else 0,
                days_until_due=cr.days_until_due if cr is not None else None,
                credit_status=cr.credit_status if cr is not None else "NEW",
                credit_badge=cr.credit_badge if cr is not None else "Pelanggan Baru",
                credit_label=cr.credit_label if cr is not None else "PELANGGAN BARU",
                credit_level=cr.credit_level if cr is not None else "normal",  # type: ignore[arg-type]
            )
        )
    return CustomerSuggestionListResponse(items=items)


@router.get("", response_model=CustomerListResponse)
def list_customers(
    q: Optional[str] = Query(default=None, max_length=100),
    search: Optional[str] = Query(default=None, max_length=100),
    incomplete_only: bool = Query(default=False),
    has_debt: bool = Query(default=False),
    overdue_only: bool = Query(default=False),
    recommended_only: bool = Query(default=False),
    include_inactive: bool = Query(default=False),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=50, ge=1, le=200),
    current_user: User = Depends(_require_customer_permission("view")),
    db: Session = Depends(get_db),
) -> CustomerListResponse:
    """Daftar pelanggan milik tenant beserta ringkasan piutang, jatuh tempo, status KOL, & jadwal rutin."""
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

    need_credit_filter = has_debt or overdue_only or recommended_only
    if need_credit_filter:
        all_rows = (
            db.execute(
                select(Customer)
                .where(*filters)
                .order_by(Customer.is_active.desc(), Customer.name.asc(), Customer.id.desc())
            )
            .scalars()
            .all()
        )
        all_credit_map = evaluate_customers_credit_bulk(
            db, tenant_id, [c.id for c in all_rows]
        )
        filtered_rows: List[Customer] = []
        for c in all_rows:
            cr = all_credit_map.get(c.id)
            if cr is None:
                continue
            if overdue_only and not (cr.total_debt > ZERO_MONEY and cr.max_overdue_days > 0):
                continue
            if has_debt and not (cr.total_debt > ZERO_MONEY):
                continue
            if recommended_only and cr.credit_status != "RECOMMENDED":
                continue
            filtered_rows.append(c)

        if overdue_only or has_debt:
            filtered_rows.sort(
                key=lambda c: (
                    -(all_credit_map[c.id].max_overdue_days),
                    -all_credit_map[c.id].total_debt,
                    c.name.lower(),
                )
            )
        total = len(filtered_rows)
        start_idx = (page - 1) * page_size
        rows = filtered_rows[start_idx : start_idx + page_size]
        credit_map = {c.id: all_credit_map[c.id] for c in rows}
    else:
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
        credit_map = evaluate_customers_credit_bulk(db, tenant_id, [c.id for c in rows])

    cust_ids = [c.id for c in rows]
    sched_counts: Dict[int, int] = {}
    unpaid_totals: Dict[int, Decimal] = {}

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

    items = [
        serialize_customer(
            c,
            credit=credit_map.get(c.id),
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
    """Tambah pelanggan baru milik tenant secara anti-duplikat & idempoten."""
    tenant_id = require_user_tenant_id(current_user)
    clean_req_id = (
        payload.client_request_id.strip()
        if payload.client_request_id and payload.client_request_id.strip()
        else None
    )
    if clean_req_id is not None:
        existing_req = db.execute(
            select(Customer).where(
                Customer.tenant_id == tenant_id,
                Customer.client_request_id == clean_req_id,
            )
        ).scalar_one_or_none()
        if existing_req is not None:
            return serialize_customer(existing_req)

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
        client_request_id=clean_req_id,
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


def _build_vendor_info_for_customer_module(
    tenant: Optional[Tenant],
    branch: Optional[Branch] = None,
) -> Optional[CustomerPosVendorInfo]:
    if tenant is None:
        return None
    v_name = (
        f"{tenant.name} — {branch.name}"
        if branch is not None and not branch.is_main and branch.name
        else tenant.name
    )
    v_addr = (
        (branch.address.strip() if branch and branch.address and branch.address.strip() else None)
        or (
            tenant.farm_address.strip()
            if tenant.farm_address and tenant.farm_address.strip()
            else None
        )
        or (tenant.address.strip() if tenant.address and tenant.address.strip() else None)
    )
    v_phone = (
        (
            tenant.store_whatsapp.strip()
            if tenant.store_whatsapp and tenant.store_whatsapp.strip()
            else None
        )
        or (branch.phone.strip() if branch and branch.phone and branch.phone.strip() else None)
        or (tenant.phone_wa.strip() if tenant.phone_wa and tenant.phone_wa.strip() else None)
    )
    return CustomerPosVendorInfo(
        name=v_name,
        address=v_addr,
        phone=v_phone,
        whatsapp=v_phone,
        logo_url=resolve_effective_logo_url(tenant, branch),
    )


@router.get("/receivables", response_model=CustomerReceivablesResponse)
def get_customer_receivables_overview(
    status_filter: str = Query(default="all", alias="status"),
    q: Optional[str] = Query(default=None, max_length=100),
    branch_id: Optional[str] = Query(default=None, max_length=36),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20, ge=1, le=200),
    current_user: User = Depends(_require_customer_permission("view")),
    db: Session = Depends(get_db),
) -> CustomerReceivablesResponse:
    """
    Rekap & detail piutang per pelanggan lengkap (POS, Tagihan/Kuitansi, & Tagihan Rutin)
    beserta grafik KOL 1-5 dan sinkronisasi keuangan global outlet/vendor.
    """
    tenant_id = require_user_tenant_id(current_user)
    wib_today = datetime.now(timezone(timedelta(hours=7))).date()

    clean_branch_id = branch_id.strip() if branch_id and branch_id.strip() else None
    all_branches = (
        db.execute(
            select(Branch)
            .where(Branch.tenant_id == tenant_id, Branch.is_active.is_(True))
            .order_by(Branch.is_main.desc(), Branch.id.asc())
        )
        .scalars()
        .all()
    )
    branch_by_pub: Dict[str, Branch] = {b.public_id: b for b in all_branches}
    selected_branch: Optional[Branch] = None
    if clean_branch_id is not None:
        selected_branch = branch_by_pub.get(clean_branch_id)
        if selected_branch is None:
            selected_branch = db.execute(
                select(Branch).where(
                    Branch.tenant_id == tenant_id,
                    Branch.public_id == clean_branch_id,
                )
            ).scalar_one_or_none()
        if selected_branch is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Outlet / cabang tidak ditemukan pada tenant Anda.",
            )

    customers = (
        db.execute(
            select(Customer)
            .where(Customer.tenant_id == tenant_id)
            .order_by(Customer.name.asc(), Customer.id.asc())
        )
        .scalars()
        .all()
    )
    cust_by_id: Dict[int, Customer] = {c.id: c for c in customers}

    phone_to_cid: Dict[str, int] = {}
    name_to_cid: Dict[str, int] = {}
    for c in customers:
        norm_wa = normalize_phone_digits(c.whatsapp)
        if norm_wa and len(norm_wa) >= 6 and norm_wa not in phone_to_cid:
            phone_to_cid[norm_wa] = c.id
        norm_nm = normalize_customer_name(c.normalized_name or c.name)
        if (
            len(norm_nm) >= 2
            and norm_nm not in GENERIC_BUYER_NAMES
            and norm_nm not in name_to_cid
        ):
            name_to_cid[norm_nm] = c.id

    def _match_unlinked(wa: Optional[str], nm: Optional[str]) -> Optional[int]:
        digits = normalize_phone_digits(wa)
        if digits and len(digits) >= 6 and digits in phone_to_cid:
            return phone_to_cid[digits]
        norm_nm = normalize_customer_name(nm)
        if len(norm_nm) >= 2 and norm_nm not in GENERIC_BUYER_NAMES:
            return name_to_cid.get(norm_nm)
        return None

    def _q2(val: object) -> Decimal:
        return Decimal(str(val or 0)).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)

    per_cust_acc: Dict[int, Dict[str, object]] = {
        cid: {
            "orders": 0,
            "spent": ZERO_MONEY,
            "paid": ZERO_MONEY,
            "debt": ZERO_MONEY,
            "unpaid_count": 0,
            "nearest_due": None,
            "max_overdue": 0,
            "unpaid_invoices": [],
        }
        for cid in cust_by_id
    }

    paid_total_value = ZERO_MONEY
    overdue_invoice_total_value = ZERO_MONEY
    pos_unpaid_total = ZERO_MONEY
    customer_invoice_unpaid_total = ZERO_MONEY
    recurring_unpaid_total = ZERO_MONEY
    walkin_unpaid_total = ZERO_MONEY
    walkin_unpaid_count = 0

    pos_collected_total = ZERO_MONEY
    customer_invoice_collected_total = ZERO_MONEY
    recurring_collected_total = ZERO_MONEY
    other_income_collected_total = ZERO_MONEY

    sales_dpp_total = ZERO_MONEY
    customer_invoice_gross_total = ZERO_MONEY
    recurring_gross_total = ZERO_MONEY

    def _record_customer_tx(
        cid: int,
        *,
        grand: Decimal,
        paid: Decimal,
        debt: Decimal,
        due_dt: Optional[date],
        inv_item: Optional[CustomerReceivableInvoiceItem] = None,
    ) -> None:
        bucket = per_cust_acc[cid]
        bucket["orders"] = int(bucket["orders"]) + 1  # type: ignore[arg-type]
        bucket["spent"] = bucket["spent"] + grand  # type: ignore[operator]
        bucket["paid"] = bucket["paid"] + paid  # type: ignore[operator]
        if debt > ZERO_MONEY:
            bucket["debt"] = bucket["debt"] + debt  # type: ignore[operator]
            bucket["unpaid_count"] = int(bucket["unpaid_count"]) + 1  # type: ignore[arg-type]
            if due_dt is not None:
                cur_due = bucket["nearest_due"]
                if cur_due is None or due_dt < cur_due:  # type: ignore[operator]
                    bucket["nearest_due"] = due_dt
                overdue = (wib_today - due_dt).days
                if overdue > int(bucket["max_overdue"]):  # type: ignore[arg-type]
                    bucket["max_overdue"] = overdue
            if inv_item is not None:
                inv_list = bucket["unpaid_invoices"]
                if isinstance(inv_list, list):
                    inv_list.append(inv_item)

    # 1. Penjualan POS & Wizard (`sales_transactions`)
    sales_stmt = (
        select(SalesTransaction)
        .options(selectinload(SalesTransaction.items))
        .where(SalesTransaction.tenant_id == tenant_id)
        .order_by(SalesTransaction.due_date.asc(), SalesTransaction.sale_date.desc())
    )
    if clean_branch_id is not None:
        sales_stmt = sales_stmt.where(SalesTransaction.branch_id == clean_branch_id)
    sales_rows = db.execute(sales_stmt).scalars().all()

    for row in sales_rows:
        grand_dec = _q2(row.grand_total)
        paid_dec = _q2(row.paid_amount)
        debt_dec = max(_q2(row.remaining_debt), ZERO_MONEY)
        pos_collected_total += paid_dec
        sales_dpp_total += _q2(row.dpp_amount)

        if debt_dec > ZERO_MONEY:
            pos_unpaid_total += debt_dec
            if row.due_date is not None and row.due_date < wib_today:
                overdue_invoice_total_value += debt_dec

        target_cid: Optional[int] = None
        if row.customer_id is not None and row.customer_id in cust_by_id:
            target_cid = row.customer_id
        elif row.customer_id is None:
            target_cid = _match_unlinked(row.customer_whatsapp, row.customer_name)

        if target_cid is None:
            if debt_dec > ZERO_MONEY:
                walkin_unpaid_total += debt_dec
                walkin_unpaid_count += 1
            continue

        if debt_dec == ZERO_MONEY:
            paid_total_value += grand_dec

        inv_item: Optional[CustomerReceivableInvoiceItem] = None
        if debt_dec > ZERO_MONEY:
            s_overdue = (
                max((wib_today - row.due_date).days, 0) if row.due_date is not None else 0
            )
            inv_item = CustomerReceivableInvoiceItem(
                public_id=row.public_id,
                invoice_no=row.invoice_number,
                source_type="pos_sale",
                transaction_date=ensure_utc(row.sale_date) or utcnow(),
                due_date=row.due_date,
                overdue_days=s_overdue,
                grand_total=grand_dec,
                paid_amount=paid_dec,
                remaining_debt=debt_dec,
                items_summary=[
                    CustomerReceivableInvoiceItemSummary(
                        item_name=it.item_name,
                        qty=it.qty,
                        unit="ekor" if it.source_mode == "catalog" else "pcs",
                        subtotal=it.subtotal_price,
                    )
                    for it in row.items
                ],
            )
        _record_customer_tx(
            target_cid,
            grand=grand_dec,
            paid=paid_dec,
            debt=debt_dec,
            due_dt=row.due_date,
            inv_item=inv_item,
        )

    # 2. Tagihan & Kuitansi Pelanggan (`customer_invoices`)
    cinv_stmt = (
        select(CustomerInvoice)
        .options(selectinload(CustomerInvoice.items))
        .where(
            CustomerInvoice.tenant_id == tenant_id,
            CustomerInvoice.status != "cancelled",
        )
        .order_by(CustomerInvoice.due_date.asc(), CustomerInvoice.invoice_date.desc())
    )
    if clean_branch_id is not None:
        cinv_stmt = cinv_stmt.where(CustomerInvoice.branch_id == clean_branch_id)
    cinv_rows = db.execute(cinv_stmt).scalars().all()

    for cinv in cinv_rows:
        grand_dec = _q2(cinv.total_amount)
        paid_dec = _q2(cinv.paid_amount)
        debt_dec = ZERO_MONEY if cinv.status == "paid" else max(_q2(cinv.remaining_amount), ZERO_MONEY)
        customer_invoice_collected_total += paid_dec
        customer_invoice_gross_total += grand_dec

        if debt_dec > ZERO_MONEY:
            customer_invoice_unpaid_total += debt_dec
            if cinv.due_date is not None and cinv.due_date < wib_today:
                overdue_invoice_total_value += debt_dec

        if cinv.customer_id not in cust_by_id:
            continue
        if debt_dec == ZERO_MONEY:
            paid_total_value += grand_dec

        cinv_item: Optional[CustomerReceivableInvoiceItem] = None
        if debt_dec > ZERO_MONEY:
            c_overdue = (
                max((wib_today - cinv.due_date).days, 0) if cinv.due_date is not None else 0
            )
            cinv_item = CustomerReceivableInvoiceItem(
                public_id=cinv.public_id,
                invoice_no=cinv.invoice_no,
                source_type="customer_invoice",
                transaction_date=ensure_utc(cinv.created_at)
                or datetime.combine(cinv.invoice_date, datetime.min.time(), tzinfo=timezone.utc),
                due_date=cinv.due_date,
                overdue_days=c_overdue,
                grand_total=grand_dec,
                paid_amount=paid_dec,
                remaining_debt=debt_dec,
                items_summary=[
                    CustomerReceivableInvoiceItemSummary(
                        item_name=it.item_name,
                        qty=max(
                            1,
                            int(Decimal(str(it.qty or 1)).to_integral_value(rounding=ROUND_HALF_UP)),
                        ),
                        unit=it.unit or "unit",
                        subtotal=_q2(it.subtotal),
                    )
                    for it in cinv.items
                ],
            )
        _record_customer_tx(
            cinv.customer_id,
            grand=grand_dec,
            paid=paid_dec,
            debt=debt_dec,
            due_dt=cinv.due_date,
            inv_item=cinv_item,
        )

    # 3. Tagihan Rutin Pemasukan (`recurring_invoices`)
    rinv_stmt = (
        select(RecurringInvoice)
        .where(
            RecurringInvoice.tenant_id == tenant_id,
            RecurringInvoice.invoice_type == "income",
            RecurringInvoice.status != "cancelled",
        )
        .order_by(RecurringInvoice.due_date.asc(), RecurringInvoice.issue_date.desc())
    )
    if clean_branch_id is not None:
        rinv_stmt = rinv_stmt.where(RecurringInvoice.branch_id == clean_branch_id)
    rinv_rows = db.execute(rinv_stmt).scalars().all()

    for rinv in rinv_rows:
        grand_dec = _q2(rinv.grand_total)
        is_paid = rinv.status == "paid"
        paid_dec = grand_dec if is_paid else ZERO_MONEY
        debt_dec = ZERO_MONEY if is_paid else max(grand_dec, ZERO_MONEY)
        recurring_collected_total += paid_dec
        recurring_gross_total += grand_dec

        if debt_dec > ZERO_MONEY:
            recurring_unpaid_total += debt_dec
            if rinv.due_date is not None and rinv.due_date < wib_today:
                overdue_invoice_total_value += debt_dec

        if rinv.customer_id is None or rinv.customer_id not in cust_by_id:
            continue
        if debt_dec == ZERO_MONEY:
            paid_total_value += grand_dec

        rinv_item: Optional[CustomerReceivableInvoiceItem] = None
        if debt_dec > ZERO_MONEY:
            r_overdue = (
                max((wib_today - rinv.due_date).days, 0) if rinv.due_date is not None else 0
            )
            rinv_item = CustomerReceivableInvoiceItem(
                public_id=rinv.public_id,
                invoice_no=rinv.invoice_number,
                source_type="recurring_income",
                transaction_date=ensure_utc(rinv.created_at)
                or datetime.combine(rinv.issue_date, datetime.min.time(), tzinfo=timezone.utc),
                due_date=rinv.due_date,
                overdue_days=r_overdue,
                grand_total=grand_dec,
                paid_amount=paid_dec,
                remaining_debt=debt_dec,
                items_summary=[
                    CustomerReceivableInvoiceItemSummary(
                        item_name=f"{rinv.title} ({rinv.period_label})",
                        qty=1,
                        unit="paket",
                        subtotal=grand_dec,
                    )
                ],
            )
        _record_customer_tx(
            rinv.customer_id,
            grand=grand_dec,
            paid=paid_dec,
            debt=debt_dec,
            due_dt=rinv.due_date,
            inv_item=rinv_item,
        )

    # 4. Pemasukan Operasional Non-Modal (`operational_incomes`, exclude 3101 Tambah Modal)
    inc_stmt = select(OperationalIncome).where(
        OperationalIncome.tenant_id == tenant_id,
        OperationalIncome.category_account_code != "3101",
    )
    if clean_branch_id is not None:
        inc_stmt = inc_stmt.where(OperationalIncome.branch_id == clean_branch_id)
    inc_rows = db.execute(inc_stmt).scalars().all()

    for inc_row in inc_rows:
        amt_dec = _q2(inc_row.amount)
        if amt_dec <= ZERO_MONEY:
            continue
        other_income_collected_total += amt_dec
        matched_inc_cid = _match_unlinked(None, inc_row.payer_name)
        if matched_inc_cid is not None and matched_inc_cid in cust_by_id:
            paid_total_value += amt_dec
            _record_customer_tx(
                matched_inc_cid,
                grand=amt_dec,
                paid=amt_dec,
                debt=ZERO_MONEY,
                due_dt=None,
                inv_item=None,
            )

    paid_total_value = paid_total_value.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
    overdue_invoice_total_value = overdue_invoice_total_value.quantize(
        Decimal("0.01"), rounding=ROUND_HALF_UP
    )

    # 5. Keuangan Global Outlet / Vendor (SAK Akun 1101, 1102, 1103)
    coa_map = ensure_tenant_coa(db, tenant_id)
    db.flush()
    sak_acc_ids: Dict[str, int] = {}
    for code in ("1101", "1102", "1103"):
        coa_obj = coa_map.get(code)
        if coa_obj is not None:
            sak_acc_ids[code] = coa_obj.id

    sak_balances: Dict[str, Decimal] = {"1101": ZERO_MONEY, "1102": ZERO_MONEY, "1103": ZERO_MONEY}
    if sak_acc_ids:
        je_stmt = (
            select(
                JournalLine.account_id,
                func.coalesce(func.sum(JournalLine.debit), 0),
                func.coalesce(func.sum(JournalLine.credit), 0),
            )
            .join(JournalEntry, JournalEntry.id == JournalLine.journal_entry_id)
            .where(
                JournalEntry.tenant_id == tenant_id,
                JournalLine.account_id.in_(list(sak_acc_ids.values())),
            )
            .group_by(JournalLine.account_id)
        )
        if clean_branch_id is not None:
            je_stmt = je_stmt.where(JournalEntry.branch_id == clean_branch_id)
        id_to_code = {v: k for k, v in sak_acc_ids.items()}
        for acc_id_val, deb_val, cred_val in db.execute(je_stmt).all():
            c_code = id_to_code.get(int(acc_id_val))
            if c_code:
                sak_balances[c_code] = (_q2(deb_val) - _q2(cred_val)).quantize(
                    Decimal("0.01"), rounding=ROUND_HALF_UP
                )

    global_sak_cash_bank = (sak_balances["1101"] + sak_balances["1102"]).quantize(
        Decimal("0.01"), rounding=ROUND_HALF_UP
    )
    global_sak_receivables = sak_balances["1103"]
    global_total_receivables = (
        pos_unpaid_total + customer_invoice_unpaid_total + recurring_unpaid_total
    ).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
    global_total_collected = (
        pos_collected_total
        + customer_invoice_collected_total
        + recurring_collected_total
        + other_income_collected_total
    ).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
    global_revenue_all_time = (
        sales_dpp_total
        + customer_invoice_gross_total
        + recurring_gross_total
        + other_income_collected_total
    ).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)

    paid_customers_count = 0
    unpaid_customers_count = 0
    unpaid_total_value = ZERO_MONEY
    overdue_customers_count = 0

    kol_order = [
        ("KOL_5", "KOL 5 — MACET / RISIKO TINGGI"),
        ("KOL_4", "KOL 4 — DIRAGUKAN"),
        ("KOL_3", "KOL 3 — KURANG LANCAR"),
        ("KOL_2", "KOL 2 — DALAM PERHATIAN"),
        ("KOL_1", "KOL 1 — PERINGATAN AWAL"),
        ("OVERDUE_SOFT", "JATUH TEMPO — SEGERA TAGIH"),
        ("ACTIVE_DEBT", "ADA PIUTANG BERJALAN"),
        ("RECOMMENDED", "PEMBAYARAN LANCAR / LUNAS"),
    ]
    kol_counts: Dict[str, int] = {code: 0 for code, _ in kol_order}
    kol_debts: Dict[str, Decimal] = {code: ZERO_MONEY for code, _ in kol_order}

    debtor_rows: List[CustomerReceivableDetailRow] = []
    kw = q.strip().lower() if q and q.strip() else ""
    norm_filter = (status_filter or "all").strip().lower()

    for cid, cust in cust_by_id.items():
        bkt = per_cust_acc[cid]
        cr = _build_credit_metrics(
            total_orders=int(bkt["orders"]),  # type: ignore[arg-type]
            total_spent=bkt["spent"],  # type: ignore[arg-type]
            total_paid=bkt["paid"],  # type: ignore[arg-type]
            total_debt=bkt["debt"],  # type: ignore[arg-type]
            unpaid_orders_count=int(bkt["unpaid_count"]),  # type: ignore[arg-type]
            nearest_due_date=bkt["nearest_due"],  # type: ignore[arg-type]
            max_overdue_days=int(bkt["max_overdue"]),  # type: ignore[arg-type]
            today=wib_today,
        )

        if not cust.is_active and cr.total_debt <= ZERO_MONEY:
            continue

        if cr.credit_status in kol_counts:
            kol_counts[cr.credit_status] += 1
            kol_debts[cr.credit_status] = (
                kol_debts[cr.credit_status] + cr.total_debt
            ).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)

        if cr.total_debt == ZERO_MONEY and cr.total_orders > 0:
            paid_customers_count += 1
        elif cr.total_debt > ZERO_MONEY:
            unpaid_customers_count += 1
            unpaid_total_value += cr.total_debt
            if cr.max_overdue_days > 0:
                overdue_customers_count += 1

        if cr.total_debt <= ZERO_MONEY:
            continue

        if norm_filter == "overdue" and cr.max_overdue_days <= 0:
            continue
        if norm_filter == "kol_1_2" and cr.credit_status not in (
            "OVERDUE_SOFT",
            "KOL_1",
            "KOL_2",
        ):
            continue
        if norm_filter == "kol_3_5" and cr.credit_status not in (
            "KOL_3",
            "KOL_4",
            "KOL_5",
        ):
            continue
        if norm_filter == "active_debt" and cr.credit_status != "ACTIVE_DEBT":
            continue

        unpaid_invs: List[CustomerReceivableInvoiceItem] = list(bkt["unpaid_invoices"])  # type: ignore[arg-type]
        unpaid_invs.sort(
            key=lambda it: (it.due_date is None, it.due_date or wib_today, -it.remaining_debt)
        )

        if kw:
            haystack = " ".join(
                [
                    cust.name.lower(),
                    (cust.company_name or "").lower(),
                    (cust.whatsapp or "").lower(),
                    *(inv.invoice_no.lower() for inv in unpaid_invs),
                ]
            )
            if kw not in haystack:
                continue

        debtor_rows.append(
            CustomerReceivableDetailRow(
                customer_public_id=cust.public_id,
                name=cust.name,
                company_name=cust.company_name,
                phone=cust.whatsapp,
                address=cust.address,
                total_orders=cr.total_orders,
                total_debt=cr.total_debt,
                total_spent=cr.total_spent,
                total_paid=cr.total_paid,
                nearest_due_date=cr.nearest_due_date,
                max_overdue_days=cr.max_overdue_days,
                days_until_due=cr.days_until_due,
                collectibility_code=cr.credit_status,
                collectibility_label=cr.credit_label,
                collectibility_badge=cr.credit_badge,
                collectibility_level=cr.credit_level,  # type: ignore[arg-type]
                unpaid_invoices=unpaid_invs,
            )
        )

    debtor_rows.sort(
        key=lambda r: (-r.max_overdue_days, -r.total_debt, r.name.lower())
    )
    unpaid_total_value = unpaid_total_value.quantize(
        Decimal("0.01"), rounding=ROUND_HALF_UP
    )

    tenant = db.execute(
        select(Tenant).where(Tenant.public_id == tenant_id)
    ).scalar_one_or_none()
    main_branch = selected_branch or resolve_tenant_branch_optional(db, tenant_id, current_user) or (
        all_branches[0] if all_branches else None
    )

    kol_breakdown = [
        ReceivablesKolBreakdownItem(
            code=code,
            label=label,
            customers_count=kol_counts[code],
            total_debt=kol_debts[code],
        )
        for code, label in kol_order
    ]

    overview_signer = SignerInfoResponse(
        **resolve_tenant_signer(db, tenant_id, staff_user=current_user, tenant=tenant)
    )
    scope_label = (
        f"Outlet: {selected_branch.name}"
        if selected_branch is not None
        else f"Semua Outlet ({tenant.name})" if tenant is not None else "Semua Outlet / Vendor"
    )

    total_debtors = len(debtor_rows)
    total_pages = max(1, (total_debtors + page_size - 1) // page_size)
    safe_page = min(page, total_pages)
    start_idx = (safe_page - 1) * page_size
    paged_rows = debtor_rows[start_idx : start_idx + page_size]

    return CustomerReceivablesResponse(
        summary=CustomerReceivablesSummary(
            paid_customers_count=paid_customers_count,
            paid_total_value=paid_total_value,
            unpaid_customers_count=unpaid_customers_count,
            unpaid_total_value=unpaid_total_value,
            overdue_customers_count=overdue_customers_count,
            overdue_total_value=overdue_invoice_total_value,
            kol_breakdown=kol_breakdown,
            global_financials=CustomerReceivablesGlobalFinancials(
                branch_public_id=selected_branch.public_id if selected_branch else None,
                scope_label=scope_label,
                global_sak_receivables_balance=global_sak_receivables,
                global_sak_cash_bank_balance=global_sak_cash_bank,
                global_total_receivables=global_total_receivables,
                global_total_collected=global_total_collected,
                global_revenue_all_time=global_revenue_all_time,
                pos_unpaid_total=pos_unpaid_total.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP),
                customer_invoice_unpaid_total=customer_invoice_unpaid_total.quantize(
                    Decimal("0.01"), rounding=ROUND_HALF_UP
                ),
                recurring_unpaid_total=recurring_unpaid_total.quantize(
                    Decimal("0.01"), rounding=ROUND_HALF_UP
                ),
                walkin_unpaid_total=walkin_unpaid_total.quantize(
                    Decimal("0.01"), rounding=ROUND_HALF_UP
                ),
                walkin_unpaid_count=walkin_unpaid_count,
            ),
            available_branches=[
                ReceivableBranchOption(
                    public_id=b.public_id,
                    name=b.name,
                    is_main=bool(b.is_main),
                )
                for b in all_branches
            ],
        ),
        vendor_info=_build_vendor_info_for_customer_module(tenant, main_branch),
        signer_info=overview_signer,
        items=paged_rows,
        total=total_debtors,
        page=safe_page,
        page_size=page_size,
        total_pages=total_pages,
    )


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

    norm_cust_name = normalize_customer_name(customer.normalized_name or customer.name)
    norm_cust_phone = normalize_phone_digits(customer.whatsapp)

    pos_candidates = (
        db.execute(
            select(SalesTransaction)
            .options(selectinload(SalesTransaction.items))
            .where(
                SalesTransaction.tenant_id == tenant_id,
                or_(
                    SalesTransaction.customer_id == customer.id,
                    SalesTransaction.customer_id.is_(None),
                ),
            )
            .order_by(SalesTransaction.sale_date.desc(), SalesTransaction.id.desc())
        )
        .scalars()
        .all()
    )
    pos_rows: List[SalesTransaction] = []
    for cand in pos_candidates:
        if cand.customer_id == customer.id:
            pos_rows.append(cand)
        elif cand.customer_id is None:
            cand_digits = normalize_phone_digits(cand.customer_whatsapp)
            if norm_cust_phone and len(norm_cust_phone) >= 6 and cand_digits == norm_cust_phone:
                pos_rows.append(cand)
            elif (
                len(norm_cust_name) >= 2
                and norm_cust_name not in GENERIC_BUYER_NAMES
                and normalize_customer_name(cand.customer_name) == norm_cust_name
            ):
                pos_rows.append(cand)
        if len(pos_rows) >= 50:
            break

    cust_inv_rows = (
        db.execute(
            select(CustomerInvoice)
            .options(
                selectinload(CustomerInvoice.items),
                selectinload(CustomerInvoice.payments),
            )
            .where(
                CustomerInvoice.tenant_id == tenant_id,
                CustomerInvoice.customer_id == customer.id,
                CustomerInvoice.status != "cancelled",
            )
            .order_by(CustomerInvoice.invoice_date.desc(), CustomerInvoice.id.desc())
            .limit(50)
        )
        .scalars()
        .all()
    )

    op_income_rows: List[OperationalIncome] = []
    if len(norm_cust_name) >= 2 and norm_cust_name not in GENERIC_BUYER_NAMES:
        op_income_candidates = (
            db.execute(
                select(OperationalIncome)
                .where(
                    OperationalIncome.tenant_id == tenant_id,
                    OperationalIncome.category_account_code != "3101",
                    OperationalIncome.payer_name.is_not(None),
                    func.trim(OperationalIncome.payer_name) != "",
                )
                .order_by(OperationalIncome.income_date.desc(), OperationalIncome.id.desc())
                .limit(100)
            )
            .scalars()
            .all()
        )
        for inc_row in op_income_candidates:
            if normalize_customer_name(inc_row.payer_name) == norm_cust_name:
                op_income_rows.append(inc_row)
                if len(op_income_rows) >= 50:
                    break

    tenant = db.execute(select(Tenant).where(Tenant.public_id == tenant_id)).scalar_one_or_none()
    branch_map: Dict[str, Branch] = {
        b.public_id: b
        for b in db.execute(
            select(Branch).where(Branch.tenant_id == tenant_id)
        )
        .scalars()
        .all()
    }

    def _build_sale_vendor_info(branch_pub_id: str) -> Optional[CustomerPosVendorInfo]:
        if tenant is None:
            return None
        br = branch_map.get(branch_pub_id)
        v_name = (
            f"{tenant.name} — {br.name}"
            if br is not None and not br.is_main and br.name
            else tenant.name
        )
        v_addr = (
            (br.address.strip() if br and br.address and br.address.strip() else None)
            or (
                tenant.farm_address.strip()
                if tenant.farm_address and tenant.farm_address.strip()
                else None
            )
            or (tenant.address.strip() if tenant.address and tenant.address.strip() else None)
        )
        v_phone = (
            (
                tenant.store_whatsapp.strip()
                if tenant.store_whatsapp and tenant.store_whatsapp.strip()
                else None
            )
            or (br.phone.strip() if br and br.phone and br.phone.strip() else None)
            or (tenant.phone_wa.strip() if tenant.phone_wa and tenant.phone_wa.strip() else None)
        )
        return CustomerPosVendorInfo(
            name=v_name,
            address=v_addr,
            phone=v_phone,
            whatsapp=v_phone,
            logo_url=resolve_effective_logo_url(tenant, br),
        )

    credit_metrics = evaluate_customer_credit_status(db, tenant_id, customer.id)

    active_sched_count = sum(1 for s in schedules if s.is_active)
    unpaid_invs = [i for i in invoices if i.status == "unpaid"]
    unpaid_total = sum((i.grand_total for i in unpaid_invs), ZERO_MONEY).quantize(
        Decimal("0.01"), rounding=ROUND_HALF_UP
    )

    cust_resp = serialize_customer(
        customer,
        credit=credit_metrics,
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

    wib_today = datetime.now(timezone(timedelta(hours=7))).date()
    signer_ctx = load_tenant_signer_context(
        db,
        tenant_id,
        [int(s.created_by) for s in pos_rows if s.created_by is not None],
        tenant=tenant,
    )
    pos_items: List[CustomerPosSaleHistoryItem] = []
    for s in pos_rows:
        s_dt = ensure_utc(s.sale_date) or utcnow()
        ship_payer = getattr(s, "shipping_payer", "buyer") or "buyer"
        pack_payer = getattr(s, "packing_payer", "buyer") or "buyer"
        ship_cost = s.shipping_fee if ship_payer == "buyer" else ZERO_MONEY
        pack_cost = s.packing_fee if pack_payer == "buyer" else ZERO_MONEY
        item_details = [
            CustomerPosSaleItemDetail(
                id=it.id,
                item_name=it.item_name,
                qty=it.qty,
                unit="ekor" if it.source_mode == "catalog" else "pcs",
                unit_price=it.unit_price,
                subtotal=it.subtotal_price,
                subtotal_price=it.subtotal_price,
                attachment_url=it.attachment_url,
            )
            for it in s.items
        ]
        pos_items.append(
            CustomerPosSaleHistoryItem(
                public_id=s.public_id,
                invoice_number=s.invoice_number,
                invoice_no=s.invoice_number,
                sale_date=s_dt,
                transaction_date=s_dt,
                payment_method=s.payment_method,
                payment_status=s.payment_status,
                subtotal_amount=s.subtotal_sales,
                discount_amount=s.discount_amount,
                shipping_cost=ship_cost,
                packing_cost=pack_cost,
                shipping_payer=ship_payer,
                packing_payer=pack_payer,
                is_pkp_applied=s.is_pkp_applied,
                tax_percent=s.tax_percent,
                tax_amount=s.tax_amount,
                grand_total=s.grand_total,
                paid_amount=s.paid_amount,
                remaining_debt=s.remaining_debt,
                due_date=s.due_date,
                overdue_days=max((wib_today - s.due_date).days, 0)
                if (s.remaining_debt > ZERO_MONEY and s.due_date is not None)
                else 0,
                notes=s.notes,
                attachment_url=s.attachment_url,
                has_shipping=bool(getattr(s, "has_shipping", False)),
                shipping_provider=getattr(s, "shipping_provider", None),
                shipping_date=getattr(s, "shipping_date", None),
                estimated_arrival_date=getattr(s, "estimated_arrival_date", None),
                estimated_shipping_days=getattr(s, "estimated_shipping_days", None),
                shipping_recipient_name=getattr(s, "shipping_recipient_name", None),
                shipping_recipient_phone=getattr(s, "shipping_recipient_phone", None),
                shipping_address=getattr(s, "shipping_address", None),
                shipping_receipt_url=getattr(s, "shipping_receipt_url", None),
                items=item_details,
                vendor_info=_build_sale_vendor_info(s.branch_id),
                signer_info=SignerInfoResponse(
                    **resolve_signer_from_loaded(
                        tenant_id=tenant_id,
                        tenant=signer_ctx["tenant"],
                        owner_user=signer_ctx["owner"],
                        staff_user=(
                            signer_ctx["users"].get(int(s.created_by))
                            if s.created_by is not None
                            else None
                        ),
                    )
                ),
            )
        )
    unpaid_pos_items = [it for it in pos_items if it.remaining_debt > ZERO_MONEY]

    cust_invoice_items: List[CustomerInvoiceHistoryItem] = []
    unpaid_cinv_count = 0
    unpaid_cinv_total = ZERO_MONEY
    for cinv in cust_inv_rows:
        if cinv.status != "paid" and cinv.remaining_amount > ZERO_MONEY:
            unpaid_cinv_count += 1
            unpaid_cinv_total += Decimal(str(cinv.remaining_amount or 0)).quantize(
                Decimal("0.01"), rounding=ROUND_HALF_UP
            )
        cust_invoice_items.append(
            CustomerInvoiceHistoryItem(
                public_id=cinv.public_id,
                invoice_no=cinv.invoice_no,
                invoice_date=cinv.invoice_date,
                due_date=cinv.due_date,
                billing_mode=cinv.billing_mode,
                status=cinv.status,
                total_amount=cinv.total_amount,
                paid_amount=cinv.paid_amount,
                remaining_amount=cinv.remaining_amount,
                overpaid_amount=cinv.overpaid_amount,
                last_payment_method=cinv.last_payment_method,
                notes=cinv.notes,
                items_summary=[
                    f"{it.item_name} ({it.qty:g} {it.unit})" for it in cinv.items[:6]
                ],
                payments=[
                    CustomerInvoicePaymentBrief(
                        public_id=pm.public_id,
                        paid_at=(
                            ensure_utc(pm.created_at)
                            or datetime.combine(
                                pm.payment_date, datetime.min.time(), tzinfo=timezone.utc
                            )
                        ),
                        amount=pm.amount_received,
                        payment_method=pm.payment_method,
                        payment_method_label=pm.payment_method_label,
                        notes=pm.notes,
                        attachment_url=pm.attachment_url,
                    )
                    for pm in cinv.payments
                ],
            )
        )
    unpaid_cinv_total = unpaid_cinv_total.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)

    op_income_items: List[CustomerOperationalIncomeItem] = []
    op_income_total = ZERO_MONEY
    for inc in op_income_rows:
        amt_q = Decimal(str(inc.amount or 0)).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
        op_income_total += amt_q
        acc_inc = coa_map.get(inc.category_account_code)
        op_income_items.append(
            CustomerOperationalIncomeItem(
                public_id=inc.public_id,
                income_date=inc.income_date,
                category_account_code=inc.category_account_code,
                category_name=acc_inc.name if acc_inc else None,
                title=inc.title,
                amount=amt_q,
                payment_method=inc.payment_method,
                notes=inc.notes,
                attachment_url=inc.attachment_url,
            )
        )
    op_income_total = op_income_total.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)

    return CustomerDetailResponse(
        customer=cust_resp,
        summary=CustomerSummaryStats(
            total_pos_spent=credit_metrics.total_spent,
            total_pos_paid=credit_metrics.total_paid,
            total_pos_debt=credit_metrics.total_debt,
            unpaid_orders_count=credit_metrics.unpaid_orders_count,
            nearest_due_date=credit_metrics.nearest_due_date,
            max_overdue_days=credit_metrics.max_overdue_days,
            days_until_due=credit_metrics.days_until_due,
            credit_status=credit_metrics.credit_status,
            credit_badge=credit_metrics.credit_badge,
            credit_label=credit_metrics.credit_label,
            credit_level=credit_metrics.credit_level,  # type: ignore[arg-type]
            pos_transaction_count=credit_metrics.total_orders,
            active_recurring_count=active_sched_count,
            unpaid_recurring_count=len(unpaid_invs),
            unpaid_recurring_total=unpaid_total,
            customer_invoice_count=len(cust_invoice_items),
            unpaid_customer_invoice_count=unpaid_cinv_count,
            unpaid_customer_invoice_total=unpaid_cinv_total,
            operational_income_count=len(op_income_items),
            operational_income_total=op_income_total,
        ),
        recurring_schedules=schedule_items,
        recurring_invoices=invoice_items,
        pos_sales=pos_items,
        unpaid_pos_sales=unpaid_pos_items,
        customer_invoices=cust_invoice_items,
        operational_incomes=op_income_items,
    )
