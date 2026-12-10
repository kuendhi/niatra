from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Request, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.middlewares.auth_guard import compute_days_remaining, require_tenant_user
from app.models.tenant import Tenant
from app.models.user import User
from app.schemas.tenant_schema import TenantSettingsResponse, UpdateTenantSettingsRequest
from app.services.audit_service import log_audit
from app.services.entitlement_service import (
    is_tenant_marketplace_public_effective,
    require_active_addon_for_action_or_raise,
)
from app.services.security_utils import ensure_utc

router = APIRouter(prefix="/api/tenant", tags=["Tenant"])


def _client_ip(request: Request) -> Optional[str]:
    forwarded = request.headers.get("X-Forwarded-For")
    if forwarded:
        return forwarded.split(",")[0].strip()[:45]
    return request.client.host[:45] if request.client else None


def _to_settings_response(
    tenant: Tenant, db: Optional[Session] = None
) -> TenantSettingsResponse:
    effective_mkt = (
        is_tenant_marketplace_public_effective(db, tenant.public_id)
        if db is not None
        else bool(tenant.is_public_marketplace)
    )
    return TenantSettingsResponse(
        public_id=tenant.public_id,
        name=tenant.name,
        slug=tenant.slug,
        phone_wa=tenant.phone_wa,
        city=tenant.city,
        address=tenant.address,
        subscription_plan=tenant.subscription_plan,
        subscription_status=tenant.subscription_status,
        subscription_expires_at=ensure_utc(tenant.subscription_expires_at),
        days_remaining=compute_days_remaining(tenant.subscription_expires_at),
        max_branches=tenant.max_branches,
        is_public_marketplace=effective_mkt,
    )


@router.get("/settings", response_model=TenantSettingsResponse)
def get_tenant_settings(
    current_user: User = Depends(require_tenant_user("owner", "branch_admin", "staff")),
    db: Session = Depends(get_db),
) -> TenantSettingsResponse:
    tenant = db.execute(
        select(Tenant).where(Tenant.public_id == current_user.tenant_id)
    ).scalar_one_or_none()
    if tenant is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Farm tidak ditemukan.")
    return _to_settings_response(tenant, db=db)


@router.patch("/settings", response_model=TenantSettingsResponse)
def update_tenant_settings(
    payload: UpdateTenantSettingsRequest,
    request: Request,
    current_user: User = Depends(require_tenant_user("owner")),
    db: Session = Depends(get_db),
) -> TenantSettingsResponse:
    tenant = db.execute(
        select(Tenant).where(Tenant.public_id == current_user.tenant_id)
    ).scalar_one_or_none()
    if tenant is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Farm tidak ditemukan.")

    before_data = {
        "name": tenant.name,
        "phone_wa": tenant.phone_wa,
        "city": tenant.city,
        "address": tenant.address,
        "is_public_marketplace": tenant.is_public_marketplace,
    }

    if payload.name is not None:
        tenant.name = payload.name.strip()
    if payload.phone_wa is not None:
        cleaned_wa = payload.phone_wa.strip() or None
        tenant.phone_wa = cleaned_wa
        tenant.store_whatsapp = cleaned_wa
    if payload.city is not None:
        cleaned_city = payload.city.strip() or None
        tenant.city = cleaned_city
        tenant.store_city = cleaned_city
    if payload.address is not None:
        tenant.address = payload.address.strip() or None
    if payload.is_public_marketplace is not None:
        if payload.is_public_marketplace:
            require_active_addon_for_action_or_raise(
                db,
                current_user,
                tenant.public_id,
                "public_marketplace",
                addon_label="Etalase Toko Online (Marketplace)",
                action_desc="Fitur toko online/marketplace",
            )
        tenant.is_public_marketplace = payload.is_public_marketplace

    after_data = {
        "name": tenant.name,
        "phone_wa": tenant.phone_wa,
        "city": tenant.city,
        "address": tenant.address,
        "is_public_marketplace": tenant.is_public_marketplace,
    }
    log_audit(
        db,
        user_id=current_user.id,
        tenant_id=current_user.tenant_id,
        action="TENANT_UPDATE_SETTINGS",
        entity_type="tenant",
        entity_public_id=tenant.public_id,
        before_data=before_data,
        after_data=after_data,
        ip_address=_client_ip(request),
    )
    db.commit()
    db.refresh(tenant)
    return _to_settings_response(tenant, db=db)
