from datetime import date, datetime, time, timedelta, timezone
from decimal import Decimal, ROUND_HALF_UP
from typing import Dict, List, Literal, Optional, Tuple

from sqlalchemy import func, select
from sqlalchemy.orm import Session, selectinload

from app.models.accounting import ChartOfAccount, JournalEntry, JournalLine
from app.models.branch import Branch
from app.models.core_operations import (
    InventoryMovement,
    OperationalExpense,
    OperationalIncome,
    ReceivablePayment,
    SalesTransaction,
    TaxRecord,
)
from app.models.customer_invoice import CustomerInvoice, CustomerInvoicePayment
from app.models.customer_recurring import Customer, RecurringInvoice
from app.models.stock_opname import StockOpnameSession
from app.schemas.practical_finance_schema import (
    PracticalChartPoint,
    PracticalFinanceReportResponse,
    PracticalMetricCard,
    PracticalMetricDetailItem,
)
from app.services.accounting_service import MONEY_QUANT, ZERO_MONEY, ensure_tenant_coa, to_decimal
from app.services.date_utils import format_tanggal_id
from app.services.inventory_service import compute_tenant_stock_cards
from app.services.security_utils import ensure_utc

WIB_TZ = timezone(timedelta(hours=7))
ID_MONTH_NAMES: Tuple[str, ...] = (
    "Januari",
    "Februari",
    "Maret",
    "April",
    "Mei",
    "Juni",
    "Juli",
    "Agustus",
    "September",
    "Oktober",
    "November",
    "Desember",
)


def _q2(val: Decimal) -> Decimal:
    return val.quantize(MONEY_QUANT, rounding=ROUND_HALF_UP)


def _wib_today() -> date:
    return datetime.now(WIB_TZ).date()


def _dt_to_wib_date(dt: datetime) -> date:
    utc_dt = ensure_utc(dt)
    if utc_dt is None:
        return _wib_today()
    return utc_dt.astimezone(WIB_TZ).date()


def _fmt_rp(val: Decimal) -> str:
    q = _q2(val)
    sign = "-" if q < ZERO_MONEY else ""
    abs_q = abs(q)
    whole = int(abs_q)
    frac = int((abs_q - Decimal(whole)) * Decimal("100"))
    whole_str = f"{whole:,}".replace(",", ".")
    if frac > 0:
        return f"{sign}Rp {whole_str},{frac:02d}"
    return f"{sign}Rp {whole_str}"


MAX_CUSTOM_RANGE_DAYS = 366


def resolve_practical_period_dates(
    period: Literal["today", "month"],
    reference_date: Optional[date] = None,
    date_from: Optional[date] = None,
    date_to: Optional[date] = None,
) -> Tuple[date, date, str]:
    if date_from is not None and date_to is not None:
        if date_to < date_from:
            raise ValueError(
                "Sampai Tanggal lebih awal daripada Dari Tanggal. "
                "Periksa kembali rentang tanggalnya."
            )
        total_days = (date_to - date_from).days + 1
        if total_days > MAX_CUSTOM_RANGE_DAYS:
            raise ValueError(
                "Rentang tanggal terlalu panjang (maksimal %d hari). "
                "Persempit rentang tanggalnya." % MAX_CUSTOM_RANGE_DAYS
            )
        return (
            date_from,
            date_to,
            "Rentang Pilihan (%s – %s)"
            % (format_tanggal_id(date_from), format_tanggal_id(date_to)),
        )
    ref_day = reference_date or _wib_today()
    if period == "today":
        return ref_day, ref_day, f"Hari Ini ({format_tanggal_id(ref_day)})"
    start_day = ref_day.replace(day=1)
    if ref_day.month == 12:
        next_month = ref_day.replace(year=ref_day.year + 1, month=1, day=1)
    else:
        next_month = ref_day.replace(month=ref_day.month + 1, day=1)
    month_last = next_month - timedelta(days=1)
    end_day = ref_day
    month_label = f"{ID_MONTH_NAMES[ref_day.month - 1]} {ref_day.year}"
    return start_day, end_day, f"Bulan Ini ({month_label})"


