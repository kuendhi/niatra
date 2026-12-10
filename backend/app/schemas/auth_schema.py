from datetime import datetime
from typing import Dict, List, Literal, Optional
from pydantic import BaseModel, ConfigDict, Field

from app.schemas.settings_schema import ActivePaymentGatewaySummary


class LoginRequest(BaseModel):
    identifier: str = Field(..., min_length=3, max_length=150)
    pin: Optional[str] = Field(default=None, min_length=1, max_length=32)
    password: Optional[str] = Field(default=None, min_length=1, max_length=128)
    remember_me: bool = False


class ChangePinRequest(BaseModel):
    current_pin: Optional[str] = Field(default=None, min_length=6, max_length=6)
    new_pin: str = Field(..., min_length=6, max_length=6)
    confirm_pin: str = Field(..., min_length=6, max_length=6)


class ChangePinResponse(BaseModel):
    status: str
    message: str


class BiometricStatusRequest(BaseModel):
    identifier: str = Field(..., min_length=3, max_length=150)


class BiometricStatusResponse(BaseModel):
    biometric_login_enabled: bool


class BiometricRegisterRequest(BaseModel):
    device_id: str = Field(..., min_length=6, max_length=120)
    device_label: Optional[str] = Field(default=None, max_length=120)


class BiometricRegisterResponse(BaseModel):
    biometric_login_enabled: bool
    biometric_token: str
    device_id: str


class BiometricLoginRequest(BaseModel):
    identifier: str = Field(..., min_length=3, max_length=150)
    device_id: str = Field(..., min_length=6, max_length=120)
    biometric_token: str = Field(..., min_length=16, max_length=256)
    remember_me: bool = True


class SignerInfoResponse(BaseModel):
    signature_url: Optional[str] = None
    signer_name: str
    signer_role_label: str = "Pemilik / Owner"
    signer_user_public_id: Optional[str] = None
    is_fallback_owner: bool = True
    signature_status: Literal["ready", "fallback_owner", "missing_signature"] = "ready"
    missing_signature: bool = False
    qr_token: Optional[str] = None
    qr_verify_url: Optional[str] = None


class TenantSummary(BaseModel):
    public_id: str
    name: str
    slug: str
    subscription_plan: str
    subscription_plan_name: Optional[str] = None
    subscription_status: Literal["AKTIF", "EXPIRED", "SUSPENDED"]
    subscription_expires_at: datetime
    days_remaining: int
    grace_period_days: int = 3
    in_grace_period: bool = False
    grace_days_remaining: int = 0
    grace_expires_at: Optional[datetime] = None
    billing_lifecycle_status: str = "active"
    billing_notice: Optional[str] = None
    max_branches: int
    business_mode: str = "koi_farm"
    is_public_marketplace: bool
    biometric_login_enabled: bool = False
    logo_url: Optional[str] = None
    qris_image_url: Optional[str] = None
    bank_name: Optional[str] = None
    bank_account_number: Optional[str] = None
    bank_account_holder: Optional[str] = None
    active_payment_gateways: List[ActivePaymentGatewaySummary] = Field(default_factory=list)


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
    branch_name: Optional[str] = None
    branch_logo_url: Optional[str] = None
    vendor_business_mode: Optional[str] = None
    branch_business_mode: Optional[str] = None
    signature_url: Optional[str] = None
    owner_signature_url: Optional[str] = None
    owner_signer_name: Optional[str] = None
    is_active: bool
    last_login_at: Optional[datetime] = None
    tenant: Optional[TenantSummary] = None
    active_addons: List[str] = Field(default_factory=list)
    effective_max_branches: int = 1
    custom_role_id: Optional[int] = None
    custom_role_name: Optional[str] = None
    effective_permissions: Dict[str, Dict[str, bool]] = Field(default_factory=dict)
    biometric_login_enabled: bool = False
    tenant_biometric_enabled: bool = False
    branch_biometric_enabled: Optional[bool] = None
