from datetime import date, datetime, time, timezone
from decimal import Decimal
from typing import Dict, List, Literal, Optional

from pydantic import BaseModel, ConfigDict, Field, field_validator

from app.services.addon_registry_service import validate_source_module
from app.services.media_service import sanitize_internal_attachment_url
from app.services.payment_method_service import normalize_payment_method

CashPaymentMethod = Literal["cash", "transfer", "qris", "payment_gateway"]
_CASH_METHODS_TUPLE = ("cash", "transfer", "qris", "payment_gateway")


def _reject_float_money(value: object) -> object:
    if isinstance(value, (bool, float)):
        raise ValueError("Nominal uang wajib berupa angka desimal presisi/string, bukan float.")
    return value


class ReceivablePaymentCreate(BaseModel):
    client_request_id: Optional[str] = Field(default=None, min_length=8, max_length=36)
    payment_date: Optional[datetime] = None
    amount: Decimal = Field(..., gt=Decimal("0.00"))
    payment_method: CashPaymentMethod = "cash"
    payment_account_public_id: Optional[str] = Field(default=None, max_length=36)
    payment_account_id: Optional[int] = Field(default=None, ge=1)
    notes: Optional[str] = Field(default=None, max_length=255)
    attachment_url: Optional[str] = Field(default=None, max_length=255)

    @field_validator("amount", mode="before")
    @classmethod
    def check_no_float(cls, value: object) -> object:
        return _reject_float_money(value)

    @field_validator("attachment_url", mode="before")
    @classmethod
    def check_recv_attachment_url(cls, value: Optional[str]) -> Optional[str]:
        return sanitize_internal_attachment_url(value)

    @field_validator("payment_method", mode="before")
    @classmethod
    def norm_recv_pay_method(cls, value: object) -> str:
        return normalize_payment_method(
            str(value) if value is not None else None,
            allowed=_CASH_METHODS_TUPLE,
            default="cash",
        )


class ReceivablePaymentHistoryResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    public_id: str
    payment_date: datetime
    amount: Decimal
    payment_method: CashPaymentMethod
    payment_account_id: Optional[int]
    notes: Optional[str]
    attachment_url: Optional[str] = None
    created_at: datetime

    @field_validator("payment_method", mode="before")
    @classmethod
    def norm_recv_hist_method(cls, value: object) -> str:
        return normalize_payment_method(
            str(value) if value is not None else None,
            allowed=_CASH_METHODS_TUPLE,
            default="cash",
        )


class ReceivableItemResponse(BaseModel):
    sale_public_id: str
    invoice_number: str
    sale_date: datetime
    customer_name: str
    customer_whatsapp: Optional[str]
    items_summary: Optional[str] = None
    grand_total: Decimal
    paid_amount: Decimal
    remaining_debt: Decimal
    due_date: Optional[date]
    payment_status: Literal["partial", "unpaid", "paid"]
    is_overdue: bool
    payments: List[ReceivablePaymentHistoryResponse]


class ReceivableListResponse(BaseModel):
    items: List[ReceivableItemResponse]
    total_outstanding_debt: Decimal
    overdue_count: int
    total_count: int


class OperationalExpenseCreate(BaseModel):
    client_request_id: Optional[str] = Field(default=None, min_length=8, max_length=36)
    branch_public_id: Optional[str] = Field(default=None, max_length=36)
    expense_date: Optional[date] = None
    category_account_code: str = Field(..., min_length=4, max_length=20)
    title: str = Field(..., min_length=2, max_length=150)
    amount: Decimal = Field(..., gt=Decimal("0.00"))
    payment_method: CashPaymentMethod = "cash"
    payment_account_public_id: Optional[str] = Field(default=None, max_length=36)
    payment_account_id: Optional[int] = Field(default=None, ge=1)
    notes: Optional[str] = Field(default=None, max_length=1000)
    attachment_url: Optional[str] = Field(default=None, max_length=255)
    source_module: Optional[str] = Field(default=None, max_length=40)
    source_ref_id: Optional[str] = Field(default=None, max_length=64)
    use_existing_stock: bool = False
    stock_item_name: Optional[str] = Field(default=None, max_length=150)
    stock_qty: int = Field(default=1, ge=1, le=100000)
    koi_item_public_id: Optional[str] = Field(default=None, max_length=36)
    warehouse_public_id: Optional[str] = Field(default=None, max_length=36)

    @field_validator("amount", mode="before")
    @classmethod
    def check_no_float(cls, value: object) -> object:
        return _reject_float_money(value)

    @field_validator("attachment_url", mode="before")
    @classmethod
    def check_expense_attachment_url(cls, value: Optional[str]) -> Optional[str]:
        return sanitize_internal_attachment_url(value)

    @field_validator("source_module", mode="before")
    @classmethod
    def check_expense_source_module(cls, value: Optional[str]) -> Optional[str]:
        return validate_source_module(value)

    @field_validator("payment_method", mode="before")
    @classmethod
    def norm_expense_method(cls, value: object) -> str:
        return normalize_payment_method(
            str(value) if value is not None else None,
            allowed=_CASH_METHODS_TUPLE,
            default="cash",
        )


class OperationalExpenseResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    public_id: str
    branch_id: str
    client_request_id: Optional[str]
    expense_date: date
    category_account_code: str
    category_account_name: Optional[str] = None
    category_name: Optional[str] = None
    title: str
    amount: Decimal
    payment_method: CashPaymentMethod
    payment_account_id: Optional[int]
    notes: Optional[str]
    attachment_url: Optional[str] = None
    source_module: Optional[str] = None
    source_ref_id: Optional[str] = None
    created_at: datetime

    @field_validator("payment_method", mode="before")
    @classmethod
    def norm_exp_resp_method(cls, value: object) -> str:
        return normalize_payment_method(
            str(value) if value is not None else None,
            allowed=_CASH_METHODS_TUPLE,
            default="cash",
        )


class OperationalExpenseListResponse(BaseModel):
    items: List[OperationalExpenseResponse]
    total_amount: Decimal
    total_shipping_settlement: Decimal
    total_count: int


class OperationalIncomeCreate(BaseModel):
    client_request_id: Optional[str] = Field(default=None, min_length=8, max_length=36)
    branch_public_id: Optional[str] = Field(default=None, max_length=36)
    income_date: Optional[date] = None
    category_account_code: str = Field(..., min_length=4, max_length=20)
    title: str = Field(..., min_length=2, max_length=150)
    payer_name: Optional[str] = Field(default=None, max_length=120)
    amount: Decimal = Field(..., gt=Decimal("0.00"))
    payment_method: CashPaymentMethod = "cash"
    payment_account_public_id: Optional[str] = Field(default=None, max_length=36)
    payment_account_id: Optional[int] = Field(default=None, ge=1)
    notes: Optional[str] = Field(default=None, max_length=1000)
    attachment_url: Optional[str] = Field(default=None, max_length=255)
    source_module: Optional[str] = Field(default=None, max_length=40)
    source_ref_id: Optional[str] = Field(default=None, max_length=64)
    use_existing_stock: bool = False
    stock_item_name: Optional[str] = Field(default=None, max_length=150)
    stock_qty: int = Field(default=1, ge=1, le=100000)
    koi_item_public_id: Optional[str] = Field(default=None, max_length=36)
    warehouse_public_id: Optional[str] = Field(default=None, max_length=36)

    @field_validator("amount", mode="before")
    @classmethod
    def check_no_float(cls, value: object) -> object:
        return _reject_float_money(value)

    @field_validator("attachment_url", mode="before")
    @classmethod
    def check_income_attachment_url(cls, value: Optional[str]) -> Optional[str]:
        return sanitize_internal_attachment_url(value)

    @field_validator("source_module", mode="before")
    @classmethod
    def check_income_source_module(cls, value: Optional[str]) -> Optional[str]:
        return validate_source_module(value)

    @field_validator("payment_method", mode="before")
    @classmethod
    def norm_income_method(cls, value: object) -> str:
        return normalize_payment_method(
            str(value) if value is not None else None,
            allowed=_CASH_METHODS_TUPLE,
            default="cash",
        )


class OperationalIncomeUpdate(BaseModel):
    income_date: Optional[date] = None
    category_account_code: str = Field(..., min_length=4, max_length=20)
    title: str = Field(..., min_length=2, max_length=150)
    payer_name: Optional[str] = Field(default=None, max_length=120)
    amount: Decimal = Field(..., gt=Decimal("0.00"))
    payment_method: CashPaymentMethod = "cash"
    payment_account_public_id: Optional[str] = Field(default=None, max_length=36)
    payment_account_id: Optional[int] = Field(default=None, ge=1)
    notes: Optional[str] = Field(default=None, max_length=1000)
    attachment_url: Optional[str] = Field(default=None, max_length=255)

    @field_validator("amount", mode="before")
    @classmethod
    def check_no_float(cls, value: object) -> object:
        return _reject_float_money(value)

    @field_validator("attachment_url", mode="before")
    @classmethod
    def check_income_update_attachment_url(cls, value: Optional[str]) -> Optional[str]:
        return sanitize_internal_attachment_url(value)

    @field_validator("payment_method", mode="before")
    @classmethod
    def norm_income_update_method(cls, value: object) -> str:
        return normalize_payment_method(
            str(value) if value is not None else None,
            allowed=_CASH_METHODS_TUPLE,
            default="cash",
        )


class OperationalIncomeDeleteResponse(BaseModel):
    public_id: str
    deleted: bool = True
    message: str
    reversal_journal_numbers: List[str] = Field(default_factory=list)


class OperationalIncomeResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    public_id: str
    branch_id: str
    client_request_id: Optional[str]
    income_date: date
    category_account_code: str
    category_account_name: Optional[str] = None
    category_name: Optional[str] = None
    title: str
    payer_name: Optional[str] = None
    amount: Decimal
    payment_method: CashPaymentMethod
    payment_account_id: Optional[int]
    notes: Optional[str]
    attachment_url: Optional[str] = None
    source_module: Optional[str] = None
    source_ref_id: Optional[str] = None
    created_at: datetime

    @field_validator("payment_method", mode="before")
    @classmethod
    def norm_inc_resp_method(cls, value: object) -> str:
        return normalize_payment_method(
            str(value) if value is not None else None,
            allowed=_CASH_METHODS_TUPLE,
            default="cash",
        )


class OperationalIncomeListResponse(BaseModel):
    items: List[OperationalIncomeResponse]
    total_amount: Decimal
    total_revenue_amount: Decimal
    total_capital_amount: Decimal
    total_count: int


class FinanceCategoryItem(BaseModel):
    code: str
    name: str
    account_name: str
    account_type: str
    group: Literal["expense", "liability", "revenue", "equity"]
    sak_note: str


class FinanceCategoryListResponse(BaseModel):
    expenses: List[FinanceCategoryItem]
    incomes: List[FinanceCategoryItem]


class AccountBalanceLine(BaseModel):
    account_code: str
    account_name: str
    account_type: str
    amount: Decimal
    items_summary: Optional[str] = None


class ProfitLossResponse(BaseModel):
    sak_standard: str = "SAK EMKM / SAK Entitas Privat"
    start_date: date
    end_date: date
    revenues: List[AccountBalanceLine]
    cogs: List[AccountBalanceLine]
    expenses: List[AccountBalanceLine]
    other_incomes: List[AccountBalanceLine] = Field(default_factory=list)
    tax_expenses: List[AccountBalanceLine] = Field(default_factory=list)
    total_revenue: Decimal
    total_cogs: Decimal
    gross_profit: Decimal
    total_expenses: Decimal
    operating_profit: Decimal = Decimal("0.00")
    total_other_income: Decimal = Decimal("0.00")
    profit_before_tax: Decimal = Decimal("0.00")
    total_tax_expense: Decimal = Decimal("0.00")
    net_profit: Decimal


class BalanceSheetResponse(BaseModel):
    sak_standard: str = "SAK EMKM / SAK Entitas Privat"
    as_of_date: date
    assets: List[AccountBalanceLine]
    liabilities: List[AccountBalanceLine]
    equities: List[AccountBalanceLine]
    current_earnings: Decimal
    total_assets: Decimal
    total_liabilities: Decimal
    total_equity_accounts: Decimal
    total_equity: Decimal
    total_liabilities_and_equity: Decimal
    is_balanced: bool


class CashFlowAccountSummary(BaseModel):
    account_code: str
    account_name: str
    opening_balance: Decimal
    cash_in: Decimal
    cash_out: Decimal
    closing_balance: Decimal


class CashFlowMovementItem(BaseModel):
    entry_date: date
    entry_number: str
    account_code: str
    account_name: str
    reference_type: str
    description: str
    items_summary: Optional[str] = None
    cash_in: Decimal
    cash_out: Decimal
    memo: Optional[str]
    attachment_url: Optional[str] = None


class CashFlowSakActivitySummary(BaseModel):
    operating_in: Decimal = Decimal("0.00")
    operating_out: Decimal = Decimal("0.00")
    operating_net: Decimal = Decimal("0.00")
    investing_in: Decimal = Decimal("0.00")
    investing_out: Decimal = Decimal("0.00")
    investing_net: Decimal = Decimal("0.00")
    financing_in: Decimal = Decimal("0.00")
    financing_out: Decimal = Decimal("0.00")
    financing_net: Decimal = Decimal("0.00")


class CashFlowResponse(BaseModel):
    start_date: date
    end_date: date
    is_all_time: bool = False
    period_label: str = ""
    opening_balance: Decimal
    total_cash_in: Decimal
    total_cash_out: Decimal
    net_cash_flow: Decimal
    closing_balance: Decimal
    accounts: List[CashFlowAccountSummary]
    movements: List[CashFlowMovementItem]
    movements_total: int = 0
    movements_page: int = 1
    movements_page_size: int = 30
    movements_total_pages: int = 1
    sak_activities: Optional[CashFlowSakActivitySummary] = None
    period_net_profit: Optional[Decimal] = None
    active_receivables_total: Optional[Decimal] = None
    reconciliation_note: Optional[str] = None


