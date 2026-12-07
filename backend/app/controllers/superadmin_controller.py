from datetime import timedelta
from typing import Any, Dict, Optional

from fastapi import APIRouter, Depends, HTTPException, Request, status
from sqlalchemy import func, select, update
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.middlewares.auth_guard import compute_days_remaining, require_roles
from app.models.branch import Branch
from app.models.refresh_token import RefreshToken
from app.models.tenant import Tenant
from app.models.tenant_entitlement import SubscriptionPlan, TenantAddon
from app.models.user import User
from app.controllers.rbac_addons_controller import _serialize_addons_summary
from app.schemas.rbac_addons_schema import (
    AddonCatalogItemResponse,
    ApplyPackageRequest,
    PackagesCatalogResponse,
    SubscriptionPlanResponse,
    SuperAdminAddonCatalogCreateRequest,
    SuperAdminAddonCatalogUpdateRequest,
    SuperAdminPackageCreateRequest,
    SuperAdminPackageUpdateRequest,
    TenantAddonsSummaryResponse,
)
from app.schemas.superadmin_schema import (
    CreateVendorRequest,
    ResetOwnerPasswordRequest,
    SuperAdminTenantResponse,
    UpdateVendorBusinessModeRequest,
    UpdateVendorSubscriptionRequest,
)
from app.services.accounting_service import ensure_tenant_coa
from app.services.audit_service import log_audit
from app.services.business_mode_service import (
    normalize_business_mode,
    sync_addons_with_business_mode,
    validate_business_mode,
)
from app.services.entitlement_service import ensure_default_roles, ensure_tenant_addons
from app.services.inventory_service import get_or_create_default_warehouse
from app.services.package_catalog_service import (
    apply_package_to_tenant,
    create_addon_catalog_item,
    create_subscription_plan,
    ensure_default_packages_and_addons,
    get_packages_catalog_payload,
    normalize_plan_code,
    serialize_addon_catalog_item,
    serialize_subscription_plan,
    update_addon_catalog_item,
    update_subscription_plan,
)
from app.services.security_utils import ensure_utc, hash_password, is_valid_pin_6, slugify_name, utcnow

router = APIRouter(prefix="/api/superadmin", tags=["SuperAdmin"])


def _client_ip(request: Request) -> Optional[str]:
    forwarded = request.headers.get("X-Forwarded-For")
    if forwarded:
        return forwarded.split(",")[0].strip()[:45]
    return request.client.host[:45] if request.client else None


def _to_superadmin_tenant_response(
    db: Session, tenant: Tenant
) -> SuperAdminTenantResponse:
    branch_count = db.execute(
        select(func.count(Branch.id)).where(Branch.tenant_id == tenant.public_id)
    ).scalar_one()
    owner = db.execute(
        select(User)
        .where(User.tenant_id == tenant.public_id, User.role == "owner")
        .order_by(User.id.asc())
    ).scalars().first()

    return SuperAdminTenantResponse(
        public_id=tenant.public_id,
        name=tenant.name,
        slug=tenant.slug,
        phone_wa=tenant.phone_wa,
        city=tenant.city,
        address=tenant.address,
        subscription_plan=tenant.subscription_plan,
        subscription_status=tenant.subscription_status,
        subscription_start_at=ensure_utc(tenant.subscription_start_at),
        subscription_expires_at=ensure_utc(tenant.subscription_expires_at),
        days_remaining=compute_days_remaining(tenant.subscription_expires_at),
        max_branches=tenant.max_branches,
        branch_count=int(branch_count or 0),
        business_mode=normalize_business_mode(getattr(tenant, "business_mode", None)),
        is_public_marketplace=tenant.is_public_marketplace,
        is_active=tenant.is_active,
        notes=tenant.notes,
        owner_name=owner.full_name if owner else None,
        owner_identifier=owner.identifier if owner else None,
        created_at=ensure_utc(tenant.created_at),
    )


@router.get("/tenants", response_model=list[SuperAdminTenantResponse])
def list_tenants(
    _admin: User = Depends(require_roles("superadmin")),
    db: Session = Depends(get_db),
) -> list[SuperAdminTenantResponse]:
    tenants = db.execute(select(Tenant).order_by(Tenant.created_at.desc())).scalars().all()
    return [_to_superadmin_tenant_response(db, tenant) for tenant in tenants]


