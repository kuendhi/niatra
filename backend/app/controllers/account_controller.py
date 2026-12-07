from datetime import timedelta
import re
from typing import Optional

from fastapi import APIRouter, Depends, File, HTTPException, Request, Response, UploadFile, status
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from app.controllers.auth_controller import (
    DEFAULT_REFRESH_DAYS,
    REMEMBER_ME_REFRESH_DAYS,
    _build_user_profile,
    _client_ip,
)
from app.core.database import generate_uuid, get_db
from app.middlewares.auth_guard import (
    REFRESH_COOKIE_NAME,
    get_current_user,
    set_auth_cookies,
)
from app.middlewares.security import limiter
from app.models.refresh_token import RefreshToken
from app.models.tenant import Tenant
from app.models.user import User
from app.schemas.account_schema import (
    AccountPasswordResponse,
    AccountPasswordUpdateRequest,
    AccountProfileUpdateRequest,
    AvatarUploadResponse,
)
from app.schemas.auth_schema import UserProfileResponse
from app.schemas.settings_schema import SignatureBase64UploadRequest
from app.services.audit_service import log_audit
from app.services.media_service import (
    MAX_AVATAR_RAW_BYTES,
    delete_uploaded_media_file,
    save_signature_base64,
    validate_and_save_avatar_webp,
)
from app.services.security_utils import (
    create_access_token,
    generate_opaque_token,
    hash_password,
    hash_token,
    is_valid_pin_6,
    normalize_phone_id,
    phone_lookup_variants,
    utcnow,
    verify_password,
)

router = APIRouter(prefix="/api/v1/account", tags=["Account"])

EMAIL_REGEX = re.compile(r"^[a-z0-9._%+\-]+@[a-z0-9.\-]+\.[a-z]{2,}$", re.IGNORECASE)


@router.put("/profile", response_model=UserProfileResponse)
def update_account_profile(
    payload: AccountProfileUpdateRequest,
    request: Request,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> UserProfileResponse:
    """Ubah nama, email login, & No. HP/WA milik current_user dengan validasi sandi jika kredensial berubah."""
    full_name_clean = payload.full_name.strip()
    if len(full_name_clean) < 2 or len(full_name_clean) > 120:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Nama lengkap harus terdiri dari 2 sampai 120 karakter.",
        )

    email_clean = payload.email.strip().lower()
    if not EMAIL_REGEX.match(email_clean):
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Format email login tidak valid.",
        )

    phone_clean: Optional[str] = None
    if payload.phone is not None and payload.phone.strip():
        normalized = normalize_phone_id(payload.phone)
        if not normalized or not normalized.isdigit() or not (9 <= len(normalized) <= 16):
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail="Nomor HP/WA harus berupa 9 sampai 16 digit angka yang valid.",
            )
        phone_clean = normalized

    curr_email = (
        current_user.email.strip().lower()
        if current_user.email
        else (current_user.identifier.strip().lower() if "@" in current_user.identifier else "")
    )
    curr_phone = (
        normalize_phone_id(current_user.phone)
        if current_user.phone
        else (
            normalize_phone_id(current_user.identifier)
            if "@" not in current_user.identifier and any(ch.isdigit() for ch in current_user.identifier)
            else None
        )
    )

    email_changed = email_clean != curr_email
    phone_changed = (phone_clean or None) != (curr_phone or None)

    if (email_changed or phone_changed) and payload.current_password:
        cred_hash = current_user.pin_hash or current_user.password_hash
        if not verify_password(cred_hash, payload.current_password):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="PIN 6 angka saat ini tidak sesuai.",
            )

    existing_email_owner = db.execute(
        select(User).where(
            User.id != current_user.id,
            or_(
                func.lower(User.email) == email_clean,
                func.lower(User.identifier) == email_clean,
            ),
        )
    ).scalars().first()
    if existing_email_owner is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Email login sudah digunakan oleh akun lain.",
        )

    if phone_clean:
        variants = phone_lookup_variants(phone_clean)
        existing_phone_owner = db.execute(
            select(User).where(
                User.id != current_user.id,
                or_(
                    User.phone.in_(variants),
                    User.identifier.in_(variants),
                ),
            )
        ).scalars().first()
        if existing_phone_owner is not None:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="Nomor HP/WA sudah digunakan oleh akun lain.",
            )

    before_data = {
        "full_name": current_user.full_name,
        "email": curr_email or None,
        "phone": curr_phone,
        "identifier": current_user.identifier,
    }

    current_user.full_name = full_name_clean
    current_user.email = email_clean
    current_user.phone = phone_clean
    current_user.identifier = email_clean

    log_audit(
        db,
        user_id=current_user.id,
        tenant_id=current_user.tenant_id,
        action="account_profile_updated",
        entity_type="user",
        entity_public_id=current_user.public_id,
        before_data=before_data,
        after_data={
            "full_name": current_user.full_name,
            "email": current_user.email,
            "phone": current_user.phone,
            "identifier": current_user.identifier,
        },
        ip_address=_client_ip(request),
    )
    db.commit()
    db.refresh(current_user)
    return _build_user_profile(db, current_user)


