from datetime import timedelta
import hmac
import math
import threading
import time
from typing import Dict, List, Optional, Tuple

from fastapi import APIRouter, Depends, HTTPException, Request, Response, status
from sqlalchemy import func, select, update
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
from app.models.biometric_credential import UserBiometricCredential
from app.models.branch import Branch
from app.models.payment_account import PaymentAccount
from app.models.refresh_token import RefreshToken
from app.models.tenant import Tenant
from app.models.tenant_entitlement import SubscriptionPlan
from app.models.tenant_setting import TenantSetting
from app.models.user import User
from app.schemas.auth_schema import (
    BiometricLoginRequest,
    BiometricRegisterRequest,
    BiometricRegisterResponse,
    BiometricStatusRequest,
    BiometricStatusResponse,
    ChangePinRequest,
    ChangePinResponse,
    LoginRequest,
    TenantSummary,
    UserProfileResponse,
)
from app.services.audit_service import log_audit
from app.services.billing_lifecycle_service import evaluate_tenant_billing_status
from app.services.business_mode_service import (
    normalize_business_mode,
    resolve_effective_business_mode,
    validate_optional_branch_business_mode,
)
from app.services.entitlement_service import get_active_addons_summary, get_effective_permissions
from app.services.integration_tester import get_active_payment_gateway_summaries
from app.services.package_catalog_service import normalize_plan_code
from app.services.pos_finance_helpers import resolve_tenant_signer
from app.services.security_utils import (
    create_access_token,
    ensure_utc,
    generate_opaque_token,
    hash_password,
    hash_token,
    is_valid_pin_6,
    normalize_phone_id,
    phone_lookup_variants,
    utcnow,
    verify_password,
)
from app.services.superadmin_sync_service import (
    OFFICIAL_SUPERADMIN_IDENTIFIER,
    ensure_superadmin_synced,
    is_superadmin_sync_needed,
)

router = APIRouter(prefix="/api/auth", tags=["Auth"])
settings = get_settings()

REMEMBER_ME_REFRESH_DAYS = 30
DEFAULT_REFRESH_DAYS = 1
NON_SUPERADMIN_SESSION_DAYS = 90
LOGIN_LOCKOUT_MAX_FAILS = 5
LOGIN_LOCKOUT_WINDOW_SECONDS = 15 * 60
GENERIC_LOGIN_FAILED_MSG = "Email/No. WA atau PIN 6 angka salah."

def resolve_refresh_days(role: Optional[str], remember_me: bool) -> int:
    """Durasi sesi: non-superadmin 90 hari; superadmin tetap normal (1 hari, atau 30 hari bila remember_me)."""
    if role != "superadmin":
        return NON_SUPERADMIN_SESSION_DAYS
    return REMEMBER_ME_REFRESH_DAYS if remember_me else DEFAULT_REFRESH_DAYS


_DUMMY_PASSWORD_HASH: str = hash_password("948271")
_login_fail_lock = threading.Lock()
_login_failures: Dict[Tuple[str, str], List[float]] = {}


def _prune_failures_locked(key: Tuple[str, str], now_mono: float) -> List[float]:
    cutoff = now_mono - LOGIN_LOCKOUT_WINDOW_SECONDS
    recent = [ts for ts in _login_failures.get(key, []) if ts > cutoff]
    if recent:
        _login_failures[key] = recent
    else:
        _login_failures.pop(key, None)
    return recent


def _check_login_lockout(ip_key: str, normalized_identifier: str) -> Optional[int]:
    """Kembalikan sisa detik lockout bila percobaan gagal >= 5 dalam 15 menit."""
    key = (ip_key, normalized_identifier)
    now_mono = time.monotonic()
    with _login_fail_lock:
        recent = _prune_failures_locked(key, now_mono)
        if len(recent) >= LOGIN_LOCKOUT_MAX_FAILS:
            retry_after = int(math.ceil(recent[0] + LOGIN_LOCKOUT_WINDOW_SECONDS - now_mono))
            return max(1, retry_after)
    return None


def _record_login_failure(ip_key: str, normalized_identifier: str) -> None:
    key = (ip_key, normalized_identifier)
    now_mono = time.monotonic()
    with _login_fail_lock:
        recent = _prune_failures_locked(key, now_mono)
        recent.append(now_mono)
        _login_failures[key] = recent


