import uuid
from datetime import date
from decimal import Decimal, ROUND_HALF_UP
from typing import Dict, List, Optional

from fastapi import APIRouter, Depends, HTTPException, Query, Request, Response, status
from sqlalchemy import or_, select
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.middlewares.auth_guard import require_permission
from app.models.core_operations import OperationalExpense, ReceivablePayment, SalesTransaction
from app.models.user import User
from app.schemas.finance_schema import (
    OperationalExpenseCreate,
    OperationalExpenseListResponse,
    OperationalExpenseResponse,
    ReceivableItemResponse,
    ReceivableListResponse,
    ReceivablePaymentCreate,
    ReceivablePaymentHistoryResponse,
)
from app.services.accounting_service import (
    ZERO_MONEY,
    ensure_tenant_coa,
    post_operational_expense_journal,
    post_receivable_payment_journal,
    to_decimal,
)
from app.services.audit_service import log_audit
from app.services.pos_finance_helpers import (
    client_ip,
    require_user_tenant_id,
    resolve_payment_account,
    resolve_tenant_branch,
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
    return ReceivableItemResponse(
        sale_public_id=sale.public_id,
        invoice_number=sale.invoice_number,
        sale_date=ensure_utc(sale.sale_date) or utcnow(),
        customer_name=sale.customer_name,
        customer_whatsapp=sale.customer_whatsapp,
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

    stmt = select(SalesTransaction).where(SalesTransaction.tenant_id == tenant_id)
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
        stmt = stmt.where(
            or_(
                SalesTransaction.invoice_number.ilike(kw),
                SalesTransaction.customer_name.ilike(kw),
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
        select(SalesTransaction).where(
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

    try:
        post_receivable_payment_journal(
            db,
            payment=payment,
            invoice_number=sale.invoice_number,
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
        items.append(
            OperationalExpenseResponse(
                public_id=row.public_id,
                branch_id=row.branch_id,
                client_request_id=row.client_request_id,
                expense_date=row.expense_date,
                category_account_code=row.category_account_code,
                category_account_name=acc.name if acc else None,
                title=row.title,
                amount=row.amount,
                payment_method=row.payment_method,  # type: ignore[arg-type]
                payment_account_id=row.payment_account_id,
                notes=row.notes,
                created_at=ensure_utc(row.created_at) or utcnow(),
            )
        )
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
    """Catat pengeluaran harian (6101..6103) atau setor titipan ongkir (2103) + Jurnal SAK."""
    tenant_id = require_user_tenant_id(current_user)
    coa_map = ensure_tenant_coa(db, tenant_id)
    target_code = payload.category_account_code.strip()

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
            return OperationalExpenseResponse(
                public_id=existing.public_id,
                branch_id=existing.branch_id,
                client_request_id=existing.client_request_id,
                expense_date=existing.expense_date,
                category_account_code=existing.category_account_code,
                category_account_name=acc.name if acc else None,
                title=existing.title,
                amount=existing.amount,
                payment_method=existing.payment_method,  # type: ignore[arg-type]
                payment_account_id=existing.payment_account_id,
                notes=existing.notes,
                created_at=ensure_utc(existing.created_at) or utcnow(),
            )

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
        created_by=current_user.id,
    )
    db.add(expense)
    db.flush()

    try:
        post_operational_expense_journal(db, expense=expense, created_by=current_user.id)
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
        },
        ip_address=client_ip(request),
    )
    db.commit()
    db.refresh(expense)

    acc = coa_map.get(expense.category_account_code)
    response.status_code = status.HTTP_201_CREATED
    return OperationalExpenseResponse(
        public_id=expense.public_id,
        branch_id=expense.branch_id,
        client_request_id=expense.client_request_id,
        expense_date=expense.expense_date,
        category_account_code=expense.category_account_code,
        category_account_name=acc.name if acc else None,
        title=expense.title,
        amount=expense.amount,
        payment_method=expense.payment_method,  # type: ignore[arg-type]
        payment_account_id=expense.payment_account_id,
        notes=expense.notes,
        created_at=ensure_utc(expense.created_at) or utcnow(),
    )
