from typing import List, Optional

from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from sqlalchemy import func, select
from sqlalchemy.orm import Session, selectinload

from app.core.database import get_db
from app.middlewares.auth_guard import require_roles, require_tenant_user
from app.models.branch import Branch
from app.models.tenant import Tenant
from app.models.tenant_entitlement import (
    AddonPurchaseOrder,
    TenantAddon,
    TenantRole,
    TenantRolePermission,
)
from app.models.user import User
from app.schemas.pos_schema import AddonRegistryResponse, BridgeAddonItemResponse
from app.schemas.rbac_addons_schema import (
    AddonCatalogItemResponse,
    AddonPurchaseActionResponse,
    AddonPurchaseConfirmRequest,
    AddonPurchaseCreateRequest,
    AddonPurchaseOrderResponse,
    AddonStoreCatalogResponse,
    ModuleMetaItem,
    PackagesCatalogResponse,
    RbacMatrixResponse,
    RolePermissionItem,
    SubscriptionPlanResponse,
    SuperAdminAddonsUpdateRequest,
    TenantAddonItemResponse,
    TenantAddonsSummaryResponse,
    TenantRoleAutoSaveRequest,
    TenantRoleCreateRequest,
    TenantRoleResponse,
)
from app.services.addon_registry_service import (
    get_active_bridge_modules,
    get_tenant_addon_registry,
)
from app.services.addon_store_service import (
    confirm_addon_purchase_payment,
    evaluate_addon_countdown,
    get_outlet_addon_store_catalog,
    purchase_outlet_addon,
    serialize_addon_purchase_order,
)
from app.services.audit_service import log_audit
from app.services.business_mode_service import (
    is_addon_allowed_for_business_mode,
    normalize_business_mode,
)
from app.services.entitlement_service import (
    ADDON_CATALOG,
    ALL_MODULE_CODES,
    MODULE_DEFINITIONS,
    create_role_with_preset,
    ensure_default_roles,
    ensure_tenant_addons,
    get_active_addons_summary,
)
from app.services.package_catalog_service import (
    get_packages_catalog_payload,
    normalize_plan_code,
)
from app.services.security_utils import ensure_utc, slugify_name, utcnow

rbac_router = APIRouter(prefix="/api/v1/settings", tags=["RBACAndAddons"])
superadmin_addons_router = APIRouter(tags=["SuperAdminAddons"])


def _client_ip(request: Request) -> Optional[str]:
    forwarded = request.headers.get("X-Forwarded-For")
    if forwarded:
        return forwarded.split(",")[0].strip()[:45]
    return request.client.host[:45] if request.client else None


def _resolve_target_tenant(
    db: Session, current_user: User, tenant_id_param: Optional[str]
) -> Tenant:
    target_id = current_user.tenant_id
    if current_user.role == "superadmin":
        if not tenant_id_param:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Parameter tenant_id wajib diisi untuk Super Admin.",
            )
        target_id = tenant_id_param
    if not target_id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Akun tidak terhubung ke tenant farm mana pun.",
        )
    tenant = db.execute(select(Tenant).where(Tenant.public_id == target_id)).scalar_one_or_none()
    if tenant is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Tenant tidak ditemukan.")
    return tenant


def _serialize_role(role: TenantRole, saved_at=None) -> TenantRoleResponse:
    perm_map = {p.module_code: p for p in role.permissions}
    ordered_perms: List[RolePermissionItem] = []
    for mod in ALL_MODULE_CODES:
        row = perm_map.get(mod)
        if row is not None:
            ordered_perms.append(
                RolePermissionItem(
                    module_code=row.module_code,
                    can_view=row.can_view,
                    can_create_edit=row.can_create_edit,
                    can_delete=row.can_delete,
                    can_view_cost=row.can_view_cost,
                )
            )
        else:
            ordered_perms.append(RolePermissionItem(module_code=mod))

    return TenantRoleResponse(
        public_id=role.public_id,
        id=role.id,
        name=role.name,
        slug=role.slug,
        is_system_owner=role.is_system_owner,
        is_active=role.is_active,
        permissions=ordered_perms,
        created_at=ensure_utc(role.created_at),
        updated_at=ensure_utc(role.updated_at),
        saved_at=ensure_utc(saved_at) if saved_at else None,
    )


