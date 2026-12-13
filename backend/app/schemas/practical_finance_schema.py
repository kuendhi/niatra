from datetime import date
from decimal import Decimal
from typing import List, Literal, Optional

from pydantic import BaseModel, Field


class PracticalMetricDetailItem(BaseModel):
    label: str
    sublabel: Optional[str] = None
    amount: Optional[Decimal] = None
    note: Optional[str] = None


class PracticalMetricCard(BaseModel):
    key: str
    title: str
    amount: Optional[Decimal] = None
    secondary_label: Optional[str] = None
    secondary_amount: Optional[Decimal] = None
    tone: Literal["primary", "deep", "warning", "danger", "muted"] = "primary"
    reason_summary: str
    highlights: List[str] = Field(default_factory=list)
    details: List[PracticalMetricDetailItem] = Field(default_factory=list)


class PracticalChartPoint(BaseModel):
    date: date
    label: str
    income: Decimal
    expense: Decimal
    profit: Optional[Decimal] = None
    loss: Optional[Decimal] = None
    cash_net: Decimal


class PracticalFinanceReportResponse(BaseModel):
    period: Literal["today", "month", "custom"]
    period_label: str
    start_date: date
    end_date: date
    branch_public_id: Optional[str] = None
    branch_name: str
    can_view_cost: bool
    profit_amount: Optional[Decimal] = None
    loss_amount: Optional[Decimal] = None
    revenue_total: Decimal
    expense_total: Decimal
    cogs_total: Optional[Decimal] = None
    opname_loss_total: Optional[Decimal] = None
    new_debt_total: Decimal
    debt_paid_total: Decimal
    total_remaining_debt: Decimal
    cash_in_period: Decimal
    cash_out_period: Decimal
    cash_ready_balance: Decimal
    inventory_value_total: Optional[Decimal] = None
    cards: List[PracticalMetricCard]
    chart_series: List[PracticalChartPoint]
