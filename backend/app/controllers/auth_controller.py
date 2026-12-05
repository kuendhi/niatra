from datetime import timedelta
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Request, Response, status
from sqlalchemy import select, update
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.database import generate_uuid, get_db
from app.middlewares.auth_guard import (
    REFRESH_COOKIE_NAME,
    assert_tenant_subscription_active,
    clear_auth_cookies,
    compute_days_remaining,
    get_current_user,
    set_auth_cookies,
)
from app.middlewares.security import limiter
from app.models.refresh_token import RefreshToken
from app.models.tenant import Tenant
from app.models.user import User
from app.schemas.auth_schema import LoginRequest, TenantSummary, UserProfileResponse
from app.services.audit_service import log_audit
from app.services.entitlement_service import get_active_addons_summary, get_effective_permissions
from app.services.security_utils import (
    create_access_token,
    ensure_utc,
    generate_opaque_token,
    hash_token,
    utcnow,
    verify_password,
)

router = APIRouter(prefix="/api/auth", tags=["Auth"])
settings = get_settings()


def _client_ip(request: Request) -> Optional[str]:
    forwarded = request.headers.get("X-Forwarded-For")
    if forwarded:
        return forwarded.split(",")[0].strip()[:45]
    return request.client.host[:45] if request.client else None


def _build_user_profile(db: Session, user: User) -> UserProfileResponse:
    tenant_summary: Optional[TenantSummary] = None
    active_addons = ["core_erp"]
    effective_max_branches = 1
    if user.tenant_id:
        tenant = db.execute(
            select(Tenant).where(Tenant.public_id == user.tenant_id)
        ).scalar_one_or_none()
        if tenant is not None:
            active_addons, effective_max_branches, _ = get_active_addons_summary(db, tenant)
            tenant_summary = TenantSummary(
                public_id=tenant.public_id,
                name=tenant.name,
                slug=tenant.slug,
                subscription_plan=tenant.subscription_plan,
                subscription_status=tenant.subscription_status,
                subscription_expires_at=ensure_utc(tenant.subscription_expires_at),
                days_remaining=compute_days_remaining(tenant.subscription_expires_at),
                max_branches=effective_max_branches,
                is_public_marketplace=tenant.is_public_marketplace,
                logo_url=f"/{tenant.logo_path.lstrip('/')}" if tenant.logo_path else None,
            )

    effective_permissions, custom_role_name = get_effective_permissions(db, user)

    return UserProfileResponse(
        public_id=user.public_id,
        full_name=user.full_name,
        identifier=user.identifier,
        role=user.role,
        tenant_id=user.tenant_id,
        branch_id=user.branch_id,
        is_active=user.is_active,
        last_login_at=ensure_utc(user.last_login_at),
        tenant=tenant_summary,
        active_addons=active_addons,
        effective_max_branches=effective_max_branches,
        custom_role_id=user.custom_role_id,
        custom_role_name=custom_role_name,
        effective_permissions=effective_permissions,
    )


@router.post("/login", response_model=UserProfileResponse)
@limiter.limit("5/minute")
def login(
    payload: LoginRequest,
    request: Request,
    response: Response,
    db: Session = Depends(get_db),
) -> UserProfileResponse:
    identifier = payload.identifier.strip()
    user = db.execute(
        select(User).where(User.identifier == identifier)
    ).scalar_one_or_none()

    if user is None or not verify_password(user.password_hash, payload.password):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Email/HP atau kata sandi salah.",
        )

    if not user.is_active:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Akun dinonaktifkan. Hubungi Admin.",
        )

    if user.role != "superadmin":
        assert_tenant_subscription_active(db, user.tenant_id)

    now = utcnow()
    raw_refresh = generate_opaque_token()
    token_family = generate_uuid()
    ip_addr = _client_ip(request)
    user_agent = (request.headers.get("User-Agent") or "")[:255] or None

    db.add(
        RefreshToken(
            token_hash=hash_token(raw_refresh),
            token_family=token_family,
            user_id=user.id,
            tenant_id=user.tenant_id,
            expires_at=now + timedelta(days=settings.JWT_REFRESH_DAYS),
            ip_address=ip_addr,
            user_agent=user_agent,
        )
    )
    user.last_login_at = now
    log_audit(
        db,
        user_id=user.id,
        tenant_id=user.tenant_id,
        action="AUTH_LOGIN",
        entity_type="user",
        entity_public_id=user.public_id,
        after_data={"role": user.role},
        ip_address=ip_addr,
    )
    db.commit()
    db.refresh(user)

    access_token = create_access_token(
        user_public_id=user.public_id,
        role=user.role,
        tenant_id=user.tenant_id,
        branch_id=user.branch_id,
    )
    set_auth_cookies(
        response,
        access_token=access_token,
        refresh_token=raw_refresh,
    )
    return _build_user_profile(db, user)


