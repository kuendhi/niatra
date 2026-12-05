from dataclasses import dataclass
from datetime import date, datetime, timedelta, timezone
from decimal import Decimal, ROUND_HALF_UP
from typing import Dict, List, Optional, Sequence

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models.core_operations import SalesTransaction

ZERO_MONEY = Decimal("0.00")
MONEY_QUANT = Decimal("0.01")


def _wib_today() -> date:
    return datetime.now(timezone(timedelta(hours=7))).date()


@dataclass
class CustomerCreditMetrics:
    total_orders: int
    total_spent: Decimal
    total_paid: Decimal
    total_debt: Decimal
    unpaid_orders_count: int
    nearest_due_date: Optional[date]
    max_overdue_days: int
    days_until_due: Optional[int]
    credit_status: str
    credit_badge: str
    credit_label: str
    credit_level: str


def compute_credit_from_sales(
    sales_rows: Sequence[SalesTransaction],
    *,
    reference_date: Optional[date] = None,
) -> CustomerCreditMetrics:
    """Hitung metrik piutang & klasifikasi kolektibilitas (KOL 1-5) berbasis Decimal presisi."""
    today = reference_date or _wib_today()
    total_orders = len(sales_rows)
    total_spent = ZERO_MONEY
    total_paid = ZERO_MONEY
    total_debt = ZERO_MONEY
    unpaid_orders_count = 0
    nearest_due_date: Optional[date] = None
    max_overdue_days = 0

    for row in sales_rows:
        grand = Decimal(str(row.grand_total or 0)).quantize(MONEY_QUANT, rounding=ROUND_HALF_UP)
        paid = Decimal(str(row.paid_amount or 0)).quantize(MONEY_QUANT, rounding=ROUND_HALF_UP)
        debt = max(
            Decimal(str(row.remaining_debt or 0)).quantize(MONEY_QUANT, rounding=ROUND_HALF_UP),
            ZERO_MONEY,
        )
        total_spent += grand
        total_paid += paid
        if debt > ZERO_MONEY:
            total_debt += debt
            unpaid_orders_count += 1
            if row.due_date is not None:
                if nearest_due_date is None or row.due_date < nearest_due_date:
                    nearest_due_date = row.due_date
                overdue = (today - row.due_date).days
                if overdue > max_overdue_days:
                    max_overdue_days = overdue

    total_spent = total_spent.quantize(MONEY_QUANT, rounding=ROUND_HALF_UP)
    total_paid = total_paid.quantize(MONEY_QUANT, rounding=ROUND_HALF_UP)
    total_debt = total_debt.quantize(MONEY_QUANT, rounding=ROUND_HALF_UP)

    days_until_due: Optional[int] = (
        (nearest_due_date - today).days if nearest_due_date is not None else None
    )

    if total_debt > ZERO_MONEY and max_overdue_days > 0:
        if max_overdue_days > 35:
            credit_status = "KOL_5"
            credit_badge = "KOL 5 • MACET"
            credit_label = "KOL 5 — MACET / RISIKO TINGGI"
            credit_level = "critical"
        elif max_overdue_days >= 29:
            credit_status = "KOL_4"
            credit_badge = "KOL 4 • DIRAGUKAN"
            credit_label = "KOL 4 — DIRAGUKAN"
            credit_level = "danger"
        elif max_overdue_days >= 22:
            credit_status = "KOL_3"
            credit_badge = "KOL 3 • KURANG LANCAR"
            credit_label = "KOL 3 — KURANG LANCAR"
            credit_level = "danger"
        elif max_overdue_days >= 15:
            credit_status = "KOL_2"
            credit_badge = "KOL 2 • PERHATIAN"
            credit_label = "KOL 2 — DALAM PERHATIAN"
            credit_level = "warning"
        elif max_overdue_days >= 8:
            credit_status = "KOL_1"
            credit_badge = "KOL 1 • AWAL"
            credit_label = "KOL 1 — PERINGATAN AWAL"
            credit_level = "warning"
        else:
            credit_status = "OVERDUE_SOFT"
            credit_badge = "JATUH TEMPO"
            credit_label = "JATUH TEMPO — SEGERA TAGIH"
            credit_level = "warning"
    elif total_debt > ZERO_MONEY:
        credit_status = "ACTIVE_DEBT"
        credit_badge = "PIUTANG BERJALAN"
        credit_label = "ADA PIUTANG BERJALAN"
        credit_level = "normal"
    elif total_orders >= 1:
        credit_status = "RECOMMENDED"
        credit_badge = "Direkomendasikan"
        credit_label = "SANGAT DIREKOMENDASIKAN — PEMBAYARAN LANCAR / CASH"
        credit_level = "recommended"
    else:
        credit_status = "NEW"
        credit_badge = "Pelanggan Baru"
        credit_label = "PELANGGAN BARU"
        credit_level = "normal"

    return CustomerCreditMetrics(
        total_orders=total_orders,
        total_spent=total_spent,
        total_paid=total_paid,
        total_debt=total_debt,
        unpaid_orders_count=unpaid_orders_count,
        nearest_due_date=nearest_due_date,
        max_overdue_days=max_overdue_days,
        days_until_due=days_until_due,
        credit_status=credit_status,
        credit_badge=credit_badge,
        credit_label=credit_label,
        credit_level=credit_level,
    )


def evaluate_customer_credit_status(
    db: Session,
    tenant_id: str,
    customer_id: int,
    *,
    reference_date: Optional[date] = None,
) -> CustomerCreditMetrics:
    """Hitung status kredit real-time untuk satu pelanggan terisolasi tenant_id."""
    sales_rows = (
        db.execute(
            select(SalesTransaction).where(
                SalesTransaction.tenant_id == tenant_id,
                SalesTransaction.customer_id == customer_id,
            )
        )
        .scalars()
        .all()
    )
    return compute_credit_from_sales(sales_rows, reference_date=reference_date)


def evaluate_customers_credit_bulk(
    db: Session,
    tenant_id: str,
    customer_ids: Sequence[int],
    *,
    reference_date: Optional[date] = None,
) -> Dict[int, CustomerCreditMetrics]:
    """Hitung status kredit sekaligus (anti N+1) untuk daftar customer_id pada satu tenant."""
    if not customer_ids:
        return {}
    rows = (
        db.execute(
            select(SalesTransaction).where(
                SalesTransaction.tenant_id == tenant_id,
                SalesTransaction.customer_id.in_(list(customer_ids)),
            )
        )
        .scalars()
        .all()
    )
    grouped: Dict[int, List[SalesTransaction]] = {cid: [] for cid in customer_ids}
    for row in rows:
        if row.customer_id is not None and row.customer_id in grouped:
            grouped[row.customer_id].append(row)

    return {
        cid: compute_credit_from_sales(grouped[cid], reference_date=reference_date)
        for cid in customer_ids
    }
