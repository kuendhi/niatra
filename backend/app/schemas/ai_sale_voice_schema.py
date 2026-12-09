from decimal import Decimal, ROUND_HALF_UP
from typing import List, Literal, Optional

from pydantic import BaseModel, Field, field_validator

from app.schemas.pos_schema import PosSaleResponse, SalePaymentMethod, _reject_float_money
from app.services.payment_method_service import normalize_payment_method

MONEY_QUANT = Decimal("0.01")
_SALE_METHODS_TUPLE = ("cash", "transfer", "qris", "payment_gateway", "tempo")

VoiceSaleFieldKey = Literal[
    "customer_name",
    "item_name",
    "qty",
    "unit_hpp",
    "unit_price",
]


def _quantize_optional_decimal(value: object) -> Optional[Decimal]:
    if value is None or str(value).strip() == "":
        return None
    _reject_float_money(value)
    dec = value if isinstance(value, Decimal) else Decimal(str(value).strip())
    return dec.quantize(MONEY_QUANT, rounding=ROUND_HALF_UP)


class VoiceSaleDraftState(BaseModel):
    customer_name: Optional[str] = Field(default=None, max_length=120)
    customer_public_id: Optional[str] = Field(default=None, max_length=36)
    customer_matched: bool = False
    customer_similarity_pct: Optional[int] = Field(default=None, ge=0, le=100)
    item_name: Optional[str] = Field(default=None, max_length=150)
    qty: Optional[Decimal] = Field(default=None, gt=Decimal("0.00"))
    unit_hpp: Optional[Decimal] = Field(default=None, ge=Decimal("0.00"))
    unit_price: Optional[Decimal] = Field(default=None, gt=Decimal("0.00"))

    @field_validator("qty", "unit_hpp", "unit_price", mode="before")
    @classmethod
    def validate_decimal_fields(cls, value: object) -> Optional[Decimal]:
        return _quantize_optional_decimal(value)

    @field_validator("customer_name", "item_name", mode="before")
    @classmethod
    def clean_optional_text(cls, value: object) -> Optional[str]:
        if value is None:
            return None
        cleaned = str(value).strip()
        return cleaned or None


class VoiceSaleConversationTurn(BaseModel):
    role: Literal["user", "assistant"]
    text: str = Field(..., min_length=1, max_length=1500)


class VoiceSaleAgentRequest(BaseModel):
    utterance: str = Field(..., min_length=1, max_length=1500)
    branch_public_id: Optional[str] = Field(default=None, max_length=36)
    draft: VoiceSaleDraftState = Field(default_factory=VoiceSaleDraftState)
    history: List[VoiceSaleConversationTurn] = Field(default_factory=list, max_length=16)
    client_request_id: Optional[str] = Field(default=None, min_length=8, max_length=36)
    payment_method: SalePaymentMethod = "cash"

    @field_validator("payment_method", mode="before")
    @classmethod
    def norm_payment_method(cls, value: object) -> str:
        return normalize_payment_method(
            str(value) if value is not None else None,
            allowed=_SALE_METHODS_TUPLE,
            default="cash",
        )


class VoiceSaleStatusResponse(BaseModel):
    is_connected: bool
    connection_message: str
    ai_provider: Optional[str] = None
    ai_model: Optional[str] = None
    branch_public_id: Optional[str] = None
    branch_name: Optional[str] = None


class VoiceSaleAgentResponse(BaseModel):
    status: Literal["needs_clarification", "saved"]
    assistant_message: str
    missing_fields: List[VoiceSaleFieldKey] = Field(default_factory=list)
    missing_field_labels: List[str] = Field(default_factory=list)
    draft: VoiceSaleDraftState
    total_amount: Decimal = Decimal("0.00")
    total_hpp: Decimal = Decimal("0.00")
    ai_provider_used: Optional[str] = None
    ai_model_used: Optional[str] = None
    used_ai_setting: bool = False
    sale: Optional[PosSaleResponse] = None
