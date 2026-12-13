from datetime import date, datetime, time, timedelta, timezone
from decimal import Decimal, ROUND_HALF_UP
from typing import Any, Dict, List, Literal, Optional, Tuple

from fastapi import APIRouter, Depends, HTTPException, Query, Request, Response, status
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session, selectinload

from app.core.database import get_db
from app.middlewares.auth_guard import get_current_user, require_permission
from app.models.accounting import ChartOfAccount, JournalEntry, JournalLine
from app.models.branch import Branch
from app.models.core_operations import (
    OperationalExpense,
    OperationalIncome,
    SalesItem,
    SalesTransaction,
)
from app.models.customer_recurring import RecurringInvoice, RecurringSchedule
from app.models.tenant import Tenant
from app.models.user import User
from app.schemas.finance_schema import (
    AccountBalanceLine,
    BalanceSheetResponse,
    CashFlowAccountSummary,
    CashFlowMovementItem,
    CashFlowResponse,
    GeneralLedgerEntryItem,
    GeneralLedgerLineItem,
    GeneralLedgerResponse,
    ProfitLossResponse,
    TaxSummaryResponse,
)
from app.services.accounting_service import (
    NON_POS_REVENUE_CODES,
    ZERO_MONEY,
    ensure_tenant_coa,
    format_compact_items_summary,
    resolve_journal_items_summary_map,
    to_decimal,
)
from app.services.audit_service import log_audit
from app.services.cashflow_pdf_service import (
    _format_rupiah_id,
    compute_sak_cash_flow,
    generate_cashflow_sak_a4_pdf,
)
from app.services.entitlement_service import get_effective_permissions
from app.services.finance_analytics_service import build_finance_analytics_report
from app.services.financial_report_pdf_service import (
    generate_analytics_report_a4_pdf,
    generate_balance_sheet_a4_pdf,
    generate_expenses_a4_pdf,
    generate_general_ledger_a4_pdf,
    generate_incomes_a4_pdf,
    generate_profit_loss_a4_pdf,
    generate_receivables_a4_pdf,
    generate_recurring_ledger_a4_pdf,
    generate_tax_summary_a4_pdf,
)
from app.schemas.practical_finance_schema import PracticalFinanceReportResponse
from app.services.practical_finance_pdf_service import generate_practical_finance_a4_pdf
from app.services.practical_finance_service import build_practical_finance_report
from app.services.tax_record_service import (
    list_tenant_tax_records,
    serialize_tax_record,
    upsert_tax_record,
)
from app.services.payment_method_service import format_payment_method_label
from app.services.pos_finance_helpers import (
    build_csv_response,
    client_ip,
    get_or_create_tenant_setting,
    get_user_can_view_cost,
    require_user_tenant_id,
    resolve_tenant_branch,
    resolve_tenant_branch_optional,
    resolve_tenant_signer,
)
from app.services.security_utils import ensure_utc, utcnow

router = APIRouter(prefix="/api/v1/reports", tags=["FinanceReports"])

ReportExportType = Literal[
    "profit_loss",
    "balance_sheet",
    "general_ledger",
    "tax_summary",
    "sales",
    "expenses",
    "incomes",
]

PdfReportExportType = Literal[
    "profit_loss",
    "balance_sheet",
    "general_ledger",
    "cash_flow",
    "tax_summary",
    "analytics_report",
    "expenses",
    "incomes",
    "receivables",
    "recurring_incomes",
    "recurring_expenses",
]


def _default_month_range(
    start_date: Optional[date], end_date: Optional[date]
) -> Tuple[date, date]:
    today = utcnow().date()
    start = start_date or today.replace(day=1)
    end = end_date or today
    if start > end:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Tanggal awal tidak boleh melebihi tanggal akhir.",
        )
    return start, end


def _resolve_period_account_items_summary(
    db: Session,
    tenant_id: str,
    start_date: Optional[date],
    end_date: date,
) -> Dict[str, str]:
    """Ringkas nama item terjual/tagihan untuk konteks akun COA Laba Rugi & Neraca (strict tenant_id)."""
    end_next_dt = datetime.combine(end_date + timedelta(days=1), time.min, tzinfo=timezone.utc)
    sale_filters = [
        SalesTransaction.tenant_id == tenant_id,
        SalesItem.tenant_id == tenant_id,
        SalesTransaction.sale_date < end_next_dt,
    ]
    if start_date is not None:
        start_dt = datetime.combine(start_date, time.min, tzinfo=timezone.utc)
        sale_filters.append(SalesTransaction.sale_date >= start_dt)

    sold_names = [
        str(r[0])
        for r in db.execute(
            select(SalesItem.item_name)
            .join(SalesTransaction, SalesTransaction.id == SalesItem.sale_id)
            .where(*sale_filters)
            .order_by(SalesTransaction.sale_date.desc(), SalesItem.id.asc())
            .limit(50)
        ).all()
        if r[0]
    ]
    summary_map: Dict[str, str] = {}
    sold_summary = format_compact_items_summary(sold_names, max_len=48)
    if sold_summary:
        summary_map["4101"] = sold_summary
        summary_map["5101"] = sold_summary
        summary_map["1104"] = sold_summary

    unpaid_names = [
        str(r[0])
        for r in db.execute(
            select(SalesItem.item_name)
            .join(SalesTransaction, SalesTransaction.id == SalesItem.sale_id)
            .where(
                SalesTransaction.tenant_id == tenant_id,
                SalesItem.tenant_id == tenant_id,
                SalesTransaction.sale_date < end_next_dt,
                SalesTransaction.remaining_debt > ZERO_MONEY,
            )
            .order_by(SalesTransaction.sale_date.desc(), SalesItem.id.asc())
            .limit(50)
        ).all()
        if r[0]
    ]
    unpaid_summary = format_compact_items_summary(unpaid_names, max_len=48)
    if unpaid_summary:
        summary_map["1103"] = unpaid_summary

    from app.models.customer_invoice import CustomerInvoice, CustomerInvoiceItem

    inv_filters = [
        CustomerInvoice.tenant_id == tenant_id,
        CustomerInvoiceItem.tenant_id == tenant_id,
        CustomerInvoice.status != "cancelled",
        CustomerInvoice.invoice_date <= end_date,
    ]
    if start_date is not None:
        inv_filters.append(CustomerInvoice.invoice_date >= start_date)
    svc_names = [
        str(r[0])
        for r in db.execute(
            select(CustomerInvoiceItem.item_name)
            .join(CustomerInvoice, CustomerInvoice.id == CustomerInvoiceItem.invoice_id)
            .where(*inv_filters)
            .order_by(CustomerInvoice.invoice_date.desc(), CustomerInvoiceItem.id.asc())
            .limit(30)
        ).all()
        if r[0]
    ]
    svc_summary = format_compact_items_summary(svc_names, max_len=48)
    if svc_summary:
        summary_map["4103"] = svc_summary

    return summary_map


