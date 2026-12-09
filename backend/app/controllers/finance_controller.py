import uuid
from datetime import date
from decimal import Decimal, ROUND_HALF_UP
from typing import Dict, List, Optional

from fastapi import APIRouter, Depends, HTTPException, Query, Request, Response, status
from sqlalchemy import or_, select
from sqlalchemy.orm import Session, selectinload

from app.core.database import get_db
from app.middlewares.auth_guard import require_permission
from app.models.branch import Branch
from app.models.core_operations import (
    InventoryMovement,
    OperationalExpense,
    OperationalIncome,
    ReceivablePayment,
    SalesItem,
    SalesTransaction,
)
from app.models.tenant import Tenant
from app.models.user import User
from app.schemas.finance_schema import (
    FinanceCategoryItem,
    FinanceCategoryListResponse,
    OperationalExpenseCreate,
    OperationalExpenseListResponse,
    OperationalExpenseResponse,
    OperationalIncomeCreate,
    OperationalIncomeDeleteResponse,
    OperationalIncomeListResponse,
    OperationalIncomeResponse,
    OperationalIncomeUpdate,
    ReceivableItemResponse,
    ReceivableListResponse,
    ReceivablePaymentCreate,
    ReceivablePaymentHistoryResponse,
    TaxPaymentConfirmPayload,
    TaxRecordItemResponse,
    TaxRecordListResponse,
)
from app.services.accounting_service import (
    ALLOWED_EXPENSE_CATEGORY_CODES,
    ALLOWED_INCOME_CATEGORY_CODES,
    FINANCE_CATEGORY_CATALOG,
    ZERO_MONEY,
    ensure_tenant_coa,
    format_compact_items_summary,
    post_operational_expense_journal,
    post_operational_income_journal,
    post_receivable_payment_journal,
    reverse_entries_by_reference,
    to_decimal,
)
from app.schemas.analytics_schema import FinanceAnalyticsReportResponse
from app.services.audit_service import log_audit
from app.services.cashflow_pdf_service import (
    compute_sak_cash_flow,
    generate_cashflow_sak_a4_pdf,
)
from app.services.entitlement_service import get_effective_permissions
from app.services.finance_analytics_service import (
    MAX_ANALYTICS_PAGE_SIZE,
    build_finance_analytics_report,
)
from app.services.inventory_service import (
    deduct_existing_stock_for_finance,
    restore_and_clear_movements_by_reference,
)
from app.services.tax_record_service import (
    confirm_tax_payment,
    list_tenant_tax_records,
    serialize_tax_record,
)
from app.services.pos_finance_helpers import (
    client_ip,
    require_user_tenant_id,
    resolve_payment_account,
    resolve_tenant_branch,
    resolve_tenant_branch_optional,
    resolve_tenant_signer,
)
from app.services.security_utils import ensure_utc, utcnow

router = APIRouter(prefix="/api/v1/finance", tags=["FinanceOperations"])


def _build_receivable_item(
    sale: SalesTransaction,
    payments: List[ReceivablePayment],
    today_date: date,
) -> ReceivableItemResponse:
    is_overdue = bool(
        sale.remaining_debt > ZERO_MONEY and sale.due_date is not None and sale.due_date < today_date
    )
    items_summary = format_compact_items_summary(
        [it.item_name for it in (getattr(sale, "items", None) or [])], max_len=56
    )
    return ReceivableItemResponse(
        sale_public_id=sale.public_id,
        invoice_number=sale.invoice_number,
        sale_date=ensure_utc(sale.sale_date) or utcnow(),
        customer_name=sale.customer_name,
        customer_whatsapp=sale.customer_whatsapp,
        items_summary=items_summary,
        grand_total=sale.grand_total,
        paid_amount=sale.paid_amount,
        remaining_debt=sale.remaining_debt,
        due_date=sale.due_date,
        payment_status=sale.payment_status,  # type: ignore[arg-type]
        is_overdue=is_overdue,
        payments=[
            ReceivablePaymentHistoryResponse(
                public_id=p.public_id,
                payment_date=ensure_utc(p.payment_date) or utcnow(),
                amount=p.amount,
                payment_method=p.payment_method,  # type: ignore[arg-type]
                payment_account_id=p.payment_account_id,
                notes=p.notes,
                attachment_url=p.attachment_url,
                created_at=ensure_utc(p.created_at) or utcnow(),
            )
            for p in payments
        ],
    )