def _serialize_addons_summary(db: Session, tenant: Tenant) -> TenantAddonsSummaryResponse:
    active_codes, effective_max_branches, addon_rows = get_active_addons_summary(db, tenant)
    mode = normalize_business_mode(getattr(tenant, "business_mode", None))
    db.commit()
    row_map = {r.addon_code: r for r in addon_rows}
    branch_count = int(
        db.execute(
            select(func.count(Branch.id)).where(Branch.tenant_id == tenant.public_id)
        ).scalar_one()
        or 0
    )

    items: List[TenantAddonItemResponse] = []
    for spec in ADDON_CATALOG:
        code = str(spec["addon_code"])
        row = row_map.get(code)
        relevant = is_addon_allowed_for_business_mode(mode, code)
        effectively_active = (code in active_codes) and relevant
        countdown = evaluate_addon_countdown(row if effectively_active or bool(spec["is_core"]) else None)
        items.append(
            TenantAddonItemResponse(
                addon_code=code,
                name=str(spec["name"]),
                description=str(spec["description"]),
                is_core=bool(spec["is_core"]),
                is_enabled=(bool(spec["is_core"]) or effectively_active),
                max_branches=int(row.max_branches) if row else 1,
                started_at=countdown["started_at"],
                expires_at=ensure_utc(row.expires_at) if row else None,
                days_remaining=countdown["days_remaining"],
                total_duration_days=countdown["total_duration_days"],
                countdown_status=str(countdown["countdown_status"]),
                is_expired=bool(countdown["is_expired"]),
                is_effectively_active=effectively_active,
                is_relevant_for_mode=relevant,
                updated_at=ensure_utc(row.updated_at) if row else None,
            )
        )

    catalog_payload = get_packages_catalog_payload(db)
    catalog_items = []
    for raw_cat in catalog_payload["catalog_addons"]:
        cat_code = str(raw_cat.get("runtime_addon_code") or raw_cat.get("addon_code") or "")
        catalog_items.append(
            AddonCatalogItemResponse(
                **{
                    **raw_cat,
                    "is_relevant_for_mode": is_addon_allowed_for_business_mode(mode, cat_code),
                }
            )
        )

    return TenantAddonsSummaryResponse(
        tenant_public_id=tenant.public_id,
        business_mode=mode,
        current_plan_code=normalize_plan_code(tenant.subscription_plan),
        effective_max_branches=effective_max_branches,
        active_branch_count=branch_count,
        addons=items,
        available_plans=[
            SubscriptionPlanResponse(**p) for p in catalog_payload["plans"]
        ],
        catalog_addons=catalog_items,
    )


# ==================== CUSTOM RBAC AUTO-SAVE ====================


@rbac_router.get("/rbac/roles", response_model=RbacMatrixResponse)
def list_rbac_roles(
    tenant_id: Optional[str] = Query(default=None),
    current_user: User = Depends(require_roles("owner", "superadmin")),
    db: Session = Depends(get_db),
) -> RbacMatrixResponse:
    tenant = _resolve_target_tenant(db, current_user, tenant_id)
    active_addons, _, _ = get_active_addons_summary(db, tenant)
    roles = ensure_default_roles(db, tenant.public_id)
    db.commit()

    mode = normalize_business_mode(getattr(tenant, "business_mode", None))
    modules = [
        ModuleMetaItem(
            module_code=str(m["module_code"]),
            label=str(m["label"]),
            addon_code=m["addon_code"],
            addon_active=(
                ((m["addon_code"] is None) or (str(m["addon_code"]) in active_addons))
                and is_addon_allowed_for_business_mode(mode, str(m["module_code"]))
            ),
        )
        for m in MODULE_DEFINITIONS
    ]
    return RbacMatrixResponse(
        roles=[_serialize_role(r) for r in roles],
        modules=modules,
    )


@rbac_router.post(
    "/rbac/roles",
    response_model=TenantRoleResponse,
    status_code=status.HTTP_201_CREATED,
)
def create_rbac_role(
    payload: TenantRoleCreateRequest,
    request: Request,
    tenant_id: Optional[str] = Query(default=None),
    current_user: User = Depends(require_roles("owner", "superadmin")),
    db: Session = Depends(get_db),
) -> TenantRoleResponse:
    tenant = _resolve_target_tenant(db, current_user, tenant_id)
    ensure_default_roles(db, tenant.public_id)
    role = create_role_with_preset(
        db,
        tenant_id=tenant.public_id,
        name=payload.name,
        preset=payload.preset,
        is_system_owner=False,
    )
    log_audit(
        db,
        user_id=current_user.id,
        tenant_id=tenant.public_id,
        action="RBAC_ROLE_CREATE",
        entity_type="tenant_role",
        entity_public_id=role.public_id,
        after_data={"name": role.name, "preset": payload.preset},
        ip_address=_client_ip(request),
    )
    db.commit()
    loaded = db.execute(
        select(TenantRole)
        .options(selectinload(TenantRole.permissions))
        .where(TenantRole.id == role.id)
    ).scalar_one()
    return _serialize_role(loaded, saved_at=utcnow())