def _compute_profit_loss(
    db: Session, tenant_id: str, start_date: date, end_date: date
) -> ProfitLossResponse:
    coa_map = ensure_tenant_coa(db, tenant_id)
    db.flush()

    agg_rows = db.execute(
        select(
            JournalLine.account_id,
            func.coalesce(func.sum(JournalLine.debit), 0),
            func.coalesce(func.sum(JournalLine.credit), 0),
        )
        .join(JournalEntry, JournalEntry.id == JournalLine.journal_entry_id)
        .where(
            JournalEntry.tenant_id == tenant_id,
            JournalEntry.entry_date >= start_date,
            JournalEntry.entry_date <= end_date,
        )
        .group_by(JournalLine.account_id)
    ).all()

    totals_by_acc_id: Dict[int, Tuple[Decimal, Decimal]] = {
        int(acc_id): (to_decimal(deb), to_decimal(cred)) for acc_id, deb, cred in agg_rows
    }

    revenues: List[AccountBalanceLine] = []
    cogs: List[AccountBalanceLine] = []
    expenses: List[AccountBalanceLine] = []
    other_incomes: List[AccountBalanceLine] = []
    tax_expenses: List[AccountBalanceLine] = []
    acc_items_map = _resolve_period_account_items_summary(db, tenant_id, start_date, end_date)

    total_revenue = ZERO_MONEY
    total_cogs = ZERO_MONEY
    total_expenses = ZERO_MONEY
    total_other_income = ZERO_MONEY
    total_tax_expense = ZERO_MONEY

    for acc in sorted(coa_map.values(), key=lambda a: a.code):
        deb, cred = totals_by_acc_id.get(acc.id, (ZERO_MONEY, ZERO_MONEY))
        if acc.account_type == "revenue":
            amount = (cred - deb).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
            line = AccountBalanceLine(
                account_code=acc.code,
                account_name=acc.name,
                account_type=acc.account_type,
                amount=amount,
                items_summary=acc_items_map.get(acc.code) if amount != ZERO_MONEY else None,
            )
            if acc.code == "4109":
                other_incomes.append(line)
                total_other_income += amount
            else:
                revenues.append(line)
                total_revenue += amount
        elif acc.account_type == "cogs":
            amount = (deb - cred).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
            cogs.append(
                AccountBalanceLine(
                    account_code=acc.code,
                    account_name=acc.name,
                    account_type=acc.account_type,
                    amount=amount,
                    items_summary=acc_items_map.get(acc.code) if amount != ZERO_MONEY else None,
                )
            )
            total_cogs += amount
        elif acc.account_type == "expense":
            amount = (deb - cred).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
            line = AccountBalanceLine(
                account_code=acc.code,
                account_name=acc.name,
                account_type=acc.account_type,
                amount=amount,
            )
            if acc.code == "6109":
                tax_expenses.append(line)
                total_tax_expense += amount
            else:
                expenses.append(line)
                total_expenses += amount

    total_revenue = total_revenue.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
    total_cogs = total_cogs.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
    total_expenses = total_expenses.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
    total_other_income = total_other_income.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
    total_tax_expense = total_tax_expense.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
    gross_profit = (total_revenue - total_cogs).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
    operating_profit = (gross_profit - total_expenses).quantize(
        Decimal("0.01"), rounding=ROUND_HALF_UP
    )
    profit_before_tax = (operating_profit + total_other_income).quantize(
        Decimal("0.01"), rounding=ROUND_HALF_UP
    )
    net_profit = (profit_before_tax - total_tax_expense).quantize(
        Decimal("0.01"), rounding=ROUND_HALF_UP
    )

    return ProfitLossResponse(
        sak_standard="SAK EMKM / SAK Entitas Privat",
        start_date=start_date,
        end_date=end_date,
        revenues=revenues,
        cogs=cogs,
        expenses=expenses,
        other_incomes=other_incomes,
        tax_expenses=tax_expenses,
        total_revenue=total_revenue,
        total_cogs=total_cogs,
        gross_profit=gross_profit,
        total_expenses=total_expenses,
        operating_profit=operating_profit,
        total_other_income=total_other_income,
        profit_before_tax=profit_before_tax,
        total_tax_expense=total_tax_expense,
        net_profit=net_profit,
    )


def _compute_balance_sheet(
    db: Session, tenant_id: str, as_of_date: date
) -> BalanceSheetResponse:
    coa_map = ensure_tenant_coa(db, tenant_id)
    db.flush()

    agg_rows = db.execute(
        select(
            JournalLine.account_id,
            func.coalesce(func.sum(JournalLine.debit), 0),
            func.coalesce(func.sum(JournalLine.credit), 0),
        )
        .join(JournalEntry, JournalEntry.id == JournalLine.journal_entry_id)
        .where(
            JournalEntry.tenant_id == tenant_id,
            JournalEntry.entry_date <= as_of_date,
        )
        .group_by(JournalLine.account_id)
    ).all()

    totals_by_acc_id: Dict[int, Tuple[Decimal, Decimal]] = {
        int(acc_id): (to_decimal(deb), to_decimal(cred)) for acc_id, deb, cred in agg_rows
    }

    assets: List[AccountBalanceLine] = []
    liabilities: List[AccountBalanceLine] = []
    equities: List[AccountBalanceLine] = []
    bs_items_map = _resolve_period_account_items_summary(db, tenant_id, None, as_of_date)

    total_assets = ZERO_MONEY
    total_liabilities = ZERO_MONEY
    total_equity_accounts = ZERO_MONEY
    current_earnings = ZERO_MONEY

    for acc in sorted(coa_map.values(), key=lambda a: a.code):
        deb, cred = totals_by_acc_id.get(acc.id, (ZERO_MONEY, ZERO_MONEY))
        if acc.account_type == "asset":
            bal = (deb - cred).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
            asset_summary = (
                bs_items_map.get(acc.code)
                if (acc.code in ("1103", "1104") and bal != ZERO_MONEY)
                else None
            )
            assets.append(
                AccountBalanceLine(
                    account_code=acc.code,
                    account_name=acc.name,
                    account_type=acc.account_type,
                    amount=bal,
                    items_summary=asset_summary,
                )
            )
            total_assets += bal
        elif acc.account_type == "liability":
            bal = (cred - deb).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
            liabilities.append(
                AccountBalanceLine(
                    account_code=acc.code,
                    account_name=acc.name,
                    account_type=acc.account_type,
                    amount=bal,
                )
            )
            total_liabilities += bal
        elif acc.account_type == "equity":
            bal = (cred - deb).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
            if (acc.code == "3102" or not acc.is_active) and bal == ZERO_MONEY:
                continue
            equities.append(
                AccountBalanceLine(
                    account_code=acc.code,
                    account_name=acc.name,
                    account_type=acc.account_type,
                    amount=bal,
                )
            )
            total_equity_accounts += bal
        elif acc.account_type == "revenue":
            current_earnings += (cred - deb)
        elif acc.account_type in ("cogs", "expense"):
            current_earnings -= (deb - cred)

    total_assets = total_assets.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
    total_liabilities = total_liabilities.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
    total_equity_accounts = total_equity_accounts.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
    current_earnings = current_earnings.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
    total_equity = (total_equity_accounts + current_earnings).quantize(
        Decimal("0.01"), rounding=ROUND_HALF_UP
    )
    total_l_e = (total_liabilities + total_equity).quantize(
        Decimal("0.01"), rounding=ROUND_HALF_UP
    )

    return BalanceSheetResponse(
        as_of_date=as_of_date,
        assets=assets,
        liabilities=liabilities,
        equities=equities,
        current_earnings=current_earnings,
        total_assets=total_assets,
        total_liabilities=total_liabilities,
        total_equity_accounts=total_equity_accounts,
        total_equity=total_equity,
        total_liabilities_and_equity=total_l_e,
        is_balanced=(total_assets == total_l_e),
    )


def _compute_cash_flow(
    db: Session, tenant_id: str, start_date: date, end_date: date
) -> CashFlowResponse:
    return compute_sak_cash_flow(
        db,
        tenant_id,
        start_date=start_date,
        end_date=end_date,
        all_time=False,
    )