@router.post(
    "/tenants",
    response_model=SuperAdminTenantResponse,
    status_code=status.HTTP_201_CREATED,
)
def create_vendor_tenant(
    payload: CreateVendorRequest,
    request: Request,
    admin: User = Depends(require_roles("superadmin")),
    db: Session = Depends(get_db),
) -> SuperAdminTenantResponse:
    owner_identifier = payload.owner_identifier.strip()
    existing_user = db.execute(
        select(User).where(User.identifier == owner_identifier)
    ).scalar_one_or_none()
    if existing_user is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Email/HP owner sudah digunakan akun lain.",
        )

    base_slug = slugify_name(payload.farm_name)
    slug = base_slug
    suffix = 1
    while db.execute(select(Tenant).where(Tenant.slug == slug)).scalar_one_or_none():
        suffix += 1
        slug = f"{base_slug}-{suffix}"

    now = utcnow()
    tenant = Tenant(
        name=payload.farm_name.strip(),
        slug=slug,
        store_slug=slug,
        phone_wa=payload.phone_wa.strip() if payload.phone_wa else None,
        store_whatsapp=payload.phone_wa.strip() if payload.phone_wa else None,
        city=payload.city.strip() if payload.city else None,
        store_city=payload.city.strip() if payload.city else None,
        address=payload.address.strip() if payload.address else None,
        subscription_plan=payload.subscription_plan.strip().upper(),
        subscription_status="AKTIF",
        subscription_start_at=now,
        subscription_expires_at=now + timedelta(days=payload.duration_days),
        max_branches=payload.max_branches,
        business_mode=validate_business_mode(payload.business_mode),
        notes=payload.notes.strip() if payload.notes else None,
        is_public_marketplace=False,
        is_active=True,
    )
    db.add(tenant)
    db.flush()

    main_branch = Branch(
        tenant_id=tenant.public_id,
        name=payload.main_branch_name.strip(),
        address=tenant.address,
        phone=tenant.phone_wa,
        is_main=True,
        is_active=True,
    )
    db.add(main_branch)
    db.flush()

    raw_owner_pin = (
        payload.owner_pin if payload.owner_pin is not None else payload.owner_password
    ) or ""
    clean_owner_pin = raw_owner_pin.strip()
    if not is_valid_pin_6(clean_owner_pin):
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="PIN awal owner wajib berupa tepat 6 angka (0-9).",
        )
    owner_pin_hash = hash_password(clean_owner_pin)

    owner = User(
        tenant_id=tenant.public_id,
        branch_id=main_branch.public_id,
        full_name=payload.owner_name.strip(),
        identifier=owner_identifier,
        password_hash=owner_pin_hash,
        pin_hash=owner_pin_hash,
        role="owner",
        is_active=True,
    )
    db.add(owner)

    ensure_tenant_addons(db, tenant)
    ensure_default_packages_and_addons(db)
    resolved_plan_code = normalize_plan_code(payload.subscription_plan, db=db)
    matched_plan = db.scalar(
        select(SubscriptionPlan).where(
            SubscriptionPlan.plan_code == resolved_plan_code,
            SubscriptionPlan.is_active.is_(True),
        )
    )
    if matched_plan is not None:
        override_branches = (
            payload.max_branches if "max_branches" in payload.model_fields_set else None
        )
        apply_package_to_tenant(
            db,
            tenant=tenant,
            plan_code=resolved_plan_code,
            override_max_branches=override_branches,
        )
    addon_sync = sync_addons_with_business_mode(db, tenant, enable_recommended=True)
    ensure_default_roles(db, tenant.public_id)
    ensure_tenant_coa(db, tenant.public_id)
    get_or_create_default_warehouse(db, tenant.public_id, main_branch.public_id)

    log_audit(
        db,
        user_id=admin.id,
        tenant_id=tenant.public_id,
        action="SUPERADMIN_CREATE_VENDOR",
        entity_type="tenant",
        entity_public_id=tenant.public_id,
        after_data={
            "name": tenant.name,
            "slug": tenant.slug,
            "subscription_plan": tenant.subscription_plan,
            "subscription_expires_at": tenant.subscription_expires_at,
            "max_branches": tenant.max_branches,
            "business_mode": tenant.business_mode,
            "addon_sync": addon_sync,
            "owner_identifier": owner.identifier,
        },
        ip_address=_client_ip(request),
    )
    db.commit()
    db.refresh(tenant)
    return _to_superadmin_tenant_response(db, tenant)