@router.get("/receivables", response_model=ReceivableListResponse)
def list_receivables(
    include_paid: bool = Query(default=False),
    overdue_only: bool = Query(default=False),
    search: Optional[str] = Query(default=None, max_length=100),
    current_user: User = Depends(require_permission("finance_sak", "view")),
    db: Session = Depends(get_db),
) -> ReceivableListResponse:
    """Daftar piutang/kasbon pelanggan beserta status jatuh tempo dan riwayat cicilan."""
    tenant_id = require_user_tenant_id(current_user)
    today_date = utcnow().date()

    stmt = (
        select(SalesTransaction)
        .options(selectinload(SalesTransaction.items))
        .where(SalesTransaction.tenant_id == tenant_id)
    )
    if include_paid:
        stmt = stmt.where(
            or_(
                SalesTransaction.payment_method == "tempo",
                SalesTransaction.payment_status.in_(("unpaid", "partial")),
            )
        )
    else:
        stmt = stmt.where(SalesTransaction.payment_status.in_(("unpaid", "partial")))

    if overdue_only:
        stmt = stmt.where(
            SalesTransaction.remaining_debt > ZERO_MONEY,
            SalesTransaction.due_date.is_not(None),
            SalesTransaction.due_date < today_date,
        )
    if search and search.strip():
        kw = f"%{search.strip()}%"
        item_match_ids = select(SalesItem.sale_id).where(
            SalesItem.tenant_id == tenant_id,
            SalesItem.item_name.ilike(kw),
        )
        stmt = stmt.where(
            or_(
                SalesTransaction.invoice_number.ilike(kw),
                SalesTransaction.customer_name.ilike(kw),
                SalesTransaction.id.in_(item_match_ids),
            )
        )

    sales = (
        db.execute(
            stmt.order_by(
                SalesTransaction.due_date.is_(None).asc(),
                SalesTransaction.due_date.asc(),
                SalesTransaction.sale_date.desc(),
            )
        )
        .scalars()
        .all()
    )

    sale_ids = [s.id for s in sales]
    payments_by_sale: Dict[int, List[ReceivablePayment]] = {}
    if sale_ids:
        pay_rows = (
            db.execute(
                select(ReceivablePayment)
                .where(
                    ReceivablePayment.tenant_id == tenant_id,
                    ReceivablePayment.sale_id.in_(sale_ids),
                )
                .order_by(ReceivablePayment.payment_date.desc(), ReceivablePayment.id.desc())
            )
            .scalars()
            .all()
        )
        for pay in pay_rows:
            payments_by_sale.setdefault(pay.sale_id, []).append(pay)

    items: List[ReceivableItemResponse] = []
    total_outstanding = ZERO_MONEY
    overdue_count = 0

    for sale in sales:
        item = _build_receivable_item(sale, payments_by_sale.get(sale.id, []), today_date)
        items.append(item)
        total_outstanding += sale.remaining_debt
        if item.is_overdue:
            overdue_count += 1

    return ReceivableListResponse(
        items=items,
        total_outstanding_debt=total_outstanding.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP),
        overdue_count=overdue_count,
        total_count=len(items),
    )


@router.post(
    "/receivables/{sale_public_id}/pay",
    response_model=ReceivableItemResponse,
    status_code=status.HTTP_201_CREATED,
)
def pay_receivable(
    sale_public_id: str,
    payload: ReceivablePaymentCreate,
    request: Request,
    response: Response,
    current_user: User = Depends(require_permission("finance_sak", "create_edit")),
    db: Session = Depends(get_db),
) -> ReceivableItemResponse:
    """Catat pelunasan cicilan/kasbon piutang & buat Jurnal SAK otomatis."""
    tenant_id = require_user_tenant_id(current_user)
    today_date = utcnow().date()

    sale = db.execute(
        select(SalesTransaction)
        .options(selectinload(SalesTransaction.items))
        .where(
            SalesTransaction.tenant_id == tenant_id,
            SalesTransaction.public_id == sale_public_id,
        )
    ).scalar_one_or_none()
    if sale is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Transaksi piutang tidak ditemukan.",
        )

    # Idempotensi offline Android
    if payload.client_request_id:
        existing_pay = db.execute(
            select(ReceivablePayment).where(
                ReceivablePayment.tenant_id == tenant_id,
                ReceivablePayment.client_request_id == payload.client_request_id.strip(),
            )
        ).scalar_one_or_none()
        if existing_pay is not None:
            all_payments = (
                db.execute(
                    select(ReceivablePayment)
                    .where(
                        ReceivablePayment.tenant_id == tenant_id,
                        ReceivablePayment.sale_id == sale.id,
                    )
                    .order_by(ReceivablePayment.payment_date.desc(), ReceivablePayment.id.desc())
                )
                .scalars()
                .all()
            )
            response.status_code = status.HTTP_200_OK
            return _build_receivable_item(sale, list(all_payments), today_date)

    amount = to_decimal(payload.amount)
    if sale.remaining_debt <= ZERO_MONEY:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Piutang untuk transaksi ini sudah lunas.",
        )
    if amount <= ZERO_MONEY or amount > sale.remaining_debt:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Nominal pelunasan harus antara Rp 1 dan sisa tagihan (Rp {sale.remaining_debt}).",
        )

    pay_account = resolve_payment_account(
        db,
        tenant_id,
        payment_account_public_id=payload.payment_account_public_id,
        payment_account_id=payload.payment_account_id,
    )
    pay_dt = ensure_utc(payload.payment_date) or utcnow()
    client_req_id = payload.client_request_id.strip() if payload.client_request_id else str(uuid.uuid4())

    payment = ReceivablePayment(
        tenant_id=tenant_id,
        branch_id=sale.branch_id,
        sale_id=sale.id,
        client_request_id=client_req_id,
        payment_date=pay_dt,
        amount=amount,
        payment_method=payload.payment_method,
        payment_account_id=pay_account.id if pay_account is not None else None,
        notes=payload.notes.strip() if payload.notes else None,
        attachment_url=payload.attachment_url,
        created_by=current_user.id,
    )
    db.add(payment)

    before_remaining = sale.remaining_debt
    sale.paid_amount = (sale.paid_amount + amount).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
    sale.remaining_debt = (sale.remaining_debt - amount).quantize(
        Decimal("0.01"), rounding=ROUND_HALF_UP
    )
    sale.payment_status = "paid" if sale.remaining_debt == ZERO_MONEY else "partial"
    db.flush()

    sale_items_summary = format_compact_items_summary(
        [it.item_name for it in (getattr(sale, "items", None) or [])], max_len=56
    )
    try:
        post_receivable_payment_journal(
            db,
            payment=payment,
            invoice_number=sale.invoice_number,
            items_summary=sale_items_summary,
            created_by=current_user.id,
        )
    except (ValueError, TypeError) as exc:
        db.rollback()
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc

    log_audit(
        db,
        user_id=current_user.id,
        tenant_id=tenant_id,
        action="RECEIVABLE_PAYMENT_CREATE",
        entity_type="receivable_payment",
        entity_public_id=payment.public_id,
        before_data={"invoice_number": sale.invoice_number, "remaining_debt": before_remaining},
        after_data={
            "amount": amount,
            "remaining_debt": sale.remaining_debt,
            "payment_status": sale.payment_status,
            "payment_method": payload.payment_method,
            "attachment_url": payment.attachment_url,
        },
        ip_address=client_ip(request),
    )
    db.commit()

    all_payments = (
        db.execute(
            select(ReceivablePayment)
            .where(
                ReceivablePayment.tenant_id == tenant_id,
                ReceivablePayment.sale_id == sale.id,
            )
            .order_by(ReceivablePayment.payment_date.desc(), ReceivablePayment.id.desc())
        )
        .scalars()
        .all()
    )
    response.status_code = status.HTTP_201_CREATED
    return _build_receivable_item(sale, list(all_payments), today_date)


