from datetime import timedelta
from typing import Any, Dict, List, Optional

from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from sqlalchemy import func, select, update
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.middlewares.auth_guard import compute_days_remaining, require_roles
from app.models.branch import Branch
from app.models.refresh_token import RefreshToken
from app.models.tenant import Tenant
from app.models.tenant_entitlement import (
    RentalPricingRule,
    SubscriptionPlan,
    TenantAddon,
    VendorRentalContract,
)
from app.models.user import User
from app.controllers.rbac_addons_controller import _serialize_addons_summary
from app.schemas.integrations_schema import AiProviderCode, IntegrationTestResponse
from app.schemas.rbac_addons_schema import (
    AddonCatalogItemResponse,
    AddonPurchaseActionResponse,
    AddonPurchaseOrderResponse,
    ApplyPackageRequest,
    PackagesCatalogResponse,
    SubscriptionPlanResponse,
    SuperAdminAddonCatalogCreateRequest,
    SuperAdminAddonCatalogUpdateRequest,
    SuperAdminAddonOrderListResponse,
    SuperAdminApproveAddonOrderRequest,
    SuperAdminPackageCreateRequest,
    SuperAdminPackageUpdateRequest,
    SuperAdminRejectAddonOrderRequest,
    SuperAdminVerifyAddonOrderRequest,
    TenantAddonsSummaryResponse,
)
from app.schemas.superadmin_schema import (
    BillingDueMonitoringItemResponse,
    BillingDueMonitoringResponse,
    BillingPaymentConfirmResponse,
    ConfirmBillingPaymentRequest,
    CreateVendorRequest,
    RentalContractAssignRequest,
    RentalDurationPresetResponse,
    RentalPricingCatalogResponse,
    RentalPricingRuleResponse,
    RentalPricingRuleUpsertRequest,
    RentalQuoteRequest,
    RentalQuoteResponse,
    ResetOwnerPasswordRequest,
    SuperAdminActivityLogResponse,
    SuperAdminBranchItemResponse,
    SuperAdminTenantAiConfigUpdateRequest,
    SuperAdminTenantAiOverviewResponse,
    SuperAdminTenantResponse,
    TenantBillingPaymentResponse,
    UpdateBranchBusinessModeRequest,
    UpdateGracePeriodRequest,
    UpdateVendorBusinessModeRequest,
    UpdateVendorSubscriptionRequest,
    VendorRentalContractResponse,
)
from app.services.addon_store_service import (
    list_superadmin_addon_orders,
    superadmin_approve_addon_order,
    superadmin_reject_addon_order,
    superadmin_verify_addon_order,
)
from app.services.accounting_service import ensure_tenant_coa
from app.services.audit_service import log_audit
from app.services.billing_lifecycle_service import (
    build_due_monitoring_payload,
    confirm_tenant_billing_payment,
    evaluate_tenant_billing_status,
)
from app.services.business_mode_service import (
    normalize_business_mode,
    resolve_effective_business_mode,
    sync_addons_with_business_mode,
    validate_business_mode,
    validate_optional_branch_business_mode,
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
from app.services.rental_package_service import (
    RENTAL_DURATION_CATALOG,
    assign_vendor_rental_contract,
    compute_rental_quote,
    ensure_default_rental_rules,
    serialize_rental_contract,
    serialize_rental_rule,
    upsert_rental_pricing_rule,
)
from app.services.security_utils import ensure_utc, hash_password, is_valid_pin_6, slugify_name, utcnow
from app.services.superadmin_activity_service import build_superadmin_activity_log
from app.services.tenant_ai_sync_service import (
    apply_superadmin_tenant_ai_update,
    build_superadmin_tenant_ai_overview,
    run_superadmin_tenant_ai_test,
)

router = APIRouter(prefix="/api/superadmin", tags=["SuperAdmin"])


def _client_ip(request: Request) -> Optional[str]:
    forwarded = request.headers.get("X-Forwarded-For")
    if forwarded:
        return forwarded.split(",")[0].strip()[:45]
    return request.client.host[:45] if request.client else None


def _serialize_superadmin_branch(
    branch: Branch, tenant_mode: str
) -> SuperAdminBranchItemResponse:
    raw_override = getattr(branch, "business_mode", None)
    clean_override = (
        str(raw_override).strip().lower()
        if raw_override and str(raw_override).strip()
        else None
    )
    effective_mode = resolve_effective_business_mode(tenant_mode, clean_override)
    return SuperAdminBranchItemResponse(
        public_id=branch.public_id,
        tenant_id=branch.tenant_id,
        name=branch.name,
        is_main=branch.is_main,
        is_active=branch.is_active,
        business_mode=clean_override,
        effective_business_mode=effective_mode,
        uses_vendor_default=clean_override is None,
    )


def _to_superadmin_tenant_response(
    db: Session, tenant: Tenant
) -> SuperAdminTenantResponse:
    branch_rows = (
        db.execute(
            select(Branch)
            .where(Branch.tenant_id == tenant.public_id)
            .order_by(Branch.is_main.desc(), Branch.id.asc())
        )
        .scalars()
        .all()
    )
    owner = db.execute(
        select(User)
        .where(User.tenant_id == tenant.public_id, User.role == "owner")
        .order_by(User.id.asc())
    ).scalars().first()
    vendor_mode = normalize_business_mode(getattr(tenant, "business_mode", None))
    billing_info = evaluate_tenant_billing_status(tenant)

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
        days_remaining=int(billing_info["days_remaining"]),
        grace_period_days=int(billing_info["grace_period_days"]),
        in_grace_period=bool(billing_info["in_grace_period"]),
        grace_days_remaining=int(billing_info["grace_days_remaining"]),
        billing_lifecycle_status=str(billing_info["lifecycle_status"]),
        max_branches=tenant.max_branches,
        branch_count=len(branch_rows),
        business_mode=vendor_mode,
        is_public_marketplace=tenant.is_public_marketplace,
        is_active=tenant.is_active,
        notes=tenant.notes,
        owner_name=owner.full_name if owner else None,
        owner_identifier=owner.identifier if owner else None,
        branches=[_serialize_superadmin_branch(b, vendor_mode) for b in branch_rows],
        created_at=ensure_utc(tenant.created_at),
    )