@router.patch("/tenants/{public_id}", response_model=SuperAdminTenantResponse)
def update_vendor_subscription(
    public_id: str,
    payload: UpdateVendorSubscriptionRequest,
    request: Request,
    admin: User = Depends(require_roles("superadmin")),
    db: Session = Depends(get_db),
) -> SuperAdminTenantResponse:
    tenant = db.execute(
        select(Tenant).where(Tenant.public_id == public_id)
    ).scalar_one_or_none()
    if tenant is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Vendor tidak ditemukan.",
        )

    before_data = {
        "subscription_plan": tenant.subscription_plan,
        "subscription_status": tenant.subscription_status,
        "subscription_expires_at": ensure_utc(tenant.subscription_expires_at),
        "max_branches": tenant.max_branches,
        "business_mode": normalize_business_mode(getattr(tenant, "business_mode", None)),
        "is_active": tenant.is_active,
        "notes": tenant.notes,
    }

    if payload.subscription_plan is not None:
        tenant.subscription_plan = payload.subscription_plan.strip().upper()
    if payload.subscription_status is not None:
        tenant.subscription_status = payload.subscription_status
    if payload.subscription_expires_at is not None:
        tenant.subscription_expires_at = ensure_utc(payload.subscription_expires_at)
    elif payload.extend_days is not None:
        now = utcnow()
        current_exp = ensure_utc(tenant.subscription_expires_at) or now
        base_time = current_exp if current_exp > now else now
        tenant.subscription_expires_at = base_time + timedelta(days=payload.extend_days)
        if payload.subscription_status is None:
            tenant.subscription_status = "AKTIF"
    if payload.max_branches is not None:
        tenant.max_branches = payload.max_branches
        ensure_tenant_addons(db, tenant)
        mb_addon = db.execute(
            select(TenantAddon).where(
                TenantAddon.tenant_id == tenant.public_id,
                TenantAddon.addon_code == "multi_branch",
            )
        ).scalar_one_or_none()
        if mb_addon is not None:
            mb_addon.is_enabled = payload.max_branches > 1
            mb_addon.max_branches = max(1, payload.max_branches)
    addon_sync: Optional[Dict[str, Any]] = None
    if payload.business_mode is not None:
        tenant.business_mode = validate_business_mode(payload.business_mode)
        addon_sync = sync_addons_with_business_mode(db, tenant, enable_recommended=True)
    if payload.is_active is not None:
        tenant.is_active = payload.is_active
    if payload.notes is not None:
        tenant.notes = payload.notes.strip()

    # Jika tenant dibekukan atau dinonaktifkan, cabut seluruh refresh token tenant
    if (
        not tenant.is_active
        or tenant.subscription_status in ("SUSPENDED", "EXPIRED")
        or (ensure_utc(tenant.subscription_expires_at) or utcnow()) <= utcnow()
    ):
        db.execute(
            update(RefreshToken)
            .where(
                RefreshToken.tenant_id == tenant.public_id,
                RefreshToken.revoked_at.is_(None),
            )
            .values(revoked_at=utcnow())
        )

    after_data = {
        "subscription_plan": tenant.subscription_plan,
        "subscription_status": tenant.subscription_status,
        "subscription_expires_at": ensure_utc(tenant.subscription_expires_at),
        "max_branches": tenant.max_branches,
        "business_mode": normalize_business_mode(getattr(tenant, "business_mode", None)),
        "is_active": tenant.is_active,
        "notes": tenant.notes,
        "addon_sync": addon_sync,
    }
    log_audit(
        db,
        user_id=admin.id,
        tenant_id=tenant.public_id,
        action="SUPERADMIN_UPDATE_TENANT",
        entity_type="tenant",
        entity_public_id=tenant.public_id,
        before_data=before_data,
        after_data=after_data,
        ip_address=_client_ip(request),
    )
    db.commit()
    db.refresh(tenant)
    return _to_superadmin_tenant_response(db, tenant)