@router.get("/categories", response_model=FinanceCategoryListResponse)
def list_finance_categories(
    current_user: User = Depends(require_permission("finance_sak", "view")),
    db: Session = Depends(get_db),
) -> FinanceCategoryListResponse:
    """Daftar kategori Pengeluaran & Pemasukan aktif milik tenant berbasis COA SAK."""
    tenant_id = require_user_tenant_id(current_user)
    coa_map = ensure_tenant_coa(db, tenant_id)
    db.commit()

    def _build_items(codes: tuple) -> List[FinanceCategoryItem]:
        result: List[FinanceCategoryItem] = []
        for code in codes:
            acc = coa_map.get(code)
            if acc is None or not acc.is_active:
                continue
            meta = FINANCE_CATEGORY_CATALOG.get(code, {})
            friendly = meta.get("friendly_name") or acc.name
            sak_note = meta.get("sak_note") or acc.name
            result.append(
                FinanceCategoryItem(
                    code=acc.code,
                    name=friendly,
                    account_name=acc.name,
                    account_type=acc.account_type,
                    group=acc.account_type,  # type: ignore[arg-type]
                    sak_note=sak_note,
                )
            )
        return result

    return FinanceCategoryListResponse(
        expenses=_build_items(ALLOWED_EXPENSE_CATEGORY_CODES),
        incomes=_build_items(ALLOWED_INCOME_CATEGORY_CODES),
    )


def _serialize_expense(
    row: OperationalExpense, category_name: Optional[str]
) -> OperationalExpenseResponse:
    return OperationalExpenseResponse(
        public_id=row.public_id,
        branch_id=row.branch_id,
        client_request_id=row.client_request_id,
        expense_date=row.expense_date,
        category_account_code=row.category_account_code,
        category_account_name=category_name,
        category_name=category_name,
        title=row.title,
        amount=row.amount,
        payment_method=row.payment_method,  # type: ignore[arg-type]
        payment_account_id=row.payment_account_id,
        notes=row.notes,
        attachment_url=row.attachment_url,
        source_module=getattr(row, "source_module", None),
        source_ref_id=getattr(row, "source_ref_id", None),
        created_at=ensure_utc(row.created_at) or utcnow(),
    )


def _serialize_income(
    row: OperationalIncome, category_name: Optional[str]
) -> OperationalIncomeResponse:
    return OperationalIncomeResponse(
        public_id=row.public_id,
        branch_id=row.branch_id,
        client_request_id=row.client_request_id,
        income_date=row.income_date,
        category_account_code=row.category_account_code,
        category_account_name=category_name,
        category_name=category_name,
        title=row.title,
        payer_name=row.payer_name,
        amount=row.amount,
        payment_method=row.payment_method,  # type: ignore[arg-type]
        payment_account_id=row.payment_account_id,
        notes=row.notes,
        attachment_url=row.attachment_url,
        source_module=getattr(row, "source_module", None),
        source_ref_id=getattr(row, "source_ref_id", None),
        created_at=ensure_utc(row.created_at) or utcnow(),
    )


