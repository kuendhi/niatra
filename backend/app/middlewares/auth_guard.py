import hmac
import math
from typing import Callable, Optional

import jwt
from fastapi import Depends, HTTPException, Request, Response, status
from sqlalchemy import select
from sqlalchemy.orm import Session
from starlette.middleware.base import BaseHTTPMiddleware
from starlette.responses import JSONResponse

from app.core.config import get_settings
from app.core.database import get_db
from app.models.tenant import Tenant
from app.models.user import User
from app.services.billing_lifecycle_service import sync_tenant_auto_disable_if_past_grace
from app.services.entitlement_service import get_effective_permissions, is_addon_enabled
from app.services.security_utils import decode_access_token, ensure_utc, generate_opaque_token, utcnow

settings = get_settings()

ACCESS_COOKIE_NAME = "niatra_access"
REFRESH_COOKIE_NAME = "niatra_refresh"
CSRF_COOKIE_NAME = "XSRF-TOKEN"
CSRF_HEADER_NAME = "X-CSRF-Token"

SUBSCRIPTION_BLOCKED_MSG = (
    "Masa sewa aplikasi habis atau akun dinonaktifkan. Hubungi Admin Niatra."
)


class CSRFMiddleware(BaseHTTPMiddleware):
    """Proteksi CSRF double-submit cookie untuk seluruh mutasi kecuali endpoint login."""

    MUTATING_METHODS = {"POST", "PUT", "PATCH", "DELETE"}
    CSRF_EXEMPT_SUFFIXES = (
        "/api/auth/login",
        "/api/v1/auth/login",
        "/api/auth/biometric-login",
        "/api/v1/auth/biometric-login",
        "/api/auth/biometric-status",
        "/api/v1/auth/biometric-status",
    )

    async def dispatch(self, request: Request, call_next):
        if request.method in self.MUTATING_METHODS and not request.url.path.endswith(
            self.CSRF_EXEMPT_SUFFIXES
        ):
            cookie_token = request.cookies.get(CSRF_COOKIE_NAME)
            header_token = request.headers.get(CSRF_HEADER_NAME)
            if (
                not cookie_token
                or not header_token
                or not hmac.compare_digest(cookie_token, header_token)
            ):
                return JSONResponse(
                    status_code=status.HTTP_403_FORBIDDEN,
                    content={"detail": "Token CSRF tidak valid atau tidak ditemukan."},
                )
        return await call_next(request)


def set_auth_cookies(
    response: Response,
    *,
    access_token: str,
    refresh_token: str,
    csrf_token: Optional[str] = None,
    refresh_max_age_seconds: Optional[int] = None,
) -> str:
    """Pasang cookie sesi HttpOnly + CSRF cookie."""
    secure_flag = settings.is_production
    token_csrf = csrf_token or generate_opaque_token()
    refresh_max_age = (
        int(refresh_max_age_seconds)
        if refresh_max_age_seconds is not None
        else settings.JWT_REFRESH_DAYS * 86400
    )

    response.set_cookie(
        key=ACCESS_COOKIE_NAME,
        value=access_token,
        httponly=True,
        secure=secure_flag,
        samesite="strict",
        path="/",
        max_age=settings.JWT_ACCESS_MINUTES * 60,
    )
    response.set_cookie(
        key=REFRESH_COOKIE_NAME,
        value=refresh_token,
        httponly=True,
        secure=secure_flag,
        samesite="strict",
        path="/",
        max_age=refresh_max_age,
    )
    response.set_cookie(
        key=CSRF_COOKIE_NAME,
        value=token_csrf,
        httponly=False,
        secure=secure_flag,
        samesite="strict",
        path="/",
        max_age=refresh_max_age,
    )
    return token_csrf


def clear_auth_cookies(response: Response) -> None:
    """Hapus seluruh cookie autentikasi & CSRF."""
    response.delete_cookie(key=ACCESS_COOKIE_NAME, path="/")
    response.delete_cookie(key=REFRESH_COOKIE_NAME, path="/")
    response.delete_cookie(key=CSRF_COOKIE_NAME, path="/")


def compute_days_remaining(expires_at) -> int:
    exp = ensure_utc(expires_at)
    if exp is None:
        return 0
    delta_seconds = (exp - utcnow()).total_seconds()
    if delta_seconds <= 0:
        return 0
    return math.ceil(delta_seconds / 86400)


