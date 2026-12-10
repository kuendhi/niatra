from datetime import date, datetime
from decimal import Decimal, InvalidOperation
from typing import Any, Dict, List, Literal, Optional

from pydantic import BaseModel, ConfigDict, Field, field_validator


RolePresetType = Literal["blank", "accounting", "seller"]
RuntimeAddonCodeType = Literal[
    "core_erp",
    "multi_branch",
    "pond_management",
    "public_marketplace",
    "ai_assistant",
    "proposal",
]


def _coerce_decimal_money(value: Any, field_label: str = "nominal") -> Decimal:
    if isinstance(value, bool) or value is None:
        raise ValueError(f"{field_label} wajib berupa angka desimal yang valid.")
    try:
        dec = value if isinstance(value, Decimal) else Decimal(str(value).strip())
    except (InvalidOperation, ValueError):
        raise ValueError(f"{field_label} tidak valid.")
    if not dec.is_finite() or dec < Decimal("0.00"):
        raise ValueError(f"{field_label} tidak boleh bernilai negatif.")
    if dec > Decimal("999999999999999.99"):
        raise ValueError(f"{field_label} melebihi batas maksimal.")
    return dec.quantize(Decimal("0.01"))


class ModuleMetaItem(BaseModel):
    module_code: str
    label: str
    addon_code: Optional[str] = None
    addon_active: bool = True