def _reset_login_failures(ip_key: str, normalized_identifier: str) -> None:
    key = (ip_key, normalized_identifier)
    with _login_fail_lock:
        _login_failures.pop(key, None)


def _client_ip(request: Request) -> Optional[str]:
    forwarded = request.headers.get("X-Forwarded-For")
    if forwarded:
        return forwarded.split(",")[0].strip()[:45]
    return request.client.host[:45] if request.client else None


def resolve_user_biometric_policy(
    db: Session, user: User
) -> Tuple[bool, bool, Optional[bool]]:
    """
    Hitung status aktif login sidik jari efektif (diatur per Vendor/Owner atau Outlet/Cabang).
    Mengembalikan `(effective_enabled, tenant_enabled, branch_override)`.
    """
    if user.role == "superadmin" or not user.tenant_id:
        return False, False, None

    tenant = db.execute(
        select(Tenant).where(Tenant.public_id == user.tenant_id)
    ).scalar_one_or_none()
    if tenant is None:
        return False, False, None

    tenant_enabled = bool(getattr(tenant, "biometric_login_enabled", False))
    branch_override: Optional[bool] = None
    if user.branch_id:
        branch = db.execute(
            select(Branch).where(
                Branch.tenant_id == user.tenant_id,
                Branch.public_id == user.branch_id,
            )
        ).scalar_one_or_none()
        if branch is not None:
            raw_override = getattr(branch, "biometric_login_enabled", None)
            if raw_override is not None:
                branch_override = bool(raw_override)

    effective_enabled = branch_override if branch_override is not None else tenant_enabled
    return effective_enabled, tenant_enabled, branch_override