def assert_tenant_subscription_active(db: Session, tenant_id: Optional[str]) -> Tenant:
    """
    Kunci akses otomatis bila melewati batas masa tenggang, EXPIRED, atau SUSPENDED.
    Saat masih dalam Masa Tenggang (`grace_period`), login tetap diizinkan.
    """
    if not tenant_id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=SUBSCRIPTION_BLOCKED_MSG,
        )

    tenant = db.execute(
        select(Tenant).where(Tenant.public_id == tenant_id)
    ).scalar_one_or_none()
    if tenant is None:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=SUBSCRIPTION_BLOCKED_MSG,
        )

    prev_status = tenant.subscription_status
    prev_active = tenant.is_active
    info = sync_tenant_auto_disable_if_past_grace(db, tenant)
    if not info["login_allowed"]:
        if tenant.subscription_status != prev_status or tenant.is_active != prev_active:
            db.commit()
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=str(info.get("notice") or SUBSCRIPTION_BLOCKED_MSG),
        )
    return tenant


def get_current_user(
    request: Request,
    db: Session = Depends(get_db),
) -> User:
    """Ambil user aktif dari cookie JWT HttpOnly dan kunci masa sewa untuk non-superadmin."""
    token = request.cookies.get(ACCESS_COOKIE_NAME)
    if not token:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Sesi tidak ditemukan. Silakan masuk kembali.",
        )

    try:
        payload = decode_access_token(token)
    except jwt.ExpiredSignatureError as exc:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Sesi telah kedaluwarsa.",
        ) from exc
    except jwt.PyJWTError as exc:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Token sesi tidak valid.",
        ) from exc

    if payload.get("type") != "access" or not payload.get("sub"):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Token sesi tidak valid.",
        )

    user = db.execute(
        select(User).where(User.public_id == payload["sub"])
    ).scalar_one_or_none()
    if user is None or not user.is_active:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Akun tidak aktif atau tidak ditemukan.",
        )

    if user.role != "superadmin":
        assert_tenant_subscription_active(db, user.tenant_id)

    return user


def require_roles(*allowed_roles: str) -> Callable[..., User]:
    """Dependency RBAC ketat berbasis daftar role yang diizinkan."""

    def role_checker(current_user: User = Depends(get_current_user)) -> User:
        if current_user.role not in allowed_roles:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Anda tidak memiliki izin untuk mengakses fitur ini.",
            )
        return current_user

    return role_checker


def require_tenant_user(
    *allowed_roles: str,
) -> Callable[..., User]:
    """Pastikan user adalah anggota tenant valid sesuai role."""
    roles = allowed_roles or ("owner", "branch_admin", "staff")

    def checker(current_user: User = Depends(require_roles(*roles))) -> User:
        if not current_user.tenant_id:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Akun tidak terhubung ke tenant farm mana pun.",
            )
        return current_user

    return checker


def require_addon(addon_code: str) -> Callable[..., User]:
    """Pastikan tenant memiliki add-on aktif (superadmin & core_erp selalu lolos)."""

    def addon_checker(
        current_user: User = Depends(get_current_user),
        db: Session = Depends(get_db),
    ) -> User:
        if current_user.role == "superadmin" or addon_code == "core_erp":
            return current_user
        if not current_user.tenant_id:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Akun tidak terhubung ke tenant farm mana pun.",
            )
        enabled, msg = is_addon_enabled(db, current_user.tenant_id, addon_code)
        if not enabled:
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=msg)
        return current_user

    return addon_checker


def require_permission(module_code: str, action: str) -> Callable[..., User]:
    """Pastikan user memiliki izin untuk modul & aksi (view, create_edit, delete, view_cost)."""
    action_key = f"can_{action}" if not action.startswith("can_") else action

    def perm_checker(
        current_user: User = Depends(get_current_user),
        db: Session = Depends(get_db),
    ) -> User:
        if current_user.role in ("superadmin", "owner"):
            return current_user
        perms, _ = get_effective_permissions(db, current_user)
        mod_perm = perms.get(module_code, {})
        if not mod_perm.get(action_key, False):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Peran Anda tidak memiliki izin untuk melakukan tindakan ini.",
            )
        return current_user

    return perm_checker