@router.get("/expenses", response_model=OperationalExpenseListResponse)
def list_operational_expenses(
    start_date: Optional[date] = Query(default=None),
    end_date: Optional[date] = Query(default=None),
    category_account_code: Optional[str] = Query(default=None, max_length=20),
    search: Optional[str] = Query(default=None, max_length=100),
    current_user: User = Depends(require_permission("finance_sak", "view")),
    db: Session = Depends(get_db),
) -> OperationalExpenseListResponse:
    """Daftar pengeluaran operasional harian & penyetoran Titipan Ongkir ke ekspedisi."""
    tenant_id = require_user_tenant_id(current_user)
    coa_map = ensure_tenant_coa(db, tenant_id)
    db.flush()

    stmt = select(OperationalExpense).where(OperationalExpense.tenant_id == tenant_id)
    if start_date is not None:
        stmt = stmt.where(OperationalExpense.expense_date >= start_date)
    if end_date is not None:
        stmt = stmt.where(OperationalExpense.expense_date <= end_date)
    if category_account_code and category_account_code.strip():
        stmt = stmt.where(
            OperationalExpense.category_account_code == category_account_code.strip()
        )
    if search and search.strip():
        kw = f"%{search.strip()}%"
        stmt = stmt.where(
            or_(
                OperationalExpense.title.ilike(kw),
                OperationalExpense.notes.ilike(kw),
            )
        )

    rows = (
        db.execute(
            stmt.order_by(OperationalExpense.expense_date.desc(), OperationalExpense.id.desc())
        )
        .scalars()
        .all()
    )

    items: List[OperationalExpenseResponse] = []
    total_amount = ZERO_MONEY
    total_shipping_settlement = ZERO_MONEY

    for row in rows:
        acc = coa_map.get(row.category_account_code)
        cat_name = acc.name if acc else None
        items.append(_serialize_expense(row, cat_name))
        total_amount += row.amount
        if row.category_account_code == "2103":
            total_shipping_settlement += row.amount

    return OperationalExpenseListResponse(
        items=items,
        total_amount=total_amount.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP),
        total_shipping_settlement=total_shipping_settlement.quantize(
            Decimal("0.01"), rounding=ROUND_HALF_UP
        ),
        total_count=len(items),
    )


@router.post(
    "/expenses",
    response_model=OperationalExpenseResponse,
    status_code=status.HTTP_201_CREATED,
)
def create_operational_expense(
    payload: OperationalExpenseCreate,
    request: Request,
    response: Response,
    current_user: User = Depends(require_permission("finance_sak", "create_edit")),
    db: Session = Depends(get_db),
) -> OperationalExpenseResponse:
    """Catat pengeluaran harian (6101..6108) atau setor titipan ongkir (2103) + Jurnal SAK."""
    tenant_id = require_user_tenant_id(current_user)
    coa_map = ensure_tenant_coa(db, tenant_id)
    target_code = payload.category_account_code.strip()
    if target_code not in ALLOWED_EXPENSE_CATEGORY_CODES:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=(
                f"Kode kategori pengeluaran '{target_code}' tidak valid. "
                f"Pilih salah satu: {', '.join(ALLOWED_EXPENSE_CATEGORY_CODES)}."
            ),
        )

    if payload.client_request_id:
        existing = db.execute(
            select(OperationalExpense).where(
                OperationalExpense.tenant_id == tenant_id,
                OperationalExpense.client_request_id == payload.client_request_id.strip(),
            )
        ).scalar_one_or_none()
        if existing is not None:
            acc = coa_map.get(existing.category_account_code)
            response.status_code = status.HTTP_200_OK
            return _serialize_expense(existing, acc.name if acc else None)

    branch = resolve_tenant_branch(db, tenant_id, current_user, payload.branch_public_id)
    pay_account = resolve_payment_account(
        db,
        tenant_id,
        payment_account_public_id=payload.payment_account_public_id,
        payment_account_id=payload.payment_account_id,
    )
    amount = to_decimal(payload.amount)
    exp_date = payload.expense_date or utcnow().date()
    client_req_id = payload.client_request_id.strip() if payload.client_request_id else str(uuid.uuid4())

    expense = OperationalExpense(
        tenant_id=tenant_id,
        branch_id=branch.public_id,
        client_request_id=client_req_id,
        expense_date=exp_date,
        category_account_code=target_code,
        title=payload.title.strip(),
        amount=amount,
        payment_method=payload.payment_method,
        payment_account_id=pay_account.id if pay_account is not None else None,
        notes=payload.notes.strip() if payload.notes else None,
        attachment_url=payload.attachment_url,
        source_module=payload.source_module,
        source_ref_id=payload.source_ref_id,
        created_by=current_user.id,
    )
    db.add(expense)
    db.flush()

    use_stock = bool(payload.use_existing_stock and target_code != "2103")
    if use_stock:
        try:
            _cost_used, _koi_id, _wh_id, res_mod, res_ref, _item_name = (
                deduct_existing_stock_for_finance(
                    db,
                    tenant_id=tenant_id,
                    branch_id=branch.public_id,
                    item_name=(payload.stock_item_name or payload.title).strip(),
                    qty=payload.stock_qty,
                    koi_item_public_id=payload.koi_item_public_id,
                    warehouse_public_id=payload.warehouse_public_id,
                    reference_type="operational_expense",
                    reference_id=expense.public_id,
                    source_module=payload.source_module,
                    source_ref_id=payload.source_ref_id,
                    notes=f"Ambil stok gudang/panen untuk pengeluaran: {expense.title}",
                )
            )
            if not expense.source_module:
                expense.source_module = res_mod
            if not expense.source_ref_id and res_ref:
                expense.source_ref_id = res_ref
            db.flush()
        except HTTPException:
            db.rollback()
            raise

    try:
        post_operational_expense_journal(
            db,
            expense=expense,
            created_by=current_user.id,
            use_existing_stock=use_stock,
        )
    except (ValueError, TypeError) as exc:
        db.rollback()
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc

    log_audit(
        db,
        user_id=current_user.id,
        tenant_id=tenant_id,
        action="OPERATIONAL_EXPENSE_CREATE",
        entity_type="operational_expense",
        entity_public_id=expense.public_id,
        after_data={
            "expense_date": expense.expense_date,
            "category_account_code": expense.category_account_code,
            "title": expense.title,
            "amount": expense.amount,
            "payment_method": expense.payment_method,
            "attachment_url": expense.attachment_url,
            "source_module": expense.source_module,
            "source_ref_id": expense.source_ref_id,
            "use_existing_stock": use_stock,
        },
        ip_address=client_ip(request),
    )
    db.commit()
    db.refresh(expense)

    acc = coa_map.get(expense.category_account_code)
    response.status_code = status.HTTP_201_CREATED
    return _serialize_expense(expense, acc.name if acc else None)


