from datetime import datetime
from typing import Literal, Optional
from pydantic import BaseModel, Field

from app.services.business_mode_service import BusinessModeCode


class CreateVendorRequest(BaseModel):
    farm_name: str = Field(..., min_length=2, max_length=150)
    city: Optional[str] = Field(default=None, max_length=100)
    phone_wa: Optional[str] = Field(default=None, max_length=30)
    address: Optional[str] = Field(default=None, max_length=500)
    main_branch_name: str = Field(default="Cabang Utama", min_length=2, max_length=150)
    owner_name: str = Field(..., min_length=2, max_length=150)
    owner_identifier: str = Field(..., min_length=3, max_length=150)
    owner_pin: Optional[str] = Field(default=None, min_length=6, max_length=6)
    owner_password: Optional[str] = Field(default=None, min_length=6, max_length=128)
    subscription_plan: str = Field(default="BASIC", min_length=2, max_length=50)
    duration_days: int = Field(default=30, ge=1, le=3650)
    max_branches: int = Field(default=1, ge=1, le=100)
    business_mode: BusinessModeCode = "koi_farm"
    notes: Optional[str] = Field(default=None, max_length=1000)


class UpdateVendorSubscriptionRequest(BaseModel):
    subscription_plan: Optional[str] = Field(default=None, min_length=2, max_length=50)
    subscription_status: Optional[Literal["AKTIF", "EXPIRED", "SUSPENDED"]] = None
    subscription_expires_at: Optional[datetime] = None
    extend_days: Optional[int] = Field(default=None, ge=1, le=3650)
    max_branches: Optional[int] = Field(default=None, ge=1, le=100)
    business_mode: Optional[BusinessModeCode] = None
    is_active: Optional[bool] = None
    notes: Optional[str] = Field(default=None, max_length=1000)


class UpdateVendorBusinessModeRequest(BaseModel):
    business_mode: BusinessModeCode


class ResetOwnerPasswordRequest(BaseModel):
    new_pin: Optional[str] = Field(default=None, min_length=6, max_length=6)
    new_password: Optional[str] = Field(default=None, min_length=6, max_length=128)


class SuperAdminTenantResponse(BaseModel):
    public_id: str
    name: str
    slug: str
    phone_wa: Optional[str]
    city: Optional[str]
    address: Optional[str]
    subscription_plan: str
    subscription_status: Literal["AKTIF", "EXPIRED", "SUSPENDED"]
    subscription_start_at: datetime
    subscription_expires_at: datetime
    days_remaining: int
    max_branches: int
    branch_count: int
    business_mode: str = "koi_farm"
    is_public_marketplace: bool
    is_active: bool
    notes: Optional[str]
    owner_name: Optional[str]
    owner_identifier: Optional[str]
    created_at: datetime
