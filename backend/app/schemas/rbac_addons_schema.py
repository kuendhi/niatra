from datetime import datetime
from decimal import Decimal
from typing import Dict, List, Literal, Optional

from pydantic import BaseModel, ConfigDict, Field


RolePresetType = Literal["blank", "accounting", "seller"]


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
    expires_at: Optional[datetime] = None
    is_effectively_active: bool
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
    features: List[SubscriptionPlanFeatureResponse] = []


class PackagesCatalogResponse(BaseModel):
    plans: List[SubscriptionPlanResponse]
    catalog_addons: List[AddonCatalogItemResponse]


class ApplyPackageRequest(BaseModel):
    plan_code: str = Field(..., min_length=2, max_length=50)
    max_branches: Optional[int] = Field(default=None, ge=1, le=200)


class TenantAddonsSummaryResponse(BaseModel):
    tenant_public_id: str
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
    ]
    is_enabled: bool
    max_branches: Optional[int] = Field(default=None, ge=1, le=200)
    expires_at: Optional[datetime] = None


class SuperAdminAddonsUpdateRequest(BaseModel):
    addons: List[SuperAdminAddonUpdateEntry]