@router.get("/incomes", response_model=OperationalIncomeListResponse)
def list_operational_incomes(
    start_date: Optional[date] = Query(default=None),
    end_date: Optional[date] = Query(default=None),
    category_account_code: Optional[str] = Query(default=None, max_length=20),
    search: Optional[str] = Query(default=None, max_length=100),
    current_user: User = Depends(require_permission("finance_sak", "view")),
    db: Session = Depends(get_db),
) -> OperationalIncomeListResponse:
    """Daftar pemasukan non-POS (jasa, komisi, penjualan non-kasir) & tambahan modal pemilik."""
    tenant_id = require_user_tenant_id(current_user)
    coa_map = ensure_tenant_coa(db, tenant_id)
    db.flush()

    stmt = select(OperationalIncome).where(OperationalIncome.tenant_id == tenant_id)
    if start_date is not None:
        stmt = stmt.where(OperationalIncome.income_date >= start_date)
    if end_date is not None:
        stmt = stmt.where(OperationalIncome.income_date <= end_date)
    if category_account_code and category_account_code.strip():
        stmt = stmt.where(
            OperationalIncome.category_account_code == category_account_code.strip()
        )
    if search and search.strip():
        kw = f"%{search.strip()}%"
        stmt = stmt.where(
            or_(
                OperationalIncome.title.ilike(kw),
                OperationalIncome.payer_name.ilike(kw),
                OperationalIncome.notes.ilike(kw),
            )
        )

    rows = (
        db.execute(
            stmt.order_by(OperationalIncome.income_date.desc(), OperationalIncome.id.desc())
        )
        .scalars()
        .all()
    )

    items: List[OperationalIncomeResponse] = []
    total_amount = ZERO_MONEY
    total_revenue_amount = ZERO_MONEY
    total_capital_amount = ZERO_MONEY

    for row in rows:
        acc = coa_map.get(row.category_account_code)
        cat_name = acc.name if acc else None
        items.append(_serialize_income(row, cat_name))
        total_amount += row.amount
        if row.category_account_code == "3101":
            total_capital_amount += row.amount
        else:
            total_revenue_amount += row.amount

    return OperationalIncomeListResponse(
        items=items,
        total_amount=total_amount.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP),
        total_revenue_amount=total_revenue_amount.quantize(
            Decimal("0.01"), rounding=ROUND_HALF_UP
        ),
        total_capital_amount=total_capital_amount.quantize(
            Decimal("0.01"), rounding=ROUND_HALF_UP
        ),
        total_count=len(items),
    )