@router.get("/activity-log", response_model=SuperAdminActivityLogResponse)
def get_superadmin_activity_log(
    period: str = Query(default="month", max_length=20),
    tenant_public_id: Optional[str] = Query(default=None, max_length=36),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=50, ge=1, le=200),
    current_user: User = Depends(require_roles("superadmin")),
    db: Session = Depends(get_db),
) -> SuperAdminActivityLogResponse:
    """Log aktivitas per owner akun lintas vendor (terbaru paling atas, khusus superadmin)."""
    try:
        return build_superadmin_activity_log(
            db,
            period_raw=period,
            tenant_public_id=tenant_public_id,
            page=page,
            page_size=page_size,
        )
    except LookupError:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Vendor/usaha tidak ditemukan.",
        )
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=str(exc),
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
    if payload.grace_period_days is not None:
        tenant.grace_period_days = max(0, min(30, int(payload.grace_period_days)))
    addon_sync: Optional[Dict[str, Any]] = None
    if payload.business_mode is not None:
        tenant.business_mode = validate_business_mode(payload.business_mode)
        addon_sync = sync_addons_with_business_mode(db, tenant, enable_recommended=True)
    if payload.is_active is not None:
        tenant.is_active = payload.is_active
    if payload.notes is not None:
        tenant.notes = payload.notes.strip()

    # Jika tenant dibekukan atau melewati batas masa tenggang, cabut seluruh refresh token tenant
    lifecycle = evaluate_tenant_billing_status(tenant)
    if (
        not tenant.is_active
        or tenant.subscription_status in ("SUSPENDED", "EXPIRED")
        or not lifecycle["login_allowed"]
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


@router.get("/tenants/{public_id}/branches", response_model=List[SuperAdminBranchItemResponse])
def superadmin_list_tenant_branches(
    public_id: str,
    _admin: User = Depends(require_roles("superadmin")),
    db: Session = Depends(get_db),
) -> List[SuperAdminBranchItemResponse]:
    """Daftar outlet/cabang milik vendor tertentu beserta mode usaha efektif & fallback vendor."""
    tenant = db.execute(
        select(Tenant).where(Tenant.public_id == public_id)
    ).scalar_one_or_none()
    if tenant is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Vendor tidak ditemukan.",
        )
    vendor_mode = normalize_business_mode(getattr(tenant, "business_mode", None))
    rows = (
        db.execute(
            select(Branch)
            .where(Branch.tenant_id == tenant.public_id)
            .order_by(Branch.is_main.desc(), Branch.id.asc())
        )
        .scalars()
        .all()
    )
    return [_serialize_superadmin_branch(b, vendor_mode) for b in rows]