def _compute_general_ledger(
    db: Session,
    tenant_id: str,
    start_date: date,
    end_date: date,
    *,
    account_code: Optional[str] = None,
    page: int = 1,
    page_size: int = 50,
) -> GeneralLedgerResponse:
    base_filters = [
        JournalEntry.tenant_id == tenant_id,
        JournalEntry.entry_date >= start_date,
        JournalEntry.entry_date <= end_date,
    ]
    clean_code = account_code.strip() if account_code and account_code.strip() else None
    if clean_code:
        matching_entry_ids = (
            select(JournalLine.journal_entry_id)
            .join(ChartOfAccount, ChartOfAccount.id == JournalLine.account_id)
            .where(
                JournalLine.tenant_id == tenant_id,
                ChartOfAccount.tenant_id == tenant_id,
                ChartOfAccount.code == clean_code,
            )
        )
        base_filters.append(JournalEntry.id.in_(matching_entry_ids))

    total = int(
        db.execute(select(func.count(JournalEntry.id)).where(*base_filters)).scalar_one() or 0
    )
    entries = (
        db.execute(
            select(JournalEntry)
            .options(selectinload(JournalEntry.lines).selectinload(JournalLine.account))
            .where(*base_filters)
            .order_by(JournalEntry.entry_date.desc(), JournalEntry.id.desc())
            .offset((page - 1) * page_size)
            .limit(page_size)
        )
        .scalars()
        .all()
    )

    items_summary_map = resolve_journal_items_summary_map(
        db,
        tenant_id,
        [(e.reference_type, e.reference_id) for e in entries],
        max_len=56,
    )

    items: List[GeneralLedgerEntryItem] = []
    for entry in entries:
        entry_items_summary = (
            items_summary_map.get((entry.reference_type, entry.reference_id))
            if entry.reference_id
            else None
        )
        items.append(
            GeneralLedgerEntryItem(
                public_id=entry.public_id,
                entry_number=entry.entry_number,
                entry_date=entry.entry_date,
                reference_type=entry.reference_type,
                reference_id=entry.reference_id,
                description=entry.description,
                items_summary=entry_items_summary,
                total_debit=entry.total_debit,
                total_credit=entry.total_credit,
                attachment_url=entry.attachment_url,
                lines=[
                    GeneralLedgerLineItem(
                        account_code=line.account.code if line.account else "",
                        account_name=line.account.name if line.account else "",
                        debit=line.debit,
                        credit=line.credit,
                        memo=line.memo,
                    )
                    for line in entry.lines
                ],
            )
        )

    return GeneralLedgerResponse(
        start_date=start_date,
        end_date=end_date,
        account_code=clean_code,
        items=items,
        total=total,
        page=page,
        page_size=page_size,
    )


def _compute_tax_summary(
    db: Session, tenant_id: str, start_date: date, end_date: date
) -> TaxSummaryResponse:
    setting = get_or_create_tenant_setting(db, tenant_id)
    db.flush()
    start_dt = datetime.combine(start_date, time.min, tzinfo=timezone.utc)
    end_next_dt = datetime.combine(end_date + timedelta(days=1), time.min, tzinfo=timezone.utc)

    sales = (
        db.execute(
            select(SalesTransaction).where(
                SalesTransaction.tenant_id == tenant_id,
                SalesTransaction.sale_date >= start_dt,
                SalesTransaction.sale_date < end_next_dt,
            )
        )
        .scalars()
        .all()
    )

    total_gross_sales = ZERO_MONEY
    total_discount = ZERO_MONEY
    total_packing_fee = ZERO_MONEY
    pos_taxable_turnover = ZERO_MONEY
    total_shipping_passthrough = ZERO_MONEY
    total_ppn_keluaran = ZERO_MONEY

    for s in sales:
        total_gross_sales += s.subtotal_sales
        total_discount += s.discount_amount
        total_packing_fee += s.packing_fee
        pos_taxable_turnover += s.dpp_amount
        total_shipping_passthrough += s.shipping_fee
        total_ppn_keluaran += s.tax_amount

    coa_map = ensure_tenant_coa(db, tenant_id)
    db.flush()

    non_pos_rows = db.execute(
        select(
            ChartOfAccount.code,
            func.coalesce(func.sum(JournalLine.debit), 0),
            func.coalesce(func.sum(JournalLine.credit), 0),
        )
        .join(JournalEntry, JournalEntry.id == JournalLine.journal_entry_id)
        .join(ChartOfAccount, ChartOfAccount.id == JournalLine.account_id)
        .where(
            JournalEntry.tenant_id == tenant_id,
            JournalEntry.entry_date >= start_date,
            JournalEntry.entry_date <= end_date,
            ChartOfAccount.code.in_(NON_POS_REVENUE_CODES + ("3101",)),
        )
        .group_by(ChartOfAccount.code)
    ).all()

    other_revenue_amount = ZERO_MONEY
    non_taxable_capital_inflow = ZERO_MONEY
    for code, deb_raw, cred_raw in non_pos_rows:
        net_val = (to_decimal(cred_raw) - to_decimal(deb_raw)).quantize(
            Decimal("0.01"), rounding=ROUND_HALF_UP
        )
        if code in NON_POS_REVENUE_CODES:
            other_revenue_amount += net_val
        elif code == "3101" and net_val > ZERO_MONEY:
            non_taxable_capital_inflow += net_val

    total_gross_sales = total_gross_sales.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
    total_discount = total_discount.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
    total_packing_fee = total_packing_fee.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
    pos_taxable_turnover = pos_taxable_turnover.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
    other_revenue_amount = other_revenue_amount.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
    total_taxable_turnover = (pos_taxable_turnover + other_revenue_amount).quantize(
        Decimal("0.01"), rounding=ROUND_HALF_UP
    )
    non_taxable_capital_inflow = non_taxable_capital_inflow.quantize(
        Decimal("0.01"), rounding=ROUND_HALF_UP
    )
    total_shipping_passthrough = total_shipping_passthrough.quantize(
        Decimal("0.01"), rounding=ROUND_HALF_UP
    )
    recurring_ppn = db.execute(
        select(func.coalesce(func.sum(RecurringInvoice.tax_amount), 0)).where(
            RecurringInvoice.tenant_id == tenant_id,
            RecurringInvoice.invoice_type == "income",
            RecurringInvoice.is_pkp_applied.is_(True),
            RecurringInvoice.status != "cancelled",
            RecurringInvoice.issue_date >= start_date,
            RecurringInvoice.issue_date <= end_date,
        )
    ).scalar_one()
    total_ppn_keluaran = (total_ppn_keluaran + to_decimal(recurring_ppn)).quantize(
        Decimal("0.01"), rounding=ROUND_HALF_UP
    )

    umkm_pct = to_decimal(setting.umkm_final_tax_percent)
    estimated_umkm_final_tax = ZERO_MONEY
    if setting.is_pkp:
        tax_rule_note = (
            f"Mode PKP: PPN Keluaran {to_decimal(setting.tax_percent)}% diterapkan pada DPP "
            f"penjualan & jasa (Titipan Ongkir 2103 dikecualikan)."
        )
    elif setting.umkm_final_tax_enabled and umkm_pct > ZERO_MONEY:
        estimated_umkm_final_tax = (
            total_taxable_turnover * umkm_pct / Decimal("100")
        ).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
        tax_rule_note = (
            f"Mode Non-PKP UMKM (PP 23/2018 & PP 55/2022): PPh Final UMKM {umkm_pct}% "
            f"dihitung langsung atas DPP usaha {_format_rupiah_id(total_taxable_turnover)} "
            f"(Titipan Ongkir 2103 dikecualikan). Catatan: WP Orang Pribadi memiliki batas "
            f"omzet tidak kena pajak Rp 500.000.000/tahun sesuai UU HPP."
        )
    else:
        tax_rule_note = (
            "Mode Non-PKP: Perhitungan PPh Final UMKM sedang nonaktif (Rp 0 - berlaku bila "
            "WP Orang Pribadi masih di bawah batas omzet tidak kena pajak Rp 500.000.000/tahun "
            "sesuai UU HPP)."
        )

    _ = coa_map
    active_tax_type = "PPN" if setting.is_pkp else "UMKM"
    active_due_amount = total_ppn_keluaran if setting.is_pkp else estimated_umkm_final_tax
    today_ref = utcnow().date()
    active_obj = upsert_tax_record(
        db,
        tenant_id=tenant_id,
        period_start=start_date,
        period_end=end_date,
        tax_type=active_tax_type,
        taxable_turnover=total_taxable_turnover,
        tax_due_amount=active_due_amount,
    )
    active_record = serialize_tax_record(active_obj, today_ref) if active_obj is not None else None
    tax_history = list_tenant_tax_records(db, tenant_id, today_date=today_ref)

    return TaxSummaryResponse(
        start_date=start_date,
        end_date=end_date,
        is_pkp=setting.is_pkp,
        tax_enabled=setting.tax_enabled,
        npwp_number=setting.npwp_number,
        tax_percent=to_decimal(setting.tax_percent),
        umkm_final_tax_enabled=setting.umkm_final_tax_enabled,
        umkm_final_tax_percent=umkm_pct,
        total_transactions=len(sales),
        total_gross_sales=total_gross_sales,
        total_discount=total_discount,
        total_packing_fee=total_packing_fee,
        pos_taxable_turnover=pos_taxable_turnover,
        other_revenue_amount=other_revenue_amount,
        total_taxable_turnover=total_taxable_turnover,
        non_taxable_capital_inflow=non_taxable_capital_inflow,
        total_shipping_passthrough=total_shipping_passthrough,
        total_ppn_keluaran=total_ppn_keluaran,
        estimated_umkm_final_tax=estimated_umkm_final_tax,
        tax_rule_note=tax_rule_note,
        active_record=active_record,
        tax_history=tax_history,
    )