def _handle_update_business_mode(
    public_id: str,
    payload: UpdateVendorBusinessModeRequest,
    request: Request,
    admin: User,
    db: Session,
) -> SuperAdminTenantResponse:
    tenant = db.execute(
        select(Tenant).where(Tenant.public_id == public_id)
    ).scalar_one_or_none()
    if tenant is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Vendor tidak ditemukan.",
        )

    before_mode = normalize_business_mode(getattr(tenant, "business_mode", None))
    next_mode = validate_business_mode(payload.business_mode)
    tenant.business_mode = next_mode
    addon_sync = sync_addons_with_business_mode(db, tenant, enable_recommended=True)
    log_audit(
        db,
        user_id=admin.id,
        tenant_id=tenant.public_id,
        action="SUPERADMIN_UPDATE_TENANT_BUSINESS_MODE",
        entity_type="tenant",
        entity_public_id=tenant.public_id,
        before_data={"business_mode": before_mode},
        after_data={"business_mode": next_mode, "addon_sync": addon_sync},
        ip_address=_client_ip(request),
    )
    db.commit()
    db.refresh(tenant)
    return _to_superadmin_tenant_response(db, tenant)


@router.put("/tenants/{public_id}/business-mode", response_model=SuperAdminTenantResponse)
def superadmin_put_tenant_business_mode(
    public_id: str,
    payload: UpdateVendorBusinessModeRequest,
    request: Request,
    admin: User = Depends(require_roles("superadmin")),
    db: Session = Depends(get_db),
) -> SuperAdminTenantResponse:
    return _handle_update_business_mode(public_id, payload, request, admin, db)


@router.patch("/tenants/{public_id}/business-mode", response_model=SuperAdminTenantResponse)
def superadmin_patch_tenant_business_mode(
    public_id: str,
    payload: UpdateVendorBusinessModeRequest,
    request: Request,
    admin: User = Depends(require_roles("superadmin")),
    db: Session = Depends(get_db),
) -> SuperAdminTenantResponse:
    return _handle_update_business_mode(public_id, payload, request, admin, db)


@router.post("/tenants/{public_id}/reset-owner-password")
def reset_owner_password(
    public_id: str,
    payload: ResetOwnerPasswordRequest,
    request: Request,
    admin: User = Depends(require_roles("superadmin")),
    db: Session = Depends(get_db),
) -> dict[str, str]:
    tenant = db.execute(
        select(Tenant).where(Tenant.public_id == public_id)
    ).scalar_one_or_none()
    if tenant is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Vendor tidak ditemukan.",
        )

    owner = db.execute(
        select(User)
        .where(User.tenant_id == tenant.public_id, User.role == "owner")
        .order_by(User.id.asc())
    ).scalars().first()
    if owner is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Akun owner vendor tidak ditemukan.",
        )

    raw_new_pin = (
        payload.new_pin if payload.new_pin is not None else payload.new_password
    ) or ""
    clean_new_pin = raw_new_pin.strip()
    if not is_valid_pin_6(clean_new_pin):
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="PIN baru owner wajib berupa tepat 6 angka (0-9).",
        )
    hashed_pin = hash_password(clean_new_pin)
    owner.password_hash = hashed_pin
    owner.pin_hash = hashed_pin
    db.execute(
        update(RefreshToken)
        .where(RefreshToken.user_id == owner.id, RefreshToken.revoked_at.is_(None))
        .values(revoked_at=utcnow())
    )
    log_audit(
        db,
        user_id=admin.id,
        tenant_id=tenant.public_id,
        action="SUPERADMIN_RESET_OWNER_PASSWORD",
        entity_type="user",
        entity_public_id=owner.public_id,
        after_data={"owner_identifier": owner.identifier},
        ip_address=_client_ip(request),
    )
    db.commit()
    return {"status": "ok", "message": "Kata sandi owner berhasil direset."}


@router.get("/packages", response_model=PackagesCatalogResponse)
def superadmin_list_packages_catalog(
    _admin: User = Depends(require_roles("superadmin")),
    db: Session = Depends(get_db),
) -> PackagesCatalogResponse:
    """Daftar semua paket langganan & katalog fitur/add-on untuk Superadmin."""
    return PackagesCatalogResponse(
        **get_packages_catalog_payload(db, include_inactive=True)
    )


