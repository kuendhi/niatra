from datetime import date
from decimal import Decimal
from typing import List, Literal, Optional

from pydantic import BaseModel, Field, field_validator

from app.schemas.ai_sale_voice_schema import (
    VoiceSaleConversationTurn,
    VoiceSaleStatusResponse,
    _quantize_optional_decimal,
)
from app.schemas.finance_schema import (
    _CASH_METHODS_TUPLE,
    CashPaymentMethod,
    OperationalExpenseResponse,
)
from app.services.accounting_service import ALLOWED_EXPENSE_CATEGORY_CODES
from app.services.payment_method_service import normalize_payment_method

VoiceExpenseFieldKey = Literal["title", "amount", "category_account_code", "recipient_name"]


class VoiceExpenseDraftState(BaseModel):
    title: Optional[str] = Field(default=None, max_length=150)
    amount: Optional[Decimal] = Field(default=None, gt=Decimal("0.00"))
    category_account_code: str = Field(default="6101", min_length=4, max_length=20)
    expense_date: Optional[date] = None
    recipient_name: Optional[str] = Field(default=None, max_length=120)
    recipient_public_id: Optional[str] = Field(default=None, max_length=36)
    recipient_matched: bool = False
    recipient_similarity_pct: Optional[int] = Field(default=None, ge=0, le=100)
    notes: Optional[str] = Field(default=None, max_length=500)

    @field_validator("amount", mode="before")
    @classmethod
    def validate_amount_decimal(cls, value: object) -> Optional[Decimal]:
        return _quantize_optional_decimal(value)

    @field_validator("title", "recipient_name", "notes", mode="before")
    @classmethod
    def clean_optional_text(cls, value: object) -> Optional[str]:
        if value is None:
            return None
        cleaned = str(value).strip()
        return cleaned or None

    @field_validator("category_account_code", mode="before")
    @classmethod
    def norm_expense_category(cls, value: object) -> str:
        code = str(value or "6101").strip()
        return code if code in ALLOWED_EXPENSE_CATEGORY_CODES else "6101"


class VoiceExpenseAgentRequest(BaseModel):
    utterance: str = Field(..., min_length=1, max_length=1500)
    branch_public_id: Optional[str] = Field(default=None, max_length=36)
    draft: VoiceExpenseDraftState = Field(default_factory=VoiceExpenseDraftState)
    history: List[VoiceSaleConversationTurn] = Field(default_factory=list, max_length=16)
    client_request_id: Optional[str] = Field(default=None, min_length=8, max_length=36)
    payment_method: CashPaymentMethod = "cash"

    @field_validator("payment_method", mode="before")
    @classmethod
    def norm_payment_method(cls, value: object) -> str:
        return normalize_payment_method(
            str(value) if value is not None else None,
            allowed=_CASH_METHODS_TUPLE,
            default="cash",
        )


class VoiceExpenseAgentResponse(BaseModel):
    status: Literal["needs_clarification", "saved"]
    assistant_message: str
    missing_fields: List[VoiceExpenseFieldKey] = Field(default_factory=list)
    missing_field_labels: List[str] = Field(default_factory=list)
    draft: VoiceExpenseDraftState
    ai_provider_used: Optional[str] = None
    ai_model_used: Optional[str] = None
    used_ai_setting: bool = False
    expense: Optional[OperationalExpenseResponse] = None


VoiceExpenseStatusResponse = VoiceSaleStatusResponse