@router.post(
    "/incomes",
    response_model=OperationalIncomeResponse,
    status_code=status.HTTP_201_CREATED,
)
def create_operational_income(
    payload: OperationalIncomeCreate,
    request: Request,
    response: Response,
    current_user: User = Depends(require_permission("finance_sak", "create_edit")),
    db: Session = Depends(get_db),
) -> OperationalIncomeResponse:
    """Catat pemasukan non-POS (4103..4109) atau tambahan modal (3101) + Jurnal SAK."""
    tenant_id = require_user_tenant_id(current_user)
    coa_map = ensure_tenant_coa(db, tenant_id)
    target_code = payload.category_account_code.strip()
    if target_code not in ALLOWED_INCOME_CATEGORY_CODES:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=(
                f"Kode kategori pemasukan '{target_code}' tidak valid. "
                f"Pilih salah satu: {', '.join(ALLOWED_INCOME_CATEGORY_CODES)}."
            ),
        )

    if payload.client_request_id:
        existing = db.execute(
            select(OperationalIncome).where(
                OperationalIncome.tenant_id == tenant_id,
                OperationalIncome.client_request_id == payload.client_request_id.strip(),
            )
        ).scalar_one_or_none()
        if existing is not None:
            acc = coa_map.get(existing.category_account_code)
            response.status_code = status.HTTP_200_OK
            return _serialize_income(existing, acc.name if acc else None)

    branch = resolve_tenant_branch(db, tenant_id, current_user, payload.branch_public_id)
    pay_account = resolve_payment_account(
        db,
        tenant_id,
        payment_account_public_id=payload.payment_account_public_id,
        payment_account_id=payload.payment_account_id,
    )
    amount = to_decimal(payload.amount)
    if amount <= ZERO_MONEY:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Nominal pemasukan harus lebih besar dari 0.",
        )

    inc_date = payload.income_date or utcnow().date()
    client_req_id = payload.client_request_id.strip() if payload.client_request_id else str(uuid.uuid4())

    if payload.use_existing_stock and target_code == "3101":
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Tambahan modal pemilik (3101) tidak dapat mengambil pengurangan stok gudang.",
        )

    income = OperationalIncome(
        tenant_id=tenant_id,
        branch_id=branch.public_id,
        client_request_id=client_req_id,
        income_date=inc_date,
        category_account_code=target_code,
        title=payload.title.strip(),
        payer_name=payload.payer_name.strip() if payload.payer_name else None,
        amount=amount,
        payment_method=payload.payment_method,
        payment_account_id=pay_account.id if pay_account is not None else None,
        notes=payload.notes.strip() if payload.notes else None,
        attachment_url=payload.attachment_url,
        source_module=payload.source_module,
        source_ref_id=payload.source_ref_id,
        created_by=current_user.id,
    )
    db.add(income)
    db.flush()

    cogs_amount = ZERO_MONEY
    if payload.use_existing_stock:
        try:
            cogs_amount, _koi_id, _wh_id, res_mod, res_ref, _item_name = (
                deduct_existing_stock_for_finance(
                    db,
                    tenant_id=tenant_id,
                    branch_id=branch.public_id,
                    item_name=(payload.stock_item_name or payload.title).strip(),
                    qty=payload.stock_qty,
                    koi_item_public_id=payload.koi_item_public_id,
                    warehouse_public_id=payload.warehouse_public_id,
                    reference_type="operational_income",
                    reference_id=income.public_id,
                    source_module=payload.source_module,
                    source_ref_id=payload.source_ref_id,
                    notes=f"Ambil stok gudang/panen untuk pemasukan: {income.title}",
                )
            )
            if not income.source_module:
                income.source_module = res_mod
            if not income.source_ref_id and res_ref:
                income.source_ref_id = res_ref
            db.flush()
        except HTTPException:
            db.rollback()
            raise

    try:
        post_operational_income_journal(
            db,
            income=income,
            created_by=current_user.id,
            cogs_amount=cogs_amount,
        )
    except (ValueError, TypeError) as exc:
        db.rollback()
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc

    log_audit(
        db,
        user_id=current_user.id,
        tenant_id=tenant_id,
        action="OPERATIONAL_INCOME_CREATE",
        entity_type="operational_income",
        entity_public_id=income.public_id,
        after_data={
            "income_date": income.income_date,
            "category_account_code": income.category_account_code,
            "title": income.title,
            "payer_name": income.payer_name,
            "amount": income.amount,
            "payment_method": income.payment_method,
            "attachment_url": income.attachment_url,
            "source_module": income.source_module,
            "source_ref_id": income.source_ref_id,
            "use_existing_stock": payload.use_existing_stock,
        },
        ip_address=client_ip(request),
    )
    db.commit()
    db.refresh(income)

    acc = coa_map.get(income.category_account_code)
    response.status_code = status.HTTP_201_CREATED
    return _serialize_income(income, acc.name if acc else None)