@router.get("/profit-loss", response_model=ProfitLossResponse)
def get_profit_loss_report(
    start_date: Optional[date] = Query(default=None),
    end_date: Optional[date] = Query(default=None),
    current_user: User = Depends(require_permission("finance_sak", "view")),
    db: Session = Depends(get_db),
) -> ProfitLossResponse:
    tenant_id = require_user_tenant_id(current_user)
    s_date, e_date = _default_month_range(start_date, end_date)
    res = _compute_profit_loss(db, tenant_id, s_date, e_date)
    db.commit()
    return res


@router.get("/balance-sheet", response_model=BalanceSheetResponse)
def get_balance_sheet_report(
    as_of_date: Optional[date] = Query(default=None),
    current_user: User = Depends(require_permission("finance_sak", "view")),
    db: Session = Depends(get_db),
) -> BalanceSheetResponse:
    tenant_id = require_user_tenant_id(current_user)
    target_date = as_of_date or utcnow().date()
    res = _compute_balance_sheet(db, tenant_id, target_date)
    db.commit()
    return res


@router.get("/cash-flow", response_model=CashFlowResponse)
def get_cash_flow_report(
    start_date: Optional[date] = Query(default=None),
    end_date: Optional[date] = Query(default=None),
    all_time: bool = Query(default=False),
    branch_public_id: Optional[str] = Query(default=None, max_length=36),
    flow_type: Optional[str] = Query(default=None, max_length=10),
    account_code: Optional[str] = Query(default=None, max_length=20),
    q: Optional[str] = Query(default=None, max_length=100),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=30, ge=1, le=200),
    current_user: User = Depends(require_permission("finance_sak", "view")),
    db: Session = Depends(get_db),
) -> CashFlowResponse:
    tenant_id = require_user_tenant_id(current_user)
    scoped_branch_id: Optional[str] = None
    if branch_public_id and branch_public_id.strip():
        branch = resolve_tenant_branch(db, tenant_id, current_user, branch_public_id.strip())
        scoped_branch_id = branch.public_id

    use_all_time = bool(all_time and start_date is None and end_date is None)
    if use_all_time:
        res = compute_sak_cash_flow(
            db,
            tenant_id,
            start_date=None,
            end_date=None,
            all_time=True,
            branch_public_id=scoped_branch_id,
            flow_type=flow_type,
            account_code=account_code,
            search_query=q,
            page=page,
            page_size=page_size,
        )
    else:
        s_date, e_date = _default_month_range(start_date, end_date)
        res = compute_sak_cash_flow(
            db,
            tenant_id,
            start_date=s_date,
            end_date=e_date,
            all_time=False,
            branch_public_id=scoped_branch_id,
            flow_type=flow_type,
            account_code=account_code,
            search_query=q,
            page=page,
            page_size=page_size,
        )
    db.commit()
    return res


@router.get("/general-ledger", response_model=GeneralLedgerResponse)
def get_general_ledger_report(
    start_date: Optional[date] = Query(default=None),
    end_date: Optional[date] = Query(default=None),
    account_code: Optional[str] = Query(default=None, max_length=20),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=50, ge=1, le=200),
    current_user: User = Depends(require_permission("finance_sak", "view")),
    db: Session = Depends(get_db),
) -> GeneralLedgerResponse:
    tenant_id = require_user_tenant_id(current_user)
    s_date, e_date = _default_month_range(start_date, end_date)
    return _compute_general_ledger(
        db,
        tenant_id,
        s_date,
        e_date,
        account_code=account_code,
        page=page,
        page_size=page_size,
    )


@router.get("/tax-summary", response_model=TaxSummaryResponse)
def get_tax_summary_report(
    start_date: Optional[date] = Query(default=None),
    end_date: Optional[date] = Query(default=None),
    current_user: User = Depends(require_permission("tax_report", "view")),
    db: Session = Depends(get_db),
) -> TaxSummaryResponse:
    tenant_id = require_user_tenant_id(current_user)
    s_date, e_date = _default_month_range(start_date, end_date)
    res = _compute_tax_summary(db, tenant_id, s_date, e_date)
    db.commit()
    return res