def _build_user_profile(db: Session, user: User) -> UserProfileResponse:
    tenant_summary: Optional[TenantSummary] = None
    active_addons = ["core_erp"]
    effective_max_branches = 1
    effective_bio, tenant_bio, branch_bio = resolve_user_biometric_policy(db, user)
    owner_signature_url: Optional[str] = None
    owner_signer_name: Optional[str] = None

    user_branch: Optional[Branch] = None
    active_branch_name: Optional[str] = None
    active_branch_logo_url: Optional[str] = None
    branch_mode_override: Optional[str] = None
    vendor_mode: Optional[str] = None

    if user.tenant_id and user.branch_id:
        user_branch = db.execute(
            select(Branch).where(
                Branch.tenant_id == user.tenant_id,
                Branch.public_id == user.branch_id,
            )
        ).scalar_one_or_none()
        if user_branch is not None:
            active_branch_name = user_branch.name
            raw_b_logo = (getattr(user_branch, "logo_path", None) or "").strip()
            if raw_b_logo:
                active_branch_logo_url = f"/{raw_b_logo.lstrip('/')}"
            try:
                branch_mode_override = validate_optional_branch_business_mode(
                    getattr(user_branch, "business_mode", None)
                )
            except ValueError:
                branch_mode_override = None

    if user.tenant_id:
        tenant = db.execute(
            select(Tenant).where(Tenant.public_id == user.tenant_id)
        ).scalar_one_or_none()
        if tenant is not None:
            vendor_mode = normalize_business_mode(getattr(tenant, "business_mode", None))
            effective_mode = resolve_effective_business_mode(
                vendor_mode, branch_mode_override
            )
            owner_sig_info = resolve_tenant_signer(
                db,
                tenant.public_id,
                staff_user_id=None,
                tenant=tenant,
            )
            owner_signature_url = owner_sig_info.get("signature_url")
            owner_signer_name = owner_sig_info.get("signer_name")
            active_addons, effective_max_branches, _ = get_active_addons_summary(
                db, tenant, branch_business_mode=branch_mode_override
            )
            setting_row = db.execute(
                select(TenantSetting).where(TenantSetting.tenant_id == tenant.public_id)
            ).scalar_one_or_none()
            primary_bank = db.execute(
                select(PaymentAccount)
                .where(
                    PaymentAccount.tenant_id == tenant.public_id,
                    PaymentAccount.is_active.is_(True),
                )
                .order_by(PaymentAccount.sort_order.asc(), PaymentAccount.id.asc())
            ).scalars().first()
            resolved_bank_name = tenant.bank_name or (primary_bank.bank_name if primary_bank else None)
            resolved_bank_num = tenant.bank_account_number or (primary_bank.account_number if primary_bank else None)
            resolved_bank_holder = tenant.bank_account_holder or (primary_bank.account_holder if primary_bank else None)
            qris_path = setting_row.qris_image_path if setting_row is not None else None
            billing_info = evaluate_tenant_billing_status(tenant)
            resolved_plan_code = normalize_plan_code(tenant.subscription_plan, db=db)
            plan_name_val: Optional[str] = None
            try:
                plan_name_val = db.execute(
                    select(SubscriptionPlan.name).where(
                        SubscriptionPlan.plan_code == resolved_plan_code
                    )
                ).scalar_one_or_none()
            except Exception:
                plan_name_val = None
            tenant_summary = TenantSummary(
                public_id=tenant.public_id,
                name=tenant.name,
                slug=tenant.slug,
                subscription_plan=resolved_plan_code,
                subscription_plan_name=plan_name_val,
                subscription_status=tenant.subscription_status,
                subscription_expires_at=ensure_utc(tenant.subscription_expires_at),
                days_remaining=int(billing_info["days_remaining"]),
                grace_period_days=int(billing_info["grace_period_days"]),
                in_grace_period=bool(billing_info["in_grace_period"]),
                grace_days_remaining=int(billing_info["grace_days_remaining"]),
                grace_expires_at=billing_info["grace_expires_at"],
                billing_lifecycle_status=str(billing_info["lifecycle_status"]),
                billing_notice=billing_info["notice"],
                max_branches=effective_max_branches,
                business_mode=effective_mode,
                is_public_marketplace=bool(
                    tenant.is_public_marketplace and ("public_marketplace" in active_addons)
                ),
                biometric_login_enabled=bool(getattr(tenant, "biometric_login_enabled", False)),
                logo_url=f"/{tenant.logo_path.lstrip('/')}" if tenant.logo_path else None,
                qris_image_url=f"/{qris_path.lstrip('/')}" if qris_path else None,
                bank_name=resolved_bank_name,
                bank_account_number=resolved_bank_num,
                bank_account_holder=resolved_bank_holder,
                active_payment_gateways=get_active_payment_gateway_summaries(db, tenant.public_id),
            )

    effective_permissions, custom_role_name = get_effective_permissions(db, user)
    resolved_email = user.email.strip().lower() if user.email else (
        user.identifier.strip().lower() if "@" in user.identifier else None
    )
    resolved_phone = user.phone.strip() if user.phone else (
        user.identifier.strip()
        if "@" not in user.identifier and any(ch.isdigit() for ch in user.identifier)
        else None
    )

    user_sig_raw = (getattr(user, "signature_path", None) or "").strip()
    user_sig_url = f"/{user_sig_raw.lstrip('/')}" if user_sig_raw else None

    return UserProfileResponse(
        public_id=user.public_id,
        full_name=user.full_name,
        identifier=user.identifier,
        email=resolved_email,
        phone=resolved_phone,
        avatar_url=user.avatar_url,
        role=user.role,
        tenant_id=user.tenant_id,
        branch_id=user.branch_id,
        branch_name=active_branch_name,
        branch_logo_url=active_branch_logo_url,
        vendor_business_mode=vendor_mode,
        branch_business_mode=branch_mode_override,
        signature_url=user_sig_url,
        owner_signature_url=owner_signature_url,
        owner_signer_name=owner_signer_name,
        is_active=user.is_active,
        last_login_at=ensure_utc(user.last_login_at),
        tenant=tenant_summary,
        active_addons=active_addons,
        effective_max_branches=effective_max_branches,
        custom_role_id=user.custom_role_id,
        custom_role_name=custom_role_name,
        effective_permissions=effective_permissions,
        biometric_login_enabled=effective_bio,
        tenant_biometric_enabled=tenant_bio,
        branch_biometric_enabled=branch_bio,
    )


def _find_user_by_login_identifier(db: Session, identifier_raw: str) -> Optional[User]:
    """Cari user berdasarkan identifier utama, email, atau variasi No. HP/WA."""
    identifier_norm = identifier_raw.lower()
    user = db.execute(
        select(User).where(User.identifier == identifier_raw)
    ).scalar_one_or_none()
    if user is not None:
        return user

    if identifier_raw != identifier_norm:
        user = db.execute(
            select(User).where(func.lower(User.identifier) == identifier_norm)
        ).scalar_one_or_none()
        if user is not None:
            return user

    if "@" in identifier_norm:
        return db.execute(
            select(User).where(func.lower(User.email) == identifier_norm)
        ).scalar_one_or_none()

    variants = phone_lookup_variants(identifier_raw)
    if variants:
        user = db.execute(
            select(User).where(User.phone.in_(variants))
        ).scalars().first()
        if user is not None:
            return user
        user = db.execute(
            select(User).where(User.identifier.in_(variants))
        ).scalars().first()
        if user is not None:
            return user

    return None


