from datetime import datetime
from typing import Literal
from pydantic import BaseModel, Field


class TenantSettingsResponse(BaseModel):
    public_id: str
    name: str
    slug: str
    phone_wa: str | None
    city: str | None
    address: str | None
    subscription_plan: str
    subscription_status: Literal["AKTIF", "EXPIRED", "SUSPENDED"]
    subscription_expires_at: datetime
    days_remaining: int
    max_branches: int
    is_public_marketplace: bool


class UpdateTenantSettingsRequest(BaseModel):
    name: str | None = Field(default=None, min_length=2, max_length=150)
    phone_wa: str | None = Field(default=None, max_length=30)
    city: str | None = Field(default=None, max_length=100)
    address: str | None = Field(default=None, max_length=500)
    is_public_marketplace: bool | None = None
