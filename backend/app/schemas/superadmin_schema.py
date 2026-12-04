from datetime import datetime
from typing import Literal
from pydantic import BaseModel, Field


class CreateVendorRequest(BaseModel):
    farm_name: str = Field(..., min_length=2, max_length=150)
    city: str | None = Field(default=None, max_length=100)
    phone_wa: str | None = Field(default=None, max_length=30)
    address: str | None = Field(default=None, max_length=500)
    main_branch_name: str = Field(default="Cabang Utama", min_length=2, max_length=150)
    owner_name: str = Field(..., min_length=2, max_length=150)
    owner_identifier: str = Field(..., min_length=3, max_length=150)
    owner_password: str = Field(..., min_length=8, max_length=128)
    subscription_plan: str = Field(default="BASIC", min_length=2, max_length=50)
    duration_days: int = Field(default=30, ge=1, le=3650)
    max_branches: int = Field(default=1, ge=1, le=100)
    notes: str | None = Field(default=None, max_length=1000)


class UpdateVendorSubscriptionRequest(BaseModel):
    subscription_plan: str | None = Field(default=None, min_length=2, max_length=50)
    subscription_status: Literal["AKTIF", "EXPIRED", "SUSPENDED"] | None = None
    subscription_expires_at: datetime | None = None
    extend_days: int | None = Field(default=None, ge=1, le=3650)
    max_branches: int | None = Field(default=None, ge=1, le=100)
    is_active: bool | None = None
    notes: str | None = Field(default=None, max_length=1000)


class ResetOwnerPasswordRequest(BaseModel):
    new_password: str = Field(..., min_length=8, max_length=128)


class SuperAdminTenantResponse(BaseModel):
    public_id: str
    name: str
    slug: str
    phone_wa: str | None
    city: str | None
    address: str | None
    subscription_plan: str
    subscription_status: Literal["AKTIF", "EXPIRED", "SUSPENDED"]
    subscription_start_at: datetime
    subscription_expires_at: datetime
    days_remaining: int
    max_branches: int
    branch_count: int
    is_public_marketplace: bool
    is_active: bool
    notes: str | None
    owner_name: str | None
    owner_identifier: str | None
    created_at: datetime