@router.put("/incomes/{public_id}", response_model=OperationalIncomeResponse)
def update_operational_income(
    public_id: str,
    payload: OperationalIncomeUpdate,
    request: Request,
    current_user: User = Depends(require_permission("finance_sak", "create_edit")),
    db: Session = Depends(get_db),
) -> OperationalIncomeResponse:
    """Ubah catatan pemasukan non-POS milik tenant aktif dan sinkronkan Jurnal SAK secara seimbang."""
    tenant_id = require_user_tenant_id(current_user)
    coa_map = ensure_tenant_coa(db, tenant_id)
    income = db.execute(
        select(OperationalIncome).where(
            OperationalIncome.tenant_id == tenant_id,
            OperationalIncome.public_id == public_id,
        )
    ).scalar_one_or_none()
    if income is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Catatan pemasukan tidak ditemukan.",
        )

    target_code = payload.category_account_code.strip()
    if target_code not in ALLOWED_INCOME_CATEGORY_CODES:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=(
                f"Kode kategori pemasukan '{target_code}' tidak valid. "
                f"Pilih salah satu: {', '.join(ALLOWED_INCOME_CATEGORY_CODES)}."
            ),
        )

    existing_movs = (
        db.execute(
            select(InventoryMovement).where(
                InventoryMovement.tenant_id == tenant_id,
                InventoryMovement.reference_type == "operational_income",
                InventoryMovement.reference_id == income.public_id,
                InventoryMovement.movement_type == "sale_out",
            )
        )
        .scalars()
        .all()
    )
    existing_cogs = sum((to_decimal(m.total_cost) for m in existing_movs), ZERO_MONEY).quantize(
        Decimal("0.01"), rounding=ROUND_HALF_UP
    )
    if target_code == "3101" and existing_movs:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Catatan pemasukan dari stok gudang tidak bisa diubah ke Tambahan Modal (3101).",
        )

    new_amount = to_decimal(payload.amount)
    if new_amount <= ZERO_MONEY:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Nominal pemasukan harus lebih besar dari 0.",
        )

    pay_account = resolve_payment_account(
        db,
        tenant_id,
        payment_account_public_id=payload.payment_account_public_id,
        payment_account_id=payload.payment_account_id,
    )

    before_data = {
        "income_date": income.income_date,
        "category_account_code": income.category_account_code,
        "title": income.title,
        "payer_name": income.payer_name,
        "amount": income.amount,
        "payment_method": income.payment_method,
        "notes": income.notes,
        "attachment_url": income.attachment_url,
    }

    try:
        reversal_numbers = reverse_entries_by_reference(
            db,
            tenant_id=tenant_id,
            reference_type="operational_income",
            reference_id=income.public_id,
            superseded_reference_type="operational_income_revised",
            reversal_reference_type="operational_income_reversal",
            memo_label=f"Jurnal balik ubah pemasukan: {income.title}",
            description_tag="Diubah",
            actor_user_id=current_user.id,
        )

        income.income_date = payload.income_date or income.income_date
        income.category_account_code = target_code
        income.title = payload.title.strip()
        income.payer_name = payload.payer_name.strip() if payload.payer_name and payload.payer_name.strip() else None
        income.amount = new_amount
        income.payment_method = payload.payment_method
        income.payment_account_id = pay_account.id if pay_account is not None else None
        income.notes = payload.notes.strip() if payload.notes and payload.notes.strip() else None
        if payload.attachment_url is not None:
            income.attachment_url = payload.attachment_url
        db.flush()

        post_operational_income_journal(
            db,
            income=income,
            created_by=current_user.id,
            cogs_amount=existing_cogs,
        )
    except (ValueError, TypeError) as exc:
        db.rollback()
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc

    log_audit(
        db,
        user_id=current_user.id,
        tenant_id=tenant_id,
        action="OPERATIONAL_INCOME_UPDATE",
        entity_type="operational_income",
        entity_public_id=income.public_id,
        before_data=before_data,
        after_data={
            "income_date": income.income_date,
            "category_account_code": income.category_account_code,
            "title": income.title,
            "payer_name": income.payer_name,
            "amount": income.amount,
            "payment_method": income.payment_method,
            "notes": income.notes,
            "reversal_journal_numbers": reversal_numbers,
        },
        ip_address=client_ip(request),
    )
    db.commit()
    db.refresh(income)

    acc = coa_map.get(income.category_account_code)
    return _serialize_income(income, acc.name if acc else None)


@router.delete("/incomes/{public_id}", response_model=OperationalIncomeDeleteResponse)
def delete_operational_income(
    public_id: str,
    request: Request,
    current_user: User = Depends(require_permission("finance_sak", "create_edit")),
    db: Session = Depends(get_db),
) -> OperationalIncomeDeleteResponse:
    """Hapus catatan pemasukan non-POS milik tenant, balikkan Jurnal SAK, & pulihkan stok bila ada."""
    tenant_id = require_user_tenant_id(current_user)
    income = db.execute(
        select(OperationalIncome).where(
            OperationalIncome.tenant_id == tenant_id,
            OperationalIncome.public_id == public_id,
        )
    ).scalar_one_or_none()
    if income is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Catatan pemasukan tidak ditemukan.",
        )

    before_data = {
        "income_date": income.income_date,
        "category_account_code": income.category_account_code,
        "title": income.title,
        "payer_name": income.payer_name,
        "amount": income.amount,
        "payment_method": income.payment_method,
    }

    reversal_numbers = reverse_entries_by_reference(
        db,
        tenant_id=tenant_id,
        reference_type="operational_income",
        reference_id=income.public_id,
        superseded_reference_type="operational_income_deleted",
        reversal_reference_type="operational_income_reversal",
        memo_label=f"Jurnal balik hapus pemasukan: {income.title}",
        description_tag="Dihapus",
        actor_user_id=current_user.id,
    )
    restore_and_clear_movements_by_reference(
        db,
        tenant_id=tenant_id,
        reference_types=("operational_income",),
        reference_id=income.public_id,
    )

    log_audit(
        db,
        user_id=current_user.id,
        tenant_id=tenant_id,
        action="OPERATIONAL_INCOME_DELETE",
        entity_type="operational_income",
        entity_public_id=income.public_id,
        before_data=before_data,
        after_data={"deleted": True, "reversal_journal_numbers": reversal_numbers},
        ip_address=client_ip(request),
    )
    db.delete(income)
    db.commit()

    return OperationalIncomeDeleteResponse(
        public_id=public_id,
        deleted=True,
        message="Catatan pemasukan berhasil dihapus dan pembukuan sudah disesuaikan.",
        reversal_journal_numbers=reversal_numbers,
    )


@router.get("/tax", response_model=TaxRecordListResponse)
def list_tax_records(
    limit: int = Query(default=24, ge=1, le=60),
    current_user: User = Depends(require_permission("tax_report", "view")),
    db: Session = Depends(get_db),
) -> TaxRecordListResponse:
    """Daftar riwayat kewajiban & bukti pembayaran pajak per periode milik tenant."""
    tenant_id = require_user_tenant_id(current_user)
    items = list_tenant_tax_records(db, tenant_id, limit=limit)
    return TaxRecordListResponse(items=items)