def _handle_update_branch_business_mode(
    public_id: str,
    branch_public_id: str,
    payload: UpdateBranchBusinessModeRequest,
    request: Request,
    admin: User,
    db: Session,
) -> SuperAdminBranchItemResponse:
    tenant = db.execute(
        select(Tenant).where(Tenant.public_id == public_id)
    ).scalar_one_or_none()
    if tenant is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Vendor tidak ditemukan.",
        )

    branch = db.execute(
        select(Branch).where(
            Branch.public_id == branch_public_id,
            Branch.tenant_id == tenant.public_id,
        )
    ).scalar_one_or_none()
    if branch is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Outlet/cabang tidak ditemukan pada vendor ini.",
        )

    before_mode = getattr(branch, "business_mode", None)
    try:
        next_override = validate_optional_branch_business_mode(payload.business_mode)
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc))

    branch.business_mode = next_override
    vendor_mode = normalize_business_mode(getattr(tenant, "business_mode", None))
    effective_mode = resolve_effective_business_mode(vendor_mode, next_override)

    log_audit(
        db,
        user_id=admin.id,
        tenant_id=tenant.public_id,
        action="SUPERADMIN_UPDATE_BRANCH_BUSINESS_MODE",
        entity_type="branch",
        entity_public_id=branch.public_id,
        before_data={"business_mode": before_mode},
        after_data={
            "business_mode": next_override,
            "effective_business_mode": effective_mode,
        },
        ip_address=_client_ip(request),
    )
    db.commit()
    db.refresh(branch)
    return _serialize_superadmin_branch(branch, vendor_mode)


@router.put(
    "/tenants/{public_id}/branches/{branch_public_id}/business-mode",
    response_model=SuperAdminBranchItemResponse,
)
def superadmin_put_branch_business_mode(
    public_id: str,
    branch_public_id: str,
    payload: UpdateBranchBusinessModeRequest,
    request: Request,
    admin: User = Depends(require_roles("superadmin")),
    db: Session = Depends(get_db),
) -> SuperAdminBranchItemResponse:
    return _handle_update_branch_business_mode(
        public_id, branch_public_id, payload, request, admin, db
    )


@router.patch(
    "/tenants/{public_id}/branches/{branch_public_id}/business-mode",
    response_model=SuperAdminBranchItemResponse,
)
def superadmin_patch_branch_business_mode(
    public_id: str,
    branch_public_id: str,
    payload: UpdateBranchBusinessModeRequest,
    request: Request,
    admin: User = Depends(require_roles("superadmin")),
    db: Session = Depends(get_db),
) -> SuperAdminBranchItemResponse:
    return _handle_update_branch_business_mode(
        public_id, branch_public_id, payload, request, admin, db
    )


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


