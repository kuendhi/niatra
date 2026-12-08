import re
from datetime import date, datetime
from decimal import Decimal
from typing import List, Literal, Optional

from pydantic import BaseModel, ConfigDict, Field, field_validator

from app.schemas.auth_schema import SignerInfoResponse
from app.schemas.finance_schema import CashPaymentMethod
from app.services.media_service import sanitize_internal_attachment_url
from app.services.payment_method_service import normalize_payment_method

EMAIL_SIMPLE_REGEX = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")

ScheduleType = Literal["income", "expense"]
BillingCycle = Literal["weekly", "monthly", "quarterly", "yearly"]
RecurringInvoiceStatus = Literal["unpaid", "paid", "cancelled"]
CreditLevel = Literal["recommended", "normal", "warning", "danger", "critical"]


def _reject_float_money(value: object) -> object:
    if isinstance(value, (bool, float)):
        raise ValueError("Nominal uang wajib berupa angka desimal presisi/string, bukan float.")
    return value


def _validate_optional_email(value: Optional[str]) -> Optional[str]:
    if value is None:
        return None
    cleaned = value.strip()
    if not cleaned:
        return None
    if not EMAIL_SIMPLE_REGEX.match(cleaned):
        raise ValueError("Format alamat email pelanggan tidak valid.")
    return cleaned


class CustomerCreate(BaseModel):
    branch_public_id: Optional[str] = Field(default=None, max_length=36)
    name: str = Field(..., min_length=2, max_length=120)
    company_name: Optional[str] = Field(default=None, max_length=120)
    whatsapp: Optional[str] = Field(default=None, max_length=30)
    phone: Optional[str] = Field(default=None, max_length=30)
    email: Optional[str] = Field(default=None, max_length=150)
    address: Optional[str] = Field(default=None, max_length=1000)
    city: Optional[str] = Field(default=None, max_length=80)
    notes: Optional[str] = Field(default=None, max_length=1000)
    client_request_id: Optional[str] = Field(default=None, max_length=64)

    @field_validator("email", mode="before")
    @classmethod
    def check_email(cls, value: Optional[str]) -> Optional[str]:
        return _validate_optional_email(value)


class CustomerUpdate(BaseModel):
    name: Optional[str] = Field(default=None, min_length=2, max_length=120)
    company_name: Optional[str] = Field(default=None, max_length=120)
    whatsapp: Optional[str] = Field(default=None, max_length=30)
    phone: Optional[str] = Field(default=None, max_length=30)
    email: Optional[str] = Field(default=None, max_length=150)
    address: Optional[str] = Field(default=None, max_length=1000)
    city: Optional[str] = Field(default=None, max_length=80)
    notes: Optional[str] = Field(default=None, max_length=1000)
    is_active: Optional[bool] = None
    client_request_id: Optional[str] = Field(default=None, max_length=64)

    @field_validator("email", mode="before")
    @classmethod
    def check_email(cls, value: Optional[str]) -> Optional[str]:
        return _validate_optional_email(value)


class CustomerSuggestionItem(BaseModel):
    public_id: str
    name: str
    company_name: Optional[str] = None
    phone: Optional[str] = None
    whatsapp: Optional[str] = None
    address: Optional[str] = None
    total_orders: int = 0
    total_debt: Decimal = Decimal("0.00")
    unpaid_orders_count: int = 0
    nearest_due_date: Optional[date] = None
    max_overdue_days: int = 0
    days_until_due: Optional[int] = None
    credit_status: str = "NEW"
    credit_badge: str = "Pelanggan Baru"
    credit_label: str = "PELANGGAN BARU"
    credit_level: CreditLevel = "normal"


class CustomerSuggestionListResponse(BaseModel):
    items: List[CustomerSuggestionItem]


class CustomerResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    public_id: str
    branch_id: str
    name: str
    company_name: Optional[str]
    whatsapp: Optional[str]
    phone: Optional[str] = None
    email: Optional[str]
    address: Optional[str]
    city: Optional[str]
    notes: Optional[str]
    is_active: bool
    total_orders: int = 0
    total_spent: Decimal = Decimal("0.00")
    total_paid: Decimal = Decimal("0.00")
    total_debt: Decimal = Decimal("0.00")
    unpaid_orders_count: int = 0
    nearest_due_date: Optional[date] = None
    max_overdue_days: int = 0
    days_until_due: Optional[int] = None
    credit_status: str = "NEW"
    credit_badge: str = "Pelanggan Baru"
    credit_label: str = "PELANGGAN BARU"
    credit_level: CreditLevel = "normal"
    is_incomplete: bool = False
    active_recurring_count: int = 0
    unpaid_recurring_total: Decimal = Decimal("0.00")
    created_at: datetime
    updated_at: datetime