class GeneralLedgerLineItem(BaseModel):
    account_code: str
    account_name: str
    debit: Decimal
    credit: Decimal
    memo: Optional[str]


class GeneralLedgerEntryItem(BaseModel):
    public_id: str
    entry_number: str
    entry_date: date
    reference_type: str
    reference_id: Optional[str]
    description: str
    items_summary: Optional[str] = None
    total_debit: Decimal
    total_credit: Decimal
    attachment_url: Optional[str] = None
    lines: List[GeneralLedgerLineItem]


class GeneralLedgerResponse(BaseModel):
    start_date: date
    end_date: date
    account_code: Optional[str]
    items: List[GeneralLedgerEntryItem]
    total: int
    page: int
    page_size: int


class TaxRecordItemResponse(BaseModel):
    public_id: str
    period_key: str
    tax_type: str
    period_start: date
    period_end: date
    due_date: date
    taxable_turnover: Decimal
    tax_due_amount: Decimal
    is_paid: bool
    paid_at: Optional[datetime] = None
    paid_amount: Optional[Decimal] = None
    payment_method: Optional[str] = None
    payment_account_id: Optional[int] = None
    payment_notes: Optional[str] = None
    payment_proof_url: Optional[str] = None
    journal_entry_id: Optional[int] = None
    is_overdue: bool = False
    overdue_days: int = 0

    model_config = ConfigDict(from_attributes=True)


class TaxRecordListResponse(BaseModel):
    items: List[TaxRecordItemResponse]


class TaxSummaryResponse(BaseModel):
    start_date: date
    end_date: date
    is_pkp: bool
    tax_enabled: bool
    npwp_number: Optional[str]
    tax_percent: Decimal
    umkm_final_tax_enabled: bool
    umkm_final_tax_percent: Decimal
    total_transactions: int
    total_gross_sales: Decimal
    total_discount: Decimal
    total_packing_fee: Decimal
    pos_taxable_turnover: Decimal = Decimal("0.00")
    other_revenue_amount: Decimal = Decimal("0.00")
    total_taxable_turnover: Decimal
    non_taxable_capital_inflow: Decimal = Decimal("0.00")
    total_shipping_passthrough: Decimal
    total_ppn_keluaran: Decimal
    estimated_umkm_final_tax: Decimal
    tax_rule_note: str = ""
    active_record: Optional[TaxRecordItemResponse] = None
    tax_history: List[TaxRecordItemResponse] = Field(default_factory=list)


class TaxPaymentConfirmPayload(BaseModel):
    paid_at: Optional[datetime] = None
    paid_amount: Decimal = Field(..., gt=Decimal("0.00"))
    payment_method: CashPaymentMethod = "cash"
    payment_account_public_id: Optional[str] = Field(default=None, max_length=36)
    payment_account_id: Optional[int] = Field(default=None, ge=1)
    payment_notes: Optional[str] = Field(default=None, max_length=1000)
    payment_proof_url: Optional[str] = Field(default=None, max_length=255)
    payment_proof_base64: Optional[str] = Field(default=None, max_length=400000)
    client_request_id: Optional[str] = Field(default=None, max_length=64)

    @field_validator("paid_amount", mode="before")
    @classmethod
    def check_no_float_paid_amount(cls, value: object) -> object:
        return _reject_float_money(value)

    @field_validator("payment_method", mode="before")
    @classmethod
    def norm_tax_pay_method(cls, value: object) -> str:
        return normalize_payment_method(
            str(value) if value is not None else None,
            allowed=_CASH_METHODS_TUPLE,
            default="cash",
        )

    @field_validator("paid_at", mode="before")
    @classmethod
    def parse_paid_at_date_or_datetime(cls, value: object) -> object:
        if value is None:
            return None
        if isinstance(value, str):
            raw = value.strip()
            if not raw:
                return None
            if len(raw) == 10 and raw[4] == "-" and raw[7] == "-":
                parsed_day = date.fromisoformat(raw)
                return datetime.combine(parsed_day, time(12, 0), tzinfo=timezone.utc)
        return value

    @field_validator("payment_notes", mode="before")
    @classmethod
    def normalize_payment_notes(cls, value: Optional[str]) -> Optional[str]:
        if value is None:
            return None
        cleaned = value.strip()
        return cleaned if cleaned else None

    @field_validator("payment_proof_url")
    @classmethod
    def validate_proof_url(cls, value: Optional[str]) -> Optional[str]:
        return sanitize_internal_attachment_url(value)


class SakJournalReconcileRequest(BaseModel):
    dry_run: bool = False


class SakJournalReconcileResponse(BaseModel):
    dry_run: bool
    checked_count: int
    fixed_or_added_count: int
    removed_duplicates_count: int
    balanced_debit: Decimal
    balanced_credit: Decimal
    is_balanced: bool
    message: str
    details: Dict[str, int] = Field(default_factory=dict)