@rbac_router.patch("/rbac/roles/{public_id}", response_model=TenantRoleResponse)
def autosave_rbac_role(
    public_id: str,
    payload: TenantRoleAutoSaveRequest,
    request: Request,
    tenant_id: Optional[str] = Query(default=None),
    current_user: User = Depends(require_roles("owner", "superadmin")),
    db: Session = Depends(get_db),
) -> TenantRoleResponse:
    tenant = _resolve_target_tenant(db, current_user, tenant_id)
    role = db.execute(
        select(TenantRole)
        .options(selectinload(TenantRole.permissions))
        .where(
            TenantRole.public_id == public_id,
            TenantRole.tenant_id == tenant.public_id,
        )
    ).scalar_one_or_none()
    if role is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Peran kustom tidak ditemukan pada farm ini.",
        )
    if role.is_system_owner:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Peran Owner sistem terkunci penuh dan tidak dapat diubah.",
        )

    before_data = {"name": role.name, "is_active": role.is_active}
    if payload.name is not None:
        role.name = payload.name.strip()
        role.slug = slugify_name(payload.name)[:70]
    if payload.is_active is not None:
        role.is_active = payload.is_active

    changed_modules = []
    if payload.permissions:
        perm_map = {p.module_code: p for p in role.permissions}
        for patch in payload.permissions:
            if patch.module_code not in ALL_MODULE_CODES:
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail=f"Modul '{patch.module_code}' tidak dikenal.",
                )
            perm_row = perm_map.get(patch.module_code)
            if perm_row is None:
                perm_row = TenantRolePermission(
                    tenant_id=tenant.public_id,
                    role_id=role.id,
                    module_code=patch.module_code,
                )
                db.add(perm_row)
                perm_map[patch.module_code] = perm_row
            if patch.can_view is not None:
                perm_row.can_view = patch.can_view
            if patch.can_create_edit is not None:
                perm_row.can_create_edit = patch.can_create_edit
            if patch.can_delete is not None:
                perm_row.can_delete = patch.can_delete
            if patch.can_view_cost is not None:
                perm_row.can_view_cost = patch.can_view_cost
            changed_modules.append(patch.module_code)

    now = utcnow()
    log_audit(
        db,
        user_id=current_user.id,
        tenant_id=tenant.public_id,
        action="RBAC_ROLE_AUTOSAVE",
        entity_type="tenant_role",
        entity_public_id=role.public_id,
        before_data=before_data,
        after_data={
            "name": role.name,
            "is_active": role.is_active,
            "changed_modules": changed_modules,
        },
        ip_address=_client_ip(request),
    )
    db.commit()
    loaded = db.execute(
        select(TenantRole)
        .options(selectinload(TenantRole.permissions))
        .where(TenantRole.id == role.id)
    ).scalar_one()
    return _serialize_role(loaded, saved_at=now)


@rbac_router.delete("/rbac/roles/{public_id}")
def delete_rbac_role(
    public_id: str,
    request: Request,
    tenant_id: Optional[str] = Query(default=None),
    current_user: User = Depends(require_roles("owner", "superadmin")),
    db: Session = Depends(get_db),
) -> dict:
    tenant = _resolve_target_tenant(db, current_user, tenant_id)
    role = db.execute(
        select(TenantRole).where(
            TenantRole.public_id == public_id,
            TenantRole.tenant_id == tenant.public_id,
        )
    ).scalar_one_or_none()
    if role is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Peran kustom tidak ditemukan pada farm ini.",
        )
    if role.is_system_owner:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Peran Owner sistem tidak dapat dihapus.",
        )

    assigned_active = db.execute(
        select(func.count(User.id)).where(
            User.tenant_id == tenant.public_id,
            User.custom_role_id == role.id,
            User.is_active.is_(True),
        )
    ).scalar_one()
    if int(assigned_active or 0) > 0:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Peran masih dipakai oleh anggota tim aktif. Pindahkan dulu perannya sebelum menghapus.",
        )

    log_audit(
        db,
        user_id=current_user.id,
        tenant_id=tenant.public_id,
        action="RBAC_ROLE_DELETE",
        entity_type="tenant_role",
        entity_public_id=role.public_id,
        before_data={"name": role.name},
        ip_address=_client_ip(request),
    )
    db.delete(role)
    db.commit()
    return {"status": "ok"}


