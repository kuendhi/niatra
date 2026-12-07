from datetime import date, datetime
from decimal import Decimal
from typing import Any, Dict, List, Literal, Optional

from pydantic import BaseModel, ConfigDict

from app.schemas.auth_schema import SignerInfoResponse

AiRecapType = Literal["daily_summary", "spending_expansion"]


class AiRecapInsightsPayload(BaseModel):
    sales_insight: str
    cashflow_insight: str
    receivables_insight: str
    farmer_advice: str


class SpendingExpansionMeta(BaseModel):
    max_safe_spend_amount: Decimal
    cash_bank_balance: Decimal
    monthly_fixed_obligations: Decimal
    total_receivables_debt: Decimal
    safe_reserve_required: Decimal
    stance_code: str  # "CAN_SPEND_PRIORITY" | "CAUTIOUS_LIMITED" | "HOLD_SPENDING"
    stance_label: str
    max_safe_spend_reason: str
    spend_decision_stance: str
    safe_shopping_strategy: str
    expansion_analysis: str


class AiRecapVendorInfo(BaseModel):
    name: str
    address: Optional[str] = None
    city: Optional[str] = None
    phone_wa: Optional[str] = None
    email: Optional[str] = None
    logo_url: Optional[str] = None


class AiRecapItemResponse(BaseModel):
    public_id: str
    recap_date: date
    recap_type: str = "daily_summary"
    run_sequence: int
    provider_used: Optional[str] = None
    model_used: Optional[str] = None
    snapshot_json: Dict[str, Any]
    insights_json: AiRecapInsightsPayload
    spending_meta: Optional[SpendingExpansionMeta] = None
    summary_text: Optional[str] = None
    vendor_info: Optional[AiRecapVendorInfo] = None
    signer_info: Optional[SignerInfoResponse] = None
    created_at: datetime

    model_config = ConfigDict(from_attributes=True)


class AiRecapStatusResponse(BaseModel):
    recap_date: date
    is_connected: bool
    connection_message: str
    ai_provider: Optional[str] = None
    ai_model: Optional[str] = None
    max_daily_quota: int
    used_today: int
    remaining_quota: int
    can_generate: bool
    latest_recap: Optional[AiRecapItemResponse] = None
    latest_daily_recap: Optional[AiRecapItemResponse] = None
    latest_spending_recap: Optional[AiRecapItemResponse] = None


class AiRecapGenerateRequest(BaseModel):
    recap_date: Optional[date] = None
    recap_type: AiRecapType = "daily_summary"


class AiRecapListResponse(BaseModel):
    items: List[AiRecapItemResponse]
    total: int
