import math
from datetime import date, datetime, time, timedelta, timezone
from decimal import Decimal, ROUND_HALF_UP
from typing import Any, Dict, List, Optional, Tuple

from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from app.models.core_operations import SalesItem, SalesTransaction
from app.models.customer_recurring import Customer
from app.models.koi_item import KoiItem
from app.schemas.analytics_schema import (
    AllItemsSummarySeries,
    AnalyticsChartPoint,
    AnalyticsChartSeries,
    AnalyticsCustomerRow,
    AnalyticsItemRow,
    AnalyticsItemsBucketContainer,
    AnalyticsReturnBucketSummary,
    AnalyticsReturnCustomerRow,
    AnalyticsReturnItemRow,
    FinanceAnalyticsReportResponse,
    PaginatedAnalyticsItems,
    ReturnItemsBucketContainer,
)
from app.services.accounting_service import MONEY_QUANT, ZERO_MONEY, to_decimal
from app.services.customer_credit_service import compute_credit_from_sales
from app.services.customer_service import normalize_customer_name
from app.services.dashboard_service import WIB_TZ
from app.services.security_utils import ensure_utc

MAX_ANALYTICS_PAGE_SIZE = 20


def _qmoney(value: Decimal) -> Decimal:
    return value.quantize(MONEY_QUANT, rounding=ROUND_HALF_UP)


def _format_rp(val: Decimal) -> str:
    whole = int(_qmoney(val))
    return f"Rp {whole:,}".replace(",", ".")


def _parse_days_filter(
    days_raw: Optional[str], today_wib: date
) -> Tuple[str, str, Optional[date]]:
    if not days_raw or not days_raw.strip() or days_raw.strip().lower() == "all":
        return "all", "Seluruh Periode", None
    cleaned = days_raw.strip().lower()
    if cleaned.isdigit():
        num_days = max(1, min(int(cleaned), 3650))
        cutoff = today_wib - timedelta(days=num_days - 1)
        return str(num_days), f"{num_days} Hari Terakhir", cutoff
    return "all", "Seluruh Periode", None


def _short_label(raw: str, limit: int = 18) -> str:
    clean = (raw or "-").strip()
    if len(clean) <= limit:
        return clean
    return f"{clean[:limit - 1]}…"


def _normalize_transaction_filter(raw: Optional[str]) -> str:
    clean = (raw or "all").strip().lower()
    if clean in ("non_return", "sale", "bukan_retur", "analytic"):
        return "non_return"
    if clean in ("return", "retur"):
        return "return"
    return "all"


