from datetime import date
from decimal import Decimal
from typing import List, Literal, Optional

from pydantic import BaseModel, Field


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


class AnalyticsReturnItemRow(BaseModel):
    item_key: str
    item_name: str
    source_type: str
    sku: Optional[str] = None
    return_qty: int
    return_amount: Decimal
    return_orders_count: int
    return_reasons: List[str] = Field(default_factory=list)
    last_return_date: Optional[date] = None


class AnalyticsReturnCustomerRow(BaseModel):
    customer_public_id: Optional[str] = None
    customer_name: str
    whatsapp: Optional[str] = None
    return_orders_count: int
    return_items_qty: int
    total_return_amount: Decimal
    return_reasons: List[str] = Field(default_factory=list)


class AnalyticsItemsBucketContainer(BaseModel):
    bucket_code: Literal["analytic"] = "analytic"
    bucket_label: str = "Barang Analisa (Penjualan Biasa)"
    transaction_kind: Literal["non_return"] = "non_return"
    total_unique_items: int
    total_qty: int
    total_amount: Decimal
    unique_customers_count: int
    items: List[AnalyticsItemRow] = Field(default_factory=list)
    customers: List[AnalyticsCustomerRow] = Field(default_factory=list)


class ReturnItemsBucketContainer(BaseModel):
    bucket_code: Literal["return"] = "return"
    bucket_label: str = "Barang Retur"
    transaction_kind: Literal["return"] = "return"
    total_unique_items: int
    total_qty: int
    total_amount: Decimal
    unique_customers_count: int
    items: List[AnalyticsReturnItemRow] = Field(default_factory=list)
    customers: List[AnalyticsReturnCustomerRow] = Field(default_factory=list)


class AnalyticsReturnBucketSummary(BaseModel):
    transaction_filter: Literal["all", "non_return", "return"] = "all"
    non_return_transactions_count: int
    return_transactions_count: int
    analytic_items_count: int
    return_items_count: int
    analytic_revenue_total: Decimal
    return_amount_total: Decimal
    net_after_return_total: Decimal


class FinanceAnalyticsReportResponse(BaseModel):
    period_label: str
    days_filter: str
    search_query: Optional[str] = None
    can_view_cost: bool
    transaction_filter: Literal["all", "non_return", "return"] = "all"
    top_selling_items: List[AnalyticsItemRow]
    most_profitable_items: List[AnalyticsItemRow]
    all_items_paginated: PaginatedAnalyticsItems
    top_loyal_profitable_customers: List[AnalyticsCustomerRow]
    worst_financial_customers: List[AnalyticsCustomerRow]
    chart_series: AnalyticsChartSeries
    bucket_summary: AnalyticsReturnBucketSummary
    analytic_items_bucket: AnalyticsItemsBucketContainer
    return_items_bucket: ReturnItemsBucketContainer
