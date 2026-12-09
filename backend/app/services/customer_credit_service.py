from dataclasses import dataclass
from datetime import date, datetime, timedelta, timezone
from decimal import Decimal, ROUND_HALF_UP
from typing import Dict, List, Optional, Sequence, Set

from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from app.models.core_operations import OperationalIncome, SalesTransaction
from app.models.customer_invoice import CustomerInvoice
from app.models.customer_recurring import Customer, RecurringInvoice
from app.services.customer_service import GENERIC_BUYER_NAMES, normalize_customer_name

ZERO_MONEY = Decimal("0.00")
MONEY_QUANT = Decimal("0.01")


def _q2(val: object) -> Decimal:
    return Decimal(str(val or 0)).quantize(MONEY_QUANT, rounding=ROUND_HALF_UP)


def normalize_phone_digits(raw: Optional[str]) -> str:
    """Normalisasi nomor WA/HP menjadi digit berawalan 0 untuk pencocokan transaksi lama."""
    digits = "".join(ch for ch in (raw or "") if ch.isdigit())
    if digits.startswith("62"):
        return "0" + digits[2:]
    return digits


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


def _build_credit_metrics(
    *,
    total_orders: int,
    total_spent: Decimal,
    total_paid: Decimal,
    total_debt: Decimal,
    unpaid_orders_count: int,
    nearest_due_date: Optional[date],
    max_overdue_days: int,
    today: date,
) -> CustomerCreditMetrics:
    """Bangun ringkasan metrik kredit & kolektibilitas KOL 1-5 berbasis Decimal presisi."""
    total_spent_q = total_spent.quantize(MONEY_QUANT, rounding=ROUND_HALF_UP)
    total_paid_q = total_paid.quantize(MONEY_QUANT, rounding=ROUND_HALF_UP)
    total_debt_q = max(total_debt, ZERO_MONEY).quantize(MONEY_QUANT, rounding=ROUND_HALF_UP)

    days_until_due: Optional[int] = (
        (nearest_due_date - today).days if nearest_due_date is not None else None
    )

    if total_debt_q > ZERO_MONEY and max_overdue_days > 0:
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
    elif total_debt_q > ZERO_MONEY:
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
        total_spent=total_spent_q,
        total_paid=total_paid_q,
        total_debt=total_debt_q,
        unpaid_orders_count=unpaid_orders_count,
        nearest_due_date=nearest_due_date,
        max_overdue_days=max_overdue_days,
        days_until_due=days_until_due,
        credit_status=credit_status,
        credit_badge=credit_badge,
        credit_label=credit_label,
        credit_level=credit_level,
    )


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
        if getattr(row, "transaction_kind", "sale") == "return":
            continue
        grand = _q2(row.grand_total)
        paid = _q2(row.paid_amount)
        debt = max(_q2(row.remaining_debt), ZERO_MONEY)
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

    return _build_credit_metrics(
        total_orders=total_orders,
        total_spent=total_spent,
        total_paid=total_paid,
        total_debt=total_debt,
        unpaid_orders_count=unpaid_orders_count,
        nearest_due_date=nearest_due_date,
        max_overdue_days=max_overdue_days,
        today=today,
    )


def evaluate_customer_credit_status(
    db: Session,
    tenant_id: str,
    customer_id: int,
    *,
    reference_date: Optional[date] = None,
) -> CustomerCreditMetrics:
    """Hitung ringkasan transaksi, total belanja, piutang, & KOL real-time satu pelanggan."""
    result = evaluate_customers_credit_bulk(
        db, tenant_id, [customer_id], reference_date=reference_date
    )
    if customer_id in result:
        return result[customer_id]
    return _build_credit_metrics(
        total_orders=0,
        total_spent=ZERO_MONEY,
        total_paid=ZERO_MONEY,
        total_debt=ZERO_MONEY,
        unpaid_orders_count=0,
        nearest_due_date=None,
        max_overdue_days=0,
        today=reference_date or _wib_today(),
    )