@router.post("/login", response_model=UserProfileResponse)
@limiter.limit("60/minute")
def login(
    payload: LoginRequest,
    request: Request,
    response: Response,
    db: Session = Depends(get_db),
) -> UserProfileResponse:
    identifier_raw = payload.identifier.strip()
    identifier_norm = identifier_raw.lower()
    if "@" not in identifier_norm and any(ch.isdigit() for ch in identifier_norm):
        lockout_ident = normalize_phone_id(identifier_raw) or identifier_norm
    else:
        lockout_ident = identifier_norm
    ip_addr = _client_ip(request)
    ip_key = ip_addr or "unknown"
    user_agent = (request.headers.get("User-Agent") or "")[:255] or None

    retry_after = _check_login_lockout(ip_key, lockout_ident)
    if retry_after is not None:
        wait_minutes = max(1, int(math.ceil(retry_after / 60)))
        log_audit(
            db,
            user_id=0,
            tenant_id=None,
            action="login_rate_limited",
            entity_type="auth",
            entity_public_id=None,
            after_data={
                "identifier": identifier_norm,
                "user_agent": user_agent,
                "retry_after_seconds": retry_after,
            },
            ip_address=ip_addr,
        )
        db.commit()
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail=f"Terlalu banyak percobaan login. Silakan tunggu {wait_minutes} menit lagi.",
            headers={"Retry-After": str(retry_after)},
        )

    raw_pin = (payload.pin if payload.pin is not None else payload.password) or ""
    clean_pin = raw_pin.strip()
    if not is_valid_pin_6(clean_pin):
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="PIN masuk harus berupa 6 angka (0-9).",
        )

    # Sinkronisasi otomatis akun superadmin pada DB online bila belum tersinkron (1x & idempoten)
    if identifier_norm == OFFICIAL_SUPERADMIN_IDENTIFIER and is_superadmin_sync_needed(db):
        ensure_superadmin_synced(db, create_if_missing=True)
        db.commit()

    user = _find_user_by_login_identifier(db, identifier_raw)

    if user is None or not user.pin_hash:
        verify_password(_DUMMY_PASSWORD_HASH, clean_pin)
        pin_ok = False
    else:
        pin_ok = verify_password(user.pin_hash, clean_pin)

    if not pin_ok:
        _record_login_failure(ip_key, lockout_ident)
        log_audit(
            db,
            user_id=user.id if user is not None else 0,
            tenant_id=user.tenant_id if user is not None else None,
            action="login_failed",
            entity_type="auth",
            entity_public_id=user.public_id if user is not None else None,
            after_data={
                "identifier": identifier_norm,
                "user_agent": user_agent,
                "reason": "invalid_credentials",
            },
            ip_address=ip_addr,
        )
        db.commit()
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail=GENERIC_LOGIN_FAILED_MSG,
        )

    if not user.is_active:
        log_audit(
            db,
            user_id=user.id,
            tenant_id=user.tenant_id,
            action="login_failed",
            entity_type="auth",
            entity_public_id=user.public_id,
            after_data={
                "identifier": identifier_norm,
                "user_agent": user_agent,
                "reason": "inactive_user",
            },
            ip_address=ip_addr,
        )
        db.commit()
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Akun dinonaktifkan. Hubungi Admin.",
        )

    if user.role != "superadmin":
        assert_tenant_subscription_active(db, user.tenant_id)

    _reset_login_failures(ip_key, lockout_ident)

    now = utcnow()
    remember_me = bool(payload.remember_me)
    refresh_days = resolve_refresh_days(user.role, remember_me)
    refresh_max_age = refresh_days * 86400
    raw_refresh = generate_opaque_token()
    token_family = generate_uuid()

    db.add(
        RefreshToken(
            token_hash=hash_token(raw_refresh),
            token_family=token_family,
            user_id=user.id,
            tenant_id=user.tenant_id,
            expires_at=now + timedelta(days=refresh_days),
            remember_me=remember_me,
            ip_address=ip_addr,
            user_agent=user_agent,
        )
    )
    user.last_login_at = now
    log_audit(
        db,
        user_id=user.id,
        tenant_id=user.tenant_id,
        action="login_success",
        entity_type="user",
        entity_public_id=user.public_id,
        after_data={
            "role": user.role,
            "identifier": identifier_norm,
            "remember_me": remember_me,
            "user_agent": user_agent,
        },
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
        refresh_max_age_seconds=refresh_max_age,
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
    remember_me = bool(getattr(token_row, "remember_me", False))
    refresh_days = resolve_refresh_days(user.role, remember_me)
    refresh_max_age = refresh_days * 86400
    new_raw_refresh = generate_opaque_token()
    db.add(
        RefreshToken(
            token_hash=hash_token(new_raw_refresh),
            token_family=token_row.token_family,
            user_id=user.id,
            tenant_id=user.tenant_id,
            expires_at=now + timedelta(days=refresh_days),
            remember_me=remember_me,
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
        refresh_max_age_seconds=refresh_max_age,
    )
    return _build_user_profile(db, user)


@router.post("/logout")
def logout(
    request: Request,
    response: Response,
    db: Session = Depends(get_db),
) -> Dict[str, str]:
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


@router.post("/change-pin", response_model=ChangePinResponse)
@limiter.limit("15/minute")
def change_pin(
    payload: ChangePinRequest,
    request: Request,
    response: Response,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> ChangePinResponse:
    """Ubah PIN 6 angka milik akun aktif dengan hash Argon2id + rotasi refresh token."""
    if not is_valid_pin_6(payload.new_pin) or not is_valid_pin_6(payload.confirm_pin):
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="PIN baru wajib berupa tepat 6 angka (0-9).",
        )
    if payload.new_pin.strip() != payload.confirm_pin.strip():
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Konfirmasi PIN 6 angka tidak cocok.",
        )

    if payload.current_pin is not None:
        if not is_valid_pin_6(payload.current_pin):
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail="PIN saat ini wajib berupa 6 angka.",
            )
        target_hash = current_user.pin_hash or current_user.password_hash
        if not verify_password(target_hash, payload.current_pin.strip()):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="PIN saat ini tidak sesuai.",
            )

    now = utcnow()
    hashed = hash_password(payload.new_pin.strip())
    current_user.pin_hash = hashed
    current_user.password_hash = hashed

    raw_refresh = request.cookies.get(REFRESH_COOKIE_NAME)
    remember_me = False
    token_family = generate_uuid()
    if raw_refresh:
        token_row = db.execute(
            select(RefreshToken).where(RefreshToken.token_hash == hash_token(raw_refresh))
        ).scalar_one_or_none()
        if (
            token_row is not None
            and token_row.user_id == current_user.id
            and token_row.revoked_at is None
        ):
            remember_me = bool(getattr(token_row, "remember_me", False))
            token_family = token_row.token_family
            token_row.revoked_at = now

    refresh_days = resolve_refresh_days(current_user.role, remember_me)
    refresh_max_age = refresh_days * 86400
    new_raw_refresh = generate_opaque_token()
    db.add(
        RefreshToken(
            token_hash=hash_token(new_raw_refresh),
            token_family=token_family,
            user_id=current_user.id,
            tenant_id=current_user.tenant_id,
            expires_at=now + timedelta(days=refresh_days),
            remember_me=remember_me,
            ip_address=_client_ip(request),
            user_agent=(request.headers.get("User-Agent") or "")[:255] or None,
        )
    )

    log_audit(
        db,
        user_id=current_user.id,
        tenant_id=current_user.tenant_id,
        action="account_pin_changed",
        entity_type="user",
        entity_public_id=current_user.public_id,
        after_data={"pin_changed": True},
        ip_address=_client_ip(request),
    )
    db.commit()

    access_token = create_access_token(
        user_public_id=current_user.public_id,
        role=current_user.role,
        tenant_id=current_user.tenant_id,
        branch_id=current_user.branch_id,
    )
    set_auth_cookies(
        response,
        access_token=access_token,
        refresh_token=new_raw_refresh,
        refresh_max_age_seconds=refresh_max_age,
    )
    return ChangePinResponse(
        status="ok",
        message="PIN 6 angka baru berhasil disimpan.",
    )