def build_finance_analytics_report(
    db: Session,
    tenant_id: str,
    *,
    can_view_cost: bool,
    page: int = 1,
    page_size: int = MAX_ANALYTICS_PAGE_SIZE,
    q: Optional[str] = None,
    days: Optional[str] = None,
    transaction_filter: Optional[str] = None,
    branch_public_id: Optional[str] = None,
    reference_date: Optional[date] = None,
    unbounded: bool = False,
) -> FinanceAnalyticsReportResponse:
    """Bangun laporan analitik item & pelanggan presisi Decimal terisolasi tenant_id dengan wadah Analisa vs Retur."""
    today_wib = reference_date or datetime.now(WIB_TZ).date()
    days_key, period_label, cutoff_date = _parse_days_filter(days, today_wib)
    tx_filter_key = _normalize_transaction_filter(transaction_filter)
    safe_page = 1 if unbounded else max(1, int(page))
    safe_page_size = min(max(1, int(page_size)), MAX_ANALYTICS_PAGE_SIZE)
    q_clean = q.strip() if q and q.strip() else None
    q_lower = q_clean.lower() if q_clean else ""

    dt_cutoff_utc: Optional[datetime] = None
    if cutoff_date is not None:
        dt_cutoff_utc = (
            datetime.combine(cutoff_date - timedelta(days=1), time(0, 0), tzinfo=WIB_TZ)
            .astimezone(timezone.utc)
            .replace(tzinfo=None)
        )

    # 1. Muat katalog item milik tenant
    koi_stmt = select(KoiItem).where(
        KoiItem.tenant_id == tenant_id,
        KoiItem.deleted_at.is_(None),
    )
    if branch_public_id:
        koi_stmt = koi_stmt.where(KoiItem.branch_id == branch_public_id)
    koi_rows = db.execute(koi_stmt).scalars().all()
    koi_by_id: Dict[int, KoiItem] = {k.id: k for k in koi_rows}

    item_agg: Dict[str, Dict[str, Any]] = {}
    for koi in koi_rows:
        key = f"koi:{koi.id}"
        item_agg[key] = {
            "item_key": key,
            "item_name": koi.name,
            "source_type": "catalog",
            "sku": koi.sku,
            "stock_qty": int(koi.stock_qty or 0),
            "status_label": koi.status,
            "catalog_unit_cost": to_decimal(koi.cost_price),
            "total_qty": 0,
            "total_revenue": ZERO_MONEY,
            "known_hpp_total": ZERO_MONEY,
            "has_known_hpp": bool(to_decimal(koi.cost_price) > ZERO_MONEY),
            "all_sold_have_hpp": True,
        }

    # 2. Muat transaksi penjualan (beserta item) milik tenant
    sales_stmt = (
        select(SalesTransaction)
        .options(selectinload(SalesTransaction.items))
        .where(SalesTransaction.tenant_id == tenant_id)
    )
    if branch_public_id:
        sales_stmt = sales_stmt.where(SalesTransaction.branch_id == branch_public_id)
    all_sales = db.execute(sales_stmt).scalars().all()

    filtered_non_return_sales: List[SalesTransaction] = []
    filtered_return_sales: List[SalesTransaction] = []
    all_non_return_sales: List[SalesTransaction] = []
    for sale in all_sales:
        is_return_tx = getattr(sale, "transaction_kind", "sale") == "return"
        if not is_return_tx:
            all_non_return_sales.append(sale)
        if cutoff_date is not None and dt_cutoff_utc is not None:
            utc_dt = ensure_utc(sale.sale_date)
            if utc_dt is not None:
                sale_wib_day = utc_dt.astimezone(WIB_TZ).date()
                if sale_wib_day < cutoff_date or sale_wib_day > today_wib:
                    continue
        if is_return_tx:
            filtered_return_sales.append(sale)
        else:
            filtered_non_return_sales.append(sale)

    filtered_sales = filtered_non_return_sales

    # Agregasi terpisah: Barang Analisa (Penjualan Biasa / Bukan Retur) vs Barang Retur
    return_item_agg: Dict[str, Dict[str, Any]] = {}
    return_cust_agg: Dict[str, Dict[str, Any]] = {}

    def _accumulate_return_item(
        sale_row: SalesTransaction,
        si: SalesItem,
        *,
        is_direct_only_bucket: bool = False,
    ) -> None:
        qty_val = int(si.qty or 0)
        rev_val = to_decimal(si.subtotal_price)
        if si.koi_item_id is not None and si.koi_item_id in koi_by_id:
            rkey = f"koi:{si.koi_item_id}"
            koi_ref = koi_by_id[si.koi_item_id]
            disp_name = si.item_name or koi_ref.name
            src_type = "catalog"
            sku_val = koi_ref.sku
        else:
            norm_nm = " ".join((si.item_name or "Item Retur").strip().lower().split())
            rkey = f"direct:{norm_nm}"
            disp_name = (si.item_name or "Item Retur").strip()
            src_type = "direct"
            sku_val = None
        if rkey not in return_item_agg:
            return_item_agg[rkey] = {
                "item_key": rkey,
                "item_name": disp_name,
                "source_type": src_type,
                "sku": sku_val,
                "return_qty": 0,
                "return_amount": ZERO_MONEY,
                "sale_ids": set(),
                "reasons": [],
                "last_return_date": None,
            }
        rb = return_item_agg[rkey]
        rb["return_qty"] += qty_val
        rb["return_amount"] += rev_val
        rb["sale_ids"].add(sale_row.id)
        reason_txt = (
            getattr(si, "return_reason", None)
            or getattr(sale_row, "return_reason", None)
            or sale_row.notes
            or ""
        ).strip()
        if reason_txt and reason_txt not in rb["reasons"]:
            rb["reasons"].append(reason_txt[:120])
        sale_utc = ensure_utc(sale_row.sale_date)
        if sale_utc is not None:
            ret_d = sale_utc.astimezone(WIB_TZ).date()
            if rb["last_return_date"] is None or ret_d > rb["last_return_date"]:
                rb["last_return_date"] = ret_d

    def _accumulate_return_customer(sale_row: SalesTransaction, items_qty: int, amt: Decimal, reasons: List[str]) -> None:
        if sale_row.customer_id is not None:
            rckey = f"cid:{sale_row.customer_id}"
            cust_ref = db.execute(
                select(Customer).where(Customer.tenant_id == tenant_id, Customer.id == sale_row.customer_id)
            ).scalar_one_or_none()
            pub_id = cust_ref.public_id if cust_ref is not None else None
            cname = cust_ref.name if cust_ref is not None else (sale_row.customer_name or "Pelanggan Umum")
            cwa = cust_ref.whatsapp if cust_ref is not None else sale_row.customer_whatsapp
        else:
            norm_cn = normalize_customer_name(sale_row.customer_name) or f"ret:{sale_row.public_id}"
            rckey = f"guest:{norm_cn}"
            pub_id = None
            cname = sale_row.customer_name or "Pelanggan Umum"
            cwa = sale_row.customer_whatsapp
        if rckey not in return_cust_agg:
            return_cust_agg[rckey] = {
                "customer_public_id": pub_id,
                "customer_name": cname,
                "whatsapp": cwa,
                "sale_ids": set(),
                "return_items_qty": 0,
                "total_return_amount": ZERO_MONEY,
                "reasons": [],
            }
        rc = return_cust_agg[rckey]
        rc["sale_ids"].add(sale_row.id)
        rc["return_items_qty"] += items_qty
        rc["total_return_amount"] += amt
        for rs in reasons:
            if rs and rs not in rc["reasons"]:
                rc["reasons"].append(rs[:120])

    # Agregasi Item Penjualan Biasa (Bukan Retur -> Wadah Barang Analisa) & pisahkan item retur baris
    for sale in filtered_non_return_sales:
        for si in sale.items:
            if getattr(si, "item_bucket", "analytic") == "return":
                _accumulate_return_item(sale, si, is_direct_only_bucket=True)
                qty_val_r = int(si.qty or 0)
                rev_val_r = to_decimal(si.subtotal_price)
                r_txt = (getattr(si, "return_reason", None) or getattr(sale, "return_reason", None) or "").strip()
                _accumulate_return_customer(sale, qty_val_r, rev_val_r, [r_txt] if r_txt else [])
                continue
            qty_val = int(si.qty or 0)
            rev_val = to_decimal(si.subtotal_price)
            sub_hpp = to_decimal(si.subtotal_hpp)
            unit_hpp = to_decimal(si.unit_hpp)

            if si.koi_item_id is not None and si.koi_item_id in koi_by_id:
                key = f"koi:{si.koi_item_id}"
                bucket = item_agg[key]
                eff_hpp = sub_hpp
                if eff_hpp <= ZERO_MONEY and bucket["catalog_unit_cost"] > ZERO_MONEY and qty_val > 0:
                    eff_hpp = _qmoney(bucket["catalog_unit_cost"] * Decimal(qty_val))
            else:
                norm_name = " ".join((si.item_name or "Item Langsung").strip().lower().split())
                key = f"direct:{norm_name}"
                if key not in item_agg:
                    item_agg[key] = {
                        "item_key": key,
                        "item_name": (si.item_name or "Item Langsung").strip(),
                        "source_type": "direct",
                        "sku": None,
                        "stock_qty": None,
                        "status_label": "terjual_langsung",
                        "catalog_unit_cost": ZERO_MONEY,
                        "total_qty": 0,
                        "total_revenue": ZERO_MONEY,
                        "known_hpp_total": ZERO_MONEY,
                        "has_known_hpp": False,
                        "all_sold_have_hpp": True,
                    }
                bucket = item_agg[key]
                eff_hpp = sub_hpp

            bucket["total_qty"] += qty_val
            bucket["total_revenue"] += rev_val
            if eff_hpp > ZERO_MONEY or unit_hpp > ZERO_MONEY:
                bucket["known_hpp_total"] += eff_hpp
                bucket["has_known_hpp"] = True
            elif qty_val > 0:
                bucket["all_sold_have_hpp"] = False

    # Agregasi penuh transaksi Retur -> Wadah Barang Retur
    for ret_sale in filtered_return_sales:
        ret_qty_sum = 0
        ret_amt_sum = ZERO_MONEY
        ret_reasons_tx: List[str] = []
        base_reason = (getattr(ret_sale, "return_reason", None) or ret_sale.notes or "").strip()
        if base_reason:
            ret_reasons_tx.append(base_reason)
        for si in ret_sale.items:
            _accumulate_return_item(ret_sale, si)
            ret_qty_sum += int(si.qty or 0)
            ret_amt_sum += to_decimal(si.subtotal_price)
            ir = (getattr(si, "return_reason", None) or "").strip()
            if ir and ir not in ret_reasons_tx:
                ret_reasons_tx.append(ir)
        effective_ret_amt = (
            ret_amt_sum if ret_amt_sum > ZERO_MONEY else to_decimal(ret_sale.grand_total)
        )
        _accumulate_return_customer(ret_sale, ret_qty_sum, effective_ret_amt, ret_reasons_tx)

    # Bentuk daftar Item Analytics
    all_item_models: List[Tuple[AnalyticsItemRow, Decimal]] = []
    catalog_count = 0
    direct_count = 0
    sold_items_count = 0
    total_qty_sold_all = 0
    total_items_rev_all = ZERO_MONEY

    for bucket in item_agg.values():
        if q_lower:
            name_match = q_lower in str(bucket["item_name"]).lower()
            sku_match = bool(bucket["sku"] and q_lower in str(bucket["sku"]).lower())
            if not (name_match or sku_match):
                continue

        qty_sold = int(bucket["total_qty"])
        rev_dec = _qmoney(bucket["total_revenue"])
        hpp_dec = _qmoney(bucket["known_hpp_total"])

        if bucket["source_type"] == "catalog":
            catalog_count += 1
        else:
            direct_count += 1
        if qty_sold > 0:
            sold_items_count += 1
        total_qty_sold_all += qty_sold
        total_items_rev_all += rev_dec

        cost_unavail = bool(
            (qty_sold > 0 and hpp_dec <= ZERO_MONEY)
            or (qty_sold == 0 and not bucket["has_known_hpp"])
        )

        if can_view_cost:
            if qty_sold == 0:
                profit_val: Optional[Decimal] = ZERO_MONEY
                margin_pct: Optional[Decimal] = Decimal("0.00")
            elif cost_unavail:
                profit_val = rev_dec
                margin_pct = Decimal("100.00") if rev_dec > ZERO_MONEY else Decimal("0.00")
            else:
                profit_val = _qmoney(rev_dec - hpp_dec)
                margin_pct = (
                    _qmoney((profit_val / rev_dec) * Decimal("100"))
                    if rev_dec > ZERO_MONEY
                    else Decimal("0.00")
                )
            sort_profit = profit_val if profit_val is not None else ZERO_MONEY
        else:
            profit_val = None
            margin_pct = None
            sort_profit = rev_dec

        row_model = AnalyticsItemRow(
            item_key=str(bucket["item_key"]),
            item_name=str(bucket["item_name"]),
            source_type=str(bucket["source_type"]),
            sku=bucket["sku"],
            stock_qty=bucket["stock_qty"],
            status_label=str(bucket["status_label"]),
            total_qty=qty_sold,
            total_revenue=rev_dec,
            total_profit=profit_val,
            profit_margin_percent=margin_pct,
            cost_unavailable=cost_unavail if can_view_cost else True,
        )
        all_item_models.append((row_model, sort_profit))

    # Top Selling (qty > 0)
    top_selling_rows = [
        m
        for m, _ in sorted(
            [pair for pair in all_item_models if pair[0].total_qty > 0],
            key=lambda p: (-p[0].total_qty, -p[0].total_revenue, p[0].item_name.lower()),
        )[:10]
    ]

    # Most Profitable (qty > 0)
    most_profitable_rows = [
        m
        for m, _ in sorted(
            [pair for pair in all_item_models if pair[0].total_qty > 0],
            key=lambda p: (-p[1], -p[0].total_qty, p[0].item_name.lower()),
        )[:10]
    ]

    # All Items Paginated (20 per page)
    sorted_all_items = [
        m
        for m, _ in sorted(
            all_item_models,
            key=lambda p: (-p[0].total_qty, -p[0].total_revenue, p[0].item_name.lower()),
        )
    ]
    total_items = len(sorted_all_items)
    if unbounded:
        safe_page_size = max(1, total_items)
        total_pages = 1 if total_items > 0 else 0
        paged_items = sorted_all_items
    else:
        total_pages = math.ceil(total_items / safe_page_size) if total_items > 0 else 0
        offset = (safe_page - 1) * safe_page_size
        paged_items = sorted_all_items[offset : offset + safe_page_size]

    # 3. Analitik Pelanggan (Loyal/Menguntungkan & Performa Keuangan Terburuk)
    cust_stmt = select(Customer).where(
        Customer.tenant_id == tenant_id,
        Customer.is_active.is_(True),
    )
    customers = db.execute(cust_stmt).scalars().all()
    cust_by_id: Dict[int, Customer] = {c.id: c for c in customers}

    # Kelompokkan transaksi per pelanggan (semua waktu untuk piutang/KOL, & periode filter untuk loyal/profit)
    all_sales_by_cust: Dict[str, List[SalesTransaction]] = {}
    period_sales_by_cust: Dict[str, List[SalesTransaction]] = {}
    cust_meta: Dict[str, Dict[str, Any]] = {}

    for c in customers:
        ckey = f"cid:{c.id}"
        cust_meta[ckey] = {
            "public_id": c.public_id,
            "name": c.name,
            "whatsapp": c.whatsapp,
        }
        all_sales_by_cust[ckey] = []
        period_sales_by_cust[ckey] = []

    def _cust_key_for_sale(sale: SalesTransaction) -> str:
        if sale.customer_id is not None and sale.customer_id in cust_by_id:
            return f"cid:{sale.customer_id}"
        norm = normalize_customer_name(sale.customer_name) or f"sale:{sale.public_id}"
        ckey = f"guest:{norm}"
        if ckey not in cust_meta:
            cust_meta[ckey] = {
                "public_id": None,
                "name": sale.customer_name or "Pelanggan Umum",
                "whatsapp": sale.customer_whatsapp,
            }
            all_sales_by_cust[ckey] = []
            period_sales_by_cust[ckey] = []
        return ckey

    for sale in all_non_return_sales:
        ckey = _cust_key_for_sale(sale)
        all_sales_by_cust[ckey].append(sale)

    for sale in filtered_non_return_sales:
        ckey = _cust_key_for_sale(sale)
        period_sales_by_cust[ckey].append(sale)

    loyal_candidates: List[Tuple[AnalyticsCustomerRow, Decimal, int]] = []
    worst_candidates: List[Tuple[AnalyticsCustomerRow, int, Decimal]] = []

    for ckey, meta in cust_meta.items():
        if q_lower:
            name_ok = q_lower in str(meta["name"]).lower()
            wa_ok = bool(meta["whatsapp"] and q_lower in str(meta["whatsapp"]).lower())
            if not (name_ok or wa_ok):
                continue

        period_sales = period_sales_by_cust.get(ckey, [])
        all_cust_sales = all_sales_by_cust.get(ckey, [])

        credit = compute_credit_from_sales(all_cust_sales, reference_date=today_wib)
        period_orders = len(period_sales)
        period_spent = ZERO_MONEY
        period_paid = ZERO_MONEY
        period_net_profit = ZERO_MONEY
        has_any_hpp = False

        for ps in period_sales:
            grand = to_decimal(ps.grand_total)
            paid = to_decimal(ps.paid_amount)
            period_spent += grand
            period_paid += paid

            net_rev_sale = to_decimal(ps.dpp_amount) + (
                to_decimal(ps.packing_fee) if ps.packing_payer == "buyer" else ZERO_MONEY
            )
            sale_hpp = to_decimal(ps.total_hpp)
            if sale_hpp > ZERO_MONEY:
                has_any_hpp = True
                period_net_profit += net_rev_sale - sale_hpp
            else:
                period_net_profit += net_rev_sale

        period_spent = _qmoney(period_spent)
        period_paid = _qmoney(period_paid)
        period_net_profit = _qmoney(period_net_profit)
        cost_unavail_cust = not has_any_hpp

        if can_view_cost:
            profit_display: Optional[Decimal] = period_net_profit
            profit_sort = period_net_profit
        else:
            profit_display = None
            profit_sort = period_spent

        # Alasan keuangan untuk daftar terburuk
        if credit.total_debt > ZERO_MONEY and credit.max_overdue_days > 0:
            reason_str = (
                f"Menunggak {_format_rp(credit.total_debt)} pada {credit.unpaid_orders_count} nota, "
                f"lewat jatuh tempo {credit.max_overdue_days} hari ({credit.credit_badge})."
            )
        elif credit.total_debt > ZERO_MONEY:
            due_txt = credit.nearest_due_date.isoformat() if credit.nearest_due_date else "-"
            reason_str = (
                f"Memiliki piutang berjalan {_format_rp(credit.total_debt)} pada "
                f"{credit.unpaid_orders_count} nota (jatuh tempo {due_txt})."
            )
        else:
            reason_str = None

        row_model = AnalyticsCustomerRow(
            customer_public_id=meta["public_id"],
            customer_name=str(meta["name"]),
            whatsapp=meta["whatsapp"],
            orders_count=period_orders,
            total_spent=period_spent,
            total_paid=period_paid,
            total_profit=profit_display,
            total_debt=credit.total_debt,
            unpaid_orders_count=credit.unpaid_orders_count,
            nearest_due_date=credit.nearest_due_date,
            max_overdue_days=credit.max_overdue_days,
            credit_status=credit.credit_status,
            credit_badge=credit.credit_badge,
            reason_summary=reason_str,
            cost_unavailable=cost_unavail_cust if can_view_cost else True,
        )

        if period_orders > 0:
            overdue_penalty = 1 if credit.max_overdue_days > 0 else 0
            loyal_candidates.append((row_model, profit_sort, overdue_penalty))

        if credit.total_debt > ZERO_MONEY or credit.max_overdue_days > 0:
            worst_candidates.append((row_model, credit.max_overdue_days, credit.total_debt))

    top_loyal_rows = [
        r
        for r, _, _ in sorted(
            loyal_candidates,
            key=lambda x: (x[2], -x[1], -x[0].orders_count, -x[0].total_spent, x[0].customer_name.lower()),
        )[:10]
    ]

    worst_financial_rows = [
        r
        for r, _, _ in sorted(
            worst_candidates,
            key=lambda x: (-x[1], -x[2], -x[0].unpaid_orders_count, x[0].customer_name.lower()),
        )[:10]
    ]

    # 4. Data Grafik Kartu Inline SVG
    chart_series = AnalyticsChartSeries(
        top_selling=[
            AnalyticsChartPoint(
                label=_short_label(it.item_name),
                value=Decimal(it.total_qty),
                secondary_value=it.total_revenue,
                tag=f"{it.total_qty} terjual",
            )
            for it in top_selling_rows[:6]
        ],
        most_profitable=[
            AnalyticsChartPoint(
                label=_short_label(it.item_name),
                value=(
                    it.total_profit
                    if can_view_cost and it.total_profit is not None
                    else it.total_revenue
                ),
                secondary_value=it.total_revenue,
                tag="Margin estimasi" if it.cost_unavailable else "Laba bersih",
            )
            for it in most_profitable_rows[:6]
        ],
        all_items_summary=AllItemsSummarySeries(
            total_unique_items=total_items,
            catalog_items_count=catalog_count,
            direct_items_count=direct_count,
            sold_items_count=sold_items_count,
            total_qty_sold=total_qty_sold_all,
            total_items_revenue=_qmoney(total_items_rev_all),
        ),
        loyal_customers=[
            AnalyticsChartPoint(
                label=_short_label(cust.customer_name),
                value=(
                    cust.total_profit
                    if can_view_cost and cust.total_profit is not None
                    else cust.total_spent
                ),
                secondary_value=Decimal(cust.orders_count),
                tag=f"{cust.orders_count} transaksi",
            )
            for cust in top_loyal_rows[:6]
        ],
        worst_customers=[
            AnalyticsChartPoint(
                label=_short_label(cust.customer_name),
                value=cust.total_debt,
                secondary_value=Decimal(cust.max_overdue_days),
                tag=cust.credit_badge,
            )
            for cust in worst_financial_rows[:6]
        ],
    )

    # 5. Bangun Wadah Terpisah: Barang Analisa (Bukan Retur) vs Barang Retur
    analytic_bucket_items = [m for m in sorted_all_items if m.total_qty > 0]
    analytic_bucket_customers = list(top_loyal_rows)
    analytic_bucket_qty = sum(it.total_qty for it in analytic_bucket_items)
    analytic_bucket_amount = _qmoney(sum((it.total_revenue for it in analytic_bucket_items), ZERO_MONEY))

    return_item_rows: List[AnalyticsReturnItemRow] = []
    for rbucket in return_item_agg.values():
        if q_lower:
            name_ok = q_lower in str(rbucket["item_name"]).lower()
            sku_ok = bool(rbucket["sku"] and q_lower in str(rbucket["sku"]).lower())
            if not (name_ok or sku_ok):
                continue
        return_item_rows.append(
            AnalyticsReturnItemRow(
                item_key=str(rbucket["item_key"]),
                item_name=str(rbucket["item_name"]),
                source_type=str(rbucket["source_type"]),
                sku=rbucket["sku"],
                return_qty=int(rbucket["return_qty"]),
                return_amount=_qmoney(rbucket["return_amount"]),
                return_orders_count=len(rbucket["sale_ids"]),
                return_reasons=list(rbucket["reasons"]),
                last_return_date=rbucket["last_return_date"],
            )
        )
    return_item_rows.sort(key=lambda r: (-r.return_qty, -r.return_amount, r.item_name.lower()))

    return_cust_rows: List[AnalyticsReturnCustomerRow] = []
    for rcb in return_cust_agg.values():
        if q_lower:
            cname_ok = q_lower in str(rcb["customer_name"]).lower()
            cwa_ok = bool(rcb["whatsapp"] and q_lower in str(rcb["whatsapp"]).lower())
            if not (cname_ok or cwa_ok):
                continue
        return_cust_rows.append(
            AnalyticsReturnCustomerRow(
                customer_public_id=rcb["customer_public_id"],
                customer_name=str(rcb["customer_name"]),
                whatsapp=rcb["whatsapp"],
                return_orders_count=len(rcb["sale_ids"]),
                return_items_qty=int(rcb["return_items_qty"]),
                total_return_amount=_qmoney(rcb["total_return_amount"]),
                return_reasons=list(rcb["reasons"]),
            )
        )
    return_cust_rows.sort(
        key=lambda r: (-r.total_return_amount, -r.return_items_qty, r.customer_name.lower())
    )

    return_bucket_qty = sum(it.return_qty for it in return_item_rows)
    return_bucket_amount = _qmoney(sum((it.return_amount for it in return_item_rows), ZERO_MONEY))

    analytic_items_bucket = AnalyticsItemsBucketContainer(
        bucket_code="analytic",
        bucket_label="Barang Analisa (Penjualan Biasa)",
        transaction_kind="non_return",
        total_unique_items=len(analytic_bucket_items),
        total_qty=analytic_bucket_qty,
        total_amount=analytic_bucket_amount,
        unique_customers_count=len(
            {c.customer_public_id or c.customer_name.lower() for c in analytic_bucket_customers}
        ),
        items=analytic_bucket_items,
        customers=analytic_bucket_customers,
    )
    return_items_bucket = ReturnItemsBucketContainer(
        bucket_code="return",
        bucket_label="Barang Retur",
        transaction_kind="return",
        total_unique_items=len(return_item_rows),
        total_qty=return_bucket_qty,
        total_amount=return_bucket_amount,
        unique_customers_count=len(return_cust_rows),
        items=return_item_rows,
        customers=return_cust_rows,
    )
    bucket_summary = AnalyticsReturnBucketSummary(
        transaction_filter=tx_filter_key,  # type: ignore[arg-type]
        non_return_transactions_count=len(filtered_non_return_sales),
        return_transactions_count=len(filtered_return_sales),
        analytic_items_count=len(analytic_bucket_items),
        return_items_count=len(return_item_rows),
        analytic_revenue_total=analytic_bucket_amount,
        return_amount_total=return_bucket_amount,
        net_after_return_total=_qmoney(analytic_bucket_amount - return_bucket_amount),
    )

    return FinanceAnalyticsReportResponse(
        period_label=period_label,
        days_filter=days_key,
        search_query=q_clean,
        can_view_cost=can_view_cost,
        transaction_filter=tx_filter_key,  # type: ignore[arg-type]
        top_selling_items=top_selling_rows,
        most_profitable_items=most_profitable_rows,
        all_items_paginated=PaginatedAnalyticsItems(
            items=paged_items,
            page=safe_page,
            page_size=safe_page_size,
            total_items=total_items,
            total_pages=total_pages,
        ),
        top_loyal_profitable_customers=top_loyal_rows,
        worst_financial_customers=worst_financial_rows,
        chart_series=chart_series,
        bucket_summary=bucket_summary,
        analytic_items_bucket=analytic_items_bucket,
        return_items_bucket=return_items_bucket,
    )