class RolePermissionItem(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    module_code: str
    can_view: bool = False
    can_create_edit: bool = False
    can_delete: bool = False
    can_view_cost: bool = False


class RolePermissionPatch(BaseModel):
    module_code: str = Field(..., min_length=2, max_length=50)
    can_view: Optional[bool] = None
    can_create_edit: Optional[bool] = None
    can_delete: Optional[bool] = None
    can_view_cost: Optional[bool] = None


class TenantRoleResponse(BaseModel):
    public_id: str
    id: int
    name: str
    slug: str
    is_system_owner: bool
    is_active: bool
    permissions: List[RolePermissionItem]
    created_at: datetime
    updated_at: datetime
    saved_at: Optional[datetime] = None


class RbacMatrixResponse(BaseModel):
    roles: List[TenantRoleResponse]
    modules: List[ModuleMetaItem]


class TenantRoleCreateRequest(BaseModel):
    name: str = Field(..., min_length=2, max_length=80)
    preset: RolePresetType = "blank"


class TenantRoleAutoSaveRequest(BaseModel):
    name: Optional[str] = Field(default=None, min_length=2, max_length=80)
    is_active: Optional[bool] = None
    permissions: Optional[List[RolePermissionPatch]] = None


class TenantAddonItemResponse(BaseModel):
    addon_code: str
    name: str
    description: str
    is_core: bool
    is_enabled: bool
    max_branches: int
    started_at: Optional[datetime] = None
    expires_at: Optional[datetime] = None
    days_remaining: Optional[int] = None
    total_duration_days: Optional[int] = None
    countdown_status: str = "inactive"
    is_expired: bool = False
    is_effectively_active: bool
    is_relevant_for_mode: bool = True
    updated_at: Optional[datetime] = None


class AddonCatalogItemResponse(BaseModel):
    addon_code: str
    name: str
    category: str
    availability_status: Literal["tersedia", "rencana_addon"]
    is_core: bool
    runtime_addon_code: Optional[str] = None
    monthly_price: Decimal
    summary: str
    description: str
    sort_order: int
    is_active: bool = True
    is_relevant_for_mode: bool = True


class SubscriptionPlanFeatureResponse(BaseModel):
    addon_code: str
    feature_name: str
    availability_status: Literal["tersedia", "rencana_addon"]
    is_inherited_core: bool
    note: Optional[str] = None


class SubscriptionPlanResponse(BaseModel):
    plan_code: str
    name: str
    badge_label: str
    description: str
    monthly_price: Decimal
    yearly_price: Decimal
    default_max_branches: int
    inherits_core: bool
    is_recommended: bool
    is_active: bool = True
    sort_order: int = 10
    features: List[SubscriptionPlanFeatureResponse] = []


class PackagesCatalogResponse(BaseModel):
    plans: List[SubscriptionPlanResponse]
    catalog_addons: List[AddonCatalogItemResponse]


class ApplyPackageRequest(BaseModel):
    plan_code: str = Field(..., min_length=2, max_length=50)
    max_branches: Optional[int] = Field(default=None, ge=1, le=200)


class TenantAddonsSummaryResponse(BaseModel):
    tenant_public_id: str
    business_mode: str = "koi_farm"
    current_plan_code: str = "BASIC"
    effective_max_branches: int
    active_branch_count: int
    addons: List[TenantAddonItemResponse]
    available_plans: List[SubscriptionPlanResponse] = []
    catalog_addons: List[AddonCatalogItemResponse] = []


class SuperAdminAddonUpdateEntry(BaseModel):
    addon_code: Literal[
        "core_erp",
        "multi_branch",
        "pond_management",
        "public_marketplace",
        "ai_assistant",
        "proposal",
    ]
    is_enabled: bool
    max_branches: Optional[int] = Field(default=None, ge=1, le=200)
    expires_at: Optional[datetime] = None


class SuperAdminAddonsUpdateRequest(BaseModel):
    addons: List[SuperAdminAddonUpdateEntry]


class PackageFeatureSelectionInput(BaseModel):
    addon_code: str = Field(..., min_length=2, max_length=60)
    is_inherited_core: bool = False
    note: Optional[str] = Field(default=None, max_length=255)


class SuperAdminPackageCreateRequest(BaseModel):
    plan_code: str = Field(..., min_length=2, max_length=50)
    name: str = Field(..., min_length=2, max_length=120)
    badge_label: str = Field(default="", max_length=60)
    description: str = Field(default="", max_length=1500)
    monthly_price: Decimal = Field(default=Decimal("0.00"))
    yearly_price: Decimal = Field(default=Decimal("0.00"))
    default_max_branches: int = Field(default=1, ge=1, le=200)
    inherits_core: bool = True
    is_recommended: bool = False
    is_active: bool = True
    sort_order: int = Field(default=40, ge=0, le=9999)
    features: List[PackageFeatureSelectionInput] = Field(default_factory=list)

    @field_validator("monthly_price", "yearly_price", mode="before")
    @classmethod
    def _validate_prices(cls, value: Any) -> Decimal:
        return _coerce_decimal_money(value, "Harga paket")


class SuperAdminPackageUpdateRequest(BaseModel):
    name: Optional[str] = Field(default=None, min_length=2, max_length=120)
    badge_label: Optional[str] = Field(default=None, max_length=60)
    description: Optional[str] = Field(default=None, max_length=1500)
    monthly_price: Optional[Decimal] = None
    yearly_price: Optional[Decimal] = None
    default_max_branches: Optional[int] = Field(default=None, ge=1, le=200)
    inherits_core: Optional[bool] = None
    is_recommended: Optional[bool] = None
    is_active: Optional[bool] = None
    sort_order: Optional[int] = Field(default=None, ge=0, le=9999)
    features: Optional[List[PackageFeatureSelectionInput]] = None

    @field_validator("monthly_price", "yearly_price", mode="before")
    @classmethod
    def _validate_optional_prices(cls, value: Any) -> Optional[Decimal]:
        if value is None:
            return None
        return _coerce_decimal_money(value, "Harga paket")


class SuperAdminAddonCatalogCreateRequest(BaseModel):
    addon_code: str = Field(..., min_length=2, max_length=60)
    name: str = Field(..., min_length=2, max_length=120)
    category: str = Field(default="umum", min_length=2, max_length=50)
    availability_status: Literal["tersedia", "rencana_addon"] = "rencana_addon"
    is_core: bool = False
    runtime_addon_code: Optional[RuntimeAddonCodeType] = None
    monthly_price: Decimal = Field(default=Decimal("0.00"))
    summary: str = Field(default="", max_length=255)
    description: str = Field(default="", max_length=1500)
    sort_order: int = Field(default=130, ge=0, le=9999)
    is_active: bool = True

    @field_validator("monthly_price", mode="before")
    @classmethod
    def _validate_price(cls, value: Any) -> Decimal:
        return _coerce_decimal_money(value, "Harga add-on")


class SuperAdminAddonCatalogUpdateRequest(BaseModel):
    name: Optional[str] = Field(default=None, min_length=2, max_length=120)
    category: Optional[str] = Field(default=None, min_length=2, max_length=50)
    availability_status: Optional[Literal["tersedia", "rencana_addon"]] = None
    is_core: Optional[bool] = None
    runtime_addon_code: Optional[RuntimeAddonCodeType] = None
    clear_runtime_addon_code: bool = False
    monthly_price: Optional[Decimal] = None
    summary: Optional[str] = Field(default=None, max_length=255)
    description: Optional[str] = Field(default=None, max_length=1500)
    sort_order: Optional[int] = Field(default=None, ge=0, le=9999)
    is_active: Optional[bool] = None

    @field_validator("monthly_price", mode="before")
    @classmethod
    def _validate_optional_price(cls, value: Any) -> Optional[Decimal]:
        if value is None:
            return None
        return _coerce_decimal_money(value, "Harga add-on")


class AddonDurationOptionResponse(BaseModel):
    duration_code: str
    label: str
    duration_days: int
    unit_monthly_price: Decimal
    effective_monthly_price: Decimal = Decimal("0.00")
    list_price: Decimal
    discount_amount: Decimal
    final_price: Decimal
    terms_note: str = ""
    product_ref: str


class AddonStoreItemResponse(BaseModel):
    addon_code: str
    runtime_addon_code: Optional[str] = None
    name: str
    category: str
    availability_status: Literal["tersedia", "rencana_addon"]
    is_core: bool
    is_relevant_for_mode: bool
    purchasable: bool
    monthly_price: Decimal
    lowest_monthly_price: Decimal = Decimal("0.00")
    lowest_monthly_duration_label: str = ""
    max_discount_amount: Decimal = Decimal("0.00")
    summary: str
    description: str
    is_enabled: bool
    is_effectively_active: bool
    started_at: Optional[datetime] = None
    expires_at: Optional[datetime] = None
    days_remaining: Optional[int] = None
    total_duration_days: Optional[int] = None
    countdown_status: str = "inactive"
    is_expired: bool = False
    duration_options: List[AddonDurationOptionResponse] = []


class AddonPurchaseOrderResponse(BaseModel):
    public_id: str
    tenant_id: str
    tenant_name: Optional[str] = None
    branch_public_id: Optional[str] = None
    branch_name: Optional[str] = None
    addon_code: str
    runtime_addon_code: Optional[str] = None
    addon_name: str
    business_mode: str
    duration_code: str
    duration_days: int
    unit_monthly_price: Decimal
    total_price: Decimal
    paid_amount: Decimal
    payment_status: str
    payment_method: str
    billing_channel: Optional[str] = None
    product_ref: Optional[str] = None
    external_tx_ref: Optional[str] = None
    payment_notes: str = ""
    requested_start_date: Optional[date] = None
    verified_at: Optional[datetime] = None
    verified_by_user_id: Optional[int] = None
    verification_notes: Optional[str] = None
    activated_at: Optional[datetime] = None
    period_start_at: Optional[datetime] = None
    period_end_at: Optional[datetime] = None
    days_remaining: Optional[int] = None
    countdown_status: Optional[str] = None
    created_at: datetime


class AddonStoreCatalogResponse(BaseModel):
    tenant_public_id: str
    branch_public_id: Optional[str] = None
    branch_name: str
    business_mode: str
    effective_max_branches: int
    items: List[AddonStoreItemResponse]
    recent_orders: List[AddonPurchaseOrderResponse] = []


def _coerce_strict_decimal_money(value: Any, field_label: str = "nominal") -> Decimal:
    if isinstance(value, (bool, float)) or value is None:
        raise ValueError(f"{field_label} wajib berupa string/Decimal presisi (dilarang float/bool).")
    return _coerce_decimal_money(value, field_label)


class AddonPurchaseCreateRequest(BaseModel):
    addon_code: str = Field(..., min_length=2, max_length=60)
    duration_code: Literal["1_month", "3_months", "6_months", "1_year", "custom"] = "1_month"
    duration_days: Optional[int] = Field(default=None, ge=1, le=3650)
    branch_public_id: Optional[str] = Field(default=None, max_length=36)
    payment_status: Literal["pending", "waiting_verification", "paid", "active"] = "pending"
    payment_method: str = Field(default="transfer", min_length=2, max_length=40)
    paid_amount: Optional[Decimal] = None
    requested_start_date: Optional[date] = None
    billing_channel: Optional[str] = Field(default=None, max_length=40)
    product_ref: Optional[str] = Field(default=None, max_length=120)
    external_tx_ref: Optional[str] = Field(default=None, max_length=120)
    payment_notes: str = Field(default="", max_length=500)
    client_request_id: Optional[str] = Field(default=None, max_length=64)

    @field_validator("paid_amount", mode="before")
    @classmethod
    def _validate_optional_paid_amount(cls, value: Any) -> Optional[Decimal]:
        if value is None:
            return None
        return _coerce_strict_decimal_money(value, "Nominal pembayaran add-on")


class AddonPurchaseConfirmRequest(BaseModel):
    payment_status: Literal["paid", "active"] = "paid"
    paid_amount: Optional[Decimal] = None
    billing_channel: Optional[str] = Field(default=None, max_length=40)
    external_tx_ref: Optional[str] = Field(default=None, max_length=120)
    payment_notes: Optional[str] = Field(default=None, max_length=500)

    @field_validator("paid_amount", mode="before")
    @classmethod
    def _validate_confirm_paid_amount(cls, value: Any) -> Optional[Decimal]:
        if value is None:
            return None
        return _coerce_strict_decimal_money(value, "Nominal pembayaran add-on")


class AddonPurchaseActionResponse(BaseModel):
    order: AddonPurchaseOrderResponse
    days_remaining: Optional[int] = None
    countdown_status: str
    started_at: Optional[datetime] = None
    expires_at: Optional[datetime] = None
    idempotent_reused: bool = False
    already_confirmed: bool = False


class SuperAdminAddonOrderListResponse(BaseModel):
    items: List[AddonPurchaseOrderResponse] = []
    waiting_verification_count: int = 0
    verified_count: int = 0
    pending_count: int = 0
    paid_count: int = 0
    rejected_count: int = 0


class SuperAdminVerifyAddonOrderRequest(BaseModel):
    verified_amount: Optional[Decimal] = None
    external_tx_ref: Optional[str] = Field(default=None, max_length=120)
    verification_notes: Optional[str] = Field(default=None, max_length=500)
    activate_now: bool = False

    @field_validator("verified_amount", mode="before")
    @classmethod
    def _validate_verified_amount(cls, value: Any) -> Optional[Decimal]:
        if value is None:
            return None
        return _coerce_strict_decimal_money(value, "Nominal terverifikasi")


class SuperAdminApproveAddonOrderRequest(BaseModel):
    paid_amount: Optional[Decimal] = None
    external_tx_ref: Optional[str] = Field(default=None, max_length=120)
    verification_notes: Optional[str] = Field(default=None, max_length=500)
    start_date: Optional[date] = None

    @field_validator("paid_amount", mode="before")
    @classmethod
    def _validate_approve_paid_amount(cls, value: Any) -> Optional[Decimal]:
        if value is None:
            return None
        return _coerce_strict_decimal_money(value, "Nominal pembayaran ACC")


class SuperAdminRejectAddonOrderRequest(BaseModel):
    verification_notes: str = Field(..., min_length=3, max_length=500)