@router.post("/avatar", response_model=AvatarUploadResponse)
async def upload_account_avatar(
    request: Request,
    file: UploadFile = File(...),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> AvatarUploadResponse:
    """Unggah & kompres foto profil akun ke WebP (< 150 KB, maks 512x512px)."""
    raw_bytes = await file.read(MAX_AVATAR_RAW_BYTES + 1)
    owner_folder = current_user.tenant_id or f"system-{current_user.public_id}"
    rel_path = validate_and_save_avatar_webp(raw_bytes, owner_folder)
    new_avatar_url = f"/{rel_path}"

    old_avatar_url = current_user.avatar_url
    current_user.avatar_url = new_avatar_url

    log_audit(
        db,
        user_id=current_user.id,
        tenant_id=current_user.tenant_id,
        action="account_avatar_updated",
        entity_type="user",
        entity_public_id=current_user.public_id,
        before_data={"avatar_url": old_avatar_url},
        after_data={"avatar_url": new_avatar_url},
        ip_address=_client_ip(request),
    )
    db.commit()

    if old_avatar_url and old_avatar_url != new_avatar_url:
        delete_uploaded_media_file(old_avatar_url)

    return AvatarUploadResponse(avatar_url=new_avatar_url)


@router.delete("/avatar", response_model=AvatarUploadResponse)
def delete_account_avatar(
    request: Request,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> AvatarUploadResponse:
    """Hapus foto profil akun kustom dan kembalikan ke inisial default."""
    old_avatar_url = current_user.avatar_url
    current_user.avatar_url = None

    log_audit(
        db,
        user_id=current_user.id,
        tenant_id=current_user.tenant_id,
        action="account_avatar_deleted",
        entity_type="user",
        entity_public_id=current_user.public_id,
        before_data={"avatar_url": old_avatar_url},
        after_data={"avatar_url": None},
        ip_address=_client_ip(request),
    )
    db.commit()

    if old_avatar_url:
        delete_uploaded_media_file(old_avatar_url)

    return AvatarUploadResponse(avatar_url=None)


@router.post("/signature/draw", response_model=UserProfileResponse)
def draw_own_signature(
    payload: SignatureBase64UploadRequest,
    request: Request,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> UserProfileResponse:
    """Simpan tanda tangan basah akun yang sedang login (sinkron ke owner bila role=owner)."""
    if not current_user.tenant_id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Akun tidak terhubung ke outlet/vendor mana pun.",
        )
    new_path = save_signature_base64(payload.image_data_url, current_user.tenant_id)
    old_sig = getattr(current_user, "signature_path", None)
    current_user.signature_path = new_path
    old_owner_sig: Optional[str] = None
    if current_user.role == "owner":
        tenant = db.execute(
            select(Tenant).where(Tenant.public_id == current_user.tenant_id)
        ).scalar_one_or_none()
        if tenant is not None:
            old_owner_sig = getattr(tenant, "owner_signature_path", None)
            tenant.owner_signature_path = new_path

    log_audit(
        db,
        user_id=current_user.id,
        tenant_id=current_user.tenant_id,
        action="account_signature_updated",
        entity_type="user",
        entity_public_id=current_user.public_id,
        before_data={"signature_path": old_sig},
        after_data={"signature_path": new_path},
        ip_address=_client_ip(request),
    )
    db.commit()
    db.refresh(current_user)
    for stale in {old_sig, old_owner_sig}:
        if stale and stale != new_path:
            delete_uploaded_media_file(stale)
    return _build_user_profile(db, current_user)


@router.delete("/signature", response_model=UserProfileResponse)
def delete_own_signature(
    request: Request,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> UserProfileResponse:
    """Hapus tanda tangan basah akun yang sedang login."""
    if not current_user.tenant_id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Akun tidak terhubung ke outlet/vendor mana pun.",
        )
    old_sig = getattr(current_user, "signature_path", None)
    current_user.signature_path = None
    old_owner_sig: Optional[str] = None
    if current_user.role == "owner":
        tenant = db.execute(
            select(Tenant).where(Tenant.public_id == current_user.tenant_id)
        ).scalar_one_or_none()
        if tenant is not None:
            old_owner_sig = getattr(tenant, "owner_signature_path", None)
            tenant.owner_signature_path = None
    log_audit(
        db,
        user_id=current_user.id,
        tenant_id=current_user.tenant_id,
        action="account_signature_deleted",
        entity_type="user",
        entity_public_id=current_user.public_id,
        before_data={"signature_path": old_sig},
        after_data={"signature_path": None},
        ip_address=_client_ip(request),
    )
    db.commit()
    db.refresh(current_user)
    for stale in {old_sig, old_owner_sig}:
        if stale:
            delete_uploaded_media_file(stale)
    return _build_user_profile(db, current_user)


@router.put("/pin", response_model=AccountPasswordResponse)
@limiter.limit("15/minute")
def update_account_pin(
    payload: AccountPasswordUpdateRequest,
    request: Request,
    response: Response,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> AccountPasswordResponse:
    """Ubah PIN 6 angka milik current_user di dalam sesi JWT aktif + CSRF guard."""
    new_pin = (payload.new_pin if payload.new_pin is not None else payload.new_password or "").strip()
    confirm_pin = (
        payload.confirm_pin if payload.confirm_pin is not None else payload.confirm_password or ""
    ).strip()
    current_pin = (
        payload.current_pin if payload.current_pin is not None else payload.current_password
    )

    if not is_valid_pin_6(new_pin) or not is_valid_pin_6(confirm_pin):
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="PIN baru wajib berupa tepat 6 angka (0-9).",
        )
    if new_pin != confirm_pin:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Konfirmasi PIN 6 angka baru tidak cocok.",
        )
    if current_pin is not None:
        if not is_valid_pin_6(current_pin):
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail="PIN saat ini wajib berupa 6 angka.",
            )
        cred_hash = current_user.pin_hash or current_user.password_hash
        if not verify_password(cred_hash, current_pin.strip()):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="PIN saat ini tidak sesuai.",
            )

    now = utcnow()
    hashed = hash_password(new_pin)
    current_user.pin_hash = hashed
    current_user.password_hash = hashed

    # Rotasi refresh token aktif agar sesi berjalan tetap valid dengan cookie baru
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

    refresh_days = REMEMBER_ME_REFRESH_DAYS if remember_me else DEFAULT_REFRESH_DAYS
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
    return AccountPasswordResponse(
        status="ok",
        message="PIN 6 angka baru berhasil disimpan.",
    )


@router.put("/password", response_model=AccountPasswordResponse)
@limiter.limit("15/minute")
def update_account_password(
    payload: AccountPasswordUpdateRequest,
    request: Request,
    response: Response,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> AccountPasswordResponse:
    """Alias kompatibilitas untuk memperbarui PIN 6 angka akun."""
    return update_account_pin(
        payload=payload,
        request=request,
        response=response,
        current_user=current_user,
        db=db,
    )