# ==================== ADD-ONS (OWNER READ + SUPERADMIN CONTROL) ====================


@rbac_router.get("/addons", response_model=TenantAddonsSummaryResponse)
def get_tenant_addons(
    tenant_id: Optional[str] = Query(default=None),
    current_user: User = Depends(require_roles("owner", "superadmin")),
    db: Session = Depends(get_db),
) -> TenantAddonsSummaryResponse:
    tenant = _resolve_target_tenant(db, current_user, tenant_id)
    return _serialize_addons_summary(db, tenant)


@rbac_router.get("/addons/store", response_model=AddonStoreCatalogResponse)
def get_outlet_addon_store(
    branch_public_id: Optional[str] = Query(default=None, max_length=36),
    include_irrelevant: bool = Query(default=False),
    tenant_id: Optional[str] = Query(default=None),
    current_user: User = Depends(require_roles("owner", "superadmin")),
    db: Session = Depends(get_db),
) -> AddonStoreCatalogResponse:
    """Katalog belanja Add-On per outlet lengkap dengan durasi, tarif Decimal(18,2), & sisa hari."""
    tenant = _resolve_target_tenant(db, current_user, tenant_id)
    effective_branch = (
        branch_public_id
        if branch_public_id is not None
        else (current_user.branch_id if current_user.role != "superadmin" else None)
    )
    try:
        payload = get_outlet_addon_store_catalog(
            db,
            tenant=tenant,
            branch_public_id=effective_branch,
            include_irrelevant=include_irrelevant,
        )
    except LookupError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc))
    db.commit()
    return AddonStoreCatalogResponse(**payload)


@rbac_router.get("/addons/orders", response_model=List[AddonPurchaseOrderResponse])
def list_outlet_addon_orders(
    branch_public_id: Optional[str] = Query(default=None, max_length=36),
    tenant_id: Optional[str] = Query(default=None),
    current_user: User = Depends(require_roles("owner", "superadmin")),
    db: Session = Depends(get_db),
) -> List[AddonPurchaseOrderResponse]:
    """Riwayat pesanan & aktivasi Add-On milik tenant (isolasi tenant_id mutlak)."""
    tenant = _resolve_target_tenant(db, current_user, tenant_id)
    stmt = select(AddonPurchaseOrder).where(AddonPurchaseOrder.tenant_id == tenant.public_id)
    if branch_public_id and branch_public_id.strip():
        stmt = stmt.where(AddonPurchaseOrder.branch_public_id == branch_public_id.strip())
    orders = (
        db.execute(stmt.order_by(AddonPurchaseOrder.id.desc()).limit(50)).scalars().all()
    )
    addon_rows = ensure_tenant_addons(db, tenant)
    row_by_code = {r.addon_code: r for r in addon_rows}
    db.commit()
    return [
        AddonPurchaseOrderResponse(
            **serialize_addon_purchase_order(
                o,
                addon_row=row_by_code.get(str(o.runtime_addon_code or o.addon_code)),
            )
        )
        for o in orders
    ]


