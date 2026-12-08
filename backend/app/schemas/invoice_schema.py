from datetime import date, datetime
from decimal import Decimal, InvalidOperation, ROUND_HALF_UP
from typing import Any, List, Literal, Optional

from pydantic import BaseModel, Field, field_validator, model_validator

from app.schemas.auth_schema import SignerInfoResponse

from app.services.media_service import sanitize_internal_attachment_url
from app.services.payment_method_service import normalize_payment_method

BillingMode = Literal["one_time", "recurring"]
RecurringFrequency = Literal[
    "weekly",
    "monthly",
    "quarterly",
    "semi_annual",
    "annual",
    "custom",
]
InvoiceItemType = Literal["goods", "service", "other"]
InvoiceStatus = Literal["unpaid", "partial", "paid"]
InvoicePaymentMethod = Literal["qris", "cash", "transfer", "payment_gateway", "other"]
_INVOICE_METHODS_TUPLE = ("qris", "cash", "transfer", "payment_gateway", "other")


def _parse_strict_decimal(value: Any, *, field_name: str, allow_zero: bool = True) -> Decimal:
    if isinstance(value, (bool, float)):
        raise ValueError(f"{field_name} tidak boleh menggunakan tipe float/bool; gunakan string/Decimal.")
    try:
        dec = value if isinstance(value, Decimal) else Decimal(str(value).strip())
    except (InvalidOperation, ValueError) as exc:
        raise ValueError(f"Format angka {field_name} tidak valid.") from exc
    q = dec.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
    if allow_zero:
        if q < Decimal("0.00"):
            raise ValueError(f"{field_name} tidak boleh bernilai negatif.")
    else:
        if q <= Decimal("0.00"):
            raise ValueError(f"{field_name} harus lebih besar dari 0.")
    return q


class CustomerInvoiceItemInput(BaseModel):
    koi_item_public_id: Optional[str] = Field(default=None, max_length=36)
    item_code: Optional[str] = Field(default=None, max_length=60)
    barcode: Optional[str] = Field(default=None, max_length=80)
    item_name: str = Field(min_length=2, max_length=150)
    item_notes: Optional[str] = Field(default=None, max_length=500)
    item_type: InvoiceItemType = "goods"
    qty: Decimal
    unit: str = Field(default="unit", min_length=1, max_length=30)
    unit_price: Decimal
    unit_cost: Decimal = Decimal("0.00")

    @field_validator("qty", mode="before")
    @classmethod
    def _val_qty(cls, v: Any) -> Decimal:
        return _parse_strict_decimal(v, field_name="qty", allow_zero=False)

    @field_validator("unit_price", mode="before")
    @classmethod
    def _val_price(cls, v: Any) -> Decimal:
        return _parse_strict_decimal(v, field_name="unit_price", allow_zero=True)

    @field_validator("unit_cost", mode="before")
    @classmethod
    def _val_cost(cls, v: Any) -> Decimal:
        if v is None or v == "":
            return Decimal("0.00")
        return _parse_strict_decimal(v, field_name="unit_cost", allow_zero=True)