def build_practical_finance_report(
    db: Session,
    tenant_id: str,
    *,
    period: Literal["today", "month"] = "today",
    branch_public_id: Optional[str] = None,
    branch_name: Optional[str] = None,
    reference_date: Optional[date] = None,
    can_view_cost: bool = True,
    date_from: Optional[date] = None,
    date_to: Optional[date] = None,
) -> PracticalFinanceReportResponse:
    """
    Hitung Laporan Keuangan Praktis untuk petani/bos (Hari Ini / Bulan Ini / Rentang Pilihan)
    dengan Decimal(18,2), alasan/keterangan ringkas per kartu, rincian klik-buka,
    grafik konsisten, & isolasi tenant_id. Bila date_from & date_to diisi, rentang
    pilihan menggantikan periode today/month (validasi di controller + ValueError di sini).
    """
    start_date, end_date, period_label = resolve_practical_period_dates(
        period, reference_date=reference_date, date_from=date_from, date_to=date_to
    )
    effective_period: Literal["today", "month", "custom"] = (
        "custom" if (date_from is not None and date_to is not None) else period
    )
    clean_branch = branch_public_id.strip() if branch_public_id and branch_public_id.strip() else None
    display_branch_name = (
        branch_name.strip()
        if branch_name and branch_name.strip()
        else "Semua Cabang / Outlet"
    )

    dt_lower_utc = (
        datetime.combine(start_date - timedelta(days=1), time(0, 0), tzinfo=WIB_TZ)
        .astimezone(timezone.utc)
        .replace(tzinfo=None)
    )
    dt_upper_utc = (
        datetime.combine(end_date + timedelta(days=2), time(0, 0), tzinfo=WIB_TZ)
        .astimezone(timezone.utc)
        .replace(tzinfo=None)
    )

    total_days = (end_date - start_date).days + 1
    days_list: List[date] = [start_date + timedelta(days=i) for i in range(max(1, total_days))]
    daily_rev: Dict[date, Decimal] = {d: ZERO_MONEY for d in days_list}
    daily_cogs: Dict[date, Decimal] = {d: ZERO_MONEY for d in days_list}
    daily_exp: Dict[date, Decimal] = {d: ZERO_MONEY for d in days_list}
    daily_opname_loss: Dict[date, Decimal] = {d: ZERO_MONEY for d in days_list}
    daily_cash_in: Dict[date, Decimal] = {d: ZERO_MONEY for d in days_list}
    daily_cash_out: Dict[date, Decimal] = {d: ZERO_MONEY for d in days_list}

    # Preload map pelanggan tenant untuk keterangan nama
    cust_rows = db.execute(
        select(Customer.id, Customer.name).where(Customer.tenant_id == tenant_id)
    ).all()
    cust_name_map: Dict[int, str] = {int(cid): str(cname) for cid, cname in cust_rows}

    # 1. POS / Penjualan Kasir dalam jendela periode
    sales_stmt = (
        select(SalesTransaction)
        .options(selectinload(SalesTransaction.items))
        .where(
            SalesTransaction.tenant_id == tenant_id,
            SalesTransaction.sale_date >= dt_lower_utc,
            SalesTransaction.sale_date < dt_upper_utc,
        )
    )
    if clean_branch:
        sales_stmt = sales_stmt.where(SalesTransaction.branch_id == clean_branch)
    sales_rows = db.execute(sales_stmt.order_by(SalesTransaction.sale_date.desc(), SalesTransaction.id.desc())).scalars().all()

    sale_ids_in_period = [s.id for s in sales_rows]
    recv_sum_by_sale: Dict[int, Decimal] = {}
    if sale_ids_in_period:
        rp_agg = db.execute(
            select(ReceivablePayment.sale_id, func.coalesce(func.sum(ReceivablePayment.amount), 0))
            .where(
                ReceivablePayment.tenant_id == tenant_id,
                ReceivablePayment.sale_id.in_(sale_ids_in_period),
            )
            .group_by(ReceivablePayment.sale_id)
        ).all()
        for sid, s_amt in rp_agg:
            recv_sum_by_sale[int(sid)] = to_decimal(s_amt)

    revenue_details: List[PracticalMetricDetailItem] = []
    profit_driver_map: Dict[str, Decimal] = {}
    below_cost_items: List[PracticalMetricDetailItem] = []
    below_cost_loss_total = ZERO_MONEY
    new_debt_details: List[PracticalMetricDetailItem] = []

    sales_revenue_total = ZERO_MONEY
    sales_cogs_total = ZERO_MONEY
    sales_new_debt_total = ZERO_MONEY
    sales_cash_initial_total = ZERO_MONEY

    for sale in sales_rows:
        wib_day = _dt_to_wib_date(sale.sale_date)
        if wib_day < start_date or wib_day > end_date:
            continue

        dpp = to_decimal(sale.dpp_amount)
        grand = to_decimal(sale.grand_total)
        hpp = to_decimal(sale.total_hpp)
        later_paid = recv_sum_by_sale.get(sale.id, ZERO_MONEY)
        total_paid_now = min(max(to_decimal(sale.paid_amount), ZERO_MONEY), grand)
        initial_paid = max(ZERO_MONEY, total_paid_now - later_paid)
        debt_created = max(ZERO_MONEY, grand - initial_paid)

        sales_revenue_total += dpp
        sales_cogs_total += hpp
        sales_cash_initial_total += initial_paid
        sales_new_debt_total += debt_created

        daily_rev[wib_day] += dpp
        daily_cogs[wib_day] += hpp
        daily_cash_in[wib_day] += initial_paid

        item_names = ", ".join(it.item_name for it in (sale.items or [])[:3]) or "Penjualan Kasir"
        revenue_details.append(
            PracticalMetricDetailItem(
                label=f"{sale.invoice_number} — {sale.customer_name}",
                sublabel=f"{format_tanggal_id(wib_day)} · {item_names}",
                amount=_q2(dpp),
                note="Penjualan POS",
            )
        )
        if debt_created > ZERO_MONEY:
            new_debt_details.append(
                PracticalMetricDetailItem(
                    label=f"{sale.customer_name} ({sale.invoice_number})",
                    sublabel=f"{format_tanggal_id(wib_day)} · Nota Kasir",
                    amount=_q2(debt_created),
                    note=f"Sisa saat ini {_fmt_rp(to_decimal(sale.remaining_debt))}",
                )
            )

        for it in sale.items or []:
            sub_p = to_decimal(it.subtotal_price)
            sub_h = to_decimal(it.subtotal_hpp)
            margin = sub_p - sub_h
            profit_driver_map[it.item_name] = profit_driver_map.get(it.item_name, ZERO_MONEY) + margin
            if sub_h > ZERO_MONEY and margin < ZERO_MONEY:
                loss_part = abs(margin)
                below_cost_loss_total += loss_part
                below_cost_items.append(
                    PracticalMetricDetailItem(
                        label=f"{it.item_name} ({sale.invoice_number})",
                        sublabel=f"{format_tanggal_id(wib_day)} · Harga jual di bawah modal",
                        amount=_q2(loss_part) if can_view_cost else None,
                        note="Dijual di bawah modal" if not can_view_cost else None,
                    )
                )

    # 2. Kuitansi / Tagihan Pelanggan (`CustomerInvoice`) & Pembayarannya (`CustomerInvoicePayment`)
    inv_stmt = (
        select(CustomerInvoice)
        .options(selectinload(CustomerInvoice.items), selectinload(CustomerInvoice.payments))
        .where(
            CustomerInvoice.tenant_id == tenant_id,
            CustomerInvoice.status != "cancelled",
            CustomerInvoice.invoice_date >= start_date,
            CustomerInvoice.invoice_date <= end_date,
        )
    )
    if clean_branch:
        inv_stmt = inv_stmt.where(CustomerInvoice.branch_id == clean_branch)
    inv_rows = db.execute(inv_stmt.order_by(CustomerInvoice.invoice_date.desc(), CustomerInvoice.id.desc())).scalars().all()

    invoice_revenue_total = ZERO_MONEY
    invoice_new_debt_total = ZERO_MONEY
    invoice_cogs_total = ZERO_MONEY
    inv_public_ids: List[str] = []
    initial_invoice_payment_ids: set = set()

    for inv in inv_rows:
        inv_amt = to_decimal(inv.total_amount)
        invoice_revenue_total += inv_amt
        daily_rev[inv.invoice_date] += inv_amt
        inv_public_ids.append(inv.public_id)

        sorted_pays = sorted(inv.payments or [], key=lambda p: (p.payment_date, p.id))
        first_pay = sorted_pays[0] if sorted_pays else None
        initial_pay_amt = ZERO_MONEY
        if first_pay is not None and first_pay.payment_date == inv.invoice_date:
            initial_pay_amt = min(to_decimal(first_pay.applied_amount), inv_amt)
            initial_invoice_payment_ids.add(first_pay.id)
            daily_cash_in[inv.invoice_date] += initial_pay_amt
            sales_cash_initial_total += initial_pay_amt

        inv_debt_created = max(ZERO_MONEY, inv_amt - initial_pay_amt)
        invoice_new_debt_total += inv_debt_created
        c_name = cust_name_map.get(inv.customer_id, "Pelanggan")
        items_desc = ", ".join(it.item_name for it in (inv.items or [])[:3]) or "Tagihan Pelanggan"
        revenue_details.append(
            PracticalMetricDetailItem(
                label=f"{inv.invoice_no} — {c_name}",
                sublabel=f"{format_tanggal_id(inv.invoice_date)} · {items_desc}",
                amount=_q2(inv_amt),
                note="Kuitansi / Tagihan",
            )
        )
        if inv_debt_created > ZERO_MONEY:
            new_debt_details.append(
                PracticalMetricDetailItem(
                    label=f"{c_name} ({inv.invoice_no})",
                    sublabel=f"{format_tanggal_id(inv.invoice_date)} · Tagihan / Kuitansi",
                    amount=_q2(inv_debt_created),
                    note=f"Sisa saat ini {_fmt_rp(to_decimal(inv.remaining_amount))}",
                )
            )

    if inv_public_ids:
        inv_cogs_raw = db.execute(
            select(func.coalesce(func.sum(InventoryMovement.total_cost), 0)).where(
                InventoryMovement.tenant_id == tenant_id,
                InventoryMovement.reference_type == "customer_invoice",
                InventoryMovement.movement_type == "sale_out",
                InventoryMovement.reference_id.in_(inv_public_ids),
            )
        ).scalar_one()
        invoice_cogs_total = to_decimal(inv_cogs_raw)
        if invoice_cogs_total > ZERO_MONEY:
            daily_cogs[end_date] += invoice_cogs_total

    # 3. Pemasukan Non-POS (`OperationalIncome`, kecualikan 3101 tambahan modal pemilik)
    inc_stmt = select(OperationalIncome).where(
        OperationalIncome.tenant_id == tenant_id,
        OperationalIncome.income_date >= start_date,
        OperationalIncome.income_date <= end_date,
    )
    if clean_branch:
        inc_stmt = inc_stmt.where(OperationalIncome.branch_id == clean_branch)
    inc_rows = db.execute(inc_stmt.order_by(OperationalIncome.income_date.desc(), OperationalIncome.id.desc())).scalars().all()

    other_income_total = ZERO_MONEY
    other_income_cogs_total = ZERO_MONEY
    inc_pub_ids: List[str] = []
    for inc in inc_rows:
        if inc.category_account_code == "3101":
            continue
        amt = to_decimal(inc.amount)
        other_income_total += amt
        daily_rev[inc.income_date] += amt
        daily_cash_in[inc.income_date] += amt
        inc_pub_ids.append(inc.public_id)
        revenue_details.append(
            PracticalMetricDetailItem(
                label=inc.title,
                sublabel=f"{format_tanggal_id(inc.income_date)} · {inc.payer_name or 'Pemasukan Non-POS'}",
                amount=_q2(amt),
                note="Pemasukan Usaha",
            )
        )
        profit_driver_map[inc.title] = profit_driver_map.get(inc.title, ZERO_MONEY) + amt

    if inc_pub_ids:
        inc_cogs_raw = db.execute(
            select(func.coalesce(func.sum(InventoryMovement.total_cost), 0)).where(
                InventoryMovement.tenant_id == tenant_id,
                InventoryMovement.reference_type == "operational_income",
                InventoryMovement.movement_type == "sale_out",
                InventoryMovement.reference_id.in_(inc_pub_ids),
            )
        ).scalar_one()
        other_income_cogs_total = to_decimal(inc_cogs_raw)
        if other_income_cogs_total > ZERO_MONEY:
            daily_cogs[end_date] += other_income_cogs_total

    # 4. Pengeluaran Operasional (`OperationalExpense`, kecualikan 2103 titipan ongkir pass-through) & Pajak Terbayar
    coa_map = ensure_tenant_coa(db, tenant_id)
    exp_stmt = select(OperationalExpense).where(
        OperationalExpense.tenant_id == tenant_id,
        OperationalExpense.expense_date >= start_date,
        OperationalExpense.expense_date <= end_date,
    )
    if clean_branch:
        exp_stmt = exp_stmt.where(OperationalExpense.branch_id == clean_branch)
    exp_rows = db.execute(exp_stmt.order_by(OperationalExpense.expense_date.desc(), OperationalExpense.id.desc())).scalars().all()

    expense_details: List[PracticalMetricDetailItem] = []
    cash_out_details: List[PracticalMetricDetailItem] = []
    op_expense_total = ZERO_MONEY

    for exp in exp_rows:
        if exp.category_account_code == "2103":
            continue
        amt = to_decimal(exp.amount)
        op_expense_total += amt
        daily_exp[exp.expense_date] += amt
        daily_cash_out[exp.expense_date] += amt
        cat_name = coa_map[exp.category_account_code].name if exp.category_account_code in coa_map else exp.category_account_code
        d_item = PracticalMetricDetailItem(
            label=exp.title,
            sublabel=f"{format_tanggal_id(exp.expense_date)} · {cat_name}",
            amount=_q2(amt),
            note="Biaya Keluar",
        )
        expense_details.append(d_item)
        cash_out_details.append(d_item)

    tax_stmt = select(TaxRecord).where(
        TaxRecord.tenant_id == tenant_id,
        TaxRecord.is_paid.is_(True),
        TaxRecord.paid_at.is_not(None),
        TaxRecord.paid_at >= dt_lower_utc,
        TaxRecord.paid_at < dt_upper_utc,
    )
    if clean_branch:
        tax_stmt = tax_stmt.where(TaxRecord.branch_id == clean_branch)
    tax_expense_total = ZERO_MONEY
    for tax_rec in db.execute(tax_stmt).scalars().all():
        if tax_rec.paid_at is None:
            continue
        paid_day = _dt_to_wib_date(tax_rec.paid_at)
        if paid_day < start_date or paid_day > end_date:
            continue
        t_amt = to_decimal(tax_rec.paid_amount if tax_rec.paid_amount is not None else tax_rec.tax_due_amount)
        tax_expense_total += t_amt
        daily_exp[paid_day] += t_amt
        daily_cash_out[paid_day] += t_amt
        d_item = PracticalMetricDetailItem(
            label=f"Setor Pajak ({tax_rec.tax_type} {tax_rec.period_key})",
            sublabel=format_tanggal_id(paid_day),
            amount=_q2(t_amt),
            note="Pembayaran Pajak",
        )
        expense_details.append(d_item)
        cash_out_details.append(d_item)

    # 5. Tagihan Berulang (`RecurringInvoice`) dalam periode
    rec_stmt = select(RecurringInvoice).where(
        RecurringInvoice.tenant_id == tenant_id,
        RecurringInvoice.status != "cancelled",
    )
    if clean_branch:
        rec_stmt = rec_stmt.where(RecurringInvoice.branch_id == clean_branch)
    rec_rows = db.execute(rec_stmt).scalars().all()

    rec_income_total = ZERO_MONEY
    rec_expense_total = ZERO_MONEY
    rec_new_debt_total = ZERO_MONEY
    rec_debt_paid_total = ZERO_MONEY
    debt_paid_details: List[PracticalMetricDetailItem] = []

    for r_inv in rec_rows:
        amt = to_decimal(r_inv.grand_total)
        if start_date <= r_inv.issue_date <= end_date:
            if r_inv.invoice_type == "income":
                rec_income_total += amt
                daily_rev[r_inv.issue_date] += amt
                revenue_details.append(
                    PracticalMetricDetailItem(
                        label=f"{r_inv.title} ({r_inv.invoice_number})",
                        sublabel=f"{format_tanggal_id(r_inv.issue_date)} · Tagihan Tetap",
                        amount=_q2(amt),
                        note="Tagihan Rutin",
                    )
                )
                if r_inv.status == "unpaid" or (
                    r_inv.paid_at is not None and _dt_to_wib_date(r_inv.paid_at) > r_inv.issue_date
                ):
                    rec_new_debt_total += amt
                    new_debt_details.append(
                        PracticalMetricDetailItem(
                            label=f"{r_inv.title} ({r_inv.invoice_number})",
                            sublabel=f"{format_tanggal_id(r_inv.issue_date)} · Tagihan Rutin",
                            amount=_q2(amt),
                            note="Belum Lunas" if r_inv.status == "unpaid" else "Dibayar menyusul",
                        )
                    )
                elif r_inv.status == "paid":
                    # Lunas langsung saat terbit pada periode yang sama
                    paid_day = _dt_to_wib_date(r_inv.paid_at) if r_inv.paid_at else r_inv.issue_date
                    if start_date <= paid_day <= end_date:
                        daily_cash_in[paid_day] += amt
                        sales_cash_initial_total += amt
            elif r_inv.invoice_type == "expense":
                rec_expense_total += amt
                daily_exp[r_inv.issue_date] += amt
                expense_details.append(
                    PracticalMetricDetailItem(
                        label=f"{r_inv.title} ({r_inv.invoice_number})",
                        sublabel=f"{format_tanggal_id(r_inv.issue_date)} · Beban Rutin",
                        amount=_q2(amt),
                        note="Pengeluaran Rutin",
                    )
                )

        if r_inv.status == "paid" and r_inv.paid_at is not None:
            paid_day = _dt_to_wib_date(r_inv.paid_at)
            if start_date <= paid_day <= end_date:
                if r_inv.invoice_type == "income" and paid_day > r_inv.issue_date:
                    rec_debt_paid_total += amt
                    daily_cash_in[paid_day] += amt
                    debt_paid_details.append(
                        PracticalMetricDetailItem(
                            label=f"{r_inv.title} ({r_inv.invoice_number})",
                            sublabel=f"{format_tanggal_id(paid_day)} · Pelunasan Rutin",
                            amount=_q2(amt),
                            note="Bayar Tagihan Rutin",
                        )
                    )
                elif r_inv.invoice_type == "expense":
                    daily_cash_out[paid_day] += amt
                    cash_out_details.append(
                        PracticalMetricDetailItem(
                            label=f"{r_inv.title} ({r_inv.invoice_number})",
                            sublabel=f"{format_tanggal_id(paid_day)} · Bayar Tagihan Rutin",
                            amount=_q2(amt),
                            note="Kas Keluar",
                        )
                    )

    # 6. Pembayaran Piutang / Bayar Hutang pada periode (`ReceivablePayment` & cicilan `CustomerInvoicePayment`)
    rp_stmt = select(ReceivablePayment).where(
        ReceivablePayment.tenant_id == tenant_id,
        ReceivablePayment.payment_date >= dt_lower_utc,
        ReceivablePayment.payment_date < dt_upper_utc,
    )
    if clean_branch:
        rp_stmt = rp_stmt.where(ReceivablePayment.branch_id == clean_branch)
    rp_rows = db.execute(rp_stmt.order_by(ReceivablePayment.payment_date.desc(), ReceivablePayment.id.desc())).scalars().all()

    rp_sale_ids = list({rp.sale_id for rp in rp_rows})
    rp_sale_map: Dict[int, SalesTransaction] = {}
    if rp_sale_ids:
        for s_obj in db.execute(
            select(SalesTransaction).where(
                SalesTransaction.tenant_id == tenant_id,
                SalesTransaction.id.in_(rp_sale_ids),
            )
        ).scalars().all():
            rp_sale_map[s_obj.id] = s_obj

    recv_debt_paid_total = ZERO_MONEY
    for rp in rp_rows:
        pay_day = _dt_to_wib_date(rp.payment_date)
        if pay_day < start_date or pay_day > end_date:
            continue
        amt = to_decimal(rp.amount)
        recv_debt_paid_total += amt
        daily_cash_in[pay_day] += amt
        s_ref = rp_sale_map.get(rp.sale_id)
        lbl = f"{s_ref.customer_name} ({s_ref.invoice_number})" if s_ref else f"Nota #{rp.sale_id}"
        debt_paid_details.append(
            PracticalMetricDetailItem(
                label=lbl,
                sublabel=f"{format_tanggal_id(pay_day)} · Cicilan/Pelunasan Nota",
                amount=_q2(amt),
                note=rp.payment_method.upper(),
            )
        )

    cinv_pay_stmt = select(CustomerInvoicePayment).where(
        CustomerInvoicePayment.tenant_id == tenant_id,
        CustomerInvoicePayment.payment_date >= start_date,
        CustomerInvoicePayment.payment_date <= end_date,
    )
    if clean_branch:
        cinv_pay_stmt = cinv_pay_stmt.where(CustomerInvoicePayment.branch_id == clean_branch)
    cinv_pay_rows = db.execute(cinv_pay_stmt.order_by(CustomerInvoicePayment.payment_date.desc(), CustomerInvoicePayment.id.desc())).scalars().all()

    cinv_ids = list({cp.invoice_id for cp in cinv_pay_rows})
    cinv_map: Dict[int, CustomerInvoice] = {}
    if cinv_ids:
        for inv_obj in db.execute(
            select(CustomerInvoice).where(
                CustomerInvoice.tenant_id == tenant_id,
                CustomerInvoice.id.in_(cinv_ids),
            )
        ).scalars().all():
            cinv_map[inv_obj.id] = inv_obj

    cinv_debt_paid_total = ZERO_MONEY
    for cp in cinv_pay_rows:
        if cp.id in initial_invoice_payment_ids:
            continue
        amt = to_decimal(cp.applied_amount)
        if amt <= ZERO_MONEY:
            continue
        cinv_debt_paid_total += amt
        daily_cash_in[cp.payment_date] += amt
        inv_ref = cinv_map.get(cp.invoice_id)
        c_lbl = cust_name_map.get(cp.customer_id, "Pelanggan")
        no_lbl = inv_ref.invoice_no if inv_ref else f"Tagihan #{cp.invoice_id}"
        debt_paid_details.append(
            PracticalMetricDetailItem(
                label=f"{c_lbl} ({no_lbl})",
                sublabel=f"{format_tanggal_id(cp.payment_date)} · Bayar Tagihan/Kuitansi",
                amount=_q2(amt),
                note=(cp.payment_method_label or cp.payment_method or "Bayar"),
            )
        )

    # 7. Kerugian dari selisih Stock Opname Fisik (`total_discrepancy_value < 0`)
    opn_stmt = (
        select(StockOpnameSession)
        .options(selectinload(StockOpnameSession.items))
        .where(
            StockOpnameSession.tenant_id == tenant_id,
            StockOpnameSession.opname_date >= start_date,
            StockOpnameSession.opname_date <= end_date,
        )
    )
    if clean_branch:
        opn_stmt = opn_stmt.where(StockOpnameSession.branch_id == clean_branch)
    opn_rows = db.execute(opn_stmt).scalars().all()

    opname_loss_total = ZERO_MONEY
    opname_loss_details: List[PracticalMetricDetailItem] = []
    for sess in opn_rows:
        disc = to_decimal(sess.total_discrepancy_value)
        if disc < ZERO_MONEY:
            abs_disc = abs(disc)
            opname_loss_total += abs_disc
            daily_opname_loss[sess.opname_date] += abs_disc
            susut_items = ", ".join(
                it.item_name
                for it in (sess.items or [])
                if to_decimal(it.diff_qty) < ZERO_MONEY
            )[:60] or "Selisih Stock Opname"
            opname_source_labels = {
                "warehouse": "Gudang",
                "koi": "Katalog Koi",
                "pond": "Kolam",
            }
            opname_source_label = opname_source_labels.get(
                (sess.source_module or "").lower(),
                sess.source_module or "Gudang",
            )
            opname_loss_details.append(
                PracticalMetricDetailItem(
                    label=f"Selisih Stok ({susut_items})",
                    sublabel=f"{format_tanggal_id(sess.opname_date)} · Opname {opname_source_label}",
                    amount=_q2(abs_disc) if can_view_cost else None,
                    note=sess.notes or "Susut / hilang fisik",
                )
            )

    # 8. Total Sisa Hutang Pelanggan saat ini (live across Sales, CustomerInvoice, RecurringInvoice)
    rem_sales_stmt = select(SalesTransaction).where(
        SalesTransaction.tenant_id == tenant_id,
        SalesTransaction.remaining_debt > ZERO_MONEY,
    )
    if clean_branch:
        rem_sales_stmt = rem_sales_stmt.where(SalesTransaction.branch_id == clean_branch)
    rem_sales = db.execute(rem_sales_stmt.order_by(SalesTransaction.remaining_debt.desc())).scalars().all()

    rem_cinv_stmt = select(CustomerInvoice).where(
        CustomerInvoice.tenant_id == tenant_id,
        CustomerInvoice.status != "cancelled",
        CustomerInvoice.remaining_amount > ZERO_MONEY,
    )
    if clean_branch:
        rem_cinv_stmt = rem_cinv_stmt.where(CustomerInvoice.branch_id == clean_branch)
    rem_cinvs = db.execute(rem_cinv_stmt.order_by(CustomerInvoice.remaining_amount.desc())).scalars().all()

    rem_rec_stmt = select(RecurringInvoice).where(
        RecurringInvoice.tenant_id == tenant_id,
        RecurringInvoice.invoice_type == "income",
        RecurringInvoice.status == "unpaid",
    )
    if clean_branch:
        rem_rec_stmt = rem_rec_stmt.where(RecurringInvoice.branch_id == clean_branch)
    rem_recs = db.execute(rem_rec_stmt.order_by(RecurringInvoice.grand_total.desc())).scalars().all()

    total_remaining_debt = ZERO_MONEY
    remaining_debt_details: List[PracticalMetricDetailItem] = []
    for rs in rem_sales:
        rem = to_decimal(rs.remaining_debt)
        total_remaining_debt += rem
        remaining_debt_details.append(
            PracticalMetricDetailItem(
                label=f"{rs.customer_name} ({rs.invoice_number})",
                sublabel=f"Nota Kasir · Tempo {format_tanggal_id(rs.due_date) if rs.due_date else '-'}",
                amount=_q2(rem),
                note="Belum lunas",
            )
        )
    for ri in rem_cinvs:
        rem = to_decimal(ri.remaining_amount)
        total_remaining_debt += rem
        cname = cust_name_map.get(ri.customer_id, "Pelanggan")
        remaining_debt_details.append(
            PracticalMetricDetailItem(
                label=f"{cname} ({ri.invoice_no})",
                sublabel=f"Kuitansi · Tempo {format_tanggal_id(ri.due_date) if ri.due_date else '-'}",
                amount=_q2(rem),
                note="Belum lunas",
            )
        )
    for rr in rem_recs:
        rem = to_decimal(rr.grand_total)
        total_remaining_debt += rem
        remaining_debt_details.append(
            PracticalMetricDetailItem(
                label=f"{rr.title} ({rr.invoice_number})",
                sublabel=f"Tagihan Rutin · Tempo {format_tanggal_id(rr.due_date)}",
                amount=_q2(rem),
                note="Belum lunas",
            )
        )

    # 9. Saldo Kas & Bank (Uang Siap Pakai) dari Buku Besar COA 1101 + 1102 (fallback ke arus kas bersih jika belum ada jurnal)
    ensure_tenant_coa(db, tenant_id)
    cash_stmt = (
        select(
            ChartOfAccount.code,
            ChartOfAccount.name,
            func.coalesce(func.sum(JournalLine.debit), 0),
            func.coalesce(func.sum(JournalLine.credit), 0),
        )
        .join(JournalLine, JournalLine.account_id == ChartOfAccount.id)
        .join(JournalEntry, JournalEntry.id == JournalLine.journal_entry_id)
        .where(
            ChartOfAccount.tenant_id == tenant_id,
            JournalEntry.tenant_id == tenant_id,
            ChartOfAccount.code.in_(("1101", "1102")),
        )
    )
    if clean_branch:
        cash_stmt = cash_stmt.where(JournalEntry.branch_id == clean_branch)
    cash_rows = db.execute(cash_stmt.group_by(ChartOfAccount.code, ChartOfAccount.name)).all()

    cash_ready_balance = ZERO_MONEY
    cash_ready_details: List[PracticalMetricDetailItem] = []
    has_cash_journal = False
    for acc_code, acc_name, deb_raw, cred_raw in cash_rows:
        has_cash_journal = True
        bal = _q2(to_decimal(deb_raw) - to_decimal(cred_raw))
        cash_ready_balance += bal
        cash_ready_details.append(
            PracticalMetricDetailItem(
                label=f"{acc_name} ({acc_code})",
                sublabel="Saldo riil saat ini",
                amount=bal,
                note="Kas / Bank Siap Pakai",
            )
        )

    cash_in_period = _q2(sum(daily_cash_in.values(), ZERO_MONEY))
    cash_out_period = _q2(sum(daily_cash_out.values(), ZERO_MONEY))
    if not has_cash_journal:
        cash_ready_balance = _q2(cash_in_period - cash_out_period)
    cash_ready_details.append(
        PracticalMetricDetailItem(
            label="Uang Masuk Periode Ini",
            sublabel=period_label,
            amount=cash_in_period,
            note="Tunai, Transfer, DP & Bayar Hutang",
        )
    )
    cash_ready_details.append(
        PracticalMetricDetailItem(
            label="Uang Keluar Periode Ini",
            sublabel=period_label,
            amount=cash_out_period,
            note="Belanja operasional, gaji, & pajak",
        )
    )

    # 10. Nilai Barang di Gudang / Stok aktif saat ini
    stock_data = compute_tenant_stock_cards(
        db,
        tenant_id,
        branch_id=clean_branch,
        can_view_cost=can_view_cost,
        paginate=False,
    )
    inventory_value_total = (
        _q2(to_decimal(stock_data["total_inventory_value"]))
        if can_view_cost and stock_data.get("total_inventory_value") is not None
        else None
    )
    stock_details: List[PracticalMetricDetailItem] = []
    if can_view_cost:
        top_stock_cards = sorted(
            stock_data["items"],
            key=lambda x: to_decimal(x.get("inventory_value")),
            reverse=True,
        )[:10]
        for sc in top_stock_cards:
            stock_details.append(
                PracticalMetricDetailItem(
                    label=str(sc["item_name"]),
                    sublabel=f"{sc['category']} · Stok {sc['stock_qty']} {sc['unit_label']}",
                    amount=_q2(to_decimal(sc.get("inventory_value"))),
                    note=str(sc.get("warehouse_name") or "Gudang"),
                )
            )

    # Agregasi final presisi Decimal(18,2)
    revenue_total = _q2(
        sales_revenue_total + invoice_revenue_total + other_income_total + rec_income_total
    )
    expense_total = _q2(op_expense_total + tax_expense_total + rec_expense_total)
    cogs_total = _q2(sales_cogs_total + invoice_cogs_total + other_income_cogs_total)
    opname_loss_total = _q2(opname_loss_total)
    new_debt_total = _q2(sales_new_debt_total + invoice_new_debt_total + rec_new_debt_total)
    debt_paid_total = _q2(recv_debt_paid_total + cinv_debt_paid_total + rec_debt_paid_total)
    total_remaining_debt = _q2(total_remaining_debt)
    cash_ready_balance = _q2(cash_ready_balance)

    net_result = _q2(revenue_total - cogs_total - expense_total - opname_loss_total)
    profit_amount: Optional[Decimal] = (
        (net_result if net_result > ZERO_MONEY else ZERO_MONEY) if can_view_cost else None
    )
    loss_amount: Optional[Decimal] = (
        (abs(net_result) if net_result < ZERO_MONEY else ZERO_MONEY) if can_view_cost else None
    )

    # Susun rangkaian grafik harian pada periode terpilih
    chart_series: List[PracticalChartPoint] = []
    for d in days_list:
        d_rev = _q2(daily_rev[d])
        d_cogs = _q2(daily_cogs[d])
        d_exp = _q2(daily_exp[d])
        d_opn_loss = _q2(daily_opname_loss[d])
        d_out_total = _q2(d_exp + d_cogs + d_opn_loss) if can_view_cost else d_exp
        d_net = _q2(d_rev - d_cogs - d_exp - d_opn_loss)
        d_profit: Optional[Decimal] = (d_net if d_net > ZERO_MONEY else ZERO_MONEY) if can_view_cost else None
        d_loss: Optional[Decimal] = (abs(d_net) if d_net < ZERO_MONEY else ZERO_MONEY) if can_view_cost else None
        d_cash_net = _q2(daily_cash_in[d] - daily_cash_out[d])

        chart_series.append(
            PracticalChartPoint(
                date=d,
                label=f"{d.day:02d}/{d.month:02d}",
                income=d_rev,
                expense=d_out_total,
                profit=d_profit,
                loss=d_loss,
                cash_net=d_cash_net,
            )
        )

    # Susun keterangan/alasan praktis ramah petani untuk setiap kartu
    top_drivers = sorted(profit_driver_map.items(), key=lambda kv: kv[1], reverse=True)
    pos_drivers = [kv for kv in top_drivers if kv[1] > ZERO_MONEY][:6]
    profit_details = [
        PracticalMetricDetailItem(
            label=name,
            sublabel="Penyumbang untung utama",
            amount=_q2(val) if can_view_cost else None,
            note="Laba kotor positif",
        )
        for name, val in pos_drivers
    ]

    if not can_view_cost:
        profit_reason = "Detail modal (HPP) & laba bersih dikunci sesuai izin peran akun Anda."
        profit_highlights = ["Hubungi Pemilik / Owner bila perlu membuka rincian untung bersih."]
        loss_reason = "Rincian kerugian berbasis HPP dikunci sesuai izin peran akun Anda."
        loss_highlights = []
    elif profit_amount is not None and profit_amount > ZERO_MONEY:
        lead_names = ", ".join(nm for nm, _ in pos_drivers[:2])
        profit_reason = (
            f"Usaha untung {_fmt_rp(profit_amount)} karena pendapatan ({_fmt_rp(revenue_total)}) "
            f"lebih besar dari modal barang ({_fmt_rp(cogs_total)}) + pengeluaran ({_fmt_rp(expense_total)})."
        )
        profit_highlights = [
            f"Pendapatan {_fmt_rp(revenue_total)} dikurangi modal {_fmt_rp(cogs_total)} dan biaya {_fmt_rp(expense_total)}",
            f"Pendorong utama: {lead_names}" if lead_names else "Semua penjualan menghasilkan margin positif",
        ]
        loss_reason = "Usaha tidak mengalami rugi bersih pada periode ini."
        loss_highlights = []
        if opname_loss_total > ZERO_MONEY:
            loss_highlights.append(f"Catatan susut/selisih opname: {_fmt_rp(opname_loss_total)} (sudah memotong untung)")
        if below_cost_loss_total > ZERO_MONEY:
            loss_highlights.append(f"Waspada: ada item terjual di bawah modal senilai {_fmt_rp(below_cost_loss_total)}")
        if not loss_highlights:
            loss_highlights.append("Tidak ada pengeluaran berlebih maupun selisih stok minus.")
    elif loss_amount is not None and loss_amount > ZERO_MONEY:
        causes: List[str] = []
        if expense_total > (revenue_total - cogs_total):
            causes.append(f"biaya keluar ({_fmt_rp(expense_total)}) lebih besar dari selisih jual")
        if below_cost_loss_total > ZERO_MONEY:
            causes.append(f"ada penjualan di bawah modal ({_fmt_rp(below_cost_loss_total)})")
        if opname_loss_total > ZERO_MONEY:
            causes.append(f"susut/selisih stock opname ({_fmt_rp(opname_loss_total)})")
        if revenue_total == ZERO_MONEY and expense_total > ZERO_MONEY:
            causes = [f"ada pengeluaran {_fmt_rp(expense_total)} sementara pemasukan masih Rp 0"]
        loss_reason = (
            f"Tercatat rugi {_fmt_rp(loss_amount)} karena " + ("; ".join(causes) if causes else "beban melebihi pemasukan.")
        )
        loss_highlights = [
            f"Pendapatan {_fmt_rp(revenue_total)} vs Modal {_fmt_rp(cogs_total)} + Biaya {_fmt_rp(expense_total)}",
        ]
        if opname_loss_total > ZERO_MONEY:
            loss_highlights.append(f"Kerugian susut/hilang opname: {_fmt_rp(opname_loss_total)}")
        if below_cost_loss_total > ZERO_MONEY:
            loss_highlights.append(f"Jual di bawah modal: {_fmt_rp(below_cost_loss_total)}")

        profit_reason = "Belum ada untung bersih karena total modal & biaya periode ini masih lebih besar."
        profit_highlights = [f"Masih selisih kurang {_fmt_rp(loss_amount)} untuk balik modal."]
    else:
        profit_reason = "Belum ada transaksi untung atau masih impas (Rp 0) pada periode ini."
        profit_highlights = ["Catat penjualan atau pemasukan untuk melihat perkembangan untung."]
        loss_reason = "Tidak ada kerugian tercatat pada periode ini."
        loss_highlights = ["Pemasukan & pengeluaran berada pada titik impas."]

    loss_details: List[PracticalMetricDetailItem] = list(below_cost_items) + list(opname_loss_details)
    if loss_amount is not None and loss_amount > ZERO_MONEY and expense_details:
        for exp_d in expense_details[:5]:
            loss_details.append(exp_d)

    cards: List[PracticalMetricCard] = [
        PracticalMetricCard(
            key="profit",
            title="Untung",
            amount=profit_amount,
            secondary_label="Modal Barang Terjual",
            secondary_amount=cogs_total if can_view_cost else None,
            tone="primary" if (profit_amount or ZERO_MONEY) > ZERO_MONEY else "muted",
            reason_summary=profit_reason,
            highlights=profit_highlights,
            details=profit_details[:12],
        ),
        PracticalMetricCard(
            key="loss",
            title="Rugi / Kerugian",
            amount=loss_amount,
            secondary_label="Susut Stok Opname",
            secondary_amount=opname_loss_total if can_view_cost else None,
            tone="danger" if (loss_amount or ZERO_MONEY) > ZERO_MONEY else "muted",
            reason_summary=loss_reason,
            highlights=loss_highlights,
            details=loss_details[:12],
        ),
        PracticalMetricCard(
            key="revenue",
            title="Total Pendapatan",
            amount=revenue_total,
            tone="primary",
            reason_summary=(
                f"Gabungan penjualan kasir ({_fmt_rp(sales_revenue_total)}), kuitansi/tagihan ({_fmt_rp(invoice_revenue_total)}), "
                f"pemasukan usaha lain ({_fmt_rp(other_income_total)}), dan tagihan rutin ({_fmt_rp(rec_income_total)})."
            ),
            highlights=[
                f"Penjualan POS/Kasir: {_fmt_rp(sales_revenue_total)}",
                f"Tagihan & Pemasukan Lain: {_fmt_rp(invoice_revenue_total + other_income_total + rec_income_total)}",
            ],
            details=revenue_details[:15],
        ),
        PracticalMetricCard(
            key="expense",
            title="Total Pengeluaran",
            amount=expense_total,
            tone="warning" if expense_total > ZERO_MONEY else "muted",
            reason_summary=(
                f"Total biaya operasional ({_fmt_rp(op_expense_total)}), setor pajak ({_fmt_rp(tax_expense_total)}), "
                f"dan tagihan rutin keluar ({_fmt_rp(rec_expense_total)})."
            ),
            highlights=[
                f"Biaya harian/gaji/pakan: {_fmt_rp(op_expense_total)}",
                f"Pajak & tagihan rutin: {_fmt_rp(tax_expense_total + rec_expense_total)}",
            ],
            details=expense_details[:15],
        ),
        PracticalMetricCard(
            key="new_debt",
            title="Hutang Baru",
            amount=new_debt_total,
            tone="warning" if new_debt_total > ZERO_MONEY else "muted",
            reason_summary=(
                f"Piutang/kasbon baru dari pembeli yang belum lunas penuh pada periode ini ({len(new_debt_details)} transaksi)."
                if new_debt_total > ZERO_MONEY
                else "Tidak ada transaksi hutang/kasbon baru dari pelanggan pada periode ini."
            ),
            highlights=[
                f"Dari Nota POS: {_fmt_rp(sales_new_debt_total)}",
                f"Dari Kuitansi / Rutin: {_fmt_rp(invoice_new_debt_total + rec_new_debt_total)}",
            ],
            details=new_debt_details[:15],
        ),
        PracticalMetricCard(
            key="debt_paid",
            title="Bayar Hutang",
            amount=debt_paid_total,
            tone="primary" if debt_paid_total > ZERO_MONEY else "muted",
            reason_summary=(
                f"Uang pelunasan/cicilan hutang yang dibayar pelanggan pada periode ini ({len(debt_paid_details)} kali bayar)."
                if debt_paid_total > ZERO_MONEY
                else "Belum ada pembayaran cicilan/pelunasan hutang masuk pada periode ini."
            ),
            highlights=[
                f"Pelunasan Nota Kasir: {_fmt_rp(recv_debt_paid_total)}",
                f"Pelunasan Kuitansi / Rutin: {_fmt_rp(cinv_debt_paid_total + rec_debt_paid_total)}",
            ],
            details=debt_paid_details[:15],
        ),
        PracticalMetricCard(
            key="total_remaining_debt",
            title="Total Sisa Hutang",
            amount=total_remaining_debt,
            tone="danger" if total_remaining_debt > ZERO_MONEY else "muted",
            reason_summary=(
                f"Total piutang aktif semua pelanggan yang masih belum tertagih hingga saat ini ({len(remaining_debt_details)} nota/tagihan)."
                if total_remaining_debt > ZERO_MONEY
                else "Semua tagihan dan nota pelanggan sudah lunas saat ini."
            ),
            highlights=[
                f"Nota POS belum lunas: {len(rem_sales)} transaksi",
                f"Kuitansi & rutin belum lunas: {len(rem_cinvs) + len(rem_recs)} tagihan",
            ],
            details=remaining_debt_details[:15],
        ),
        PracticalMetricCard(
            key="cash_ready",
            title="Uang Siap Pakai",
            amount=cash_ready_balance,
            secondary_label="Keluar Periode Ini",
            secondary_amount=cash_out_period,
            tone="deep",
            reason_summary=(
                f"Saldo Kas & Bank siap pakai saat ini {_fmt_rp(cash_ready_balance)}. "
                f"Periode ini uang masuk {_fmt_rp(cash_in_period)} dan keluar {_fmt_rp(cash_out_period)}."
            ),
            highlights=[
                f"Uang masuk periode ini: {_fmt_rp(cash_in_period)}",
                f"Uang keluar periode ini: {_fmt_rp(cash_out_period)}",
            ],
            details=cash_ready_details,
        ),
        PracticalMetricCard(
            key="inventory_value",
            title="Nilai Barang di Gudang",
            amount=inventory_value_total,
            secondary_label="Stok Kritis (<10)",
            secondary_amount=Decimal(int(stock_data["critical_stock_count"])),
            tone="primary" if can_view_cost else "muted",
            reason_summary=(
                f"Total nilai stok barang aktif di gudang & kolam ({stock_data['total_stock_units']} unit dari {stock_data['total']} jenis item)."
                if can_view_cost
                else "Nilai modal stok gudang dikunci sesuai izin akses akun Anda."
            ),
            highlights=[
                f"Total item aktif: {stock_data['total']} jenis ({stock_data['total_stock_units']} unit)",
                f"Item stok kritis (<10): {stock_data['critical_stock_count']} item",
            ],
            details=stock_details,
        ),
    ]

    return PracticalFinanceReportResponse(
        period=effective_period,
        period_label=period_label,
        start_date=start_date,
        end_date=end_date,
        branch_public_id=clean_branch,
        branch_name=display_branch_name,
        can_view_cost=can_view_cost,
        profit_amount=profit_amount,
        loss_amount=loss_amount,
        revenue_total=revenue_total,
        expense_total=expense_total,
        cogs_total=cogs_total if can_view_cost else None,
        opname_loss_total=opname_loss_total if can_view_cost else None,
        new_debt_total=new_debt_total,
        debt_paid_total=debt_paid_total,
        total_remaining_debt=total_remaining_debt,
        cash_in_period=cash_in_period,
        cash_out_period=cash_out_period,
        cash_ready_balance=cash_ready_balance,
        inventory_value_total=inventory_value_total,
        cards=cards,
        chart_series=chart_series,
    )
