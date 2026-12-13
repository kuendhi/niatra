from datetime import datetime
from decimal import Decimal, InvalidOperation, ROUND_HALF_UP
from typing import Any, Dict, List, Literal, Optional
from pydantic import BaseModel, Field, field_validator

from app.schemas.integrations_schema import AiProviderResponse
from app.schemas.settings_schema import TenantAiConfigResponse
from app.services.business_mode_service import BusinessModeCode


class SuperAdminActivityLogItemResponse(BaseModel):
    id: int
    tenant_public_id: Optional[str] = None
    tenant_name: Optional[str] = None
    owner_name: Optional[str] = None
    owner_identifier: Optional[str] = None
    actor_name: Optional[str] = None
    actor_role: Optional[str] = None
    is_owner_actor: bool = False
    action: str
    summary: str
    entity_type: str
    entity_public_id: Optional[str] = None
    before_data: Optional[Dict[str, Any]] = None
    after_data: Optional[Dict[str, Any]] = None
    ip_address: Optional[str] = None
    created_at: datetime


class SuperAdminActivityLogResponse(BaseModel):
    period: Literal["day", "month", "quarter"]
    period_start: datetime
    tenant_public_id: Optional[str] = None
    total: int
    page: int
    page_size: int
    items: List[SuperAdminActivityLogItemResponse]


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
    grace_period_days: Optional[int] = Field(default=None, ge=0, le=30)
    business_mode: Optional[BusinessModeCode] = None
    is_active: Optional[bool] = None
    notes: Optional[str] = Field(default=None, max_length=1000)


class UpdateVendorBusinessModeRequest(BaseModel):
    business_mode: BusinessModeCode


class UpdateBranchBusinessModeRequest(BaseModel):
    business_mode: Optional[str] = Field(default=None, max_length=32)


class SuperAdminBranchItemResponse(BaseModel):
    public_id: str
    tenant_id: str
    name: str
    is_main: bool
    is_active: bool
    business_mode: Optional[str] = None
    effective_business_mode: str = "koi_farm"
    uses_vendor_default: bool = True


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
    grace_period_days: int = 3
    in_grace_period: bool = False
    grace_days_remaining: int = 0
    billing_lifecycle_status: str = "active"
    max_branches: int
    branch_count: int
    business_mode: str = "koi_farm"
    is_public_marketplace: bool
    is_active: bool
    notes: Optional[str]
    owner_name: Optional[str]
    owner_identifier: Optional[str]
    branches: List[SuperAdminBranchItemResponse] = Field(default_factory=list)
    created_at: datetime


def _coerce_decimal_signed(value: Any, label: str = "Nominal") -> Decimal:
    if isinstance(value, (bool, float)):
        raise ValueError(f"{label} wajib menggunakan angka/string Decimal presisi, bukan float.")
    try:
        dec = Decimal(str(value).strip())
    except (InvalidOperation, ValueError):
        raise ValueError(f"{label} tidak valid.")
    if not dec.is_finite():
        raise ValueError(f"{label} harus berupa angka hingga.")
    return dec.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)


class RentalDurationPresetResponse(BaseModel):
    duration_code: str
    label: str
    days: int
    months: int


class RentalPricingRuleResponse(BaseModel):
    public_id: str
    scope_type: Literal["mode", "addon", "outlet", "vendor"]
    scope_target: str
    tenant_id: Optional[str] = None
    rule_name: str
    duration_code: str
    duration_days: int
    price_amount: Decimal
    terms_note: str = ""
    is_active: bool = True
    updated_at: Optional[datetime] = None


class RentalPricingCatalogResponse(BaseModel):
    durations: List[RentalDurationPresetResponse]
    rules: List[RentalPricingRuleResponse]


class RentalPricingRuleUpsertRequest(BaseModel):
    scope_type: Literal["mode", "addon", "outlet", "vendor"]
    scope_target: str = Field(..., min_length=1, max_length=80)
    tenant_id: Optional[str] = Field(default=None, max_length=36)
    rule_name: str = Field(..., min_length=2, max_length=120)
    duration_code: Literal["1_month", "3_months", "6_months", "1_year", "custom"] = "1_month"
    duration_days: Optional[int] = Field(default=None, ge=1, le=3650)
    price_amount: Decimal
    terms_note: str = Field(default="", max_length=1000)
    is_active: bool = True

    @field_validator("price_amount", mode="before")
    @classmethod
    def _val_price_amount(cls, value: Any) -> Decimal:
        return _coerce_decimal_signed(value, "Harga aturan sewa")


class RentalQuoteRequest(BaseModel):
    plan_code: str = Field(..., min_length=2, max_length=50)
    duration_code: Literal["1_month", "3_months", "6_months", "1_year", "custom"] = "1_month"
    duration_days: Optional[int] = Field(default=None, ge=1, le=3650)
    business_mode: Optional[BusinessModeCode] = None
    branch_public_id: Optional[str] = Field(default=None, max_length=36)
    addon_codes: Optional[List[str]] = None
    start_at: Optional[datetime] = None
    custom_override_total: Optional[Decimal] = None
    extra_adjustment: Decimal = Decimal("0.00")
    custom_terms_notes: Optional[str] = Field(default=None, max_length=2000)

    @field_validator("custom_override_total", mode="before")
    @classmethod
    def _val_override(cls, value: Any) -> Optional[Decimal]:
        if value is None or str(value).strip() == "":
            return None
        dec = _coerce_decimal_signed(value, "Total harga kustom")
        if dec < Decimal("0.00"):
            raise ValueError("Total harga kustom tidak boleh negatif.")
        return dec

    @field_validator("extra_adjustment", mode="before")
    @classmethod
    def _val_extra_adj(cls, value: Any) -> Decimal:
        if value is None or str(value).strip() == "":
            return Decimal("0.00")
        return _coerce_decimal_signed(value, "Penyesuaian harga")


