from datetime import datetime
from typing import Optional
from pydantic import BaseModel, ConfigDict, Field


class BranchCreateRequest(BaseModel):
    name: str = Field(..., min_length=2, max_length=150)
    address: Optional[str] = Field(default=None, max_length=500)
    phone: Optional[str] = Field(default=None, max_length=30)


class BranchUpdateRequest(BaseModel):
    name: Optional[str] = Field(default=None, min_length=2, max_length=150)
    address: Optional[str] = Field(default=None, max_length=500)
    phone: Optional[str] = Field(default=None, max_length=30)
    is_active: Optional[bool] = None
    biometric_login_enabled: Optional[bool] = None


class BranchResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    public_id: str
    name: str
    address: Optional[str]
    phone: Optional[str]
    logo_url: Optional[str] = None
    business_mode: Optional[str] = None
    effective_business_mode: Optional[str] = None
    is_main: bool
    is_active: bool
    biometric_login_enabled: Optional[bool] = None
    created_at: datetime
    updated_at: datetime