@router.post("/tax/{tax_id}/pay", response_model=TaxRecordItemResponse)
def pay_tax_record(
    tax_id: str,
    payload: TaxPaymentConfirmPayload,
    request: Request,
    current_user: User = Depends(require_permission("tax_report", "create_edit")),
    db: Session = Depends(get_db),
) -> TaxRecordItemResponse:
    """Konfirmasi pembayaran pajak periode tertentu beserta lampiran bukti <= 200 KB & Jurnal SAK."""
    tenant_id = require_user_tenant_id(current_user)
    record = confirm_tax_payment(
        db,
        tenant_id=tenant_id,
        tax_id=tax_id,
        payload=payload,
        current_user=current_user,
        ip_address=client_ip(request),
    )
    return serialize_tax_record(record)


@router.get("/analytics-report", response_model=FinanceAnalyticsReportResponse)
def get_finance_analytics_report(
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=MAX_ANALYTICS_PAGE_SIZE, ge=1, le=MAX_ANALYTICS_PAGE_SIZE),
    q: Optional[str] = Query(default=None, max_length=100),
    days: Optional[str] = Query(default=None, max_length=16),
    transaction_filter: str = Query(default="all", max_length=20),
    branch_public_id: Optional[str] = Query(default=None, max_length=36),
    current_user: User = Depends(require_permission("finance_sak", "view")),
    db: Session = Depends(get_db),
) -> FinanceAnalyticsReportResponse:
    """Laporan analitik item (terlaris, paling menguntungkan, paginasi 20), pelanggan, & pemisah wadah analisa vs retur."""
    tenant_id = require_user_tenant_id(current_user)
    scoped_branch_id: Optional[str] = None
    if branch_public_id and branch_public_id.strip():
        branch = resolve_tenant_branch(db, tenant_id, current_user, branch_public_id.strip())
        scoped_branch_id = branch.public_id

    if current_user.role in ("owner", "superadmin"):
        can_view_cost = True
    else:
        perms, _ = get_effective_permissions(db, current_user)
        can_view_cost = bool(perms.get("finance_sak", {}).get("can_view_cost", False))

    return build_finance_analytics_report(
        db,
        tenant_id,
        can_view_cost=can_view_cost,
        page=page,
        page_size=page_size,
        q=q,
        days=days,
        transaction_filter=transaction_filter,
        branch_public_id=scoped_branch_id,
    )


@router.get("/cashflow/export-pdf")
def export_cashflow_pdf_a4(
    request: Request,
    start_date: Optional[date] = Query(default=None),
    end_date: Optional[date] = Query(default=None),
    all_time: Optional[bool] = Query(default=None),
    branch_public_id: Optional[str] = Query(default=None, max_length=36),
    flow_type: Optional[str] = Query(default=None, max_length=10),
    account_code: Optional[str] = Query(default=None, max_length=20),
    q: Optional[str] = Query(default=None, max_length=100),
    current_user: User = Depends(require_permission("finance_sak", "view")),
    db: Session = Depends(get_db),
) -> Response:
    """Cetak/ekspor Laporan Arus Kas ukuran A4 berstandar SAK dari query data penuh."""
    tenant_id = require_user_tenant_id(current_user)
    tenant = db.execute(select(Tenant).where(Tenant.public_id == tenant_id)).scalar_one_or_none()
    if tenant is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Data vendor / farm tidak ditemukan.",
        )

    scoped_branch: Optional[Branch] = None
    scoped_branch_id: Optional[str] = None
    if branch_public_id and branch_public_id.strip():
        scoped_branch = resolve_tenant_branch(db, tenant_id, current_user, branch_public_id.strip())
        scoped_branch_id = scoped_branch.public_id

    kop_branch = scoped_branch or resolve_tenant_branch_optional(db, tenant_id, current_user)

    use_all_time = bool(all_time) if all_time is not None else (start_date is None and end_date is None)
    report = compute_sak_cash_flow(
        db,
        tenant_id,
        start_date=None if use_all_time else start_date,
        end_date=None if use_all_time else end_date,
        all_time=use_all_time,
        branch_public_id=scoped_branch_id,
        flow_type=flow_type,
        account_code=account_code,
        search_query=q,
    )
    signer_info = resolve_tenant_signer(db, tenant_id, staff_user=current_user, tenant=tenant)
    pdf_bytes = generate_cashflow_sak_a4_pdf(
        report,
        tenant=tenant,
        branch=kop_branch,
        flow_type=flow_type,
        account_code=account_code,
        search_query=q,
        signer_info=signer_info,
    )

    log_audit(
        db,
        user_id=current_user.id,
        tenant_id=tenant_id,
        action="CASHFLOW_PDF_EXPORT",
        entity_type="cash_flow_report",
        entity_public_id=scoped_branch_id or tenant_id,
        after_data={
            "period_label": report.period_label,
            "is_all_time": report.is_all_time,
            "flow_type": flow_type or "all",
            "account_code": account_code or "all",
            "movements_count": len(report.movements),
            "closing_balance": report.closing_balance,
        },
        ip_address=client_ip(request),
    )
    db.commit()

    return Response(
        content=pdf_bytes,
        media_type="application/pdf",
        headers={
            "Content-Disposition": 'inline; filename="laporan-arus-kas-a4.pdf"',
            "Cache-Control": "no-store",
        },
    )