@router.get("/export/{report_type}")
def export_report_csv(
    report_type: ReportExportType,
    request: Request,
    start_date: Optional[date] = Query(default=None),
    end_date: Optional[date] = Query(default=None),
    as_of_date: Optional[date] = Query(default=None),
    account_code: Optional[str] = Query(default=None, max_length=20),
    current_user: User = Depends(require_permission("finance_sak", "view")),
    db: Session = Depends(get_db),
) -> Response:
    """Ekspor laporan SAK & penjualan ke CSV UTF-8 BOM aman anti-Formula Injection."""
    tenant_id = require_user_tenant_id(current_user)
    s_date, e_date = _default_month_range(start_date, end_date)
    target_date = as_of_date or utcnow().date()
    rows: List[List[Any]] = []

    if report_type == "profit_loss":
        pl = _compute_profit_loss(db, tenant_id, s_date, e_date)
        rows.append(["Laporan Laba Rugi SAK", f"{pl.start_date} s/d {pl.end_date}", pl.sak_standard, "", ""])
        rows.append(["Kode Akun", "Nama Akun", "Kategori", "Nominal (Rp)", "Ringkasan Item"])
        for line in pl.revenues + pl.cogs + pl.expenses + pl.other_incomes + pl.tax_expenses:
            rows.append([line.account_code, line.account_name, line.account_type, str(line.amount), line.items_summary or ""])
        rows.append(["", "Total Pendapatan Usaha", "summary", str(pl.total_revenue), ""])
        rows.append(["", "Total HPP", "summary", str(pl.total_cogs), ""])
        rows.append(["", "Laba Kotor", "summary", str(pl.gross_profit), ""])
        rows.append(["", "Total Beban Operasional", "summary", str(pl.total_expenses), ""])
        rows.append(["", "Laba / Rugi Usaha", "summary", str(pl.operating_profit), ""])
        rows.append(["", "Total Pendapatan Lain-Lain (Non-Operasional)", "summary", str(pl.total_other_income), ""])
        rows.append(["", "Laba / Rugi Sebelum Pajak", "summary", str(pl.profit_before_tax), ""])
        rows.append(["", "Total Beban Pajak & PPh Final UMKM", "summary", str(pl.total_tax_expense), ""])
        rows.append(["", "Laba / Rugi Bersih Periode Berjalan", "summary", str(pl.net_profit), ""])

    elif report_type == "balance_sheet":
        bs = _compute_balance_sheet(db, tenant_id, target_date)
        rows.append(["Neraca Keuangan SAK", f"Per {bs.as_of_date}", "", ""])
        rows.append(["Kode Akun", "Nama Akun", "Kelompok", "Saldo (Rp)"])
        for line in bs.assets + bs.liabilities + bs.equities:
            rows.append([line.account_code, line.account_name, line.account_type, str(line.amount)])
        rows.append(["", "Laba/Rugi Tahun Berjalan", "equity", str(bs.current_earnings)])
        rows.append(["", "Total Aset", "summary", str(bs.total_assets)])
        rows.append(["", "Total Kewajiban", "summary", str(bs.total_liabilities)])
        rows.append(["", "Total Ekuitas", "summary", str(bs.total_equity)])
        rows.append(
            ["", "Total Kewajiban + Ekuitas", "summary", str(bs.total_liabilities_and_equity)]
        )
        rows.append(["", "Status Keseimbangan", "check", "SEIMBANG" if bs.is_balanced else "SELISIH"])

    elif report_type == "general_ledger":
        gl = _compute_general_ledger(
            db, tenant_id, s_date, e_date, account_code=account_code, page=1, page_size=5000
        )
        rows.append(
            ["Tanggal", "No Jurnal", "Referensi", "Keterangan", "Item Terjual", "Kode Akun", "Nama Akun", "Debit (Rp)", "Kredit (Rp)", "Memo"]
        )
        for entry in gl.items:
            for line in entry.lines:
                rows.append(
                    [
                        entry.entry_date.isoformat(),
                        entry.entry_number,
                        entry.reference_type,
                        entry.description,
                        entry.items_summary or "",
                        line.account_code,
                        line.account_name,
                        str(line.debit),
                        str(line.credit),
                        line.memo or "",
                    ]
                )

    elif report_type == "tax_summary":
        tax = _compute_tax_summary(db, tenant_id, s_date, e_date)
        rows.append(["Ringkasan Pajak Niatra", f"{tax.start_date} s/d {tax.end_date}"])
        rows.append(["Status PKP", "PKP" if tax.is_pkp else "Non-PKP / UMKM"])
        rows.append(["NPWP", tax.npwp_number or "-"])
        rows.append(["Jumlah Transaksi", str(tax.total_transactions)])
        rows.append(["Penjualan Kotor (Rp)", str(tax.total_gross_sales)])
        rows.append(["Diskon (Rp)", str(tax.total_discount)])
        rows.append(["Biaya Packing (Rp)", str(tax.total_packing_fee)])
        rows.append(["Omzet Penjualan POS / DPP (Rp)", str(tax.pos_taxable_turnover)])
        rows.append(["Pendapatan Usaha Non-POS 4103..4109 (Rp)", str(tax.other_revenue_amount)])
        rows.append(["Total Omzet Kena Pajak / DPP (Rp)", str(tax.total_taxable_turnover)])
        rows.append(
            ["Tambahan Modal Pemilik 3101 Non-Pajak (Rp)", str(tax.non_taxable_capital_inflow)]
        )
        rows.append(
            ["Titipan Ongkir Pass-Through Non-Omzet (Rp)", str(tax.total_shipping_passthrough)]
        )
        rows.append(["PPN Keluaran (Rp)", str(tax.total_ppn_keluaran)])
        rows.append(["Estimasi PPh Final UMKM (Rp)", str(tax.estimated_umkm_final_tax)])

    elif report_type == "sales":
        start_dt = datetime.combine(s_date, time.min, tzinfo=timezone.utc)
        end_next_dt = datetime.combine(e_date + timedelta(days=1), time.min, tzinfo=timezone.utc)
        sales = (
            db.execute(
                select(SalesTransaction)
                .options(selectinload(SalesTransaction.items))
                .where(
                    SalesTransaction.tenant_id == tenant_id,
                    SalesTransaction.sale_date >= start_dt,
                    SalesTransaction.sale_date < end_next_dt,
                )
                .order_by(SalesTransaction.sale_date.desc(), SalesTransaction.id.desc())
            )
            .scalars()
            .all()
        )
        rows.append(
            [
                "No Nota",
                "Tanggal",
                "Pelanggan",
                "Item Terjual",
                "WhatsApp",
                "Metode Bayar",
                "Subtotal (Rp)",
                "Diskon (Rp)",
                "Packing (Rp)",
                "DPP (Rp)",
                "PPN (Rp)",
                "Titipan Ongkir (Rp)",
                "Grand Total (Rp)",
                "Dibayar (Rp)",
                "Sisa Piutang (Rp)",
                "Status",
            ]
        )
        for s in sales:
            dt_str = (ensure_utc(s.sale_date) or utcnow()).strftime("%Y-%m-%d %H:%M")
            sale_items_txt = format_compact_items_summary(
                [it.item_name for it in (s.items or [])], max_len=120
            ) or ""
            rows.append(
                [
                    s.invoice_number,
                    dt_str,
                    s.customer_name,
                    sale_items_txt,
                    s.customer_whatsapp or "",
                    format_payment_method_label(s.payment_method),
                    str(s.subtotal_sales),
                    str(s.discount_amount),
                    str(s.packing_fee),
                    str(s.dpp_amount),
                    str(s.tax_amount),
                    str(s.shipping_fee),
                    str(s.grand_total),
                    str(s.paid_amount),
                    str(s.remaining_debt),
                    s.payment_status,
                ]
            )

    elif report_type == "expenses":
        coa_map = ensure_tenant_coa(db, tenant_id)
        stmt_exp = select(OperationalExpense).where(
            OperationalExpense.tenant_id == tenant_id,
            OperationalExpense.expense_date >= s_date,
            OperationalExpense.expense_date <= e_date,
        )
        if account_code and account_code.strip():
            stmt_exp = stmt_exp.where(
                OperationalExpense.category_account_code == account_code.strip()
            )
        expenses_rows = (
            db.execute(
                stmt_exp.order_by(
                    OperationalExpense.expense_date.desc(), OperationalExpense.id.desc()
                )
            )
            .scalars()
            .all()
        )
        rows.append(
            ["Tanggal", "Kode Akun", "Kategori", "Keterangan", "Metode Bayar", "Nominal (Rp)", "Catatan"]
        )
        total_exp = ZERO_MONEY
        for exp in expenses_rows:
            acc = coa_map.get(exp.category_account_code)
            rows.append(
                [
                    exp.expense_date.isoformat(),
                    exp.category_account_code,
                    acc.name if acc else exp.category_account_code,
                    exp.title,
                    format_payment_method_label(exp.payment_method),
                    str(exp.amount),
                    exp.notes or "",
                ]
            )
            total_exp += exp.amount
        rows.append(["", "", "", "Total Pengeluaran", "", str(total_exp.quantize(Decimal("0.01"))), ""])

    elif report_type == "incomes":
        coa_map = ensure_tenant_coa(db, tenant_id)
        stmt_inc = select(OperationalIncome).where(
            OperationalIncome.tenant_id == tenant_id,
            OperationalIncome.income_date >= s_date,
            OperationalIncome.income_date <= e_date,
        )
        if account_code and account_code.strip():
            stmt_inc = stmt_inc.where(
                OperationalIncome.category_account_code == account_code.strip()
            )
        incomes_rows = (
            db.execute(
                stmt_inc.order_by(
                    OperationalIncome.income_date.desc(), OperationalIncome.id.desc()
                )
            )
            .scalars()
            .all()
        )
        rows.append(
            ["Tanggal", "Kode Akun", "Kategori", "Keterangan", "Pembayar / Sumber", "Metode Bayar", "Nominal (Rp)", "Catatan"]
        )
        total_inc = ZERO_MONEY
        for inc in incomes_rows:
            acc = coa_map.get(inc.category_account_code)
            rows.append(
                [
                    inc.income_date.isoformat(),
                    inc.category_account_code,
                    acc.name if acc else inc.category_account_code,
                    inc.title,
                    inc.payer_name or "",
                    format_payment_method_label(inc.payment_method),
                    str(inc.amount),
                    inc.notes or "",
                ]
            )
            total_inc += inc.amount
        rows.append(["", "", "", "Total Pemasukan", "", "", str(total_inc.quantize(Decimal("0.01"))), ""])

    log_audit(
        db,
        user_id=current_user.id,
        tenant_id=tenant_id,
        action="REPORT_CSV_EXPORT",
        entity_type="report_export",
        entity_public_id=report_type,
        after_data={"report_type": report_type, "row_count": len(rows)},
        ip_address=client_ip(request),
    )
    db.commit()

    date_suffix = utcnow().strftime("%Y%m%d")
    return build_csv_response(rows, f"niatra_{report_type}_{date_suffix}.csv")


