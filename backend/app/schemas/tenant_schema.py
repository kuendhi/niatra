from datetime import datetime
from typing import Literal, Optional
from pydantic import BaseModel, Field


class TenantSettingsResponse(BaseModel):
    public_id: str
    name: str
    slug: str
    phone_wa: Optional[str]
    city: Optional[str]
    address: Optional[str]
    subscription_plan: str
    subscription_status: Literal["AKTIF", "EXPIRED", "SUSPENDED"]
    subscription_expires_at: datetime
    days_remaining: int
    max_branches: int
    is_public_marketplace: bool


class UpdateTenantSettingsRequest(BaseModel):
    name: Optional[str] = Field(default=None, min_length=2, max_length=150)
    phone_wa: Optional[str] = Field(default=None, max_length=30)
    city: Optional[str] = Field(default=None, max_length=100)
    address: Optional[str] = Field(default=None, max_length=500)
    is_public_marketplace: Optional[bool] = None
