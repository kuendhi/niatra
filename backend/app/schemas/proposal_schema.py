from datetime import date, datetime
from decimal import Decimal, ROUND_HALF_UP
from typing import List, Literal, Optional

from pydantic import BaseModel, Field, field_validator

from app.schemas.auth_schema import SignerInfoResponse
from app.schemas.pos_schema import _reject_float_money

MONEY_QUANT = Decimal("0.01")
ProposalStatus = Literal["draft", "sent", "accepted", "archived"]
ProposalItemType = Literal["goods", "service"]
ProposalPdfTemplate = Literal[
    "brosur_ilustrasi",
    "kedinasan",
    "masyarakat_umum",
    "informal",
]


def _quantize_money(value: object) -> Decimal:
    _reject_float_money(value)
    dec = value if isinstance(value, Decimal) else Decimal(str(value).strip())
    return dec.quantize(MONEY_QUANT, rounding=ROUND_HALF_UP)


class ProposalItemIn(BaseModel):
    item_type: ProposalItemType = "goods"
    item_name: str = Field(..., min_length=1, max_length=150)
    description: Optional[str] = Field(default=None, max_length=600)
    qty: Decimal = Field(..., gt=Decimal("0.00"))
    unit: str = Field(default="unit", min_length=1, max_length=30)
    unit_price: Decimal = Field(default=Decimal("0.00"), ge=Decimal("0.00"))

    @field_validator("qty", "unit_price", mode="before")
    @classmethod
    def validate_decimal_fields(cls, value: object) -> Decimal:
        return _quantize_money(value)

    @field_validator("item_name", "unit", mode="before")
    @classmethod
    def clean_required_text(cls, value: object) -> str:
        return str(value or "").strip()

    @field_validator("description", mode="before")
    @classmethod
    def clean_optional_desc(cls, value: object) -> Optional[str]:
        if value is None:
            return None
        cleaned = str(value).strip()
        return cleaned or None


class ProposalSavePayload(BaseModel):
    branch_id: Optional[str] = Field(default=None, max_length=36)
    title: str = Field(default="Draf Proposal Penawaran", min_length=1, max_length=200)
    recipient_name: Optional[str] = Field(default=None, max_length=120)
    recipient_company: Optional[str] = Field(default=None, max_length=150)
    recipient_whatsapp: Optional[str] = Field(default=None, max_length=30)
    proposal_date: Optional[date] = None
    valid_until: Optional[date] = None
    status: ProposalStatus = "draft"
    pdf_template: ProposalPdfTemplate = "brosur_ilustrasi"
    why_text: Optional[str] = Field(default=None, max_length=4000)
    how_text: Optional[str] = Field(default=None, max_length=4000)
    what_text: Optional[str] = Field(default=None, max_length=4000)
    illustration_summary: Optional[str] = Field(default=None, max_length=4000)
    acceptance_reasons: List[str] = Field(default_factory=list, max_length=12)
    closing_notes: Optional[str] = Field(default=None, max_length=2000)
    mark_ai_generated: bool = False
    items: List[ProposalItemIn] = Field(default_factory=list, max_length=100)

    @field_validator("title", mode="before")
    @classmethod
    def clean_title(cls, value: object) -> str:
        cleaned = str(value or "").strip()
        return cleaned or "Draf Proposal Penawaran"


class ProposalAiGeneratePayload(BaseModel):
    branch_id: Optional[str] = Field(default=None, max_length=36)
    title: str = Field(default="Proposal Penawaran Kerja Sama", min_length=1, max_length=200)
    recipient_name: Optional[str] = Field(default=None, max_length=120)
    recipient_company: Optional[str] = Field(default=None, max_length=150)
    context_notes: Optional[str] = Field(default=None, max_length=1500)
    items: List[ProposalItemIn] = Field(default_factory=list, max_length=100)


class ProposalAiNarrativeResponse(BaseModel):
    why_text: str
    how_text: str
    what_text: str
    illustration_summary: str
    acceptance_reasons: List[str]
    used_ai_setting: bool
    ai_provider_used: Optional[str] = None
    ai_model_used: Optional[str] = None
    notice_message: str


class ProposalSyncSummary(BaseModel):
    master_created_count: int = 0
    warehouse_registered_count: int = 0
    synced_item_names: List[str] = Field(default_factory=list)


class ProposalItemResponse(BaseModel):
    id: int
    item_type: ProposalItemType
    master_item_public_id: Optional[str] = None
    item_name: str
    description: Optional[str] = None
    qty: Decimal
    unit: str
    unit_price: Decimal
    subtotal: Decimal
    sync_status: Optional[str] = None


class ProposalResponse(BaseModel):
    public_id: str
    branch_id: Optional[str] = None
    branch_name: Optional[str] = None
    proposal_no: str
    title: str
    recipient_name: Optional[str] = None
    recipient_company: Optional[str] = None
    recipient_whatsapp: Optional[str] = None
    proposal_date: date
    valid_until: Optional[date] = None
    status: ProposalStatus
    pdf_template: ProposalPdfTemplate = "brosur_ilustrasi"
    why_text: Optional[str] = None
    how_text: Optional[str] = None
    what_text: Optional[str] = None
    illustration_summary: Optional[str] = None
    acceptance_reasons: List[str] = Field(default_factory=list)
    closing_notes: Optional[str] = None
    total_amount: Decimal
    ai_generated_at: Optional[datetime] = None
    last_autosaved_at: Optional[datetime] = None
    created_at: datetime
    items: List[ProposalItemResponse] = Field(default_factory=list)
    sync_summary: ProposalSyncSummary = Field(default_factory=ProposalSyncSummary)
    signer_info: Optional[SignerInfoResponse] = None


class ProposalListResponse(BaseModel):
    items: List[ProposalResponse]
    total_count: int
    page: int
    per_page: int
    total_pages: int
