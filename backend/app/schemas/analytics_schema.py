from datetime import date
from decimal import Decimal
from typing import List, Optional

from pydantic import BaseModel


class AnalyticsItemRow(BaseModel):
    item_key: str
    item_name: str
    source_type: str  # "catalog" | "direct"
    sku: Optional[str] = None
    stock_qty: Optional[int] = None
    status_label: str
    total_qty: int
    total_revenue: Decimal
    total_profit: Optional[Decimal] = None
    profit_margin_percent: Optional[Decimal] = None
    cost_unavailable: bool = False


class PaginatedAnalyticsItems(BaseModel):
    items: List[AnalyticsItemRow]
    page: int
    page_size: int
    total_items: int
    total_pages: int


class AnalyticsCustomerRow(BaseModel):
    customer_public_id: Optional[str] = None
    customer_name: str
    whatsapp: Optional[str] = None
    orders_count: int
    total_spent: Decimal
    total_paid: Decimal
    total_profit: Optional[Decimal] = None
    total_debt: Decimal
    unpaid_orders_count: int
    nearest_due_date: Optional[date] = None
    max_overdue_days: int
    credit_status: str
    credit_badge: str
    reason_summary: Optional[str] = None
    cost_unavailable: bool = False


class AnalyticsChartPoint(BaseModel):
    label: str
    value: Decimal
    secondary_value: Decimal = Decimal("0.00")
    tag: Optional[str] = None


class AllItemsSummarySeries(BaseModel):
    total_unique_items: int
    catalog_items_count: int
    direct_items_count: int
    sold_items_count: int
    total_qty_sold: int
    total_items_revenue: Decimal


class AnalyticsChartSeries(BaseModel):
    top_selling: List[AnalyticsChartPoint]
    most_profitable: List[AnalyticsChartPoint]
    all_items_summary: AllItemsSummarySeries
    loyal_customers: List[AnalyticsChartPoint]
    worst_customers: List[AnalyticsChartPoint]


class FinanceAnalyticsReportResponse(BaseModel):
    period_label: str
    days_filter: str
    search_query: Optional[str] = None
    can_view_cost: bool
    top_selling_items: List[AnalyticsItemRow]
    most_profitable_items: List[AnalyticsItemRow]
    all_items_paginated: PaginatedAnalyticsItems
    top_loyal_profitable_customers: List[AnalyticsCustomerRow]
    worst_financial_customers: List[AnalyticsCustomerRow]
    chart_series: AnalyticsChartSeries