def _fetch_all_general_ledger_entries(
    db: Session,
    tenant_id: str,
    start_date: date,
    end_date: date,
    *,
    account_code: Optional[str] = None,
) -> List[GeneralLedgerEntryItem]:
    """Query seluruh baris jurnal Buku Besar SAK tanpa batas paginasi untuk ekspor A4 penuh."""
    base_filters = [
        JournalEntry.tenant_id == tenant_id,
        JournalEntry.entry_date >= start_date,
        JournalEntry.entry_date <= end_date,
    ]
    clean_code = account_code.strip() if account_code and account_code.strip() else None
    if clean_code:
        matching_entry_ids = (
            select(JournalLine.journal_entry_id)
            .join(ChartOfAccount, ChartOfAccount.id == JournalLine.account_id)
            .where(
                JournalLine.tenant_id == tenant_id,
                ChartOfAccount.tenant_id == tenant_id,
                ChartOfAccount.code == clean_code,
            )
        )
        base_filters.append(JournalEntry.id.in_(matching_entry_ids))

    entries = (
        db.execute(
            select(JournalEntry)
            .options(selectinload(JournalEntry.lines).selectinload(JournalLine.account))
            .where(*base_filters)
            .order_by(JournalEntry.entry_date.desc(), JournalEntry.id.desc())
        )
        .scalars()
        .all()
    )
    items_summary_map = resolve_journal_items_summary_map(
        db,
        tenant_id,
        [(e.reference_type, e.reference_id) for e in entries],
        max_len=56,
    )
    items: List[GeneralLedgerEntryItem] = []
    for entry in entries:
        entry_items_summary = (
            items_summary_map.get((entry.reference_type, entry.reference_id))
            if entry.reference_id
            else None
        )
        items.append(
            GeneralLedgerEntryItem(
                public_id=entry.public_id,
                entry_number=entry.entry_number,
                entry_date=entry.entry_date,
                reference_type=entry.reference_type,
                reference_id=entry.reference_id,
                description=entry.description,
                items_summary=entry_items_summary,
                total_debit=entry.total_debit,
                total_credit=entry.total_credit,
                attachment_url=entry.attachment_url,
                lines=[
                    GeneralLedgerLineItem(
                        account_code=line.account.code if line.account else "",
                        account_name=line.account.name if line.account else "",
                        debit=line.debit,
                        credit=line.credit,
                        memo=line.memo,
                    )
                    for line in entry.lines
                ],
            )
        )
    return items


