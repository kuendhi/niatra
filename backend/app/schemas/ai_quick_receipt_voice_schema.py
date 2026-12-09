from datetime import date
from decimal import Decimal
from typing import List, Literal, Optional

from pydantic import BaseModel, Field, field_validator

from app.schemas.ai_sale_voice_schema import (
    VoiceSaleConversationTurn,
    VoiceSaleStatusResponse,
    _quantize_optional_decimal,
)
from app.schemas.invoice_schema import (
    BillingMode,
    CustomerInvoiceResponse,
    InvoiceItemType,
    InvoicePaymentMethod,
    RecurringFrequency,
    _INVOICE_METHODS_TUPLE,
)
from app.services.payment_method_service import normalize_payment_method

VoiceQuickReceiptFieldKey = Literal[
    "customer_name",
    "item_name",
    "qty",
    "unit_price",
]


class VoiceQuickReceiptDraftState(BaseModel):
    customer_name: Optional[str] = Field(default=None, max_length=120)
    customer_public_id: Optional[str] = Field(default=None, max_length=36)
    customer_matched: bool = False
    customer_similarity_pct: Optional[int] = Field(default=None, ge=0, le=100)
    customer_whatsapp: Optional[str] = Field(default=None, max_length=30)

    billing_mode: BillingMode = "one_time"
    recurring_frequency: Optional[RecurringFrequency] = None
    due_date: Optional[date] = None

    item_name: Optional[str] = Field(default=None, max_length=150)
    item_type: InvoiceItemType = "goods"
    qty: Optional[Decimal] = Field(default=Decimal("1.00"), gt=Decimal("0.00"))
    unit: str = Field(default="unit", min_length=1, max_length=30)
    unit_price: Optional[Decimal] = Field(default=None, gt=Decimal("0.00"))

    initial_paid_amount: Decimal = Field(default=Decimal("0.00"), ge=Decimal("0.00"))
    is_fully_paid: bool = False
    payment_method: InvoicePaymentMethod = "cash"
    notes: Optional[str] = Field(default=None, max_length=500)

    @field_validator("qty", "unit_price", mode="before")
    @classmethod
    def validate_opt_decimal(cls, value: object) -> Optional[Decimal]:
        return _quantize_optional_decimal(value)

    @field_validator("initial_paid_amount", mode="before")
    @classmethod
    def validate_init_paid(cls, value: object) -> Decimal:
        q = _quantize_optional_decimal(value)
        return q if q is not None else Decimal("0.00")

    @field_validator("customer_name", "customer_whatsapp", "item_name", "notes", mode="before")
    @classmethod
    def clean_opt_text(cls, value: object) -> Optional[str]:
        if value is None:
            return None
        cleaned = str(value).strip()
        return cleaned or None

    @field_validator("unit", mode="before")
    @classmethod
    def clean_unit_text(cls, value: object) -> str:
        cleaned = str(value or "").strip()
        return (cleaned[:30] or "unit") if cleaned else "unit"

    @field_validator("payment_method", mode="before")
    @classmethod
    def norm_payment_method(cls, value: object) -> str:
        return normalize_payment_method(
            str(value) if value is not None else None,
            allowed=_INVOICE_METHODS_TUPLE,
            default="cash",
        )


class VoiceQuickReceiptAgentRequest(BaseModel):
    utterance: str = Field(..., min_length=1, max_length=1500)
    branch_public_id: Optional[str] = Field(default=None, max_length=36)
    draft: VoiceQuickReceiptDraftState = Field(default_factory=VoiceQuickReceiptDraftState)
    history: List[VoiceSaleConversationTurn] = Field(default_factory=list, max_length=16)
    client_request_id: Optional[str] = Field(default=None, min_length=8, max_length=64)


class VoiceQuickReceiptAgentResponse(BaseModel):
    status: Literal["needs_clarification", "saved"]
    assistant_message: str
    missing_fields: List[VoiceQuickReceiptFieldKey] = Field(default_factory=list)
    missing_field_labels: List[str] = Field(default_factory=list)
    draft: VoiceQuickReceiptDraftState
    total_amount: Decimal = Decimal("0.00")
    ai_provider_used: Optional[str] = None
    ai_model_used: Optional[str] = None
    used_ai_setting: bool = False
    invoice: Optional[CustomerInvoiceResponse] = None


VoiceQuickReceiptStatusResponse = VoiceSaleStatusResponse