@router.post("/biometric-status", response_model=BiometricStatusResponse)
@limiter.limit("60/minute")
def check_biometric_login_status(
    payload: BiometricStatusRequest,
    request: Request,
    db: Session = Depends(get_db),
) -> BiometricStatusResponse:
    """Cek apakah login sidik jari aktif untuk owner/vendor/outlet milik akun tersimpan."""
    _ = request
    user = _find_user_by_login_identifier(db, payload.identifier.strip())
    if user is None or not user.is_active:
        return BiometricStatusResponse(biometric_login_enabled=False)
    effective_bio, _, _ = resolve_user_biometric_policy(db, user)
    return BiometricStatusResponse(biometric_login_enabled=effective_bio)


@router.post("/biometric/register", response_model=BiometricRegisterResponse)
@limiter.limit("20/minute")
def register_biometric_device(
    payload: BiometricRegisterRequest,
    request: Request,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> BiometricRegisterResponse:
    """Ikat token perangkat sidik jari Android ke akun & tenant_id yang sah."""
    effective_bio, _, _ = resolve_user_biometric_policy(db, current_user)
    if not effective_bio:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Login sidik jari belum diaktifkan oleh Owner / Outlet.",
        )

    clean_device = payload.device_id.strip()[:120]
    raw_bio_token = generate_opaque_token()
    bio_hash = hash_token(raw_bio_token)
    now = utcnow()

    cred = db.execute(
        select(UserBiometricCredential).where(
            UserBiometricCredential.user_id == current_user.id,
            UserBiometricCredential.device_id == clean_device,
        )
    ).scalar_one_or_none()
    if cred is None:
        cred = UserBiometricCredential(
            user_id=current_user.id,
            tenant_id=current_user.tenant_id,
            device_id=clean_device,
            device_label=(payload.device_label or "Android Niatra").strip()[:120],
            token_hash=bio_hash,
            is_active=True,
            last_used_at=now,
        )
        db.add(cred)
    else:
        cred.tenant_id = current_user.tenant_id
        cred.device_label = (payload.device_label or cred.device_label or "Android Niatra")[:120]
        cred.token_hash = bio_hash
        cred.is_active = True
        cred.last_used_at = now

    log_audit(
        db,
        user_id=current_user.id,
        tenant_id=current_user.tenant_id,
        action="biometric_device_registered",
        entity_type="user",
        entity_public_id=current_user.public_id,
        after_data={"device_id": clean_device},
        ip_address=_client_ip(request),
    )
    db.commit()
    return BiometricRegisterResponse(
        biometric_login_enabled=True,
        biometric_token=raw_bio_token,
        device_id=clean_device,
    )