@router.post(
    "/packages",
    response_model=SubscriptionPlanResponse,
    status_code=status.HTTP_201_CREATED,
)
def superadmin_create_package(
    payload: SuperAdminPackageCreateRequest,
    request: Request,
    admin: User = Depends(require_roles("superadmin")),
    db: Session = Depends(get_db),
) -> SubscriptionPlanResponse:
    """Buat paket langganan baru beserta fitur & add-on yang termasuk di dalamnya."""
    try:
        plan = create_subscription_plan(
            db,
            plan_code=payload.plan_code,
            name=payload.name,
            badge_label=payload.badge_label,
            description=payload.description,
            monthly_price=payload.monthly_price,
            yearly_price=payload.yearly_price,
            default_max_branches=payload.default_max_branches,
            inherits_core=payload.inherits_core,
            is_recommended=payload.is_recommended,
            is_active=payload.is_active,
            sort_order=payload.sort_order,
            features=[f.model_dump() for f in payload.features],
        )
    except FileExistsError as exc:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail=str(exc))
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc))

    serialized = serialize_subscription_plan(plan)
    log_audit(
        db,
        user_id=admin.id,
        tenant_id=None,
        action="SUPERADMIN_CREATE_PACKAGE",
        entity_type="subscription_plan",
        entity_public_id=plan.public_id,
        after_data=serialized,
        ip_address=_client_ip(request),
    )
    db.commit()
    return SubscriptionPlanResponse(**serialized)


def _handle_update_package(
    plan_code: str,
    payload: SuperAdminPackageUpdateRequest,
    request: Request,
    admin: User,
    db: Session,
) -> SubscriptionPlanResponse:
    existing = db.scalar(
        select(SubscriptionPlan).where(
            SubscriptionPlan.plan_code == normalize_plan_code(plan_code, db=db)
        )
    )
    before_data: Optional[Dict[str, Any]] = (
        serialize_subscription_plan(existing) if existing is not None else None
    )

    updates = payload.model_dump(exclude_unset=True, exclude={"features"})
    features_list = (
        [f.model_dump() for f in payload.features]
        if payload.features is not None
        else None
    )
    try:
        plan = update_subscription_plan(
            db,
            plan_code=plan_code,
            updates=updates,
            features=features_list,
        )
    except LookupError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc))
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc))

    after_data = serialize_subscription_plan(plan)
    log_audit(
        db,
        user_id=admin.id,
        tenant_id=None,
        action="SUPERADMIN_UPDATE_PACKAGE",
        entity_type="subscription_plan",
        entity_public_id=plan.public_id,
        before_data=before_data,
        after_data=after_data,
        ip_address=_client_ip(request),
    )
    db.commit()
    return SubscriptionPlanResponse(**after_data)


@router.put("/packages/{plan_code}", response_model=SubscriptionPlanResponse)
def superadmin_put_package(
    plan_code: str,
    payload: SuperAdminPackageUpdateRequest,
    request: Request,
    admin: User = Depends(require_roles("superadmin")),
    db: Session = Depends(get_db),
) -> SubscriptionPlanResponse:
    """Ubah paket vendor & daftar fitur/add-on di dalamnya."""
    return _handle_update_package(plan_code, payload, request, admin, db)


@router.patch("/packages/{plan_code}", response_model=SubscriptionPlanResponse)
def superadmin_patch_package(
    plan_code: str,
    payload: SuperAdminPackageUpdateRequest,
    request: Request,
    admin: User = Depends(require_roles("superadmin")),
    db: Session = Depends(get_db),
) -> SubscriptionPlanResponse:
    """Perbarui sebagian paket vendor (misalnya aktifkan/nonaktifkan paket)."""
    return _handle_update_package(plan_code, payload, request, admin, db)