@router.get("/export-pdf/{report_type}")
def export_report_pdf_a4(
    report_type: PdfReportExportType,
    request: Request,
    start_date: Optional[date] = Query(default=None),
    end_date: Optional[date] = Query(default=None),
    as_of_date: Optional[date] = Query(default=None),
    all_time: Optional[bool] = Query(default=None),
    account_code: Optional[str] = Query(default=None, max_length=20),
    branch_public_id: Optional[str] = Query(default=None, max_length=36),
    flow_type: Optional[str] = Query(default=None, max_length=10),
    q: Optional[str] = Query(default=None, max_length=120),
    days: Optional[str] = Query(default=None, max_length=16),
    include_paid: bool = Query(default=False),
    overdue_only: bool = Query(default=False),
    status_filter: Optional[str] = Query(default=None, alias="status", max_length=20),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> Response:
    """Cetak/ekspor PDF ukuran A4 berstandar SAK dari query data penuh lintas laporan keuangan."""
    tenant_id = require_user_tenant_id(current_user)
    if current_user.role in ("owner", "superadmin"):
        can_view_cost = True
        can_view_finance = True
        can_view_tax = True
    else:
        perms, _ = get_effective_permissions(db, current_user)
        can_view_finance = bool(perms.get("finance_sak", {}).get("can_view", False))
        can_view_tax = bool(perms.get("tax_report", {}).get("can_view", False))
        can_view_cost = bool(perms.get("finance_sak", {}).get("can_view_cost", False))

    if report_type == "tax_summary":
        if not (can_view_tax or can_view_finance):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Peran Anda belum memiliki izin melihat Laporan Pajak.",
            )
    elif not can_view_finance:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Peran Anda belum memiliki izin melihat Laporan Keuangan & SAK.",
        )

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
    else:
        scoped_branch = resolve_tenant_branch_optional(db, tenant_id, current_user)

    s_date, e_date = _default_month_range(start_date, end_date)
    target_date = as_of_date or utcnow().date()
    signer_info = resolve_tenant_signer(db, tenant_id, staff_user=current_user, tenant=tenant)
    pdf_bytes = b""

    if report_type == "profit_loss":
        pl = _compute_profit_loss(db, tenant_id, s_date, e_date)
        pdf_bytes = generate_profit_loss_a4_pdf(
            pl, tenant=tenant, branch=scoped_branch, signer_info=signer_info
        )
    elif report_type == "balance_sheet":
        bs = _compute_balance_sheet(db, tenant_id, target_date)
        pdf_bytes = generate_balance_sheet_a4_pdf(
            bs, tenant=tenant, branch=scoped_branch, signer_info=signer_info
        )
    elif report_type == "general_ledger":
        gl_entries = _fetch_all_general_ledger_entries(
            db, tenant_id, s_date, e_date, account_code=account_code
        )
        pdf_bytes = generate_general_ledger_a4_pdf(
            gl_entries,
            start_date=s_date,
            end_date=e_date,
            account_code=account_code.strip() if account_code and account_code.strip() else None,
            tenant=tenant,
            branch=scoped_branch,
            signer_info=signer_info,
        )
    elif report_type == "cash_flow":
        use_all_time = (
            bool(all_time) if all_time is not None else (start_date is None and end_date is None)
        )
        cf = compute_sak_cash_flow(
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
        pdf_bytes = generate_cashflow_sak_a4_pdf(
            cf,
            tenant=tenant,
            branch=scoped_branch,
            flow_type=flow_type,
            account_code=account_code,
            search_query=q,
            signer_info=signer_info,
        )
    elif report_type == "tax_summary":
        tax = _compute_tax_summary(db, tenant_id, s_date, e_date)
        pdf_bytes = generate_tax_summary_a4_pdf(
            tax, tenant=tenant, branch=scoped_branch, signer_info=signer_info
        )
    elif report_type == "analytics_report":
        analytics = build_finance_analytics_report(
            db,
            tenant_id,
            can_view_cost=can_view_cost,
            page=1,
            q=q,
            days=days,
            branch_public_id=scoped_branch_id,
            unbounded=True,
        )
        pdf_bytes = generate_analytics_report_a4_pdf(
            analytics, tenant=tenant, branch=scoped_branch, signer_info=signer_info
        )
    elif report_type == "expenses":
        coa_map = ensure_tenant_coa(db, tenant_id)
        stmt_exp = select(OperationalExpense).where(
            OperationalExpense.tenant_id == tenant_id,
            OperationalExpense.expense_date >= s_date,
            OperationalExpense.expense_date <= e_date,
        )
        clean_acc = account_code.strip() if account_code and account_code.strip() else None
        if clean_acc:
            stmt_exp = stmt_exp.where(OperationalExpense.category_account_code == clean_acc)
        exp_list = (
            db.execute(
                stmt_exp.order_by(
                    OperationalExpense.expense_date.desc(), OperationalExpense.id.desc()
                )
            )
            .scalars()
            .all()
        )
        exp_rows = [
            (
                item,
                coa_map[item.category_account_code].name
                if item.category_account_code in coa_map
                else item.category_account_code,
            )
            for item in exp_list
        ]
        pdf_bytes = generate_expenses_a4_pdf(
            exp_rows,
            start_date=s_date,
            end_date=e_date,
            account_code=clean_acc,
            tenant=tenant,
            branch=scoped_branch,
            signer_info=signer_info,
        )
    elif report_type == "incomes":
        coa_map = ensure_tenant_coa(db, tenant_id)
        stmt_inc = select(OperationalIncome).where(
            OperationalIncome.tenant_id == tenant_id,
            OperationalIncome.income_date >= s_date,
            OperationalIncome.income_date <= e_date,
        )
        clean_acc = account_code.strip() if account_code and account_code.strip() else None
        if clean_acc:
            stmt_inc = stmt_inc.where(OperationalIncome.category_account_code == clean_acc)
        inc_list = (
            db.execute(
                stmt_inc.order_by(
                    OperationalIncome.income_date.desc(), OperationalIncome.id.desc()
                )
            )
            .scalars()
            .all()
        )
        capital_inflow_total = ZERO_MONEY
        filtered_inc_list: List[OperationalIncome] = []
        for item in inc_list:
            if clean_acc is None and item.category_account_code == "3101":
                capital_inflow_total += to_decimal(item.amount)
                continue
            filtered_inc_list.append(item)
        capital_inflow_total = capital_inflow_total.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)

        inc_rows = [
            (
                item,
                coa_map[item.category_account_code].name
                if item.category_account_code in coa_map
                else item.category_account_code,
            )
            for item in filtered_inc_list
        ]

        inv_cash_raw = db.execute(
            select(func.coalesce(func.sum(JournalLine.debit), 0))
            .join(JournalEntry, JournalEntry.id == JournalLine.journal_entry_id)
            .join(ChartOfAccount, ChartOfAccount.id == JournalLine.account_id)
            .where(
                JournalEntry.tenant_id == tenant_id,
                JournalEntry.reference_type.in_(["customer_invoice", "customer_invoice_payment"]),
                JournalEntry.entry_date >= s_date,
                JournalEntry.entry_date <= e_date,
                ChartOfAccount.code.in_(("1101", "1102")),
            )
        ).scalar_one()
        invoice_cash_collections = to_decimal(inv_cash_raw).quantize(
            Decimal("0.01"), rounding=ROUND_HALF_UP
        )

        accrual_rows = db.execute(
            select(
                func.coalesce(func.sum(JournalLine.debit), 0),
                func.coalesce(func.sum(JournalLine.credit), 0),
            )
            .join(JournalEntry, JournalEntry.id == JournalLine.journal_entry_id)
            .join(ChartOfAccount, ChartOfAccount.id == JournalLine.account_id)
            .where(
                JournalEntry.tenant_id == tenant_id,
                JournalEntry.entry_date >= s_date,
                JournalEntry.entry_date <= e_date,
                ChartOfAccount.code.in_(NON_POS_REVENUE_CODES),
            )
        ).one()
        accrual_non_pos_revenue = (
            to_decimal(accrual_rows[1]) - to_decimal(accrual_rows[0])
        ).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)

        pdf_bytes = generate_incomes_a4_pdf(
            inc_rows,
            start_date=s_date,
            end_date=e_date,
            account_code=clean_acc,
            tenant=tenant,
            branch=scoped_branch,
            invoice_cash_collections=invoice_cash_collections,
            accrual_non_pos_revenue=accrual_non_pos_revenue,
            capital_inflow_total=capital_inflow_total,
            signer_info=signer_info,
        )
    elif report_type == "receivables":
        stmt_rec = (
            select(SalesTransaction)
            .options(selectinload(SalesTransaction.items))
            .where(SalesTransaction.tenant_id == tenant_id)
        )
        if not include_paid:
            stmt_rec = stmt_rec.where(SalesTransaction.remaining_debt > ZERO_MONEY)
        else:
            stmt_rec = stmt_rec.where(
                or_(
                    SalesTransaction.remaining_debt > ZERO_MONEY,
                    SalesTransaction.payment_status.in_(["tempo", "dp"]),
                )
            )
        if overdue_only:
            stmt_rec = stmt_rec.where(
                SalesTransaction.remaining_debt > ZERO_MONEY,
                SalesTransaction.due_date.is_not(None),
                SalesTransaction.due_date < utcnow().date(),
            )
        if q and q.strip():
            like_q = f"%{q.strip()}%"
            item_match_ids = select(SalesItem.sale_id).where(
                SalesItem.tenant_id == tenant_id,
                SalesItem.item_name.ilike(like_q),
            )
            stmt_rec = stmt_rec.where(
                or_(
                    SalesTransaction.customer_name.ilike(like_q),
                    SalesTransaction.invoice_number.ilike(like_q),
                    SalesTransaction.id.in_(item_match_ids),
                )
            )
        rec_rows = (
            db.execute(
                stmt_rec.order_by(SalesTransaction.due_date.asc(), SalesTransaction.id.desc())
            )
            .scalars()
            .all()
        )
        pdf_bytes = generate_receivables_a4_pdf(
            list(rec_rows),
            include_paid=include_paid,
            overdue_only=overdue_only,
            search=q,
            tenant=tenant,
            branch=scoped_branch,
            signer_info=signer_info,
        )
    elif report_type in ("recurring_incomes", "recurring_expenses"):
        rec_mode = "income" if report_type == "recurring_incomes" else "expense"
        sched_rows = (
            db.execute(
                select(RecurringSchedule)
                .where(
                    RecurringSchedule.tenant_id == tenant_id,
                    RecurringSchedule.schedule_type == rec_mode,
                )
                .order_by(RecurringSchedule.next_run_date.asc(), RecurringSchedule.id.desc())
            )
            .scalars()
            .all()
        )
        inv_stmt = select(RecurringInvoice).where(
            RecurringInvoice.tenant_id == tenant_id,
            RecurringInvoice.invoice_type == rec_mode,
        )
        clean_status = status_filter.strip() if status_filter and status_filter.strip() else None
        if clean_status and clean_status in ("unpaid", "paid", "cancelled"):
            inv_stmt = inv_stmt.where(RecurringInvoice.status == clean_status)
        inv_rows = (
            db.execute(
                inv_stmt.order_by(RecurringInvoice.issue_date.desc(), RecurringInvoice.id.desc())
            )
            .scalars()
            .all()
        )
        total_paid = Decimal("0.00")
        total_unpaid = Decimal("0.00")
        for inv in inv_rows:
            if inv.status == "paid":
                total_paid += to_decimal(inv.grand_total)
            elif inv.status == "unpaid":
                total_unpaid += to_decimal(inv.grand_total)
        pdf_bytes = generate_recurring_ledger_a4_pdf(
            rec_mode,
            list(sched_rows),
            list(inv_rows),
            total_paid=total_paid.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP),
            total_unpaid=total_unpaid.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP),
            status_filter=clean_status,
            tenant=tenant,
            branch=scoped_branch,
            signer_info=signer_info,
        )

    log_audit(
        db,
        user_id=current_user.id,
        tenant_id=tenant_id,
        action="REPORT_PDF_EXPORT",
        entity_type="report_export",
        entity_public_id=report_type,
        after_data={"report_type": report_type, "bytes_len": len(pdf_bytes)},
        ip_address=client_ip(request),
    )
    db.commit()

    date_suffix = utcnow().strftime("%Y%m%d")
    safe_slug = report_type.replace("_", "-")
    filename = f"niatra-{safe_slug}-a4-{date_suffix}.pdf"
    return Response(
        content=pdf_bytes,
        media_type="application/pdf",
        headers={
            "Content-Disposition": f'attachment; filename="{filename}"',
            "Cache-Control": "no-store",
            "X-Content-Type-Options": "nosniff",
        },
    )


