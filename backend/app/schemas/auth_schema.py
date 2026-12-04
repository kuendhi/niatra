from datetime import datetime
from typing import Literal
from pydantic import BaseModel, ConfigDict, Field


class LoginRequest(BaseModel):
    identifier: str = Field(..., min_length=3, max_length=150)
    password: str = Field(..., min_length=1, max_length=128)


class TenantSummary(BaseModel):
    public_id: str
    name: str
    slug: str
    subscription_plan: str
    subscription_status: Literal["AKTIF", "EXPIRED", "SUSPENDED"]
    subscription_expires_at: datetime
    days_remaining: int
    max_branches: int
    is_public_marketplace: bool


class UserProfileResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    public_id: str
    full_name: str
    identifier: str
    role: Literal["superadmin", "owner", "branch_admin", "staff"]
    tenant_id: str | None = None
    branch_id: str | None = None
    is_active: bool
    last_login_at: datetime | None = None
    tenant: TenantSummary | None = None
