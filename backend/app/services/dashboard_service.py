import threading
from datetime import date, datetime, time, timedelta, timezone
from decimal import Decimal, ROUND_HALF_UP
from typing import Dict, List, Optional, Set, Tuple

from sqlalchemy import event, func, or_, select
from sqlalchemy.orm import Session

from app.models.core_operations import (
    InventoryMovement,
    OperationalExpense,
    OperationalIncome,
    ReceivablePayment,
    SalesTransaction,
    TaxRecord,
)
from app.models.customer_invoice import CustomerInvoice, CustomerInvoicePayment
from app.models.customer_recurring import RecurringInvoice, RecurringSchedule
from app.schemas.dashboard_schema import (
    DashboardDailySeriesPoint,
    DashboardOwnerSummaryResponse,
)
from app.services.accounting_service import MONEY_QUANT, ZERO_MONEY, to_decimal
from app.services.customer_service import normalize_customer_name
from app.services.finance_analytics_service import build_finance_analytics_report
from app.services.invoice_service import get_customer_invoice_summary
from app.services.security_utils import ensure_utc

WIB_TZ = timezone(timedelta(hours=7))
ID_SHORT_DAYS: Tuple[str, ...] = ("Sen", "Sel", "Rab", "Kam", "Jum", "Sab", "Min")

# Cache ringkasan owner per tenant (TASK_129): TTL singkat + invalidasi otomatis
# saat ada mutasi data terkait yang ter-commit pada proses yang sama. Kunci selalu
# menyertakan tenant_id (+ cabang, can_view_cost, tanggal patokan) agar tidak bocor.
SUMMARY_CACHE_TTL_SECONDS = 20
_SUMMARY_CACHE: Dict[str, Tuple[datetime, DashboardOwnerSummaryResponse]] = {}
_SUMMARY_CACHE_LOCK = threading.Lock()
_PENDING_INVALIDATION_KEY = "task129_pending_summary_invalidations"

_TRACKED_SUMMARY_MODELS: Tuple[type, ...] = (
    SalesTransaction,
    OperationalIncome,
    OperationalExpense,
    ReceivablePayment,
    TaxRecord,
    CustomerInvoice,
    CustomerInvoicePayment,
    RecurringInvoice,
    RecurringSchedule,
)


def _summary_cache_key(
    tenant_id: str,
    branch_public_id: Optional[str],
    can_view_cost: bool,
    reference_day: date,
) -> str:
    return "%s|%s|%s|%s" % (
        tenant_id,
        branch_public_id or "",
        "1" if can_view_cost else "0",
        reference_day.isoformat(),
    )


def invalidate_owner_summary_cache(tenant_id: str) -> None:
    """Buang semua entri ringkasan milik satu tenant (semua cabang/parameter)."""
    if not tenant_id:
        return
    prefix = "%s|" % tenant_id
    with _SUMMARY_CACHE_LOCK:
        stale_keys = [key for key in list(_SUMMARY_CACHE.keys()) if key.startswith(prefix)]
        for key in stale_keys:
            del _SUMMARY_CACHE[key]


def _collect_summary_tenant_ids(session: Session) -> Set[str]:
    found: Set[str] = set()
    candidates = list(session.new) + list(session.dirty) + list(session.deleted)
    for obj in candidates:
        if isinstance(obj, _TRACKED_SUMMARY_MODELS):
            tenant_value = getattr(obj, "tenant_id", None)
            if tenant_value:
                found.add(str(tenant_value))
    return found


@event.listens_for(Session, "after_flush")
def _task129_collect_summary_invalidations(session: Session, flush_context) -> None:  # type: ignore[no-untyped-def]
    collected = _collect_summary_tenant_ids(session)
    if collected:
        pending = session.info.get(_PENDING_INVALIDATION_KEY)
        if pending is None:
            session.info[_PENDING_INVALIDATION_KEY] = set(collected)
        else:
            pending.update(collected)


@event.listens_for(Session, "after_commit")
def _task129_invalidate_summary_after_commit(session: Session) -> None:
    pending = session.info.pop(_PENDING_INVALIDATION_KEY, None)
    if pending:
        for tenant_value in list(pending):
            invalidate_owner_summary_cache(str(tenant_value))


@event.listens_for(Session, "after_rollback")
def _task129_clear_summary_after_rollback(session: Session) -> None:
    session.info.pop(_PENDING_INVALIDATION_KEY, None)


def _wib_today() -> date:
    return datetime.now(WIB_TZ).date()


def _dt_to_wib_date(dt: datetime) -> date:
    utc_dt = ensure_utc(dt)
    if utc_dt is None:
        return _wib_today()
    return utc_dt.astimezone(WIB_TZ).date()


