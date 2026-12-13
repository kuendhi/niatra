from datetime import date
from decimal import Decimal
from typing import List, Literal, Optional

from pydantic import BaseModel

from app.schemas.analytics_schema import (
    AnalyticsItemsBucketContainer,
    AnalyticsReturnBucketSummary,
    ReturnItemsBucketContainer,
)
from app.schemas.invoice_schema import CustomerInvoiceSummaryResponse


class DashboardDailySeriesPoint(BaseModel):
    date: date
    label: str
    income: Decimal
    expense: Decimal
    net: Decimal


class DashboardOwnerSummaryResponse(BaseModel):
    today_date: date
    branch_public_id: Optional[str] = None
    today_transactions_count: int
    today_transactions_total: Decimal
    today_cash_inflow: Decimal
    today_sales_paid_total: Decimal
    today_sales_debt_total: Decimal
    today_income_total: Decimal
    today_expense_total: Decimal
    today_net_result: Decimal
    today_net_status: Literal["profit", "loss", "breakeven"]
    today_cogs_total: Decimal = Decimal("0.00")
    today_gross_revenue_total: Decimal = Decimal("0.00")
    today_gross_profit: Decimal = Decimal("0.00")
    today_gross_status: Literal["profit", "loss", "breakeven"] = "breakeven"
    all_time_revenue_total: Decimal = Decimal("0.00")
    all_time_cogs_total: Decimal = Decimal("0.00")
    all_time_gross_profit: Decimal = Decimal("0.00")
    all_time_gross_status: Literal["profit", "loss", "breakeven"] = "breakeven"
    today_customer_invoice_income: Decimal = Decimal("0.00")
    today_customer_invoice_recurring_income: Decimal = Decimal("0.00")
    today_customer_invoice_one_time_income: Decimal = Decimal("0.00")
    today_customer_invoice_count: int = 0
    today_customer_invoice_cash: Decimal = Decimal("0.00")
    today_customer_invoice_cogs: Decimal = Decimal("0.00")
    today_recurring_invoice_income: Decimal = Decimal("0.00")
    today_recurring_invoice_expense: Decimal = Decimal("0.00")
    invoice_receivables_total: Decimal = Decimal("0.00")
    today_income_pos: Decimal = Decimal("0.00")
    today_income_wizard: Decimal = Decimal("0.00")
    today_income_invoice: Decimal = Decimal("0.00")
    today_expense_pos: Decimal = Decimal("0.00")
    today_expense_wizard: Decimal = Decimal("0.00")
    today_expense_invoice: Decimal = Decimal("0.00")
    week_start_date: Optional[date] = None
    week_income_pos: Decimal = Decimal("0.00")
    week_income_wizard: Decimal = Decimal("0.00")
    week_income_invoice: Decimal = Decimal("0.00")
    week_income_total: Decimal = Decimal("0.00")
    week_expense_pos: Decimal = Decimal("0.00")
    week_expense_wizard: Decimal = Decimal("0.00")
    week_expense_invoice: Decimal = Decimal("0.00")
    week_expense_total: Decimal = Decimal("0.00")
    total_receivables_debt: Decimal
    receivable_customers_count: int
    overdue_customers_count: int
    monthly_fixed_obligations_total: Decimal
    active_fixed_expense_count: int
    attention_notes: List[str]
    last_7_days_series: List[DashboardDailySeriesPoint]
    receipt_payments: Optional[CustomerInvoiceSummaryResponse] = None
    can_view_cost: bool = False
    bucket_summary: Optional[AnalyticsReturnBucketSummary] = None
    analytic_items_bucket: Optional[AnalyticsItemsBucketContainer] = None
    return_items_bucket: Optional[ReturnItemsBucketContainer] = None