@router.post(
    "/addons-catalog",
    response_model=AddonCatalogItemResponse,
    status_code=status.HTTP_201_CREATED,
)
def superadmin_create_addon_catalog(
    payload: SuperAdminAddonCatalogCreateRequest,
    request: Request,
    admin: User = Depends(require_roles("superadmin")),
    db: Session = Depends(get_db),
) -> AddonCatalogItemResponse:
    """Tambah item fitur atau add-on baru ke katalog master Niatra."""
    try:
        item = create_addon_catalog_item(
            db,
            addon_code=payload.addon_code,
            name=payload.name,
            category=payload.category,
            availability_status=payload.availability_status,
            is_core=payload.is_core,
            runtime_addon_code=payload.runtime_addon_code,
            monthly_price=payload.monthly_price,
            summary=payload.summary,
            description=payload.description,
            sort_order=payload.sort_order,
            is_active=payload.is_active,
        )
    except FileExistsError as exc:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail=str(exc))
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc))

    serialized = serialize_addon_catalog_item(item)
    log_audit(
        db,
        user_id=admin.id,
        tenant_id=None,
        action="SUPERADMIN_CREATE_ADDON_CATALOG",
        entity_type="addon_catalog_item",
        entity_public_id=item.public_id,
        after_data=serialized,
        ip_address=_client_ip(request),
    )
    db.commit()
    return AddonCatalogItemResponse(**serialized)


def _handle_update_addon_catalog(
    addon_code: str,
    payload: SuperAdminAddonCatalogUpdateRequest,
    request: Request,
    admin: User,
    db: Session,
) -> AddonCatalogItemResponse:
    updates = payload.model_dump(exclude_unset=True)
    try:
        item = update_addon_catalog_item(db, addon_code=addon_code, updates=updates)
    except LookupError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc))
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc))

    serialized = serialize_addon_catalog_item(item)
    log_audit(
        db,
        user_id=admin.id,
        tenant_id=None,
        action="SUPERADMIN_UPDATE_ADDON_CATALOG",
        entity_type="addon_catalog_item",
        entity_public_id=item.public_id,
        after_data=serialized,
        ip_address=_client_ip(request),
    )
    db.commit()
    return AddonCatalogItemResponse(**serialized)


@router.put("/addons-catalog/{addon_code}", response_model=AddonCatalogItemResponse)
def superadmin_put_addon_catalog(
    addon_code: str,
    payload: SuperAdminAddonCatalogUpdateRequest,
    request: Request,
    admin: User = Depends(require_roles("superadmin")),
    db: Session = Depends(get_db),
) -> AddonCatalogItemResponse:
    """Ubah detail item katalog fitur/add-on."""
    return _handle_update_addon_catalog(addon_code, payload, request, admin, db)


@router.patch("/addons-catalog/{addon_code}", response_model=AddonCatalogItemResponse)
def superadmin_patch_addon_catalog(
    addon_code: str,
    payload: SuperAdminAddonCatalogUpdateRequest,
    request: Request,
    admin: User = Depends(require_roles("superadmin")),
    db: Session = Depends(get_db),
) -> AddonCatalogItemResponse:
    """Perbarui sebagian item katalog fitur/add-on (misalnya status tersedia vs rencana)."""
    return _handle_update_addon_catalog(addon_code, payload, request, admin, db)


@router.post("/tenants/{public_id}/apply-package", response_model=TenantAddonsSummaryResponse)
def superadmin_apply_package_to_tenant(
    public_id: str,
    payload: ApplyPackageRequest,
    request: Request,
    admin: User = Depends(require_roles("superadmin")),
    db: Session = Depends(get_db),
) -> TenantAddonsSummaryResponse:
    """Terapkan paket default (Basic / Bisnis / Tani & Budidaya) ke vendor secara otomatis."""
    tenant = db.execute(select(Tenant).where(Tenant.public_id == public_id)).scalar_one_or_none()
    if tenant is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Vendor/tenant tidak ditemukan.",
        )

    before_data = {
        "subscription_plan": tenant.subscription_plan,
        "max_branches": tenant.max_branches,
    }
    try:
        applied = apply_package_to_tenant(
            db,
            tenant=tenant,
            plan_code=payload.plan_code,
            override_max_branches=payload.max_branches,
        )
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc))

    log_audit(
        db,
        user_id=admin.id,
        tenant_id=tenant.public_id,
        action="SUPERADMIN_APPLY_PACKAGE",
        entity_type="tenant",
        entity_public_id=tenant.public_id,
        before_data=before_data,
        after_data=applied,
        ip_address=_client_ip(request),
    )
    db.commit()
    return _serialize_addons_summary(db, tenant)