def _format_day_label(day: date) -> str:
    day_name = ID_SHORT_DAYS[day.weekday()]
    return f"{day_name} {day.day:02d}/{day.month:02d}"


def _quantize_money(value: Decimal) -> Decimal:
    return value.quantize(MONEY_QUANT, rounding=ROUND_HALF_UP)


def _classify_profit_status(value: Decimal) -> str:
    if value > ZERO_MONEY:
        return "profit"
    if value < ZERO_MONEY:
        return "loss"
    return "breakeven"


def compute_monthly_fixed_obligation(
    db: Session,
    tenant_id: str,
    *,
    branch_public_id: Optional[str] = None,
) -> Tuple[Decimal, int]:
    """Hitung akumulasi tanggungan per bulan dari jadwal pengeluaran tetap aktif."""
    stmt = select(RecurringSchedule).where(
        RecurringSchedule.tenant_id == tenant_id,
        RecurringSchedule.schedule_type == "expense",
        RecurringSchedule.is_active.is_(True),
    )
    if branch_public_id:
        stmt = stmt.where(RecurringSchedule.branch_id == branch_public_id)

    schedules = db.execute(stmt).scalars().all()
    if not schedules:
        return ZERO_MONEY, 0

    total = ZERO_MONEY
    for sched in schedules:
        amt = to_decimal(sched.amount)
        if amt <= ZERO_MONEY:
            continue
        if sched.billing_cycle == "weekly":
            monthly_val = _quantize_money(amt * Decimal("4"))
        elif sched.billing_cycle == "quarterly":
            monthly_val = _quantize_money(amt / Decimal("3"))
        elif sched.billing_cycle == "yearly":
            monthly_val = _quantize_money(amt / Decimal("12"))
        else:
            monthly_val = amt
        total += monthly_val

    return _quantize_money(total), len(schedules)