@router.get("/rental-pricing", response_model=RentalPricingCatalogResponse)
def superadmin_list_rental_pricing(
    tenant_id: Optional[str] = None,
    scope_type: Optional[str] = None,
    _admin: User = Depends(require_roles("superadmin")),
    db: Session = Depends(get_db),
) -> RentalPricingCatalogResponse:
    """Daftar durasi sewa fleksibel & aturan variasi harga (mode, add-on, outlet, vendor)."""
    ensure_default_rental_rules(db)
    db.commit()

    stmt = select(RentalPricingRule).order_by(
        RentalPricingRule.scope_type.asc(),
        RentalPricingRule.duration_days.asc(),
        RentalPricingRule.id.asc(),
    )
    if scope_type and scope_type.strip():
        stmt = stmt.where(RentalPricingRule.scope_type == scope_type.strip().lower())
    if tenant_id and tenant_id.strip():
        clean_tid = tenant_id.strip()
        stmt = stmt.where(
            (RentalPricingRule.tenant_id.is_(None))
            | (RentalPricingRule.tenant_id == clean_tid)
        )
    rows = db.execute(stmt).scalars().all()
    return RentalPricingCatalogResponse(
        durations=[RentalDurationPresetResponse(**d) for d in RENTAL_DURATION_CATALOG],
        rules=[RentalPricingRuleResponse(**serialize_rental_rule(r)) for r in rows],
    )


@router.post(
    "/rental-pricing",
    response_model=RentalPricingRuleResponse,
    status_code=status.HTTP_201_CREATED,
)
def superadmin_upsert_rental_pricing(
    payload: RentalPricingRuleUpsertRequest,
    request: Request,
    admin: User = Depends(require_roles("superadmin")),
    db: Session = Depends(get_db),
) -> RentalPricingRuleResponse:
    """Tambah atau perbarui aturan harga & ketentuan sewa per mode, add-on, outlet, atau vendor."""
    try:
        rule = upsert_rental_pricing_rule(
            db,
            scope_type=payload.scope_type,
            scope_target=payload.scope_target,
            tenant_id=payload.tenant_id,
            rule_name=payload.rule_name,
            duration_code=payload.duration_code,
            duration_days=payload.duration_days,
            price_amount=payload.price_amount,
            terms_note=payload.terms_note,
            is_active=payload.is_active,
        )
    except LookupError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc))
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc))

    serialized = serialize_rental_rule(rule)
    log_audit(
        db,
        user_id=admin.id,
        tenant_id=rule.tenant_id,
        action="SUPERADMIN_UPSERT_RENTAL_RULE",
        entity_type="rental_pricing_rule",
        entity_public_id=rule.public_id,
        after_data={
            **serialized,
            "price_amount": str(serialized["price_amount"]),
        },
        ip_address=_client_ip(request),
    )
    db.commit()
    return RentalPricingRuleResponse(**serialized)


@router.delete("/rental-pricing/{public_id}")
def superadmin_delete_rental_pricing(
    public_id: str,
    request: Request,
    admin: User = Depends(require_roles("superadmin")),
    db: Session = Depends(get_db),
) -> Dict[str, str]:
    rule = db.execute(
        select(RentalPricingRule).where(RentalPricingRule.public_id == public_id)
    ).scalar_one_or_none()
    if rule is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Aturan harga sewa tidak ditemukan.",
        )
    log_audit(
        db,
        user_id=admin.id,
        tenant_id=rule.tenant_id,
        action="SUPERADMIN_DELETE_RENTAL_RULE",
        entity_type="rental_pricing_rule",
        entity_public_id=rule.public_id,
        before_data={
            "scope_type": rule.scope_type,
            "scope_target": rule.scope_target,
            "duration_code": rule.duration_code,
            "price_amount": str(rule.price_amount),
        },
        ip_address=_client_ip(request),
    )
    db.delete(rule)
    db.commit()
    return {"status": "ok"}


@router.post("/tenants/{public_id}/rental-quote", response_model=RentalQuoteResponse)
def superadmin_preview_rental_quote(
    public_id: str,
    payload: RentalQuoteRequest,
    _admin: User = Depends(require_roles("superadmin")),
    db: Session = Depends(get_db),
) -> RentalQuoteResponse:
    """Simulasi perhitungan harga sewa Decimal(18,2) sesuai durasi, mode, add-on, & outlet/vendor."""
    tenant = db.execute(
        select(Tenant).where(Tenant.public_id == public_id)
    ).scalar_one_or_none()
    if tenant is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Vendor tidak ditemukan.")
    try:
        quote = compute_rental_quote(
            db,
            tenant=tenant,
            plan_code=payload.plan_code,
            duration_code=payload.duration_code,
            duration_days=payload.duration_days,
            business_mode=payload.business_mode,
            branch_public_id=payload.branch_public_id,
            addon_codes=payload.addon_codes,
            start_at=payload.start_at,
            custom_override_total=payload.custom_override_total,
            extra_adjustment=payload.extra_adjustment,
            custom_terms_notes=payload.custom_terms_notes,
        )
    except LookupError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc))
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc))
    db.commit()
    return RentalQuoteResponse(**quote)