class CustomerListResponse(BaseModel):
    items: List[CustomerResponse]
    total: int
    page: int
    page_size: int


class CustomerSummaryStats(BaseModel):
    total_pos_spent: Decimal
    total_pos_paid: Decimal = Decimal("0.00")
    total_pos_debt: Decimal = Decimal("0.00")
    unpaid_orders_count: int = 0
    nearest_due_date: Optional[date] = None
    max_overdue_days: int = 0
    days_until_due: Optional[int] = None
    credit_status: str = "NEW"
    credit_badge: str = "Pelanggan Baru"
    credit_label: str = "PELANGGAN BARU"
    credit_level: CreditLevel = "normal"
    pos_transaction_count: int
    active_recurring_count: int
    unpaid_recurring_count: int
    unpaid_recurring_total: Decimal
    customer_invoice_count: int = 0
    unpaid_customer_invoice_count: int = 0
    unpaid_customer_invoice_total: Decimal = Decimal("0.00")
    operational_income_count: int = 0
    operational_income_total: Decimal = Decimal("0.00")


class CustomerPosSaleItemDetail(BaseModel):
    id: int
    item_name: str
    qty: int
    unit: str = "pcs"
    unit_price: Decimal
    subtotal: Decimal
    subtotal_price: Decimal
    attachment_url: Optional[str] = None


class CustomerPosVendorInfo(BaseModel):
    name: str
    address: Optional[str] = None
    phone: Optional[str] = None
    whatsapp: Optional[str] = None
    logo_url: Optional[str] = None


class CustomerPosSaleHistoryItem(BaseModel):
    public_id: str
    invoice_number: str
    invoice_no: str = ""
    sale_date: datetime
    transaction_date: datetime
    payment_method: str = "cash"
    payment_status: str
    subtotal_amount: Decimal = Decimal("0.00")
    discount_amount: Decimal = Decimal("0.00")
    shipping_cost: Decimal = Decimal("0.00")
    packing_cost: Decimal = Decimal("0.00")
    shipping_payer: str = "buyer"
    packing_payer: str = "buyer"
    is_pkp_applied: bool = False
    tax_percent: Decimal = Decimal("0.00")
    tax_amount: Decimal = Decimal("0.00")
    grand_total: Decimal
    paid_amount: Decimal
    remaining_debt: Decimal
    due_date: Optional[date] = None
    overdue_days: int = 0
    notes: Optional[str] = None
    attachment_url: Optional[str] = None
    has_shipping: bool = False
    shipping_provider: Optional[str] = None
    shipping_date: Optional[date] = None
    estimated_arrival_date: Optional[date] = None
    estimated_shipping_days: Optional[int] = None
    shipping_recipient_name: Optional[str] = None
    shipping_recipient_phone: Optional[str] = None
    shipping_address: Optional[str] = None
    shipping_receipt_url: Optional[str] = None
    items: List[CustomerPosSaleItemDetail] = []
    vendor_info: Optional[CustomerPosVendorInfo] = None
    signer_info: Optional[SignerInfoResponse] = None


class RecurringScheduleCreate(BaseModel):
    branch_public_id: Optional[str] = Field(default=None, max_length=36)
    schedule_type: ScheduleType
    customer_public_id: Optional[str] = Field(default=None, max_length=36)
    counterparty_name: Optional[str] = Field(default=None, max_length=120)
    title: str = Field(..., min_length=2, max_length=150)
    description: Optional[str] = Field(default=None, max_length=1000)
    category_account_code: str = Field(..., min_length=4, max_length=20)
    amount: Decimal = Field(..., gt=Decimal("0.00"))
    apply_tax_if_pkp: bool = True
    billing_cycle: BillingCycle = "monthly"
    billing_day: int = Field(default=1, ge=1, le=28)
    due_days: int = Field(default=7, ge=0, le=90)
    start_date: Optional[date] = None
    next_run_date: Optional[date] = None

    @field_validator("amount", mode="before")
    @classmethod
    def check_no_float(cls, value: object) -> object:
        return _reject_float_money(value)