@rbac_router.post(
    "/addons/purchase",
    response_model=AddonPurchaseActionResponse,
    status_code=status.HTTP_201_CREATED,
)
def purchase_outlet_addon_endpoint(
    payload: AddonPurchaseCreateRequest,
    request: Request,
    tenant_id: Optional[str] = Query(default=None),
    current_user: User = Depends(require_roles("owner", "superadmin")),
    db: Session = Depends(get_db),
) -> AddonPurchaseActionResponse:
    """Buat pesanan pembelian add-on; bila berstatus `paid`/`active`, aktifkan mulai hari bayar."""
    tenant = _resolve_target_tenant(db, current_user, tenant_id)
    effective_branch = (
        payload.branch_public_id
        if payload.branch_public_id is not None
        else (current_user.branch_id if current_user.role != "superadmin" else None)
    )
    try:
        res = purchase_outlet_addon(
            db,
            tenant=tenant,
            actor_user_id=current_user.id,
            addon_code=payload.addon_code,
            duration_code=payload.duration_code,
            duration_days=payload.duration_days,
            branch_public_id=effective_branch,
            payment_status=payload.payment_status,
            payment_method=payload.payment_method,
            paid_amount=payload.paid_amount,
            requested_start_date=payload.requested_start_date,
            billing_channel=payload.billing_channel,
            product_ref=payload.product_ref,
            external_tx_ref=payload.external_tx_ref,
            payment_notes=payload.payment_notes,
            client_request_id=payload.client_request_id,
            actor_is_superadmin=(current_user.role == "superadmin"),
        )
    except LookupError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc))
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc))

    order_data = res["order"]
    countdown = res["countdown"]
    if not res["idempotent_reused"]:
        log_audit(
            db,
            user_id=current_user.id,
            tenant_id=tenant.public_id,
            action="ADDON_PURCHASE_CREATE",
            entity_type="addon_purchase_order",
            entity_public_id=str(order_data["public_id"]),
            after_data={
                "addon_code": order_data["addon_code"],
                "branch_public_id": order_data["branch_public_id"],
                "duration_code": order_data["duration_code"],
                "duration_days": order_data["duration_days"],
                "total_price": str(order_data["total_price"]),
                "paid_amount": str(order_data["paid_amount"]),
                "payment_status": order_data["payment_status"],
                "billing_channel": order_data["billing_channel"],
                "product_ref": order_data["product_ref"],
            },
            ip_address=_client_ip(request),
        )
    db.commit()
    return AddonPurchaseActionResponse(
        order=AddonPurchaseOrderResponse(**order_data),
        days_remaining=countdown["days_remaining"],
        countdown_status=str(countdown["countdown_status"]),
        started_at=countdown["started_at"],
        expires_at=countdown["expires_at"],
        idempotent_reused=bool(res["idempotent_reused"]),
    )


@rbac_router.post(
    "/addons/orders/{order_public_id}/confirm",
    response_model=AddonPurchaseActionResponse,
)
def confirm_outlet_addon_order_endpoint(
    order_public_id: str,
    payload: AddonPurchaseConfirmRequest,
    request: Request,
    tenant_id: Optional[str] = Query(default=None),
    current_user: User = Depends(require_roles("owner", "superadmin")),
    db: Session = Depends(get_db),
) -> AddonPurchaseActionResponse:
    """Konfirmasi pembayaran pesanan add-on (`paid`/`active`) & mulai hitung mundur sejak hari bayar."""
    tenant = _resolve_target_tenant(db, current_user, tenant_id)
    try:
        res = confirm_addon_purchase_payment(
            db,
            tenant=tenant,
            order_public_id=order_public_id,
            actor_user_id=current_user.id,
            payment_status=payload.payment_status,
            paid_amount=payload.paid_amount,
            billing_channel=payload.billing_channel,
            external_tx_ref=payload.external_tx_ref,
            payment_notes=payload.payment_notes,
            actor_is_superadmin=(current_user.role == "superadmin"),
        )
    except LookupError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc))
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc))

    order_data = res["order"]
    countdown = res["countdown"]
    if not res["already_confirmed"]:
        log_audit(
            db,
            user_id=current_user.id,
            tenant_id=tenant.public_id,
            action="ADDON_PURCHASE_CONFIRM",
            entity_type="addon_purchase_order",
            entity_public_id=str(order_data["public_id"]),
            after_data={
                "addon_code": order_data["addon_code"],
                "payment_status": order_data["payment_status"],
                "paid_amount": str(order_data["paid_amount"]),
                "activated_at": str(order_data["activated_at"]),
                "period_end_at": str(order_data["period_end_at"]),
                "days_remaining": countdown["days_remaining"],
            },
            ip_address=_client_ip(request),
        )
    db.commit()
    return AddonPurchaseActionResponse(
        order=AddonPurchaseOrderResponse(**order_data),
        days_remaining=countdown["days_remaining"],
        countdown_status=str(countdown["countdown_status"]),
        started_at=countdown["started_at"],
        expires_at=countdown["expires_at"],
        already_confirmed=bool(res["already_confirmed"]),
    )