@router.get(
    "/tenants/{public_id}/rental-contracts",
    response_model=List[VendorRentalContractResponse],
)
def superadmin_list_vendor_rental_contracts(
    public_id: str,
    _admin: User = Depends(require_roles("superadmin")),
    db: Session = Depends(get_db),
) -> List[VendorRentalContractResponse]:
    """Daftar kontrak sewa paket fleksibel milik vendor tertentu (terisolasi tenant_id)."""
    tenant = db.execute(
        select(Tenant).where(Tenant.public_id == public_id)
    ).scalar_one_or_none()
    if tenant is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Vendor tidak ditemukan.")
    rows = (
        db.execute(
            select(VendorRentalContract)
            .where(VendorRentalContract.tenant_id == tenant.public_id)
            .order_by(VendorRentalContract.id.desc())
            .limit(30)
        )
        .scalars()
        .all()
    )
    return [VendorRentalContractResponse(**serialize_rental_contract(r)) for r in rows]


@router.post(
    "/tenants/{public_id}/rental-contracts",
    response_model=VendorRentalContractResponse,
    status_code=status.HTTP_201_CREATED,
)
def superadmin_assign_vendor_rental_contract(
    public_id: str,
    payload: RentalContractAssignRequest,
    request: Request,
    admin: User = Depends(require_roles("superadmin")),
    db: Session = Depends(get_db),
) -> VendorRentalContractResponse:
    """Tetapkan paket sewa, durasi, harga & ketentuan khusus ke vendor/outlet."""
    tenant = db.execute(
        select(Tenant).where(Tenant.public_id == public_id)
    ).scalar_one_or_none()
    if tenant is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Vendor tidak ditemukan.")
    try:
        contract = assign_vendor_rental_contract(
            db,
            tenant=tenant,
            admin_user_id=admin.id,
            plan_code=payload.plan_code,
            duration_code=payload.duration_code,
            duration_days=payload.duration_days,
            business_mode=payload.business_mode,
            branch_public_id=payload.branch_public_id,
            addon_codes=payload.addon_codes,
            start_at=payload.start_at,
            override_max_branches=payload.override_max_branches,
            custom_override_total=payload.custom_override_total,
            extra_adjustment=payload.extra_adjustment,
            custom_terms_notes=payload.custom_terms_notes,
        )
    except LookupError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc))
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc))

    serialized = serialize_rental_contract(contract)
    log_audit(
        db,
        user_id=admin.id,
        tenant_id=tenant.public_id,
        action="SUPERADMIN_ASSIGN_RENTAL_CONTRACT",
        entity_type="vendor_rental_contract",
        entity_public_id=contract.public_id,
        after_data={
            "plan_code": contract.plan_code,
            "branch_public_id": contract.branch_public_id,
            "business_mode": contract.business_mode,
            "duration_code": contract.duration_code,
            "duration_days": contract.duration_days,
            "final_total_price": str(contract.final_total_price),
        },
        ip_address=_client_ip(request),
    )
    db.commit()
    return VendorRentalContractResponse(**serialized)


@router.get("/billing-due-monitoring", response_model=BillingDueMonitoringResponse)
def superadmin_billing_due_monitoring(
    soon_days: int = 7,
    _admin: User = Depends(require_roles("superadmin")),
    db: Session = Depends(get_db),
) -> BillingDueMonitoringResponse:
    """Pantau tagihan & jatuh tempo vendor terkelompok (Segera Jatuh Tempo, Masa Tenggang, Lewat Tenggang)."""
    payload = build_due_monitoring_payload(db, soon_days=soon_days)
    return BillingDueMonitoringResponse(
        generated_at=payload["generated_at"],
        soon_days=payload["soon_days"],
        counts=payload["counts"],
        totals={k: str(v) for k, v in payload["totals"].items()},
        items=[
            BillingDueMonitoringItemResponse(
                **{
                    **row,
                    "recent_payments": [
                        TenantBillingPaymentResponse(**p) for p in row["recent_payments"]
                    ],
                }
            )
            for row in payload["items"]
        ],
    )