class RecurringScheduleUpdate(BaseModel):
    customer_public_id: Optional[str] = Field(default=None, max_length=36)
    counterparty_name: Optional[str] = Field(default=None, max_length=120)
    title: Optional[str] = Field(default=None, min_length=2, max_length=150)
    description: Optional[str] = Field(default=None, max_length=1000)
    category_account_code: Optional[str] = Field(default=None, min_length=4, max_length=20)
    amount: Optional[Decimal] = Field(default=None, gt=Decimal("0.00"))
    apply_tax_if_pkp: Optional[bool] = None
    billing_cycle: Optional[BillingCycle] = None
    billing_day: Optional[int] = Field(default=None, ge=1, le=28)
    due_days: Optional[int] = Field(default=None, ge=0, le=90)
    next_run_date: Optional[date] = None
    is_active: Optional[bool] = None

    @field_validator("amount", mode="before")
    @classmethod
    def check_no_float(cls, value: object) -> object:
        if value is None:
            return value
        return _reject_float_money(value)


class RecurringScheduleResponse(BaseModel):
    public_id: str
    branch_id: str
    schedule_type: ScheduleType
    customer_public_id: Optional[str] = None
    customer_name: Optional[str] = None
    counterparty_name: Optional[str] = None
    title: str
    description: Optional[str] = None
    category_account_code: str
    category_name: Optional[str] = None
    amount: Decimal
    apply_tax_if_pkp: bool
    billing_cycle: BillingCycle
    billing_day: int
    due_days: int
    start_date: date
    next_run_date: date
    last_run_date: Optional[date] = None
    is_active: bool
    created_at: datetime


class RecurringUnpaidSummary(BaseModel):
    unpaid_income_count: int
    unpaid_income_total: Decimal
    unpaid_expense_count: int
    unpaid_expense_total: Decimal
    newly_generated_count: int = 0


class RecurringScheduleListResponse(BaseModel):
    items: List[RecurringScheduleResponse]
    unpaid_summary: RecurringUnpaidSummary


class RecurringInvoiceResponse(BaseModel):
    public_id: str
    branch_id: str
    schedule_public_id: str
    customer_public_id: Optional[str] = None
    invoice_type: ScheduleType
    invoice_number: str
    period_key: str
    period_label: str
    counterparty_name: str
    title: str
    description: Optional[str] = None
    category_account_code: str
    category_name: Optional[str] = None
    issue_date: date
    due_date: date
    subtotal_amount: Decimal
    is_pkp_applied: bool
    tax_percent: Decimal
    tax_amount: Decimal
    grand_total: Decimal
    status: RecurringInvoiceStatus
    paid_at: Optional[datetime] = None
    payment_method: Optional[CashPaymentMethod] = None
    payment_account_id: Optional[int] = None
    payment_notes: Optional[str] = None
    attachment_url: Optional[str] = None
    created_at: datetime


class RecurringInvoiceListResponse(BaseModel):
    items: List[RecurringInvoiceResponse]
    total_unpaid: Decimal
    total_paid: Decimal
    total_count: int


class DocumentCompanyInfo(BaseModel):
    farm_name: str
    logo_url: Optional[str] = None
    address: Optional[str] = None
    city: Optional[str] = None
    whatsapp: Optional[str] = None
    npwp_number: Optional[str] = None
    is_pkp: bool = False
    receipt_header_note: Optional[str] = None
    receipt_footer_note: Optional[str] = None


class DocumentPaymentAccountItem(BaseModel):
    public_id: str
    bank_name: str
    account_number: str
    account_holder: str


class RecurringInvoiceDocumentResponse(BaseModel):
    invoice: RecurringInvoiceResponse
    company: DocumentCompanyInfo
    customer: Optional[CustomerResponse] = None
    payment_accounts: List[DocumentPaymentAccountItem]
    signer_info: Optional[SignerInfoResponse] = None


class RecurringInvoicePayPayload(BaseModel):
    client_request_id: Optional[str] = Field(default=None, min_length=8, max_length=36)
    payment_date: Optional[date] = None
    payment_method: CashPaymentMethod = "cash"
    payment_account_public_id: Optional[str] = Field(default=None, max_length=36)
    payment_account_id: Optional[int] = Field(default=None, ge=1)
    payment_notes: Optional[str] = Field(default=None, max_length=255)
    attachment_url: Optional[str] = Field(default=None, max_length=255)

    @field_validator("attachment_url", mode="before")
    @classmethod
    def _val_rec_attachment_url(cls, value: Optional[str]) -> Optional[str]:
        return sanitize_internal_attachment_url(value)

    @field_validator("payment_method", mode="before")
    @classmethod
    def _norm_rec_pay_method(cls, value: object) -> str:
        return normalize_payment_method(
            str(value) if value is not None else None,
            allowed=("cash", "transfer", "qris", "payment_gateway"),
            default="cash",
        )