class RentalContractAssignRequest(RentalQuoteRequest):
    override_max_branches: Optional[int] = Field(default=None, ge=1, le=200)


class RentalQuoteResponse(BaseModel):
    tenant_public_id: str
    branch_public_id: Optional[str] = None
    plan_code: str
    plan_name: str
    business_mode: str
    addon_codes: List[str] = Field(default_factory=list)
    duration_code: str
    duration_days: int
    start_at: datetime
    end_at: datetime
    base_plan_price: Decimal
    mode_adjustment_price: Decimal
    addons_total_price: Decimal
    outlet_adjustment_price: Decimal
    vendor_adjustment_price: Decimal
    final_total_price: Decimal
    terms_notes: str = ""
    applied_rules: List[str] = Field(default_factory=list)


class VendorRentalContractResponse(BaseModel):
    public_id: str
    tenant_id: str
    branch_public_id: Optional[str] = None
    plan_code: str
    business_mode: str
    addon_codes: List[str] = Field(default_factory=list)
    duration_code: str
    duration_days: int
    start_at: datetime
    end_at: datetime
    base_plan_price: Decimal
    mode_adjustment_price: Decimal
    addons_total_price: Decimal
    outlet_adjustment_price: Decimal
    vendor_adjustment_price: Decimal
    final_total_price: Decimal
    terms_notes: str = ""
    status: str = "AKTIF"
    created_at: Optional[datetime] = None


class UpdateGracePeriodRequest(BaseModel):
    grace_period_days: int = Field(..., ge=0, le=30)


class ConfirmBillingPaymentRequest(BaseModel):
    amount_paid: Decimal
    duration_code: Literal["1_month", "3_months", "6_months", "1_year", "custom"] = "1_month"
    duration_days: Optional[int] = Field(default=None, ge=1, le=3650)
    plan_code: Optional[str] = Field(default=None, min_length=2, max_length=50)
    branch_public_id: Optional[str] = Field(default=None, max_length=36)
    payment_method: str = Field(default="transfer", min_length=2, max_length=40)
    payment_notes: str = Field(default="", max_length=1000)
    grace_period_days: Optional[int] = Field(default=None, ge=0, le=30)

    @field_validator("amount_paid", mode="before")
    @classmethod
    def _val_amount_paid(cls, value: Any) -> Decimal:
        dec = _coerce_decimal_signed(value, "Nominal pembayaran")
        if dec < Decimal("0.00"):
            raise ValueError("Nominal pembayaran tidak boleh negatif.")
        return dec


class TenantBillingPaymentResponse(BaseModel):
    public_id: str
    tenant_id: str
    branch_public_id: Optional[str] = None
    plan_code: str
    duration_code: str
    duration_days: int
    amount_paid: Decimal
    payment_method: str
    payment_notes: str = ""
    period_start_at: datetime
    period_end_at: datetime
    created_at: Optional[datetime] = None


class BillingDueMonitoringItemResponse(BaseModel):
    tenant_public_id: str
    tenant_name: str
    city: Optional[str] = None
    phone_wa: Optional[str] = None
    business_mode: str = "koi_farm"
    subscription_plan: str
    subscription_status: str
    is_active: bool
    subscription_expires_at: datetime
    grace_period_days: int = 3
    grace_expires_at: Optional[datetime] = None
    lifecycle_status: Literal["active", "due_soon", "grace_period", "expired_disabled"]
    login_allowed: bool
    in_grace_period: bool
    days_remaining: int
    days_overdue: int
    grace_days_remaining: int
    due_amount: Decimal
    notice: Optional[str] = None
    branch_count: int = 1
    branch_names: List[str] = Field(default_factory=list)
    recent_payments: List[TenantBillingPaymentResponse] = Field(default_factory=list)


class BillingDueMonitoringResponse(BaseModel):
    generated_at: datetime
    soon_days: int = 7
    counts: dict
    totals: dict
    items: List[BillingDueMonitoringItemResponse]


class BillingPaymentConfirmResponse(BaseModel):
    tenant: SuperAdminTenantResponse
    payment: TenantBillingPaymentResponse
    contract: VendorRentalContractResponse


SuperAdminAiProviderCode = Literal[
    "gemini",
    "openai",
    "anthropic",
    "groq",
    "deepseek",
    "openrouter",
    "custom_compatible",
]


class SuperAdminTenantAiConfigUpdateRequest(BaseModel):
    provider_code: SuperAdminAiProviderCode = "gemini"
    model_name: Optional[str] = Field(default=None, max_length=120)
    api_key: Optional[str] = Field(default=None, max_length=500)
    base_url: Optional[str] = Field(default=None, max_length=255)
    is_active: bool = True
    is_primary: bool = True
    clear_api_key: bool = False


class SuperAdminTenantAiOverviewResponse(BaseModel):
    tenant_public_id: str
    tenant_name: str
    subscription_plan: str
    business_mode: str = "koi_farm"
    ai_addon_active: bool
    ai_order_pending: bool
    ai_addon_status_label: str
    raw_ai_api_enabled: bool
    raw_has_api_key: bool
    raw_api_key_masked: str = ""
    ai_config: TenantAiConfigResponse
    providers: List[AiProviderResponse] = Field(default_factory=list)