def _validate_practical_custom_range(
    period: str,
    date_from: Optional[date],
    date_to: Optional[date],
) -> None:
    """Validasi rentang tanggal pilihan Laporan Praktis dengan pesan ramah petani (422)."""
    if (date_from is None) != (date_to is None):
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Dari Tanggal dan Sampai Tanggal wajib diisi dua-duanya.",
        )
    if period == "custom" and date_from is None:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Pilih Dari Tanggal dan Sampai Tanggal terlebih dahulu.",
        )
    if date_from is not None and date_to is not None:
        if date_to < date_from:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail="Sampai Tanggal lebih awal daripada Dari Tanggal. Periksa kembali rentang tanggalnya.",
            )
        if (date_to - date_from).days + 1 > 366:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail="Rentang tanggal terlalu panjang, maksimal 366 hari. Persempit rentang tanggalnya.",
            )


@router.get("/practical", response_model=PracticalFinanceReportResponse)
def get_practical_finance_report(
    period: Literal["today", "month", "custom"] = Query(default="today"),
    branch_public_id: Optional[str] = Query(default=None, max_length=36),
    reference_date: Optional[date] = Query(default=None),
    date_from: Optional[date] = Query(default=None),
    date_to: Optional[date] = Query(default=None),
    current_user: User = Depends(require_permission("finance_sak", "view")),
    db: Session = Depends(get_db),
) -> PracticalFinanceReportResponse:
    """Laporan Keuangan Praktis Petani/Bos (Hari Ini / Bulan Ini / Rentang Pilihan) beserta keterangan sebab & grafik."""
    _validate_practical_custom_range(period, date_from, date_to)
    tenant_id = require_user_tenant_id(current_user)
    can_view_cost = get_user_can_view_cost(db, current_user, "finance_sak")

    scoped_branch: Optional[Branch] = None
    scoped_branch_id: Optional[str] = None
    if branch_public_id and branch_public_id.strip():
        scoped_branch = resolve_tenant_branch(db, tenant_id, current_user, branch_public_id.strip())
        scoped_branch_id = scoped_branch.public_id

    return build_practical_finance_report(
        db,
        tenant_id,
        period=period if period in ("today", "month") else "today",
        branch_public_id=scoped_branch_id,
        branch_name=scoped_branch.name if scoped_branch is not None else None,
        reference_date=reference_date,
        can_view_cost=can_view_cost,
        date_from=date_from,
        date_to=date_to,
    )


@router.get("/practical/export-pdf")
def export_practical_finance_pdf(
    request: Request,
    period: Literal["today", "month", "custom"] = Query(default="today"),
    branch_public_id: Optional[str] = Query(default=None, max_length=36),
    reference_date: Optional[date] = Query(default=None),
    date_from: Optional[date] = Query(default=None),
    date_to: Optional[date] = Query(default=None),
    current_user: User = Depends(require_permission("finance_sak", "view")),
    db: Session = Depends(get_db),
) -> Response:
    """Cetak/ekspor PDF A4 Laporan Keuangan Praktis berbasis query penuh database & grafik tren."""
    _validate_practical_custom_range(period, date_from, date_to)
    tenant_id = require_user_tenant_id(current_user)
    tenant = db.execute(select(Tenant).where(Tenant.public_id == tenant_id)).scalar_one_or_none()
    if tenant is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Data vendor / farm tidak ditemukan.",
        )

    can_view_cost = get_user_can_view_cost(db, current_user, "finance_sak")
    scoped_branch: Optional[Branch] = None
    scoped_branch_id: Optional[str] = None
    if branch_public_id and branch_public_id.strip():
        scoped_branch = resolve_tenant_branch(db, tenant_id, current_user, branch_public_id.strip())
        scoped_branch_id = scoped_branch.public_id
    else:
        scoped_branch = resolve_tenant_branch_optional(db, tenant_id, current_user)

    report = build_practical_finance_report(
        db,
        tenant_id,
        period=period if period in ("today", "month") else "today",
        branch_public_id=scoped_branch_id,
        branch_name=scoped_branch.name if scoped_branch is not None else None,
        reference_date=reference_date,
        can_view_cost=can_view_cost,
        date_from=date_from,
        date_to=date_to,
    )
    signer_info = resolve_tenant_signer(db, tenant_id, staff_user=current_user, tenant=tenant)
    pdf_bytes = generate_practical_finance_a4_pdf(
        report,
        tenant=tenant,
        branch=scoped_branch,
        signer_info=signer_info,
    )

    log_audit(
        db,
        user_id=current_user.id,
        tenant_id=tenant_id,
        action="PRACTICAL_FINANCE_PDF_EXPORT",
        entity_type="practical_finance_report",
        entity_public_id=period,
        after_data={
            "period": period,
            "date_from": date_from.isoformat() if date_from else None,
            "date_to": date_to.isoformat() if date_to else None,
            "branch_public_id": scoped_branch_id,
            "bytes_len": len(pdf_bytes),
        },
        ip_address=client_ip(request),
    )
    db.commit()

    date_suffix = utcnow().strftime("%Y%m%d")
    filename = f"niatra-laporan-praktis-{period}-a4-{date_suffix}.pdf"
    return Response(
        content=pdf_bytes,
        media_type="application/pdf",
        headers={
            "Content-Disposition": f'attachment; filename="{filename}"',
            "Cache-Control": "no-store",
            "X-Content-Type-Options": "nosniff",
        },
    )