class CustomerInvoicePaymentBrief(BaseModel):
    public_id: str
    paid_at: datetime
    amount: Decimal
    payment_method: str
    payment_method_label: Optional[str] = None
    notes: Optional[str] = None
    attachment_url: Optional[str] = None


class CustomerInvoiceHistoryItem(BaseModel):
    public_id: str
    invoice_no: str
    invoice_date: date
    due_date: Optional[date] = None
    billing_mode: str = "one_time"
    status: str
    total_amount: Decimal
    paid_amount: Decimal
    remaining_amount: Decimal
    overpaid_amount: Decimal = Decimal("0.00")
    last_payment_method: Optional[str] = None
    notes: Optional[str] = None
    items_summary: List[str] = []
    payments: List[CustomerInvoicePaymentBrief] = []


class CustomerOperationalIncomeItem(BaseModel):
    public_id: str
    income_date: date
    category_account_code: str
    category_name: Optional[str] = None
    title: str
    amount: Decimal
    payment_method: str
    notes: Optional[str] = None
    attachment_url: Optional[str] = None


class CustomerDetailResponse(BaseModel):
    customer: CustomerResponse
    summary: CustomerSummaryStats
    recurring_schedules: List[RecurringScheduleResponse]
    recurring_invoices: List[RecurringInvoiceResponse]
    pos_sales: List[CustomerPosSaleHistoryItem]
    unpaid_pos_sales: List[CustomerPosSaleHistoryItem] = []
    customer_invoices: List[CustomerInvoiceHistoryItem] = []
    operational_incomes: List[CustomerOperationalIncomeItem] = []


class ReceivablesKolBreakdownItem(BaseModel):
    code: str
    label: str
    customers_count: int
    total_debt: Decimal


class ReceivableBranchOption(BaseModel):
    public_id: str
    name: str
    is_main: bool = False


class CustomerReceivablesGlobalFinancials(BaseModel):
    branch_public_id: Optional[str] = None
    scope_label: str = "Semua Outlet / Vendor"
    global_sak_receivables_balance: Decimal = Decimal("0.00")
    global_sak_cash_bank_balance: Decimal = Decimal("0.00")
    global_total_receivables: Decimal = Decimal("0.00")
    global_total_collected: Decimal = Decimal("0.00")
    global_revenue_all_time: Decimal = Decimal("0.00")
    pos_unpaid_total: Decimal = Decimal("0.00")
    customer_invoice_unpaid_total: Decimal = Decimal("0.00")
    recurring_unpaid_total: Decimal = Decimal("0.00")
    walkin_unpaid_total: Decimal = Decimal("0.00")
    walkin_unpaid_count: int = 0


class CustomerReceivablesSummary(BaseModel):
    paid_customers_count: int
    paid_total_value: Decimal
    unpaid_customers_count: int
    unpaid_total_value: Decimal
    overdue_customers_count: int
    overdue_total_value: Decimal
    kol_breakdown: List[ReceivablesKolBreakdownItem] = []
    global_financials: Optional[CustomerReceivablesGlobalFinancials] = None
    available_branches: List[ReceivableBranchOption] = []


class CustomerReceivableInvoiceItemSummary(BaseModel):
    item_name: str
    qty: int
    unit: str = "pcs"
    subtotal: Decimal


class CustomerReceivableInvoiceItem(BaseModel):
    public_id: str
    invoice_no: str
    source_type: str = "pos_sale"
    transaction_date: datetime
    due_date: Optional[date] = None
    overdue_days: int = 0
    grand_total: Decimal
    paid_amount: Decimal
    remaining_debt: Decimal
    items_summary: List[CustomerReceivableInvoiceItemSummary] = []


class CustomerReceivableDetailRow(BaseModel):
    customer_public_id: str
    name: str
    company_name: Optional[str] = None
    phone: Optional[str] = None
    address: Optional[str] = None
    total_orders: int = 0
    total_debt: Decimal
    total_spent: Decimal
    total_paid: Decimal
    nearest_due_date: Optional[date] = None
    max_overdue_days: int = 0
    days_until_due: Optional[int] = None
    collectibility_code: str
    collectibility_label: str
    collectibility_badge: str
    collectibility_level: CreditLevel
    unpaid_invoices: List[CustomerReceivableInvoiceItem] = []


class CustomerReceivablesResponse(BaseModel):
    summary: CustomerReceivablesSummary
    vendor_info: Optional[CustomerPosVendorInfo] = None
    signer_info: Optional[SignerInfoResponse] = None
    items: List[CustomerReceivableDetailRow] = []
    total: int = 0
    page: int = 1
    page_size: int = 20
    total_pages: int = 1