@router.patch("/tenants/{public_id}/grace-period", response_model=SuperAdminTenantResponse)
def superadmin_update_grace_period(
    public_id: str,
    payload: UpdateGracePeriodRequest,
    request: Request,
    admin: User = Depends(require_roles("superadmin")),
    db: Session = Depends(get_db),
) -> SuperAdminTenantResponse:
    """Atur batas hari Masa Tenggang vendor (0–30 hari)."""
    tenant = db.execute(
        select(Tenant).where(Tenant.public_id == public_id)
    ).scalar_one_or_none()
    if tenant is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Vendor tidak ditemukan.")

    before_days = int(getattr(tenant, "grace_period_days", 3) or 0)
    tenant.grace_period_days = int(payload.grace_period_days)
    log_audit(
        db,
        user_id=admin.id,
        tenant_id=tenant.public_id,
        action="SUPERADMIN_UPDATE_GRACE_PERIOD",
        entity_type="tenant",
        entity_public_id=tenant.public_id,
        before_data={"grace_period_days": before_days},
        after_data={"grace_period_days": tenant.grace_period_days},
        ip_address=_client_ip(request),
    )
    db.commit()
    db.refresh(tenant)
    return _to_superadmin_tenant_response(db, tenant)


@router.post("/tenants/{public_id}/confirm-payment", response_model=BillingPaymentConfirmResponse)
def superadmin_confirm_billing_payment(
    public_id: str,
    payload: ConfirmBillingPaymentRequest,
    request: Request,
    admin: User = Depends(require_roles("superadmin")),
    db: Session = Depends(get_db),
) -> BillingPaymentConfirmResponse:
    """Konfirmasi bayar sewa Decimal(18,2), perpanjang masa aktif, & aktifkan kembali akses login otomatis."""
    tenant = db.execute(
        select(Tenant).where(Tenant.public_id == public_id)
    ).scalar_one_or_none()
    if tenant is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Vendor tidak ditemukan.")

    try:
        res = confirm_tenant_billing_payment(
            db,
            tenant=tenant,
            admin_user_id=admin.id,
            amount_paid=payload.amount_paid,
            duration_code=payload.duration_code,
            duration_days=payload.duration_days,
            plan_code=payload.plan_code,
            branch_public_id=payload.branch_public_id,
            payment_method=payload.payment_method,
            payment_notes=payload.payment_notes,
            grace_period_days=payload.grace_period_days,
        )
    except LookupError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc))
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc))

    log_audit(
        db,
        user_id=admin.id,
        tenant_id=tenant.public_id,
        action="SUPERADMIN_CONFIRM_BILLING_PAYMENT",
        entity_type="tenant_billing_payment",
        entity_public_id=res["payment"]["public_id"],
        after_data={
            "amount_paid": str(res["payment"]["amount_paid"]),
            "duration_days": res["payment"]["duration_days"],
            "period_end_at": res["payment"]["period_end_at"],
            "subscription_status": tenant.subscription_status,
            "is_active": tenant.is_active,
        },
        ip_address=_client_ip(request),
    )
    db.commit()
    db.refresh(tenant)
    return BillingPaymentConfirmResponse(
        tenant=_to_superadmin_tenant_response(db, tenant),
        payment=TenantBillingPaymentResponse(**res["payment"]),
        contract=VendorRentalContractResponse(**res["contract"]),
    )


