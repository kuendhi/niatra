from datetime import datetime
from decimal import Decimal
from typing import List, Literal, Optional

from pydantic import BaseModel, ConfigDict, Field


class ActivePaymentGatewaySummary(BaseModel):
    provider_code: str
    display_name: str
    environment: str = "sandbox"
    merchant_code: Optional[str] = None
    is_primary: bool = False
    is_active: bool = True


class ProfileSettingsResponse(BaseModel):
    public_id: str
    name: str
    farm_address: Optional[str]
    logo_path: Optional[str]
    logo_url: Optional[str]
    qris_image_path: Optional[str] = None
    qris_image_url: Optional[str] = None
    bank_name: Optional[str] = None
    bank_account_number: Optional[str] = None
    bank_account_holder: Optional[str] = None
    is_public_marketplace: bool
    biometric_login_enabled: bool = False
    store_slug: Optional[str]
    store_city: Optional[str]
    store_whatsapp: Optional[str]
    business_mode: str = "koi_farm"
    owner_signature_url: Optional[str] = None
    owner_signer_name: Optional[str] = None
    active_payment_gateways: List[ActivePaymentGatewaySummary] = Field(default_factory=list)


class ProfileSettingsUpdateRequest(BaseModel):
    name: Optional[str] = Field(default=None, min_length=2, max_length=150)
    farm_address: Optional[str] = Field(default=None, max_length=500)
    bank_name: Optional[str] = Field(default=None, max_length=80)
    bank_account_number: Optional[str] = Field(default=None, max_length=60)
    bank_account_holder: Optional[str] = Field(default=None, max_length=120)
    is_public_marketplace: Optional[bool] = None
    biometric_login_enabled: Optional[bool] = None
    store_slug: Optional[str] = Field(default=None, min_length=3, max_length=100)
    store_city: Optional[str] = Field(default=None, max_length=100)
    store_whatsapp: Optional[str] = Field(default=None, max_length=30)


class PosSettingsResponse(BaseModel):
    tax_enabled: bool
    tax_percent: Decimal
    is_pkp: bool
    npwp_number: Optional[str]
    umkm_final_tax_enabled: bool
    umkm_final_tax_percent: Decimal
    receipt_paper_size: Literal["58mm", "80mm"]
    receipt_show_logo: bool
    receipt_show_whatsapp: bool
    receipt_header_note: Optional[str]
    receipt_footer_note: Optional[str]
    pay_cash_enabled: bool
    pay_transfer_enabled: bool
    pay_qris_enabled: bool
    pay_tempo_enabled: bool
    qris_image_path: Optional[str]
    qris_image_url: Optional[str]
    updated_at: datetime


class PosSettingsUpdateRequest(BaseModel):
    tax_enabled: Optional[bool] = None
    tax_percent: Optional[Decimal] = Field(
        default=None, ge=Decimal("0.00"), le=Decimal("100.00")
    )
    is_pkp: Optional[bool] = None
    npwp_number: Optional[str] = Field(default=None, max_length=40)
    umkm_final_tax_enabled: Optional[bool] = None
    umkm_final_tax_percent: Optional[Decimal] = Field(
        default=None, ge=Decimal("0.00"), le=Decimal("100.00")
    )
    receipt_paper_size: Optional[Literal["58mm", "80mm"]] = None
    receipt_show_logo: Optional[bool] = None
    receipt_show_whatsapp: Optional[bool] = None
    receipt_header_note: Optional[str] = Field(default=None, max_length=255)
    receipt_footer_note: Optional[str] = Field(default=None, max_length=1000)
    pay_cash_enabled: Optional[bool] = None
    pay_transfer_enabled: Optional[bool] = None
    pay_qris_enabled: Optional[bool] = None
    pay_tempo_enabled: Optional[bool] = None


class PaymentAccountCreateRequest(BaseModel):
    bank_name: str = Field(..., min_length=2, max_length=80)
    account_number: str = Field(..., min_length=3, max_length=60)
    account_holder: str = Field(..., min_length=2, max_length=120)
    is_active: bool = True
    sort_order: int = Field(default=0, ge=0, le=9999)


class PaymentAccountUpdateRequest(BaseModel):
    bank_name: Optional[str] = Field(default=None, min_length=2, max_length=80)
    account_number: Optional[str] = Field(default=None, min_length=3, max_length=60)
    account_holder: Optional[str] = Field(default=None, min_length=2, max_length=120)
    is_active: Optional[bool] = None
    sort_order: Optional[int] = Field(default=None, ge=0, le=9999)


class PaymentAccountResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    public_id: str
    bank_name: str
    account_number: str
    account_holder: str
    is_active: bool
    sort_order: int
    created_at: datetime
    updated_at: datetime


TeamRole = Literal["branch_admin", "staff"]


class TeamMemberCreateRequest(BaseModel):
    full_name: str = Field(..., min_length=2, max_length=150)
    identifier: str = Field(..., min_length=3, max_length=150)
    pin: Optional[str] = Field(default=None, min_length=6, max_length=6)
    password: Optional[str] = Field(default=None, min_length=6, max_length=128)
    role: TeamRole = "staff"
    branch_id: Optional[str] = Field(default=None, min_length=36, max_length=36)
    custom_role_id: Optional[int] = Field(default=None, ge=1)


class TeamMemberUpdateRequest(BaseModel):
    full_name: Optional[str] = Field(default=None, min_length=2, max_length=150)
    role: Optional[TeamRole] = None
    branch_id: Optional[str] = Field(default=None, max_length=36)
    custom_role_id: Optional[int] = Field(default=None, ge=0)
    pin: Optional[str] = Field(default=None, min_length=6, max_length=6)
    password: Optional[str] = Field(default=None, min_length=6, max_length=128)
    is_active: Optional[bool] = None


class SignatureBase64UploadRequest(BaseModel):
    image_data_url: str = Field(..., min_length=20, max_length=7000000)


class TeamMemberResponse(BaseModel):
    public_id: str
    full_name: str
    identifier: str
    role: str
    branch_id: Optional[str]
    branch_name: Optional[str]
    custom_role_id: Optional[int] = None
    custom_role_name: Optional[str] = None
    signature_url: Optional[str] = None
    is_active: bool
    last_login_at: Optional[datetime]
    created_at: datetime


class TenantAiConfigResponse(BaseModel):
    ai_api_enabled: bool
    ai_provider: Optional[str] = None
    ai_model: Optional[str] = None
    has_api_key: bool
    api_key_masked: str
    is_connected: bool
    connection_label: str


class TenantAiConfigUpdateRequest(BaseModel):
    ai_api_enabled: bool = False
    ai_provider: Optional[str] = Field(default=None, max_length=40)
    ai_model: Optional[str] = Field(default=None, max_length=80)
    ai_api_key: Optional[str] = Field(default=None, max_length=500)
    clear_api_key: bool = False


class QrisBase64UploadRequest(BaseModel):
    image_data_url: str = Field(..., min_length=32, max_length=2_000_000)