def _update_tenant_addons_impl(
    public_id: str,
    payload: SuperAdminAddonsUpdateRequest,
    request: Request,
    admin: User,
    db: Session,
) -> TenantAddonsSummaryResponse:
    tenant = db.execute(select(Tenant).where(Tenant.public_id == public_id)).scalar_one_or_none()
    if tenant is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Tenant tidak ditemukan.")

    rows = ensure_tenant_addons(db, tenant)
    mode = normalize_business_mode(getattr(tenant, "business_mode", None))
    row_map = {r.addon_code: r for r in rows}
    changes = []

    for entry in payload.addons:
        row = row_map.get(entry.addon_code)
        if row is None:
            continue
        if entry.addon_code == "core_erp":
            row.is_enabled = True
        elif not is_addon_allowed_for_business_mode(mode, entry.addon_code):
            row.is_enabled = False
        else:
            row.is_enabled = entry.is_enabled
        if entry.max_branches is not None:
            row.max_branches = entry.max_branches
            if entry.addon_code == "multi_branch":
                tenant.max_branches = entry.max_branches if row.is_enabled else 1
        elif entry.addon_code == "multi_branch" and not row.is_enabled:
            tenant.max_branches = 1
        if (
            "expires_at" in getattr(entry, "model_fields_set", set())
            and is_addon_allowed_for_business_mode(mode, entry.addon_code)
        ):
            row.expires_at = ensure_utc(entry.expires_at) if entry.expires_at else None
        changes.append(
            {
                "addon_code": row.addon_code,
                "is_enabled": row.is_enabled,
                "max_branches": row.max_branches,
            }
        )

    log_audit(
        db,
        user_id=admin.id,
        tenant_id=tenant.public_id,
        action="SUPERADMIN_UPDATE_ADDONS",
        entity_type="tenant_addon",
        entity_public_id=tenant.public_id,
        after_data={"changes": changes, "tenant_max_branches": tenant.max_branches},
        ip_address=_client_ip(request),
    )
    db.commit()
    return _serialize_addons_summary(db, tenant)


@superadmin_addons_router.get(
    "/api/v1/addons/registry",
    response_model=AddonRegistryResponse,
)
def get_tenant_addon_bridge_registry(
    current_user: User = Depends(require_tenant_user()),
    db: Session = Depends(get_db),
) -> AddonRegistryResponse:
    """Daftar kontrak modul Add-On standar (`core`, `warehouse`, `pond_cultivation`, `land_orchard`) milik tenant."""
    tenant_id = str(current_user.tenant_id)
    active_modules = get_active_bridge_modules(db, tenant_id)
    modules_raw = get_tenant_addon_registry(db, tenant_id)
    return AddonRegistryResponse(
        active_modules=active_modules,
        modules=[BridgeAddonItemResponse(**item) for item in modules_raw],
    )


@superadmin_addons_router.get(
    "/api/v1/packages",
    response_model=PackagesCatalogResponse,
)
def get_available_packages_and_addons(
    _current_user: User = Depends(
        require_roles("superadmin", "owner", "branch_admin", "staff")
    ),
    db: Session = Depends(get_db),
) -> PackagesCatalogResponse:
    """Daftar paket default (Basic, Bisnis, Tani & Budidaya) & katalog add-on tersedia/rencana."""
    return PackagesCatalogResponse(**get_packages_catalog_payload(db))


@superadmin_addons_router.put(
    "/api/superadmin/tenants/{public_id}/addons",
    response_model=TenantAddonsSummaryResponse,
)
def superadmin_update_tenant_addons(
    public_id: str,
    payload: SuperAdminAddonsUpdateRequest,
    request: Request,
    admin: User = Depends(require_roles("superadmin")),
    db: Session = Depends(get_db),
) -> TenantAddonsSummaryResponse:
    return _update_tenant_addons_impl(public_id, payload, request, admin, db)


@superadmin_addons_router.put(
    "/api/v1/superadmin/tenants/{public_id}/addons",
    response_model=TenantAddonsSummaryResponse,
)
def superadmin_update_tenant_addons_v1(
    public_id: str,
    payload: SuperAdminAddonsUpdateRequest,
    request: Request,
    admin: User = Depends(require_roles("superadmin")),
    db: Session = Depends(get_db),
) -> TenantAddonsSummaryResponse:
    return _update_tenant_addons_impl(public_id, payload, request, admin, db)