def _build_owner_dashboard_summary_uncached(
    db: Session,
    tenant_id: str,
    *,
    can_view_cost: bool = True,
    branch_public_id: Optional[str] = None,
    reference_date: Optional[date] = None,
) -> DashboardOwnerSummaryResponse:
    """Bangun ringkasan dashboard owner berbasis Decimal presisi & isolasi tenant mutlak."""
    today_wib = reference_date or _wib_today()
    start_7d = today_wib - timedelta(days=6)
    days_list: List[date] = [start_7d + timedelta(days=offset) for offset in range(7)]

    # Batas UTC longgar (+/- 1 hari) lalu dikelompokkan persis ke kalender WIB di Python
    dt_lower_utc = (
        datetime.combine(start_7d - timedelta(days=1), time(0, 0), tzinfo=WIB_TZ)
        .astimezone(timezone.utc)
        .replace(tzinfo=None)
    )
    dt_upper_utc = (
        datetime.combine(today_wib + timedelta(days=2), time(0, 0), tzinfo=WIB_TZ)
        .astimezone(timezone.utc)
        .replace(tzinfo=None)
    )

    daily_income: Dict[date, Decimal] = {d: ZERO_MONEY for d in days_list}
    daily_expense: Dict[date, Decimal] = {d: ZERO_MONEY for d in days_list}

    # Rincian per sumber (TASK_123). Pemisahan berdasarkan tabel sumber data karena
    # data historis tidak memiliki kolom channel POS-vs-Wizard:
    # - POS = SalesTransaction non-retur (mesin kasir yang sama untuk POS & Wizard Jual)
    # - Wizard = OperationalIncome/OperationalExpense harian (+ pajak terkonfirmasi)
    # - Invoice = CustomerInvoice (sekali bayar & rutin) + RecurringInvoice keuangan
    daily_income_pos: Dict[date, Decimal] = {d: ZERO_MONEY for d in days_list}
    daily_income_wizard: Dict[date, Decimal] = {d: ZERO_MONEY for d in days_list}
    daily_income_invoice: Dict[date, Decimal] = {d: ZERO_MONEY for d in days_list}
    daily_expense_pos: Dict[date, Decimal] = {d: ZERO_MONEY for d in days_list}
    daily_expense_wizard: Dict[date, Decimal] = {d: ZERO_MONEY for d in days_list}
    daily_expense_invoice: Dict[date, Decimal] = {d: ZERO_MONEY for d in days_list}

    # 1. Transaksi POS 7 hari terakhir (WIB, kecualikan retur agar tidak menggandakan omzet)
    sales_stmt = select(SalesTransaction).where(
        SalesTransaction.tenant_id == tenant_id,
        SalesTransaction.sale_date >= dt_lower_utc,
        SalesTransaction.sale_date < dt_upper_utc,
        or_(
            SalesTransaction.transaction_kind.is_(None),
            SalesTransaction.transaction_kind != "return",
        ),
    )
    if branch_public_id:
        sales_stmt = sales_stmt.where(SalesTransaction.branch_id == branch_public_id)
    sales_rows = db.execute(sales_stmt).scalars().all()

    today_transactions_count = 0
    today_transactions_total = ZERO_MONEY
    today_sales_paid_total = ZERO_MONEY
    today_sales_debt_total = ZERO_MONEY
    today_sales_dpp_total = ZERO_MONEY
    today_sales_hpp_total = ZERO_MONEY

    for sale in sales_rows:
        wib_day = _dt_to_wib_date(sale.sale_date)
        if wib_day < start_7d or wib_day > today_wib:
            continue
        grand = to_decimal(sale.grand_total)
        daily_income[wib_day] += grand
        daily_income_pos[wib_day] += grand
        if wib_day == today_wib:
            today_transactions_count += 1
            today_transactions_total += grand
            today_sales_dpp_total += to_decimal(sale.dpp_amount)
            today_sales_hpp_total += to_decimal(
                sale.total_hpp if sale.total_hpp is not None else ZERO_MONEY
            )
            paid_part = min(max(to_decimal(sale.paid_amount), ZERO_MONEY), grand)
            debt_part = max(to_decimal(sale.remaining_debt), ZERO_MONEY)
            today_sales_paid_total += paid_part
            today_sales_debt_total += debt_part

    # 2. Pemasukan Non-POS (4103..4109, kecualikan 3101 tambahan modal pemilik)
    inc_stmt = select(OperationalIncome).where(
        OperationalIncome.tenant_id == tenant_id,
        OperationalIncome.income_date >= start_7d,
        OperationalIncome.income_date <= today_wib,
    )
    if branch_public_id:
        inc_stmt = inc_stmt.where(OperationalIncome.branch_id == branch_public_id)
    inc_rows = db.execute(inc_stmt).scalars().all()

    today_other_income = ZERO_MONEY
    today_inc_public_ids: List[str] = []
    for inc in inc_rows:
        if inc.category_account_code == "3101":
            continue
        amt = to_decimal(inc.amount)
        if inc.income_date in daily_income:
            daily_income[inc.income_date] += amt
            daily_income_wizard[inc.income_date] += amt
        if inc.income_date == today_wib:
            today_other_income += amt
            today_inc_public_ids.append(inc.public_id)

    today_other_income_cogs = ZERO_MONEY
    if today_inc_public_ids:
        cogs_inc_row = db.execute(
            select(func.coalesce(func.sum(InventoryMovement.total_cost), 0)).where(
                InventoryMovement.tenant_id == tenant_id,
                InventoryMovement.reference_type == "operational_income",
                InventoryMovement.movement_type == "sale_out",
                InventoryMovement.reference_id.in_(today_inc_public_ids),
            )
        ).scalar_one()
        today_other_income_cogs = to_decimal(cogs_inc_row)

    # 3. Pengeluaran Operasional (kecualikan setor titipan ongkir pass-through 2103)
    exp_stmt = select(OperationalExpense).where(
        OperationalExpense.tenant_id == tenant_id,
        OperationalExpense.expense_date >= start_7d,
        OperationalExpense.expense_date <= today_wib,
    )
    if branch_public_id:
        exp_stmt = exp_stmt.where(OperationalExpense.branch_id == branch_public_id)
    exp_rows = db.execute(exp_stmt).scalars().all()

    for exp in exp_rows:
        if exp.category_account_code == "2103":
            continue
        amt = to_decimal(exp.amount)
        if exp.expense_date in daily_expense:
            daily_expense[exp.expense_date] += amt
            daily_expense_wizard[exp.expense_date] += amt

    # 4. Tagihan Tetap non-cancelled (pemasukan/pengeluaran terbit dalam 7 hari)
    rec_inv_stmt = select(RecurringInvoice).where(
        RecurringInvoice.tenant_id == tenant_id,
        RecurringInvoice.status != "cancelled",
        RecurringInvoice.issue_date >= start_7d,
        RecurringInvoice.issue_date <= today_wib,
    )
    if branch_public_id:
        rec_inv_stmt = rec_inv_stmt.where(RecurringInvoice.branch_id == branch_public_id)
    rec_inv_rows = db.execute(rec_inv_stmt).scalars().all()

    today_rec_income = ZERO_MONEY
    today_rec_expense = ZERO_MONEY
    for inv in rec_inv_rows:
        amt = to_decimal(inv.grand_total)
        if inv.invoice_type == "income" and inv.issue_date in daily_income:
            daily_income[inv.issue_date] += amt
            daily_income_invoice[inv.issue_date] += amt
            if inv.issue_date == today_wib:
                today_rec_income += amt
        elif inv.invoice_type == "expense" and inv.issue_date in daily_expense:
            daily_expense[inv.issue_date] += amt
            daily_expense_invoice[inv.issue_date] += amt
            if inv.issue_date == today_wib:
                today_rec_expense += amt

    # 4b. Tagihan Pelanggan (sekali bayar & rutin/bulanan) — pemasukan akrual saat terbit.
    # Anti-double-count: CustomerInvoice TIDAK membuat OperationalIncome (jurnalnya
    # akrual 4101/4103 saat terbit), dan berbeda dari RecurringInvoice keuangan di atas.
    # Baris master rutin adalah tagihan pertama yang nyata; baris anak siklus berikutnya
    # masing-masing adalah tagihan tersendiri, jadi semua baris non-cancelled dihitung.
    cust_inv_stmt = select(CustomerInvoice).where(
        CustomerInvoice.tenant_id == tenant_id,
        CustomerInvoice.status != "cancelled",
        CustomerInvoice.invoice_date >= start_7d,
        CustomerInvoice.invoice_date <= today_wib,
    )
    if branch_public_id:
        cust_inv_stmt = cust_inv_stmt.where(CustomerInvoice.branch_id == branch_public_id)
    cust_inv_rows = db.execute(cust_inv_stmt).scalars().all()

    today_cust_inv_income = ZERO_MONEY
    today_cust_inv_recurring_income = ZERO_MONEY
    today_cust_inv_one_time_income = ZERO_MONEY
    today_cust_inv_count = 0
    today_cust_inv_public_ids: List[str] = []
    for cinv in cust_inv_rows:
        amt = to_decimal(cinv.total_amount)
        if cinv.invoice_date in daily_income:
            daily_income[cinv.invoice_date] += amt
            daily_income_invoice[cinv.invoice_date] += amt
        if cinv.invoice_date == today_wib:
            today_cust_inv_income += amt
            today_cust_inv_count += 1
            today_cust_inv_public_ids.append(cinv.public_id)
            if cinv.billing_mode == "recurring":
                today_cust_inv_recurring_income += amt
            else:
                today_cust_inv_one_time_income += amt

    # HPP barang tagihan pelanggan hari ini (sale_out berreferensi customer_invoice)
    today_cust_inv_cogs = ZERO_MONEY
    if today_cust_inv_public_ids:
        cogs_cust_row = db.execute(
            select(func.coalesce(func.sum(InventoryMovement.total_cost), 0)).where(
                InventoryMovement.tenant_id == tenant_id,
                InventoryMovement.reference_type == "customer_invoice",
                InventoryMovement.movement_type == "sale_out",
                InventoryMovement.reference_id.in_(today_cust_inv_public_ids),
            )
        ).scalar_one()
        today_cust_inv_cogs = to_decimal(cogs_cust_row)

    # 5. Pembayaran Pajak dikonfirmasi pada jendela 7 hari
    tax_stmt = select(TaxRecord).where(
        TaxRecord.tenant_id == tenant_id,
        TaxRecord.is_paid.is_(True),
        TaxRecord.paid_at.is_not(None),
        TaxRecord.paid_at >= dt_lower_utc,
        TaxRecord.paid_at < dt_upper_utc,
    )
    if branch_public_id:
        tax_stmt = tax_stmt.where(TaxRecord.branch_id == branch_public_id)
    for tax_rec in db.execute(tax_stmt).scalars().all():
        if tax_rec.paid_at is None:
            continue
        paid_day = _dt_to_wib_date(tax_rec.paid_at)
        if paid_day in daily_expense:
            tax_amt = to_decimal(
                tax_rec.paid_amount if tax_rec.paid_amount is not None else tax_rec.tax_due_amount
            )
            daily_expense[paid_day] += tax_amt
            # Pajak terkonfirmasi dibayar = pengeluaran operasional keuangan (bucket Wizard)
            daily_expense_wizard[paid_day] += tax_amt

    # 6. Cash Inflow hari ini (yang benar-benar masuk tunai/rekening, bebas piutang belum dibayar)
    recv_pay_stmt = select(ReceivablePayment).where(
        ReceivablePayment.tenant_id == tenant_id,
        ReceivablePayment.payment_date >= dt_lower_utc,
        ReceivablePayment.payment_date < dt_upper_utc,
    )
    if branch_public_id:
        recv_pay_stmt = recv_pay_stmt.where(ReceivablePayment.branch_id == branch_public_id)

    today_recv_collected = ZERO_MONEY
    for rp in db.execute(recv_pay_stmt).scalars().all():
        if _dt_to_wib_date(rp.payment_date) == today_wib:
            today_recv_collected += to_decimal(rp.amount)

    rec_paid_today_stmt = select(RecurringInvoice).where(
        RecurringInvoice.tenant_id == tenant_id,
        RecurringInvoice.invoice_type == "income",
        RecurringInvoice.status == "paid",
        RecurringInvoice.paid_at.is_not(None),
        RecurringInvoice.paid_at >= dt_lower_utc,
        RecurringInvoice.paid_at < dt_upper_utc,
    )
    if branch_public_id:
        rec_paid_today_stmt = rec_paid_today_stmt.where(
            RecurringInvoice.branch_id == branch_public_id
        )
    today_rec_cash = ZERO_MONEY
    for paid_inv in db.execute(rec_paid_today_stmt).scalars().all():
        if paid_inv.paid_at is not None and _dt_to_wib_date(paid_inv.paid_at) == today_wib:
            today_rec_cash += to_decimal(paid_inv.grand_total)

    # Uang diterima hari ini dari pembayaran tagihan pelanggan (termasuk bayar awal/DP
    # saat tagihan dibuat, yang tercatat sebagai baris CustomerInvoicePayment).
    cust_pay_stmt = (
        select(CustomerInvoicePayment, CustomerInvoice.billing_mode)
        .join(CustomerInvoice, CustomerInvoice.id == CustomerInvoicePayment.invoice_id)
        .where(
            CustomerInvoicePayment.tenant_id == tenant_id,
            CustomerInvoice.tenant_id == tenant_id,
            CustomerInvoicePayment.payment_date == today_wib,
        )
    )
    if branch_public_id:
        cust_pay_stmt = cust_pay_stmt.where(
            CustomerInvoicePayment.branch_id == branch_public_id
        )
    today_cust_inv_cash = ZERO_MONEY
    for pay_row, pay_billing_mode in db.execute(cust_pay_stmt).all():
        today_cust_inv_cash += to_decimal(pay_row.amount_received)

    today_cash_inflow = _quantize_money(
        today_sales_paid_total
        + today_recv_collected
        + today_other_income
        + today_rec_cash
        + today_cust_inv_cash
    )

    today_transactions_total = _quantize_money(today_transactions_total)
    today_sales_paid_total = _quantize_money(today_sales_paid_total)
    today_sales_debt_total = _quantize_money(today_sales_debt_total)

    today_income_total = _quantize_money(daily_income[today_wib])
    today_expense_total = _quantize_money(daily_expense[today_wib])
    today_net_result = _quantize_money(today_income_total - today_expense_total)

    today_net_status = _classify_profit_status(today_net_result)

    # Gross Profit / Rugi Kotor Hari Ini (Pendapatan/Penjualan Kotor - HPP Item Terjual)
    today_gross_revenue_total = _quantize_money(
        today_sales_dpp_total + today_other_income + today_rec_income + today_cust_inv_income
    )
    today_cogs_total = _quantize_money(
        today_sales_hpp_total + today_other_income_cogs + today_cust_inv_cogs
    )
    today_gross_profit = _quantize_money(today_gross_revenue_total - today_cogs_total)
    today_gross_status = _classify_profit_status(today_gross_profit)

    # Gross Profit / Rugi Kotor Sepanjang Masa (Seluruh histori transaksi non-retur milik tenant_id aktif)
    all_sales_stmt = select(
        func.coalesce(func.sum(SalesTransaction.dpp_amount), 0),
        func.coalesce(func.sum(SalesTransaction.total_hpp), 0),
    ).where(
        SalesTransaction.tenant_id == tenant_id,
        or_(
            SalesTransaction.transaction_kind.is_(None),
            SalesTransaction.transaction_kind != "return",
        ),
    )
    if branch_public_id:
        all_sales_stmt = all_sales_stmt.where(SalesTransaction.branch_id == branch_public_id)
    all_sales_dpp_raw, all_sales_hpp_raw = db.execute(all_sales_stmt).one()
    all_sales_dpp = to_decimal(all_sales_dpp_raw)
    all_sales_hpp = to_decimal(all_sales_hpp_raw)

    all_inc_stmt = select(
        func.coalesce(func.sum(OperationalIncome.amount), 0)
    ).where(
        OperationalIncome.tenant_id == tenant_id,
        OperationalIncome.category_account_code != "3101",
    )
    if branch_public_id:
        all_inc_stmt = all_inc_stmt.where(OperationalIncome.branch_id == branch_public_id)
    all_other_income = to_decimal(db.execute(all_inc_stmt).scalar_one())

    all_inc_cogs_stmt = select(
        func.coalesce(func.sum(InventoryMovement.total_cost), 0)
    ).where(
        InventoryMovement.tenant_id == tenant_id,
        InventoryMovement.reference_type == "operational_income",
        InventoryMovement.movement_type == "sale_out",
    )
    if branch_public_id:
        branch_inc_ids = select(OperationalIncome.public_id).where(
            OperationalIncome.tenant_id == tenant_id,
            OperationalIncome.branch_id == branch_public_id,
        )
        all_inc_cogs_stmt = all_inc_cogs_stmt.where(
            InventoryMovement.reference_id.in_(branch_inc_ids)
        )
    all_other_income_cogs = to_decimal(db.execute(all_inc_cogs_stmt).scalar_one())

    all_rec_stmt = select(
        func.coalesce(func.sum(RecurringInvoice.grand_total), 0)
    ).where(
        RecurringInvoice.tenant_id == tenant_id,
        RecurringInvoice.invoice_type == "income",
        RecurringInvoice.status != "cancelled",
    )
    if branch_public_id:
        all_rec_stmt = all_rec_stmt.where(RecurringInvoice.branch_id == branch_public_id)
    all_rec_income = to_decimal(db.execute(all_rec_stmt).scalar_one())

    all_cust_inv_stmt = select(
        func.coalesce(func.sum(CustomerInvoice.total_amount), 0)
    ).where(
        CustomerInvoice.tenant_id == tenant_id,
        CustomerInvoice.status != "cancelled",
    )
    if branch_public_id:
        all_cust_inv_stmt = all_cust_inv_stmt.where(
            CustomerInvoice.branch_id == branch_public_id
        )
    all_cust_inv_income = to_decimal(db.execute(all_cust_inv_stmt).scalar_one())

    all_cust_cogs_stmt = select(
        func.coalesce(func.sum(InventoryMovement.total_cost), 0)
    ).where(
        InventoryMovement.tenant_id == tenant_id,
        InventoryMovement.reference_type == "customer_invoice",
        InventoryMovement.movement_type == "sale_out",
    )
    if branch_public_id:
        cust_inv_branch_ids = select(CustomerInvoice.public_id).where(
            CustomerInvoice.tenant_id == tenant_id,
            CustomerInvoice.branch_id == branch_public_id,
        )
        all_cust_cogs_stmt = all_cust_cogs_stmt.where(
            InventoryMovement.reference_id.in_(cust_inv_branch_ids)
        )
    all_cust_inv_cogs = to_decimal(db.execute(all_cust_cogs_stmt).scalar_one())

    # Sisa tagihan pelanggan belum dibayar (ditampilkan sebagai rincian kartu piutang,
    # terpisah dari total piutang POS agar kontrak kartu lama tidak berubah).
    inv_rem_stmt = select(
        func.coalesce(func.sum(CustomerInvoice.remaining_amount), 0)
    ).where(
        CustomerInvoice.tenant_id == tenant_id,
        CustomerInvoice.status != "cancelled",
    )
    if branch_public_id:
        inv_rem_stmt = inv_rem_stmt.where(CustomerInvoice.branch_id == branch_public_id)
    invoice_receivables_total = _quantize_money(
        to_decimal(db.execute(inv_rem_stmt).scalar_one())
    )

    all_time_revenue_total = _quantize_money(
        all_sales_dpp + all_other_income + all_rec_income + all_cust_inv_income
    )
    all_time_cogs_total = _quantize_money(
        all_sales_hpp + all_other_income_cogs + all_cust_inv_cogs
    )
    all_time_gross_profit = _quantize_money(all_time_revenue_total - all_time_cogs_total)
    all_time_gross_status = _classify_profit_status(all_time_gross_profit)

    # 7. Total Piutang Pelanggan Aktif & Status Jatuh Tempo (non-retur)
    debt_stmt = select(SalesTransaction).where(
        SalesTransaction.tenant_id == tenant_id,
        or_(
            SalesTransaction.transaction_kind.is_(None),
            SalesTransaction.transaction_kind != "return",
        ),
        SalesTransaction.remaining_debt > ZERO_MONEY,
    )
    if branch_public_id:
        debt_stmt = debt_stmt.where(SalesTransaction.branch_id == branch_public_id)

    total_receivables_debt = ZERO_MONEY
    debt_customer_keys: Set[str] = set()
    overdue_customer_keys: Set[str] = set()

    for debt_sale in db.execute(debt_stmt).scalars().all():
        rem = max(to_decimal(debt_sale.remaining_debt), ZERO_MONEY)
        if rem <= ZERO_MONEY:
            continue
        total_receivables_debt += rem
        if debt_sale.customer_id is not None:
            ckey = f"cid:{debt_sale.customer_id}"
        else:
            norm = normalize_customer_name(debt_sale.customer_name)
            ckey = f"name:{norm}" if norm else f"sale:{debt_sale.public_id}"
        debt_customer_keys.add(ckey)
        if debt_sale.due_date is not None and debt_sale.due_date < today_wib:
            overdue_customer_keys.add(ckey)

    total_receivables_debt = _quantize_money(total_receivables_debt)
    receivable_customers_count = len(debt_customer_keys)
    overdue_customers_count = len(overdue_customer_keys)

    # 8. Akumulasi Tanggungan Per Bulan (Pengeluaran Tetap Bulanan Aktif)
    monthly_fixed_obligations_total, active_fixed_expense_count = compute_monthly_fixed_obligation(
        db,
        tenant_id,
        branch_public_id=branch_public_id,
    )

    # 9. Catatan Praktis Hari Ini
    attention_notes: List[str] = []
    if overdue_customers_count > 0:
        attention_notes.append(
            f"Ada {overdue_customers_count} pelanggan dengan piutang lewat jatuh tempo; segera ingatkan atau buka Detail Piutang."
        )
    elif receivable_customers_count > 0:
        attention_notes.append(
            f"Masih ada {receivable_customers_count} pelanggan dengan sisa piutang aktif."
        )

    if today_expense_total > today_income_total and (today_expense_total > ZERO_MONEY):
        attention_notes.append(
            "Pengeluaran hari ini lebih besar daripada pemasukan; cek rincian biaya harian atau arus kas."
        )
    elif today_transactions_count == 0 and today_income_total == ZERO_MONEY:
        attention_notes.append(
            "Belum ada transaksi penjualan hari ini. Mulai catat lewat POS Kasir atau Wizard Harian."
        )

    if monthly_fixed_obligations_total > ZERO_MONEY:
        attention_notes.append(
            f"Sisihkan kas untuk {active_fixed_expense_count} jadwal tanggungan tetap bulanan."
        )

    if not attention_notes:
        attention_notes.append(
            "Operasional hari ini aman: arus kas terkendali dan belum ada piutang jatuh tempo."
        )

    # 10. Deret 7 Hari Terakhir
    series: List[DashboardDailySeriesPoint] = []
    for day in days_list:
        inc_val = _quantize_money(daily_income[day])
        exp_val = _quantize_money(daily_expense[day])
        net_val = _quantize_money(inc_val - exp_val)
        series.append(
            DashboardDailySeriesPoint(
                date=day,
                label=_format_day_label(day),
                income=inc_val,
                expense=exp_val,
                net=net_val,
            )
        )

    # Rekap gabungan minggu berjalan (Senin WIB s.d. hari ini; selalu di dalam jendela 7 hari)
    week_start_wib = today_wib - timedelta(days=today_wib.weekday())
    week_days: List[date] = [d for d in days_list if d >= week_start_wib]

    def _sum_week(source: Dict[date, Decimal]) -> Decimal:
        return _quantize_money(sum((source[d] for d in week_days), ZERO_MONEY))

    week_income_pos_total = _sum_week(daily_income_pos)
    week_income_wizard_total = _sum_week(daily_income_wizard)
    week_income_invoice_total = _sum_week(daily_income_invoice)
    week_expense_pos_total = _sum_week(daily_expense_pos)
    week_expense_wizard_total = _sum_week(daily_expense_wizard)
    week_expense_invoice_total = _sum_week(daily_expense_invoice)
    week_income_total = _sum_week(daily_income)
    week_expense_total = _sum_week(daily_expense)

    receipt_payments = get_customer_invoice_summary(
        db,
        tenant_id=tenant_id,
        branch_public_id=branch_public_id,
    )

    analytics_buckets = build_finance_analytics_report(
        db,
        tenant_id,
        can_view_cost=can_view_cost,
        page=1,
        page_size=10,
        days="all",
        transaction_filter="all",
        branch_public_id=branch_public_id,
        reference_date=today_wib,
    )

    return DashboardOwnerSummaryResponse(
        today_date=today_wib,
        branch_public_id=branch_public_id,
        today_transactions_count=today_transactions_count,
        today_transactions_total=today_transactions_total,
        today_cash_inflow=today_cash_inflow,
        today_sales_paid_total=today_sales_paid_total,
        today_sales_debt_total=today_sales_debt_total,
        today_income_total=today_income_total,
        today_expense_total=today_expense_total,
        today_net_result=today_net_result,
        today_net_status=today_net_status,
        today_cogs_total=today_cogs_total,
        today_gross_revenue_total=today_gross_revenue_total,
        today_gross_profit=today_gross_profit,
        today_gross_status=today_gross_status,
        all_time_revenue_total=all_time_revenue_total,
        all_time_cogs_total=all_time_cogs_total,
        all_time_gross_profit=all_time_gross_profit,
        all_time_gross_status=all_time_gross_status,
        today_customer_invoice_income=_quantize_money(today_cust_inv_income),
        today_customer_invoice_recurring_income=_quantize_money(
            today_cust_inv_recurring_income
        ),
        today_customer_invoice_one_time_income=_quantize_money(
            today_cust_inv_one_time_income
        ),
        today_customer_invoice_count=today_cust_inv_count,
        today_customer_invoice_cash=_quantize_money(today_cust_inv_cash),
        today_customer_invoice_cogs=_quantize_money(today_cust_inv_cogs),
        today_recurring_invoice_income=_quantize_money(today_rec_income),
        today_recurring_invoice_expense=_quantize_money(today_rec_expense),
        invoice_receivables_total=invoice_receivables_total,
        today_income_pos=_quantize_money(daily_income_pos[today_wib]),
        today_income_wizard=_quantize_money(daily_income_wizard[today_wib]),
        today_income_invoice=_quantize_money(daily_income_invoice[today_wib]),
        today_expense_pos=_quantize_money(daily_expense_pos[today_wib]),
        today_expense_wizard=_quantize_money(daily_expense_wizard[today_wib]),
        today_expense_invoice=_quantize_money(daily_expense_invoice[today_wib]),
        week_start_date=week_start_wib,
        week_income_pos=week_income_pos_total,
        week_income_wizard=week_income_wizard_total,
        week_income_invoice=week_income_invoice_total,
        week_income_total=week_income_total,
        week_expense_pos=week_expense_pos_total,
        week_expense_wizard=week_expense_wizard_total,
        week_expense_invoice=week_expense_invoice_total,
        week_expense_total=week_expense_total,
        total_receivables_debt=total_receivables_debt,
        receivable_customers_count=receivable_customers_count,
        overdue_customers_count=overdue_customers_count,
        monthly_fixed_obligations_total=monthly_fixed_obligations_total,
        active_fixed_expense_count=active_fixed_expense_count,
        attention_notes=attention_notes,
        last_7_days_series=series,
        receipt_payments=receipt_payments,
        can_view_cost=can_view_cost,
        bucket_summary=analytics_buckets.bucket_summary,
        analytic_items_bucket=analytics_buckets.analytic_items_bucket,
        return_items_bucket=analytics_buckets.return_items_bucket,
    )