@router.post("/refresh", response_model=UserProfileResponse)
@limiter.limit("20/minute")
def refresh_session(
    request: Request,
    response: Response,
    db: Session = Depends(get_db),
) -> UserProfileResponse:
    raw_refresh = request.cookies.get(REFRESH_COOKIE_NAME)
    if not raw_refresh:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Refresh token tidak ditemukan.",
        )

    token_row = db.execute(
        select(RefreshToken).where(RefreshToken.token_hash == hash_token(raw_refresh))
    ).scalar_one_or_none()
    if token_row is None:
        clear_auth_cookies(response)
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Refresh token tidak valid.",
        )

    now = utcnow()
    if token_row.revoked_at is not None:
        # Reuse attack terdeteksi -> cabut seluruh rantai token_family
        db.execute(
            update(RefreshToken)
            .where(
                RefreshToken.token_family == token_row.token_family,
                RefreshToken.revoked_at.is_(None),
            )
            .values(revoked_at=now)
        )
        db.commit()
        clear_auth_cookies(response)
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Sesi tidak valid (terdeteksi pemakaian ulang token). Silakan masuk ulang.",
        )

    expires_at = ensure_utc(token_row.expires_at)
    if expires_at is None or expires_at <= now:
        token_row.revoked_at = now
        db.commit()
        clear_auth_cookies(response)
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Masa sesi habis. Silakan masuk kembali.",
        )

    user = db.execute(select(User).where(User.id == token_row.user_id)).scalar_one_or_none()
    if user is None or not user.is_active:
        token_row.revoked_at = now
        db.commit()
        clear_auth_cookies(response)
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Akun tidak aktif.",
        )

    if user.role != "superadmin":
        assert_tenant_subscription_active(db, user.tenant_id)

    token_row.revoked_at = now
    new_raw_refresh = generate_opaque_token()
    db.add(
        RefreshToken(
            token_hash=hash_token(new_raw_refresh),
            token_family=token_row.token_family,
            user_id=user.id,
            tenant_id=user.tenant_id,
            expires_at=now + timedelta(days=settings.JWT_REFRESH_DAYS),
            ip_address=_client_ip(request),
            user_agent=(request.headers.get("User-Agent") or "")[:255] or None,
        )
    )
    db.commit()

    access_token = create_access_token(
        user_public_id=user.public_id,
        role=user.role,
        tenant_id=user.tenant_id,
        branch_id=user.branch_id,
    )
    set_auth_cookies(
        response,
        access_token=access_token,
        refresh_token=new_raw_refresh,
    )
    return _build_user_profile(db, user)


@router.post("/logout")
def logout(
    request: Request,
    response: Response,
    db: Session = Depends(get_db),
) -> dict[str, str]:
    raw_refresh = request.cookies.get(REFRESH_COOKIE_NAME)
    if raw_refresh:
        token_row = db.execute(
            select(RefreshToken).where(RefreshToken.token_hash == hash_token(raw_refresh))
        ).scalar_one_or_none()
        if token_row is not None:
            now = utcnow()
            db.execute(
                update(RefreshToken)
                .where(
                    RefreshToken.token_family == token_row.token_family,
                    RefreshToken.revoked_at.is_(None),
                )
                .values(revoked_at=now)
            )
            db.commit()

    clear_auth_cookies(response)
    return {"status": "ok"}


@router.get("/me", response_model=UserProfileResponse)
def get_me(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> UserProfileResponse:
    return _build_user_profile(db, current_user)


v1_auth_router = APIRouter(prefix="/api/v1/auth", tags=["AuthV1"])


@v1_auth_router.get("/me", response_model=UserProfileResponse)
def get_me_v1(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> UserProfileResponse:
    return _build_user_profile(db, current_user)
