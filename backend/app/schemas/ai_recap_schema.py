from datetime import date, datetime
from typing import Any, Dict, List, Optional

from pydantic import BaseModel, ConfigDict


class AiRecapInsightsPayload(BaseModel):
    sales_insight: str
    cashflow_insight: str
    receivables_insight: str
    farmer_advice: str


class AiRecapItemResponse(BaseModel):
    public_id: str
    recap_date: date
    run_sequence: int
    provider_used: Optional[str] = None
    model_used: Optional[str] = None
    snapshot_json: Dict[str, Any]
    insights_json: AiRecapInsightsPayload
    summary_text: Optional[str] = None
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


class AiRecapGenerateRequest(BaseModel):
    recap_date: Optional[date] = None


class AiRecapListResponse(BaseModel):
    items: List[AiRecapItemResponse]
    total: int