def build_owner_dashboard_summary(
    db: Session,
    tenant_id: str,
    *,
    can_view_cost: bool = True,
    branch_public_id: Optional[str] = None,
    reference_date: Optional[date] = None,
) -> DashboardOwnerSummaryResponse:
    """Ringkasan owner dengan cache TTL singkat per tenant (TASK_129).

    Entri diinvalidasi otomatis setelah commit mutasi data terkait pada proses
    yang sama (event sesi di atas); TTL 20 detik menjadi penyangga antar-worker.
    Kunci cache selalu menyertakan tenant_id, cabang, can_view_cost & tanggal.
    """
    reference_day = reference_date or _wib_today()
    cache_key = _summary_cache_key(tenant_id, branch_public_id, can_view_cost, reference_day)
    now_utc = datetime.now(timezone.utc)
    with _SUMMARY_CACHE_LOCK:
        cached = _SUMMARY_CACHE.get(cache_key)
        if cached is not None:
            cached_at, cached_value = cached
            if (now_utc - cached_at).total_seconds() < SUMMARY_CACHE_TTL_SECONDS:
                return cached_value
            del _SUMMARY_CACHE[cache_key]

    fresh_value = _build_owner_dashboard_summary_uncached(
        db,
        tenant_id,
        can_view_cost=can_view_cost,
        branch_public_id=branch_public_id,
        reference_date=reference_date,
    )
    with _SUMMARY_CACHE_LOCK:
        _SUMMARY_CACHE[cache_key] = (now_utc, fresh_value)
    return fresh_value