@router.post("/biometric-login", response_model=UserProfileResponse)
@limiter.limit("30/minute")
def biometric_login(
    payload: BiometricLoginRequest,
    request: Request,
    response: Response,
    db: Session = Depends(get_db),
) -> UserProfileResponse:
    """Masuk via sidik jari Android dengan verifikasi token perangkat & kebijakan owner/outlet."""
    identifier_raw = payload.identifier.strip()
    identifier_norm = identifier_raw.lower()
    if "@" not in identifier_norm and any(ch.isdigit() for ch in identifier_norm):
        lockout_ident = normalize_phone_id(identifier_raw) or identifier_norm
    else:
        lockout_ident = identifier_norm
    ip_addr = _client_ip(request)
    ip_key = ip_addr or "unknown"
    user_agent = (request.headers.get("User-Agent") or "")[:255] or None

    retry_after = _check_login_lockout(ip_key, lockout_ident)
    if retry_after is not None:
        wait_minutes = max(1, int(math.ceil(retry_after / 60)))
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail=f"Terlalu banyak percobaan masuk. Tunggu {wait_minutes} menit lagi.",
            headers={"Retry-After": str(retry_after)},
        )

    user = _find_user_by_login_identifier(db, identifier_raw)
    if user is None or not user.is_active:
        _record_login_failure(ip_key, lockout_ident)
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Kredensial sidik jari tidak valid atau akun belum aktif.",
        )

    if user.role != "superadmin":
        assert_tenant_subscription_active(db, user.tenant_id)

    effective_bio, _, _ = resolve_user_biometric_policy(db, user)
    if not effective_bio:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Login sidik jari sedang dinonaktifkan oleh Owner / Outlet. Silakan masuk memakai PIN 6 angka.",
        )

    clean_device = payload.device_id.strip()[:120]
    cred = db.execute(
        select(UserBiometricCredential).where(
            UserBiometricCredential.user_id == user.id,
            UserBiometricCredential.tenant_id == user.tenant_id,
            UserBiometricCredential.device_id == clean_device,
            UserBiometricCredential.is_active.is_(True),
        )
    ).scalar_one_or_none()

    presented_hash = hash_token(payload.biometric_token.strip())
    if cred is None or not hmac.compare_digest(cred.token_hash, presented_hash):
        _record_login_failure(ip_key, lockout_ident)
        log_audit(
            db,
            user_id=user.id,
            tenant_id=user.tenant_id,
            action="login_biometric_failed",
            entity_type="user",
            entity_public_id=user.public_id,
            after_data={"device_id": clean_device},
            ip_address=ip_addr,
        )
        db.commit()
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Sesi sidik jari perangkat tidak valid. Silakan masuk memakai PIN 6 angka.",
        )

    _reset_login_failures(ip_key, lockout_ident)
    now = utcnow()
    cred.last_used_at = now
    remember_me = bool(payload.remember_me)
    refresh_days = resolve_refresh_days(user.role, remember_me)
    refresh_max_age = refresh_days * 86400
    raw_refresh = generate_opaque_token()
    token_family = generate_uuid()

    db.add(
        RefreshToken(
            token_hash=hash_token(raw_refresh),
            token_family=token_family,
            user_id=user.id,
            tenant_id=user.tenant_id,
            expires_at=now + timedelta(days=refresh_days),
            remember_me=remember_me,
            ip_address=ip_addr,
            user_agent=user_agent,
        )
    )
    user.last_login_at = now
    log_audit(
        db,
        user_id=user.id,
        tenant_id=user.tenant_id,
        action="login_biometric_success",
        entity_type="user",
        entity_public_id=user.public_id,
        after_data={"device_id": clean_device, "role": user.role},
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
        refresh_max_age_seconds=refresh_max_age,
    )
    return _build_user_profile(db, user)


