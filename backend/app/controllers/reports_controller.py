from datetime import date, datetime, time, timedelta, timezone
from decimal import Decimal, ROUND_HALF_UP
from typing import Any, Dict, List, Literal, Optional, Tuple

from fastapi import APIRouter, Depends, HTTPException, Query, Request, Response, status
from sqlalchemy import func, select
from sqlalchemy.orm import Session, selectinload

from app.core.database import get_db
from app.middlewares.auth_guard import require_permission
from app.models.accounting import ChartOfAccount, JournalEntry, JournalLine
from app.models.core_operations import OperationalExpense, OperationalIncome, SalesTransaction
from app.models.customer_recurring import RecurringInvoice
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
    to_decimal,
)
from app.services.audit_service import log_audit
from app.services.tax_record_service import (
    list_tenant_tax_records,
    serialize_tax_record,
    upsert_tax_record,
)
from app.services.pos_finance_helpers import (
    build_csv_response,
    client_ip,
    get_or_create_tenant_setting,
    require_user_tenant_id,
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

    total_revenue = ZERO_MONEY
    total_cogs = ZERO_MONEY
    total_expenses = ZERO_MONEY

    for acc in sorted(coa_map.values(), key=lambda a: a.code):
        deb, cred = totals_by_acc_id.get(acc.id, (ZERO_MONEY, ZERO_MONEY))
        if acc.account_type == "revenue":
            amount = (cred - deb).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
            revenues.append(
                AccountBalanceLine(
                    account_code=acc.code,
                    account_name=acc.name,
                    account_type=acc.account_type,
                    amount=amount,
                )
            )
            total_revenue += amount
        elif acc.account_type == "cogs":
            amount = (deb - cred).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
            cogs.append(
                AccountBalanceLine(
                    account_code=acc.code,
                    account_name=acc.name,
                    account_type=acc.account_type,
                    amount=amount,
                )
            )
            total_cogs += amount
        elif acc.account_type == "expense":
            amount = (deb - cred).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
            expenses.append(
                AccountBalanceLine(
                    account_code=acc.code,
                    account_name=acc.name,
                    account_type=acc.account_type,
                    amount=amount,
                )
            )
            total_expenses += amount

    total_revenue = total_revenue.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
    total_cogs = total_cogs.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
    total_expenses = total_expenses.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
    gross_profit = (total_revenue - total_cogs).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
    net_profit = (gross_profit - total_expenses).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)

    return ProfitLossResponse(
        start_date=start_date,
        end_date=end_date,
        revenues=revenues,
        cogs=cogs,
        expenses=expenses,
        total_revenue=total_revenue,
        total_cogs=total_cogs,
        gross_profit=gross_profit,
        total_expenses=total_expenses,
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

    total_assets = ZERO_MONEY
    total_liabilities = ZERO_MONEY
    total_equity_accounts = ZERO_MONEY
    current_earnings = ZERO_MONEY

    for acc in sorted(coa_map.values(), key=lambda a: a.code):
        deb, cred = totals_by_acc_id.get(acc.id, (ZERO_MONEY, ZERO_MONEY))
        if acc.account_type == "asset":
            bal = (deb - cred).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
            assets.append(
                AccountBalanceLine(
                    account_code=acc.code,
                    account_name=acc.name,
                    account_type=acc.account_type,
                    amount=bal,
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
    coa_map = ensure_tenant_coa(db, tenant_id)
    db.flush()
    cash_codes = ("1101", "1102")
    cash_acc_ids = [coa_map[c].id for c in cash_codes if c in coa_map]

    opening_rows = db.execute(
        select(
            JournalLine.account_id,
            func.coalesce(func.sum(JournalLine.debit), 0),
            func.coalesce(func.sum(JournalLine.credit), 0),
        )
        .join(JournalEntry, JournalEntry.id == JournalLine.journal_entry_id)
        .where(
            JournalEntry.tenant_id == tenant_id,
            JournalEntry.entry_date < start_date,
            JournalLine.account_id.in_(cash_acc_ids),
        )
        .group_by(JournalLine.account_id)
    ).all()

    opening_by_id: Dict[int, Decimal] = {
        int(acc_id): (to_decimal(deb) - to_decimal(cred)).quantize(Decimal("0.01"))
        for acc_id, deb, cred in opening_rows
    }

    period_rows = db.execute(
        select(JournalLine, JournalEntry, ChartOfAccount)
        .join(JournalEntry, JournalEntry.id == JournalLine.journal_entry_id)
        .join(ChartOfAccount, ChartOfAccount.id == JournalLine.account_id)
        .where(
            JournalEntry.tenant_id == tenant_id,
            JournalEntry.entry_date >= start_date,
            JournalEntry.entry_date <= end_date,
            ChartOfAccount.code.in_(cash_codes),
        )
        .order_by(
            JournalEntry.entry_date.asc(),
            JournalEntry.id.asc(),
            JournalLine.id.asc(),
        )
    ).all()

    in_by_code: Dict[str, Decimal] = {c: ZERO_MONEY for c in cash_codes}
    out_by_code: Dict[str, Decimal] = {c: ZERO_MONEY for c in cash_codes}
    movements: List[CashFlowMovementItem] = []

    for line, entry, acc in period_rows:
        cash_in = to_decimal(line.debit)
        cash_out = to_decimal(line.credit)
        in_by_code[acc.code] += cash_in
        out_by_code[acc.code] += cash_out
        movements.append(
            CashFlowMovementItem(
                entry_date=entry.entry_date,
                entry_number=entry.entry_number,
                account_code=acc.code,
                account_name=acc.name,
                reference_type=entry.reference_type,
                description=entry.description,
                cash_in=cash_in,
                cash_out=cash_out,
                memo=line.memo,
                attachment_url=entry.attachment_url,
            )
        )

    accounts_summary: List[CashFlowAccountSummary] = []
    opening_total = ZERO_MONEY
    total_in = ZERO_MONEY
    total_out = ZERO_MONEY

    for code in cash_codes:
        acc = coa_map[code]
        open_bal = opening_by_id.get(acc.id, ZERO_MONEY)
        c_in = in_by_code[code].quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
        c_out = out_by_code[code].quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
        close_bal = (open_bal + c_in - c_out).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
        accounts_summary.append(
            CashFlowAccountSummary(
                account_code=acc.code,
                account_name=acc.name,
                opening_balance=open_bal,
                cash_in=c_in,
                cash_out=c_out,
                closing_balance=close_bal,
            )
        )
        opening_total += open_bal
        total_in += c_in
        total_out += c_out

    opening_total = opening_total.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
    total_in = total_in.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
    total_out = total_out.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
    net_flow = (total_in - total_out).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
    closing_total = (opening_total + net_flow).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)

    return CashFlowResponse(
        start_date=start_date,
        end_date=end_date,
        opening_balance=opening_total,
        total_cash_in=total_in,
        total_cash_out=total_out,
        net_cash_flow=net_flow,
        closing_balance=closing_total,
        accounts=accounts_summary,
        movements=movements,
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

    items: List[GeneralLedgerEntryItem] = []
    for entry in entries:
        items.append(
            GeneralLedgerEntryItem(
                public_id=entry.public_id,
                entry_number=entry.entry_number,
                entry_date=entry.entry_date,
                reference_type=entry.reference_type,
                reference_id=entry.reference_id,
                description=entry.description,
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
    if (not setting.is_pkp) and setting.umkm_final_tax_enabled and umkm_pct > ZERO_MONEY:
        estimated_umkm_final_tax = (
            total_taxable_turnover * umkm_pct / Decimal("100")
        ).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)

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
    current_user: User = Depends(require_permission("finance_sak", "view")),
    db: Session = Depends(get_db),
) -> CashFlowResponse:
    tenant_id = require_user_tenant_id(current_user)
    s_date, e_date = _default_month_range(start_date, end_date)
    res = _compute_cash_flow(db, tenant_id, s_date, e_date)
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
        rows.append(["Laporan Laba Rugi SAK", f"{pl.start_date} s/d {pl.end_date}", ""])
        rows.append(["Kode Akun", "Nama Akun", "Kategori", "Nominal (Rp)"])
        for line in pl.revenues + pl.cogs + pl.expenses:
            rows.append([line.account_code, line.account_name, line.account_type, str(line.amount)])
        rows.append(["", "Total Pendapatan", "summary", str(pl.total_revenue)])
        rows.append(["", "Total HPP", "summary", str(pl.total_cogs)])
        rows.append(["", "Laba Kotor", "summary", str(pl.gross_profit)])
        rows.append(["", "Total Beban Operasional", "summary", str(pl.total_expenses)])
        rows.append(["", "Laba Bersih", "summary", str(pl.net_profit)])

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
            ["Tanggal", "No Jurnal", "Referensi", "Keterangan", "Kode Akun", "Nama Akun", "Debit (Rp)", "Kredit (Rp)", "Memo"]
        )
        for entry in gl.items:
            for line in entry.lines:
                rows.append(
                    [
                        entry.entry_date.isoformat(),
                        entry.entry_number,
                        entry.reference_type,
                        entry.description,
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
            rows.append(
                [
                    s.invoice_number,
                    dt_str,
                    s.customer_name,
                    s.customer_whatsapp or "",
                    s.payment_method,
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
                    exp.payment_method,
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
                    inc.payment_method,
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