class CustomerInvoiceCreate(BaseModel):
    branch_id: Optional[str] = Field(default=None, max_length=36)
    customer_id: Optional[str] = Field(default=None, max_length=36)
    customer_name: Optional[str] = Field(default=None, max_length=120)
    customer_whatsapp: Optional[str] = Field(default=None, max_length=30)
    customer_address: Optional[str] = Field(default=None, max_length=500)

    invoice_date: Optional[date] = None
    due_date: Optional[date] = None
    billing_mode: BillingMode = "one_time"
    recurring_frequency: Optional[RecurringFrequency] = None
    recurring_interval_days: Optional[int] = Field(default=None, ge=1, le=3650)
    next_run_date: Optional[date] = None
    is_recurring_active: bool = True

    initial_paid_amount: Decimal = Decimal("0.00")
    payment_method: InvoicePaymentMethod = "cash"
    payment_method_label: Optional[str] = Field(default=None, max_length=80)
    payment_account_id: Optional[str] = Field(default=None, max_length=36)
    notes: Optional[str] = Field(default=None, max_length=1000)
    attachment_url: Optional[str] = Field(default=None, max_length=255)
    client_request_id: Optional[str] = Field(default=None, max_length=64)
    items: List[CustomerInvoiceItemInput] = Field(min_length=1)

    @field_validator("attachment_url", mode="before")
    @classmethod
    def _val_create_attachment_url(cls, v: Optional[str]) -> Optional[str]:
        return sanitize_internal_attachment_url(v)

    @field_validator("initial_paid_amount", mode="before")
    @classmethod
    def _val_init_paid(cls, v: Any) -> Decimal:
        if v is None or v == "":
            return Decimal("0.00")
        return _parse_strict_decimal(v, field_name="initial_paid_amount", allow_zero=True)

    @field_validator("payment_method", mode="before")
    @classmethod
    def _norm_inv_create_method(cls, v: Any) -> str:
        return normalize_payment_method(
            str(v) if v is not None else None,
            allowed=_INVOICE_METHODS_TUPLE,
            default="cash",
        )

    @model_validator(mode="after")
    def _validate_billing_rules(self) -> "CustomerInvoiceCreate":
        if not (
            (self.customer_id and self.customer_id.strip())
            or (self.customer_name and len(self.customer_name.strip()) >= 2)
            or (self.customer_whatsapp and len(self.customer_whatsapp.strip()) >= 6)
        ):
            raise ValueError(
                "Pelanggan wajib dipilih atau diisi nama / nomor HP untuk membuat tagihan."
            )
        if self.billing_mode == "recurring":
            if self.recurring_frequency is None:
                raise ValueError("Frekuensi tagihan rutin wajib dipilih.")
            if self.recurring_frequency == "custom" and not self.recurring_interval_days:
                raise ValueError(
                    "Interval hari wajib diisi untuk frekuensi tagihan rutin kustom."
                )
        if self.invoice_date and self.due_date and self.due_date < self.invoice_date:
            raise ValueError("Tanggal jatuh tempo tidak boleh lebih awal dari tanggal tagihan.")
        return self


class CustomerInvoiceUpdate(BaseModel):
    branch_id: Optional[str] = Field(default=None, max_length=36)
    customer_id: Optional[str] = Field(default=None, max_length=36)
    customer_name: Optional[str] = Field(default=None, max_length=120)
    customer_whatsapp: Optional[str] = Field(default=None, max_length=30)
    customer_address: Optional[str] = Field(default=None, max_length=500)

    invoice_date: Optional[date] = None
    due_date: Optional[date] = None
    billing_mode: Optional[BillingMode] = None
    recurring_frequency: Optional[RecurringFrequency] = None
    recurring_interval_days: Optional[int] = Field(default=None, ge=1, le=3650)
    next_run_date: Optional[date] = None
    is_recurring_active: Optional[bool] = None

    notes: Optional[str] = Field(default=None, max_length=1000)
    initial_paid_amount: Optional[Decimal] = None
    items: List[CustomerInvoiceItemInput] = Field(min_length=1)

    @field_validator("initial_paid_amount", mode="before")
    @classmethod
    def _val_update_init_paid(cls, v: Any) -> Optional[Decimal]:
        if v is None or v == "":
            return None
        parsed = _parse_strict_decimal(v, field_name="initial_paid_amount", allow_zero=True)
        if parsed > Decimal("0.00"):
            raise ValueError(
                "Edit tagihan hanya diizinkan untuk tagihan tanpa pembayaran / DP. Gunakan menu Terima Pembayaran untuk mencatat bayar."
            )
        return parsed


class CustomerInvoicePayPayload(BaseModel):
    amount: Decimal
    payment_method: InvoicePaymentMethod = "cash"
    payment_method_label: Optional[str] = Field(default=None, max_length=80)
    payment_account_id: Optional[str] = Field(default=None, max_length=36)
    payment_date: Optional[date] = None
    notes: Optional[str] = Field(default=None, max_length=500)
    attachment_url: Optional[str] = Field(default=None, max_length=255)

    @field_validator("attachment_url", mode="before")
    @classmethod
    def _val_pay_attachment_url(cls, v: Optional[str]) -> Optional[str]:
        return sanitize_internal_attachment_url(v)

    @field_validator("amount", mode="before")
    @classmethod
    def _val_pay_amount(cls, v: Any) -> Decimal:
        return _parse_strict_decimal(v, field_name="amount", allow_zero=False)

    @field_validator("payment_method", mode="before")
    @classmethod
    def _norm_inv_pay_method(cls, v: Any) -> str:
        return normalize_payment_method(
            str(v) if v is not None else None,
            allowed=_INVOICE_METHODS_TUPLE,
            default="cash",
        )