def evaluate_customers_credit_bulk(
    db: Session,
    tenant_id: str,
    customer_ids: Sequence[int],
    *,
    reference_date: Optional[date] = None,
) -> Dict[int, CustomerCreditMetrics]:
    """
    Hitung status transaksi, total belanja, piutang & KOL sekaligus (anti N+1) dari seluruh
    sumber transaksi pelanggan yang sah pada tenant aktif:
    1. Penjualan POS / Wizard (`sales_transactions`, termasuk yang cocok via WA/nama non-umum)
    2. Tagihan & Kuitansi Pelanggan (`customer_invoices`)
    3. Tagihan Pemasukan Rutin (`recurring_invoices`, type='income', status!='cancelled')
    4. Pemasukan Operasional Jasa/Lainnya (`operational_incomes` non-modal `3101`)
    """
    today = reference_date or _wib_today()
    target_ids: List[int] = list(dict.fromkeys(int(cid) for cid in customer_ids))
    if not target_ids:
        return {}
    target_set: Set[int] = set(target_ids)

    cust_rows = (
        db.execute(
            select(Customer).where(
                Customer.tenant_id == tenant_id,
                Customer.id.in_(target_ids),
            )
        )
        .scalars()
        .all()
    )
    phone_to_cid: Dict[str, int] = {}
    name_to_cid: Dict[str, int] = {}
    for c in cust_rows:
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

    def _match_unlinked_identity(wa: Optional[str], nm: Optional[str]) -> Optional[int]:
        digits = normalize_phone_digits(wa)
        if digits and len(digits) >= 6 and digits in phone_to_cid:
            return phone_to_cid[digits]
        norm_nm = normalize_customer_name(nm)
        if len(norm_nm) >= 2 and norm_nm not in GENERIC_BUYER_NAMES:
            return name_to_cid.get(norm_nm)
        return None

    acc: Dict[int, Dict[str, object]] = {
        cid: {
            "orders": 0,
            "spent": ZERO_MONEY,
            "paid": ZERO_MONEY,
            "debt": ZERO_MONEY,
            "unpaid_count": 0,
            "nearest_due": None,
            "max_overdue": 0,
        }
        for cid in target_ids
    }

    def _add_tx(
        cid: int,
        *,
        grand: Decimal,
        paid: Decimal,
        debt: Decimal,
        due_dt: Optional[date],
    ) -> None:
        bucket = acc[cid]
        bucket["orders"] = int(bucket["orders"]) + 1  # type: ignore[arg-type]
        bucket["spent"] = bucket["spent"] + grand  # type: ignore[operator]
        bucket["paid"] = bucket["paid"] + paid  # type: ignore[operator]
        clean_debt = max(debt, ZERO_MONEY)
        if clean_debt > ZERO_MONEY:
            bucket["debt"] = bucket["debt"] + clean_debt  # type: ignore[operator]
            bucket["unpaid_count"] = int(bucket["unpaid_count"]) + 1  # type: ignore[arg-type]
            if due_dt is not None:
                cur_due = bucket["nearest_due"]
                if cur_due is None or due_dt < cur_due:  # type: ignore[operator]
                    bucket["nearest_due"] = due_dt
                overdue = (today - due_dt).days
                if overdue > int(bucket["max_overdue"]):  # type: ignore[arg-type]
                    bucket["max_overdue"] = overdue

    # 1. POS & Wizard Sales (`sales_transactions` non-retur)
    sale_rows = (
        db.execute(
            select(SalesTransaction).where(
                SalesTransaction.tenant_id == tenant_id,
                or_(
                    SalesTransaction.transaction_kind.is_(None),
                    SalesTransaction.transaction_kind != "return",
                ),
                or_(
                    SalesTransaction.customer_id.in_(target_ids),
                    SalesTransaction.customer_id.is_(None),
                ),
            )
        )
        .scalars()
        .all()
    )
    for s in sale_rows:
        matched_cid: Optional[int] = None
        if s.customer_id is not None:
            if s.customer_id in target_set:
                matched_cid = s.customer_id
        else:
            matched_cid = _match_unlinked_identity(s.customer_whatsapp, s.customer_name)
        if matched_cid is None:
            continue
        _add_tx(
            matched_cid,
            grand=_q2(s.grand_total),
            paid=_q2(s.paid_amount),
            debt=_q2(s.remaining_debt),
            due_dt=s.due_date,
        )

    # 2. Tagihan & Kuitansi Pelanggan (`customer_invoices`)
    cinv_rows = (
        db.execute(
            select(CustomerInvoice).where(
                CustomerInvoice.tenant_id == tenant_id,
                CustomerInvoice.customer_id.in_(target_ids),
                CustomerInvoice.status != "cancelled",
            )
        )
        .scalars()
        .all()
    )
    for inv in cinv_rows:
        if inv.customer_id not in target_set:
            continue
        inv_debt = ZERO_MONEY if inv.status == "paid" else max(_q2(inv.remaining_amount), ZERO_MONEY)
        _add_tx(
            inv.customer_id,
            grand=_q2(inv.total_amount),
            paid=_q2(inv.paid_amount),
            debt=inv_debt,
            due_dt=inv.due_date,
        )

    # 3. Tagihan Rutin Pemasukan (`recurring_invoices`)
    rinv_rows = (
        db.execute(
            select(RecurringInvoice).where(
                RecurringInvoice.tenant_id == tenant_id,
                RecurringInvoice.customer_id.in_(target_ids),
                RecurringInvoice.invoice_type == "income",
                RecurringInvoice.status != "cancelled",
            )
        )
        .scalars()
        .all()
    )
    for rinv in rinv_rows:
        if rinv.customer_id is None or rinv.customer_id not in target_set:
            continue
        r_grand = _q2(rinv.grand_total)
        is_paid = rinv.status == "paid"
        _add_tx(
            rinv.customer_id,
            grand=r_grand,
            paid=r_grand if is_paid else ZERO_MONEY,
            debt=ZERO_MONEY if is_paid else r_grand,
            due_dt=rinv.due_date,
        )

    # 4. Pemasukan Operasional Non-Modal (`operational_incomes`, exclude 3101 Tambah Modal)
    if name_to_cid:
        inc_rows = (
            db.execute(
                select(OperationalIncome).where(
                    OperationalIncome.tenant_id == tenant_id,
                    OperationalIncome.category_account_code != "3101",
                    OperationalIncome.payer_name.is_not(None),
                    func.trim(OperationalIncome.payer_name) != "",
                )
            )
            .scalars()
            .all()
        )
        for inc in inc_rows:
            norm_payer = normalize_customer_name(inc.payer_name)
            if len(norm_payer) < 2 or norm_payer in GENERIC_BUYER_NAMES:
                continue
            matched_inc_cid = name_to_cid.get(norm_payer)
            if matched_inc_cid is None:
                continue
            inc_amt = _q2(inc.amount)
            if inc_amt <= ZERO_MONEY:
                continue
            _add_tx(
                matched_inc_cid,
                grand=inc_amt,
                paid=inc_amt,
                debt=ZERO_MONEY,
                due_dt=None,
            )

    return {
        cid: _build_credit_metrics(
            total_orders=int(acc[cid]["orders"]),  # type: ignore[arg-type]
            total_spent=acc[cid]["spent"],  # type: ignore[arg-type]
            total_paid=acc[cid]["paid"],  # type: ignore[arg-type]
            total_debt=acc[cid]["debt"],  # type: ignore[arg-type]
            unpaid_orders_count=int(acc[cid]["unpaid_count"]),  # type: ignore[arg-type]
            nearest_due_date=acc[cid]["nearest_due"],  # type: ignore[arg-type]
            max_overdue_days=int(acc[cid]["max_overdue"]),  # type: ignore[arg-type]
            today=today,
        )
        for cid in target_ids
    }