@router.get("/addon-orders", response_model=SuperAdminAddonOrderListResponse)
def superadmin_list_addon_orders(
    status_filter: Optional[str] = None,
    tenant_id: Optional[str] = None,
    q: Optional[str] = None,
    _admin: User = Depends(require_roles("superadmin")),
    db: Session = Depends(get_db),
) -> SuperAdminAddonOrderListResponse:
    """Daftar seluruh pesanan pembelian/perpanjangan add-on dari vendor/outlet untuk Verifikasi & ACC Superadmin."""
    payload = list_superadmin_addon_orders(
        db,
        status_filter=status_filter,
        tenant_id_filter=tenant_id,
        q=q,
    )
    db.commit()
    return SuperAdminAddonOrderListResponse(**payload)


@router.post("/addon-orders/{order_public_id}/verify", response_model=AddonPurchaseActionResponse)
def superadmin_verify_addon_order_endpoint(
    order_public_id: str,
    payload: SuperAdminVerifyAddonOrderRequest,
    request: Request,
    admin: User = Depends(require_roles("superadmin")),
    db: Session = Depends(get_db),
) -> AddonPurchaseActionResponse:
    """Verifikasi bukti transfer pembayaran pesanan add-on oleh Super Admin (opsional langsung ACC)."""
    try:
        res = superadmin_verify_addon_order(
            db,
            order_public_id=order_public_id,
            admin_user_id=admin.id,
            verified_amount=payload.verified_amount,
            external_tx_ref=payload.external_tx_ref,
            verification_notes=payload.verification_notes,
            activate_now=payload.activate_now,
        )
    except LookupError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc))
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc))

    order_data = res["order"]
    countdown = res["countdown"]
    log_audit(
        db,
        user_id=admin.id,
        tenant_id=str(order_data["tenant_id"]),
        action=(
            "SUPERADMIN_VERIFY_AND_APPROVE_ADDON_ORDER"
            if payload.activate_now
            else "SUPERADMIN_VERIFY_ADDON_PAYMENT"
        ),
        entity_type="addon_purchase_order",
        entity_public_id=str(order_data["public_id"]),
        after_data={
            "addon_code": order_data["addon_code"],
            "payment_status": order_data["payment_status"],
            "paid_amount": str(order_data["paid_amount"]),
            "external_tx_ref": order_data.get("external_tx_ref"),
            "verification_notes": order_data.get("verification_notes"),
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
    )


@router.post("/addon-orders/{order_public_id}/approve", response_model=AddonPurchaseActionResponse)
def superadmin_approve_addon_order_endpoint(
    order_public_id: str,
    payload: SuperAdminApproveAddonOrderRequest,
    request: Request,
    admin: User = Depends(require_roles("superadmin")),
    db: Session = Depends(get_db),
) -> AddonPurchaseActionResponse:
    """ACC & aktifkan pesanan add-on pada tenant terkait beserta hitung mundur masa aktif."""
    try:
        res = superadmin_approve_addon_order(
            db,
            order_public_id=order_public_id,
            admin_user_id=admin.id,
            paid_amount=payload.paid_amount,
            external_tx_ref=payload.external_tx_ref,
            verification_notes=payload.verification_notes,
            start_date=payload.start_date,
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
            user_id=admin.id,
            tenant_id=str(order_data["tenant_id"]),
            action="SUPERADMIN_APPROVE_ADDON_ORDER",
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


@router.post("/addon-orders/{order_public_id}/reject", response_model=AddonPurchaseOrderResponse)
def superadmin_reject_addon_order_endpoint(
    order_public_id: str,
    payload: SuperAdminRejectAddonOrderRequest,
    request: Request,
    admin: User = Depends(require_roles("superadmin")),
    db: Session = Depends(get_db),
) -> AddonPurchaseOrderResponse:
    """Tolak pesanan add-on yang transfernya tidak valid tanpa mengaktifkan add-on tenant."""
    try:
        res = superadmin_reject_addon_order(
            db,
            order_public_id=order_public_id,
            admin_user_id=admin.id,
            verification_notes=payload.verification_notes,
        )
    except LookupError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc))
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc))

    order_data = res["order"]
    log_audit(
        db,
        user_id=admin.id,
        tenant_id=str(order_data["tenant_id"]),
        action="SUPERADMIN_REJECT_ADDON_ORDER",
        entity_type="addon_purchase_order",
        entity_public_id=str(order_data["public_id"]),
        after_data={
            "addon_code": order_data["addon_code"],
            "payment_status": order_data["payment_status"],
            "verification_notes": order_data.get("verification_notes"),
        },
        ip_address=_client_ip(request),
    )
    db.commit()
    return AddonPurchaseOrderResponse(**order_data)