class CustomerInvoiceProcessRecurringPayload(BaseModel):
    as_of_date: Optional[date] = None


class CustomerInvoiceItemResponse(BaseModel):
    id: int
    item_name: str
    item_notes: Optional[str] = None
    item_type: InvoiceItemType
    qty: Decimal
    unit: str
    unit_price: Decimal
    subtotal: Decimal
    stock_action: str
    source_module: Optional[str] = None
    source_ref_id: Optional[str] = None


class CustomerInvoicePaymentResponse(BaseModel):
    public_id: str
    payment_date: date
    amount_received: Decimal
    applied_amount: Decimal
    overpaid_amount: Decimal
    payment_method: InvoicePaymentMethod
    payment_method_label: Optional[str] = None
    payment_account_id: Optional[str] = None
    notes: Optional[str] = None
    attachment_url: Optional[str] = None
    created_at: datetime

    @field_validator("payment_method", mode="before")
    @classmethod
    def _norm_pay_resp_method(cls, v: Any) -> str:
        return normalize_payment_method(
            str(v) if v is not None else None,
            allowed=_INVOICE_METHODS_TUPLE,
            default="cash",
        )


class CustomerInvoiceResponse(BaseModel):
    public_id: str
    branch_id: Optional[str] = None
    invoice_no: str
    customer_public_id: str
    customer_name: str
    customer_whatsapp: Optional[str] = None
    auto_created_customer: bool = False
    invoice_date: date
    due_date: Optional[date] = None
    billing_mode: BillingMode
    recurring_frequency: Optional[RecurringFrequency] = None
    recurring_interval_days: Optional[int] = None
    next_run_date: Optional[date] = None
    is_recurring_active: bool
    parent_recurring_id: Optional[int] = None
    total_amount: Decimal
    paid_amount: Decimal
    remaining_amount: Decimal
    overpaid_amount: Decimal = Decimal("0.00")
    customer_deposit_balance: Decimal = Decimal("0.00")
    last_payment_method: Optional[InvoicePaymentMethod] = None
    last_payment_method_label: Optional[str] = None
    last_payment_attachment_url: Optional[str] = None
    status: InvoiceStatus
    notes: Optional[str] = None
    can_edit: bool = False
    edit_blocked_reason: Optional[str] = None
    signer_info: Optional[SignerInfoResponse] = None
    created_at: datetime
    items: List[CustomerInvoiceItemResponse] = []
    payments: List[CustomerInvoicePaymentResponse] = []

    @field_validator("last_payment_method", mode="before")
    @classmethod
    def _norm_last_method(cls, v: Any) -> Optional[str]:
        if v is None or str(v).strip() == "":
            return None
        return normalize_payment_method(
            str(v),
            allowed=_INVOICE_METHODS_TUPLE,
            default=None,
        )


class CustomerInvoiceListResponse(BaseModel):
    items: List[CustomerInvoiceResponse]
    total_count: int


class CustomerInvoiceProcessRecurringResponse(BaseModel):
    processed_as_of: date
    generated_count: int
    generated_invoices: List[CustomerInvoiceResponse] = []


