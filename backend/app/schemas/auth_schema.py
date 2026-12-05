from datetime import datetime
from typing import Dict, List, Literal, Optional
from pydantic import BaseModel, ConfigDict, Field


class LoginRequest(BaseModel):
    identifier: str = Field(..., min_length=3, max_length=150)
    password: str = Field(..., min_length=1, max_length=128)
    remember_me: bool = False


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
    logo_url: Optional[str] = None


class UserProfileResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    public_id: str
    full_name: str
    identifier: str
    email: Optional[str] = None
    phone: Optional[str] = None
    avatar_url: Optional[str] = None
    role: Literal["superadmin", "owner", "branch_admin", "staff"]
    tenant_id: Optional[str] = None
    branch_id: Optional[str] = None
    is_active: bool
    last_login_at: Optional[datetime] = None
    tenant: Optional[TenantSummary] = None
    active_addons: List[str] = Field(default_factory=list)
    effective_max_branches: int = 1
    custom_role_id: Optional[int] = None
    custom_role_name: Optional[str] = None
    effective_permissions: Dict[str, Dict[str, bool]] = Field(default_factory=dict)