@router.get(
    "/tenants/{public_id}/ai-config",
    response_model=SuperAdminTenantAiOverviewResponse,
)
def superadmin_get_tenant_ai_config(
    public_id: str,
    _: User = Depends(require_roles("superadmin")),
    db: Session = Depends(get_db),
) -> SuperAdminTenantAiOverviewResponse:
    """Ambil status paket/add-on AI beserta seluruh konfigurasi API AI milik vendor target."""
    tenant = db.execute(
        select(Tenant).where(Tenant.public_id == public_id)
    ).scalar_one_or_none()
    if tenant is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Vendor / outlet tidak ditemukan.",
        )
    return SuperAdminTenantAiOverviewResponse(
        **build_superadmin_tenant_ai_overview(db, tenant)
    )


@router.put(
    "/tenants/{public_id}/ai-config",
    response_model=SuperAdminTenantAiOverviewResponse,
)
def superadmin_update_tenant_ai_config(
    public_id: str,
    payload: SuperAdminTenantAiConfigUpdateRequest,
    request: Request,
    admin: User = Depends(require_roles("superadmin")),
    db: Session = Depends(get_db),
) -> SuperAdminTenantAiOverviewResponse:
    """Input/perbarui API AI vendor oleh Super Admin dan sinkronkan ke pengaturan AI vendor."""
    tenant = db.execute(
        select(Tenant).where(Tenant.public_id == public_id)
    ).scalar_one_or_none()
    if tenant is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Vendor / outlet tidak ditemukan.",
        )

    try:
        before_data, after_data, _ = apply_superadmin_tenant_ai_update(
            db,
            tenant,
            provider_code=payload.provider_code,
            model_name=payload.model_name,
            raw_api_key=payload.api_key,
            base_url=payload.base_url,
            is_active=payload.is_active,
            is_primary=payload.is_primary,
            clear_api_key=payload.clear_api_key,
        )
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=str(exc),
        ) from exc

    log_audit(
        db,
        user_id=admin.id,
        tenant_id=tenant.public_id,
        action="SUPERADMIN_TENANT_AI_CONFIG_UPDATE",
        entity_type="tenant",
        entity_public_id=tenant.public_id,
        before_data=before_data,
        after_data=after_data,
        ip_address=_client_ip(request),
    )
    db.commit()
    db.refresh(tenant)
    return SuperAdminTenantAiOverviewResponse(
        **build_superadmin_tenant_ai_overview(db, tenant)
    )


@router.post(
    "/tenants/{public_id}/ai-config/test",
    response_model=IntegrationTestResponse,
)
def superadmin_test_tenant_ai_config(
    public_id: str,
    request: Request,
    provider_code: Optional[AiProviderCode] = Query(default=None),
    admin: User = Depends(require_roles("superadmin")),
    db: Session = Depends(get_db),
) -> IntegrationTestResponse:
    """Uji koneksi API AI yang tersimpan untuk vendor target dari panel Super Admin."""
    tenant = db.execute(
        select(Tenant).where(Tenant.public_id == public_id)
    ).scalar_one_or_none()
    if tenant is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Vendor / outlet tidak ditemukan.",
        )

    try:
        result = run_superadmin_tenant_ai_test(
            db,
            tenant,
            provider_code=provider_code,
        )
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=str(exc),
        ) from exc

    log_audit(
        db,
        user_id=admin.id,
        tenant_id=tenant.public_id,
        action="SUPERADMIN_TENANT_AI_CONFIG_TEST",
        entity_type="tenant_ai_provider",
        entity_public_id=tenant.public_id,
        after_data={
            "provider_code": result.provider_code,
            "status": result.status,
            "latency_ms": result.latency_ms,
        },
        ip_address=_client_ip(request),
    )
    db.commit()
    return result