class CustomerInvoiceSummaryResponse(BaseModel):
    active_recurring_count: int
    total_invoices_count: int
    total_invoices_amount: Decimal
    paid_invoices_count: int
    paid_invoices_amount: Decimal
    unpaid_invoices_count: int
    unpaid_invoices_amount: Decimal
    collected_amount: Decimal
    outstanding_amount: Decimal
    month_label: Optional[str] = None
    unbilled_month_count: int = 0
    unbilled_month_amount: Decimal = Decimal("0.00")
    paid_customers_this_month_count: int = 0
    paid_amount_this_month: Decimal = Decimal("0.00")
    paid_amount_today: Decimal = Decimal("0.00")
    recurring_collected_amount: Decimal = Decimal("0.00")
    recurring_outstanding_amount: Decimal = Decimal("0.00")
    recurring_paid_this_month: Decimal = Decimal("0.00")
    recurring_paid_today: Decimal = Decimal("0.00")
    recurring_paid_count: int = 0
    recurring_unpaid_count: int = 0
    one_time_collected_amount: Decimal = Decimal("0.00")
    one_time_outstanding_amount: Decimal = Decimal("0.00")
    one_time_paid_this_month: Decimal = Decimal("0.00")
    one_time_paid_today: Decimal = Decimal("0.00")
    one_time_paid_count: int = 0
    one_time_unpaid_count: int = 0
    total_customer_deposit_balance: Decimal = Decimal("0.00")


class CustomerInvoiceImportRowError(BaseModel):
    row_number: int
    customer_name: Optional[str] = None
    message: str


class CustomerInvoiceImportResponse(BaseModel):
    filename: str
    file_format: str
    dry_run: bool = False
    total_rows_read: int
    imported_count: int
    skipped_duplicate_count: int
    error_count: int
    total_amount: Decimal = Decimal("0.00")
    errors: List[CustomerInvoiceImportRowError] = []
    sample_invoices: List[str] = []
    message: str


PriceEstimateStatus = Literal["draft", "converted"]


class PriceEstimateItemInput(BaseModel):
    item_name: str = Field(min_length=2, max_length=150)
    item_notes: Optional[str] = Field(default=None, max_length=500)
    item_type: InvoiceItemType = "goods"
    qty: Decimal
    unit: str = Field(default="unit", min_length=1, max_length=30)
    unit_price: Decimal

    @field_validator("qty", mode="before")
    @classmethod
    def _val_est_qty(cls, v: Any) -> Decimal:
        return _parse_strict_decimal(v, field_name="qty", allow_zero=False)

    @field_validator("unit_price", mode="before")
    @classmethod
    def _val_est_price(cls, v: Any) -> Decimal:
        return _parse_strict_decimal(v, field_name="unit_price", allow_zero=True)


class PriceEstimateCreate(BaseModel):
    branch_id: Optional[str] = Field(default=None, max_length=36)
    recipient_name: Optional[str] = Field(default=None, max_length=120)
    recipient_whatsapp: Optional[str] = Field(default=None, max_length=30)
    estimate_date: Optional[date] = None
    valid_until: Optional[date] = None
    notes: Optional[str] = Field(default=None, max_length=1000)
    items: List[PriceEstimateItemInput] = Field(min_length=1)

    @model_validator(mode="after")
    def _validate_estimate_dates(self) -> "PriceEstimateCreate":
        if self.estimate_date and self.valid_until and self.valid_until < self.estimate_date:
            raise ValueError(
                "Tanggal berlaku sampai tidak boleh lebih awal dari tanggal perkiraan harga."
            )
        return self


class PriceEstimateItemResponse(BaseModel):
    id: int
    item_name: str
    item_notes: Optional[str] = None
    item_type: InvoiceItemType
    qty: Decimal
    unit: str
    unit_price: Decimal
    subtotal: Decimal


class PriceEstimateResponse(BaseModel):
    public_id: str
    branch_id: Optional[str] = None
    estimate_no: str
    recipient_name: Optional[str] = None
    recipient_whatsapp: Optional[str] = None
    estimate_date: date
    valid_until: Optional[date] = None
    total_amount: Decimal
    notes: Optional[str] = None
    signer_info: Optional[SignerInfoResponse] = None
    status: PriceEstimateStatus
    converted_invoice_public_id: Optional[str] = None
    converted_invoice_no: Optional[str] = None
    created_at: datetime
    items: List[PriceEstimateItemResponse] = []


class PriceEstimateListResponse(BaseModel):
    items: List[PriceEstimateResponse]
    total_count: int


class PriceEstimateMarkConvertedPayload(BaseModel):
    invoice_public_id: str = Field(min_length=8, max_length=36)
    invoice_no: Optional[str] = Field(default=None, max_length=50)