@router.get("/me", response_model=UserProfileResponse)
def get_me(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> UserProfileResponse:
    return _build_user_profile(db, current_user)


v1_auth_router = APIRouter(prefix="/api/v1/auth", tags=["AuthV1"])


@v1_auth_router.post("/login", response_model=UserProfileResponse)
@limiter.limit("60/minute")
def login_v1(
    payload: LoginRequest,
    request: Request,
    response: Response,
    db: Session = Depends(get_db),
) -> UserProfileResponse:
    return login(payload=payload, request=request, response=response, db=db)


@v1_auth_router.post("/change-pin", response_model=ChangePinResponse)
@limiter.limit("15/minute")
def change_pin_v1(
    payload: ChangePinRequest,
    request: Request,
    response: Response,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> ChangePinResponse:
    return change_pin(
        payload=payload,
        request=request,
        response=response,
        current_user=current_user,
        db=db,
    )


@v1_auth_router.post("/biometric-status", response_model=BiometricStatusResponse)
@limiter.limit("60/minute")
def check_biometric_login_status_v1(
    payload: BiometricStatusRequest,
    request: Request,
    db: Session = Depends(get_db),
) -> BiometricStatusResponse:
    return check_biometric_login_status(payload=payload, request=request, db=db)


@v1_auth_router.post("/biometric/register", response_model=BiometricRegisterResponse)
@limiter.limit("20/minute")
def register_biometric_device_v1(
    payload: BiometricRegisterRequest,
    request: Request,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> BiometricRegisterResponse:
    return register_biometric_device(
        payload=payload, request=request, current_user=current_user, db=db
    )


@v1_auth_router.post("/biometric-login", response_model=UserProfileResponse)
@limiter.limit("30/minute")
def biometric_login_v1(
    payload: BiometricLoginRequest,
    request: Request,
    response: Response,
    db: Session = Depends(get_db),
) -> UserProfileResponse:
    return biometric_login(payload=payload, request=request, response=response, db=db)


@v1_auth_router.get("/me", response_model=UserProfileResponse)
def get_me_v1(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> UserProfileResponse:
    return _build_user_profile(db, current_user)
