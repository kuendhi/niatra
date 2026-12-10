from typing import List, Optional

from fastapi import APIRouter, Depends, File, HTTPException, Query, Request, UploadFile, status
from sqlalchemy import select, update
from sqlalchemy.orm import Session

from app.core.crypto_vault import (
    encrypt_secret,
    is_masked_or_empty,
    mask_encrypted_secret,
)
from app.core.database import TenantScopedRepository, get_db
from app.middlewares.auth_guard import get_current_user, require_roles, require_tenant_user
from app.models.branch import Branch
from app.models.payment_account import PaymentAccount
from app.models.refresh_token import RefreshToken
from app.models.tenant import Tenant
from app.models.tenant_entitlement import TenantRole
from app.models.tenant_setting import (
    DEFAULT_RECEIPT_FOOTER,
    TenantSetting,
    normalize_universal_receipt_footer,
)
from app.models.user import User
from app.schemas.settings_schema import (
    ActivePaymentGatewaySummary,
    PaymentAccountCreateRequest,
    PaymentAccountResponse,
    PaymentAccountUpdateRequest,
    PosSettingsResponse,
    PosSettingsUpdateRequest,
    ProfileSettingsResponse,
    ProfileSettingsUpdateRequest,
    QrisBase64UploadRequest,
    SignatureBase64UploadRequest,
    TeamMemberCreateRequest,
    TeamMemberResponse,
    TeamMemberUpdateRequest,
    TenantAiConfigResponse,
    TenantAiConfigUpdateRequest,
)
from app.schemas.signature_schema import (
    SignatureOverviewResponse,
    SignatureQrTokenRequest,
    SignatureQrTokenResponse,
)
from app.services.signature_verification_service import (
    get_tenant_signature_overview,
    issue_signature_qr_token_for_document,
)
from app.services.ai_recap_service import resolve_tenant_ai_credentials
from app.services.audit_service import log_audit
from app.services.business_mode_service import normalize_business_mode
from app.services.entitlement_service import (
    get_effective_permissions,
    is_addon_enabled,
    is_tenant_marketplace_public_effective,
    require_active_addon_for_action_or_raise,
    require_active_addon_for_api_config,
)
from app.services.integration_tester import (
    get_active_payment_gateway_summaries,
    normalize_ai_model_name,
)
from app.services.media_service import (
    MAX_QRIS_RAW_BYTES,
    delete_uploaded_media_file,
    save_qris_base64,
    save_signature_base64,
    validate_and_save_branding_webp,
    validate_and_save_qris_webp,
    validate_and_save_signature_webp,
)
from app.services.pos_finance_helpers import require_user_tenant_id, resolve_tenant_signer
from app.services.security_utils import (
    ensure_utc,
    hash_password,
    is_valid_pin_6,
    slugify_name,
    utcnow,
)

router = APIRouter(prefix="/api/v1/settings", tags=["Settings"])


def _client_ip(request: Request) -> Optional[str]:
    forwarded = request.headers.get("X-Forwarded-For")
    if forwarded:
        return forwarded.split(",")[0].strip()[:45]
    return request.client.host[:45] if request.client else None


def _media_url(file_path: Optional[str]) -> Optional[str]:
    if not file_path:
        return None
    return f"/{file_path}"


def _get_primary_active_bank(db: Session, tenant_id: str) -> Optional[PaymentAccount]:
    return (
        db.execute(
            select(PaymentAccount)
            .where(
                PaymentAccount.tenant_id == tenant_id,
                PaymentAccount.is_active.is_(True),
            )
            .order_by(PaymentAccount.sort_order.asc(), PaymentAccount.id.asc())
        )
        .scalars()
        .first()
    )


def _sync_primary_bank_account(db: Session, tenant: Tenant) -> Optional[PaymentAccount]:
    """Sinkronkan info rekening utama di Tenant ke tabel payment_accounts agar muncul di POS/Invoice."""
    primary_bank = _get_primary_active_bank(db, tenant.public_id)
    b_name = (tenant.bank_name or "").strip()
    b_num = (tenant.bank_account_number or "").strip()
    b_holder = (tenant.bank_account_holder or "").strip() or tenant.name
    if b_name and b_num:
        if primary_bank is not None:
            primary_bank.bank_name = b_name
            primary_bank.account_number = b_num
            primary_bank.account_holder = b_holder
        else:
            primary_bank = PaymentAccount(
                tenant_id=tenant.public_id,
                bank_name=b_name,
                account_number=b_num,
                account_holder=b_holder,
                is_active=True,
                sort_order=0,
            )
            db.add(primary_bank)
    return primary_bank


def _to_profile_response(
    tenant: Tenant,
    setting: Optional[TenantSetting] = None,
    primary_bank: Optional[PaymentAccount] = None,
    active_payment_gateways: Optional[List[ActivePaymentGatewaySummary]] = None,
    db: Optional[Session] = None,
) -> ProfileSettingsResponse:
    qris_path = setting.qris_image_path if setting is not None else None
    owner_sig_url: Optional[str] = None
    owner_signer_name: Optional[str] = None
    if db is not None:
        signer = resolve_tenant_signer(db, tenant.public_id, staff_user_id=None, tenant=tenant)
        owner_sig_url = signer.get("signature_url")
        owner_signer_name = signer.get("signer_name")
    else:
        raw_owner_sig = (getattr(tenant, "owner_signature_path", None) or "").strip()
        owner_sig_url = f"/{raw_owner_sig.lstrip('/')}" if raw_owner_sig else None
        owner_signer_name = tenant.name
    effective_marketplace = (
        is_tenant_marketplace_public_effective(db, tenant.public_id)
        if db is not None
        else bool(tenant.is_public_marketplace)
    )
    return ProfileSettingsResponse(
        public_id=tenant.public_id,
        name=tenant.name,
        farm_address=tenant.farm_address or tenant.address,
        logo_path=tenant.logo_path,
        logo_url=_media_url(tenant.logo_path),
        qris_image_path=qris_path,
        qris_image_url=_media_url(qris_path),
        bank_name=tenant.bank_name or (primary_bank.bank_name if primary_bank else None),
        bank_account_number=tenant.bank_account_number
        or (primary_bank.account_number if primary_bank else None),
        bank_account_holder=tenant.bank_account_holder
        or (primary_bank.account_holder if primary_bank else None),
        is_public_marketplace=effective_marketplace,
        biometric_login_enabled=bool(getattr(tenant, "biometric_login_enabled", False)),
        store_slug=tenant.store_slug or tenant.slug,
        store_city=tenant.store_city or tenant.city,
        store_whatsapp=tenant.store_whatsapp or tenant.phone_wa,
        business_mode=normalize_business_mode(getattr(tenant, "business_mode", None)),
        owner_signature_url=owner_sig_url,
        owner_signer_name=owner_signer_name,
        active_payment_gateways=active_payment_gateways or [],
    )


def _get_or_create_pos_setting(db: Session, tenant_id: str) -> TenantSetting:
    setting = db.execute(
        select(TenantSetting).where(TenantSetting.tenant_id == tenant_id)
    ).scalar_one_or_none()
    if setting is None:
        setting = TenantSetting(
            tenant_id=tenant_id,
            receipt_footer_note=DEFAULT_RECEIPT_FOOTER,
        )
        db.add(setting)
        db.commit()
        db.refresh(setting)
    return setting


def _to_pos_response(setting: TenantSetting) -> PosSettingsResponse:
    return PosSettingsResponse(
        tax_enabled=setting.tax_enabled,
        tax_percent=setting.tax_percent,
        is_pkp=setting.is_pkp,
        npwp_number=setting.npwp_number,
        umkm_final_tax_enabled=setting.umkm_final_tax_enabled,
        umkm_final_tax_percent=setting.umkm_final_tax_percent,
        receipt_paper_size=setting.receipt_paper_size,
        receipt_show_logo=setting.receipt_show_logo,
        receipt_show_whatsapp=setting.receipt_show_whatsapp,
        receipt_header_note=setting.receipt_header_note,
        receipt_footer_note=normalize_universal_receipt_footer(setting.receipt_footer_note),
        pay_cash_enabled=setting.pay_cash_enabled,
        pay_transfer_enabled=setting.pay_transfer_enabled,
        pay_qris_enabled=setting.pay_qris_enabled,
        pay_tempo_enabled=setting.pay_tempo_enabled,
        qris_image_path=setting.qris_image_path,
        qris_image_url=_media_url(setting.qris_image_path),
        updated_at=ensure_utc(setting.updated_at),
    )


def _resolve_team_tenant_id(
    db: Session, current_user: User, tenant_id_param: Optional[str]
) -> str:
    if current_user.role == "superadmin":
        if not tenant_id_param:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Parameter tenant_id wajib diisi untuk Super Admin.",
            )
        exists = db.execute(
            select(Tenant.public_id).where(Tenant.public_id == tenant_id_param)
        ).scalar_one_or_none()
        if exists is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Tenant tidak ditemukan.",
            )
        return tenant_id_param

    if not current_user.tenant_id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Akun tidak terhubung ke tenant farm mana pun.",
        )
    return current_user.tenant_id


def _to_team_response(
    user: User,
    branch_name_map: dict,
    role_name_map: Optional[dict] = None,
) -> TeamMemberResponse:
    r_map = role_name_map or {}
    raw_sig = (getattr(user, "signature_path", None) or "").strip()
    return TeamMemberResponse(
        public_id=user.public_id,
        full_name=user.full_name,
        identifier=user.identifier,
        role=user.role,
        branch_id=user.branch_id,
        branch_name=branch_name_map.get(user.branch_id) if user.branch_id else None,
        custom_role_id=user.custom_role_id,
        custom_role_name=r_map.get(user.custom_role_id) if user.custom_role_id else None,
        signature_url=f"/{raw_sig.lstrip('/')}" if raw_sig else None,
        is_active=user.is_active,
        last_login_at=ensure_utc(user.last_login_at),
        created_at=ensure_utc(user.created_at),
    )


def _validate_custom_role(
    db: Session, tenant_id: str, custom_role_id: int
) -> TenantRole:
    role_row = db.execute(
        select(TenantRole).where(
            TenantRole.id == custom_role_id,
            TenantRole.tenant_id == tenant_id,
        )
    ).scalar_one_or_none()
    if role_row is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Peran kustom tidak ditemukan pada farm ini.",
        )
    if role_row.is_system_owner:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Peran Owner terkunci tidak dapat diberikan ke akun staf.",
        )
    return role_row


# --- 1. Profil Farm, Marketplace & Logo ---


@router.get("/profile", response_model=ProfileSettingsResponse)
def get_profile_settings(
    current_user: User = Depends(require_tenant_user("owner", "branch_admin", "staff")),
    db: Session = Depends(get_db),
) -> ProfileSettingsResponse:
    tenant = db.execute(
        select(Tenant).where(Tenant.public_id == current_user.tenant_id)
    ).scalar_one_or_none()
    if tenant is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Farm tidak ditemukan.")
    setting = _get_or_create_pos_setting(db, current_user.tenant_id)
    primary_bank = _get_primary_active_bank(db, current_user.tenant_id)
    gateways = get_active_payment_gateway_summaries(db, current_user.tenant_id)
    return _to_profile_response(
        tenant, setting=setting, primary_bank=primary_bank, active_payment_gateways=gateways, db=db
    )


@router.put("/profile", response_model=ProfileSettingsResponse)
def update_profile_settings(
    payload: ProfileSettingsUpdateRequest,
    request: Request,
    current_user: User = Depends(require_tenant_user("owner")),
    db: Session = Depends(get_db),
) -> ProfileSettingsResponse:
    tenant = db.execute(
        select(Tenant).where(Tenant.public_id == current_user.tenant_id)
    ).scalar_one_or_none()
    if tenant is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Farm tidak ditemukan.")

    before_data = {
        "name": tenant.name,
        "farm_address": tenant.farm_address or tenant.address,
        "bank_name": tenant.bank_name,
        "bank_account_number": tenant.bank_account_number,
        "bank_account_holder": tenant.bank_account_holder,
        "is_public_marketplace": tenant.is_public_marketplace,
        "biometric_login_enabled": bool(getattr(tenant, "biometric_login_enabled", False)),
        "store_slug": tenant.store_slug,
        "store_city": tenant.store_city,
        "store_whatsapp": tenant.store_whatsapp,
    }

    if payload.name is not None:
        tenant.name = payload.name.strip()
    if payload.farm_address is not None:
        cleaned_addr = payload.farm_address.strip() or None
        tenant.farm_address = cleaned_addr
        tenant.address = cleaned_addr
    if payload.bank_name is not None:
        tenant.bank_name = payload.bank_name.strip() or None
    if payload.bank_account_number is not None:
        tenant.bank_account_number = payload.bank_account_number.strip() or None
    if payload.bank_account_holder is not None:
        tenant.bank_account_holder = payload.bank_account_holder.strip() or None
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
    if payload.biometric_login_enabled is not None:
        tenant.biometric_login_enabled = payload.biometric_login_enabled
    if payload.store_slug is not None:
        clean_slug = slugify_name(payload.store_slug)[:100]
        conflict = db.execute(
            select(Tenant).where(
                Tenant.store_slug == clean_slug,
                Tenant.public_id != tenant.public_id,
            )
        ).scalar_one_or_none()
        if conflict is not None:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="Slug toko sudah digunakan farm lain.",
            )
        tenant.store_slug = clean_slug
    if payload.store_city is not None:
        cleaned_city = payload.store_city.strip() or None
        tenant.store_city = cleaned_city
        tenant.city = cleaned_city
    if payload.store_whatsapp is not None:
        cleaned_wa = payload.store_whatsapp.strip() or None
        tenant.store_whatsapp = cleaned_wa
        tenant.phone_wa = cleaned_wa

    if (
        payload.bank_name is not None
        or payload.bank_account_number is not None
        or payload.bank_account_holder is not None
    ):
        _sync_primary_bank_account(db, tenant)

    after_data = {
        "name": tenant.name,
        "farm_address": tenant.farm_address,
        "bank_name": tenant.bank_name,
        "bank_account_number": tenant.bank_account_number,
        "bank_account_holder": tenant.bank_account_holder,
        "is_public_marketplace": tenant.is_public_marketplace,
        "biometric_login_enabled": bool(getattr(tenant, "biometric_login_enabled", False)),
        "store_slug": tenant.store_slug,
        "store_city": tenant.store_city,
        "store_whatsapp": tenant.store_whatsapp,
    }
    log_audit(
        db,
        user_id=current_user.id,
        tenant_id=current_user.tenant_id,
        action="SETTINGS_PROFILE_UPDATE",
        entity_type="tenant",
        entity_public_id=tenant.public_id,
        before_data=before_data,
        after_data=after_data,
        ip_address=_client_ip(request),
    )
    db.commit()
    db.refresh(tenant)
    setting = _get_or_create_pos_setting(db, current_user.tenant_id)
    primary_bank = _get_primary_active_bank(db, current_user.tenant_id)
    gateways = get_active_payment_gateway_summaries(db, current_user.tenant_id)
    return _to_profile_response(
        tenant, setting=setting, primary_bank=primary_bank, active_payment_gateways=gateways, db=db
    )


@router.post("/logo", response_model=ProfileSettingsResponse)
async def upload_farm_logo(
    request: Request,
    file: UploadFile = File(...),
    current_user: User = Depends(require_tenant_user("owner")),
    db: Session = Depends(get_db),
) -> ProfileSettingsResponse:
    tenant = db.execute(
        select(Tenant).where(Tenant.public_id == current_user.tenant_id)
    ).scalar_one_or_none()
    if tenant is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Farm tidak ditemukan.")

    raw_bytes = await file.read()
    new_path = validate_and_save_branding_webp(raw_bytes, current_user.tenant_id)
    old_path = tenant.logo_path
    tenant.logo_path = new_path

    log_audit(
        db,
        user_id=current_user.id,
        tenant_id=current_user.tenant_id,
        action="SETTINGS_LOGO_UPLOAD",
        entity_type="tenant",
        entity_public_id=tenant.public_id,
        before_data={"logo_path": old_path},
        after_data={"logo_path": new_path},
        ip_address=_client_ip(request),
    )
    db.commit()
    db.refresh(tenant)
    if old_path and old_path != new_path:
        delete_uploaded_media_file(old_path)
    return _to_profile_response(tenant, db=db)


def _apply_owner_signature_path(
    db: Session,
    *,
    request: Request,
    current_user: User,
    tenant: Tenant,
    new_path: Optional[str],
    audit_action: str,
) -> ProfileSettingsResponse:
    old_tenant_sig = getattr(tenant, "owner_signature_path", None)
    old_user_sig = getattr(current_user, "signature_path", None)
    tenant.owner_signature_path = new_path
    current_user.signature_path = new_path
    log_audit(
        db,
        user_id=current_user.id,
        tenant_id=tenant.public_id,
        action=audit_action,
        entity_type="tenant_signature",
        entity_public_id=tenant.public_id,
        before_data={"owner_signature_path": old_tenant_sig, "user_signature_path": old_user_sig},
        after_data={"owner_signature_path": new_path, "user_signature_path": new_path},
        ip_address=_client_ip(request),
    )
    db.commit()
    db.refresh(tenant)
    for stale in {old_tenant_sig, old_user_sig}:
        if stale and stale != new_path:
            delete_uploaded_media_file(stale)
    setting = _get_or_create_pos_setting(db, tenant.public_id)
    primary_bank = _get_primary_active_bank(db, tenant.public_id)
    gateways = get_active_payment_gateway_summaries(db, tenant.public_id)
    return _to_profile_response(
        tenant, setting=setting, primary_bank=primary_bank, active_payment_gateways=gateways, db=db
    )


@router.post("/signature", response_model=ProfileSettingsResponse)
async def upload_owner_signature(
    request: Request,
    file: UploadFile = File(...),
    current_user: User = Depends(require_tenant_user("owner")),
    db: Session = Depends(get_db),
) -> ProfileSettingsResponse:
    """Unggah gambar tanda tangan basah Owner sebagai fallback default seluruh outlet."""
    tenant = db.execute(
        select(Tenant).where(Tenant.public_id == current_user.tenant_id)
    ).scalar_one_or_none()
    if tenant is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Farm tidak ditemukan.")
    raw_bytes = await file.read()
    new_path = validate_and_save_signature_webp(raw_bytes, tenant.public_id)
    return _apply_owner_signature_path(
        db,
        request=request,
        current_user=current_user,
        tenant=tenant,
        new_path=new_path,
        audit_action="SETTINGS_OWNER_SIGNATURE_UPLOAD",
    )


@router.post("/signature/draw", response_model=ProfileSettingsResponse)
def draw_owner_signature(
    payload: SignatureBase64UploadRequest,
    request: Request,
    current_user: User = Depends(require_tenant_user("owner")),
    db: Session = Depends(get_db),
) -> ProfileSettingsResponse:
    """Simpan goresan kanvas tanda tangan basah Owner (terisolasi tenant_id)."""
    tenant = db.execute(
        select(Tenant).where(Tenant.public_id == current_user.tenant_id)
    ).scalar_one_or_none()
    if tenant is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Farm tidak ditemukan.")
    new_path = save_signature_base64(payload.image_data_url, tenant.public_id)
    return _apply_owner_signature_path(
        db,
        request=request,
        current_user=current_user,
        tenant=tenant,
        new_path=new_path,
        audit_action="SETTINGS_OWNER_SIGNATURE_DRAW",
    )


@router.delete("/signature", response_model=ProfileSettingsResponse)
def clear_owner_signature(
    request: Request,
    current_user: User = Depends(require_tenant_user("owner")),
    db: Session = Depends(get_db),
) -> ProfileSettingsResponse:
    """Hapus tanda tangan basah Owner tersimpan."""
    tenant = db.execute(
        select(Tenant).where(Tenant.public_id == current_user.tenant_id)
    ).scalar_one_or_none()
    if tenant is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Farm tidak ditemukan.")
    return _apply_owner_signature_path(
        db,
        request=request,
        current_user=current_user,
        tenant=tenant,
        new_path=None,
        audit_action="SETTINGS_OWNER_SIGNATURE_DELETE",
    )


# --- 2. Kasir, Pajak, Struk & Metode Bayar + QRIS ---


@router.get("/pos", response_model=PosSettingsResponse)
def get_pos_settings(
    current_user: User = Depends(require_tenant_user("owner", "branch_admin", "staff")),
    db: Session = Depends(get_db),
) -> PosSettingsResponse:
    setting = _get_or_create_pos_setting(db, current_user.tenant_id)
    return _to_pos_response(setting)


@router.put("/pos", response_model=PosSettingsResponse)
def update_pos_settings(
    payload: PosSettingsUpdateRequest,
    request: Request,
    current_user: User = Depends(require_tenant_user("owner", "branch_admin")),
    db: Session = Depends(get_db),
) -> PosSettingsResponse:
    setting = _get_or_create_pos_setting(db, current_user.tenant_id)
    before_data = {
        "tax_enabled": setting.tax_enabled,
        "tax_percent": setting.tax_percent,
        "is_pkp": setting.is_pkp,
        "npwp_number": setting.npwp_number,
        "umkm_final_tax_enabled": setting.umkm_final_tax_enabled,
        "umkm_final_tax_percent": setting.umkm_final_tax_percent,
        "receipt_paper_size": setting.receipt_paper_size,
        "receipt_show_logo": setting.receipt_show_logo,
        "receipt_show_whatsapp": setting.receipt_show_whatsapp,
        "receipt_header_note": setting.receipt_header_note,
        "receipt_footer_note": setting.receipt_footer_note,
        "pay_cash_enabled": setting.pay_cash_enabled,
        "pay_transfer_enabled": setting.pay_transfer_enabled,
        "pay_qris_enabled": setting.pay_qris_enabled,
        "pay_tempo_enabled": setting.pay_tempo_enabled,
    }

    if payload.tax_enabled is not None:
        setting.tax_enabled = payload.tax_enabled
    if payload.tax_percent is not None:
        setting.tax_percent = payload.tax_percent
    if payload.is_pkp is not None:
        setting.is_pkp = payload.is_pkp
    if payload.npwp_number is not None:
        setting.npwp_number = payload.npwp_number.strip() or None
    if payload.umkm_final_tax_enabled is not None:
        setting.umkm_final_tax_enabled = payload.umkm_final_tax_enabled
    if payload.umkm_final_tax_percent is not None:
        setting.umkm_final_tax_percent = payload.umkm_final_tax_percent
    if payload.receipt_paper_size is not None:
        setting.receipt_paper_size = payload.receipt_paper_size
    if payload.receipt_show_logo is not None:
        setting.receipt_show_logo = payload.receipt_show_logo
    if payload.receipt_show_whatsapp is not None:
        setting.receipt_show_whatsapp = payload.receipt_show_whatsapp
    if payload.receipt_header_note is not None:
        setting.receipt_header_note = payload.receipt_header_note.strip() or None
    if payload.receipt_footer_note is not None:
        setting.receipt_footer_note = payload.receipt_footer_note.strip() or None
    if payload.pay_cash_enabled is not None:
        setting.pay_cash_enabled = payload.pay_cash_enabled
    if payload.pay_transfer_enabled is not None:
        setting.pay_transfer_enabled = payload.pay_transfer_enabled
    if payload.pay_qris_enabled is not None:
        setting.pay_qris_enabled = payload.pay_qris_enabled
    if payload.pay_tempo_enabled is not None:
        setting.pay_tempo_enabled = payload.pay_tempo_enabled

    after_data = {
        "tax_enabled": setting.tax_enabled,
        "tax_percent": setting.tax_percent,
        "is_pkp": setting.is_pkp,
        "npwp_number": setting.npwp_number,
        "umkm_final_tax_enabled": setting.umkm_final_tax_enabled,
        "umkm_final_tax_percent": setting.umkm_final_tax_percent,
        "receipt_paper_size": setting.receipt_paper_size,
        "receipt_show_logo": setting.receipt_show_logo,
        "receipt_show_whatsapp": setting.receipt_show_whatsapp,
        "receipt_header_note": setting.receipt_header_note,
        "receipt_footer_note": setting.receipt_footer_note,
        "pay_cash_enabled": setting.pay_cash_enabled,
        "pay_transfer_enabled": setting.pay_transfer_enabled,
        "pay_qris_enabled": setting.pay_qris_enabled,
        "pay_tempo_enabled": setting.pay_tempo_enabled,
    }
    log_audit(
        db,
        user_id=current_user.id,
        tenant_id=current_user.tenant_id,
        action="SETTINGS_POS_UPDATE",
        entity_type="tenant_setting",
        entity_public_id=current_user.tenant_id,
        before_data=before_data,
        after_data=after_data,
        ip_address=_client_ip(request),
    )
    db.commit()
    db.refresh(setting)
    return _to_pos_response(setting)


def _assert_qris_upload_permission(db: Session, current_user: User) -> str:
    """Izinkan owner, branch_admin, atau peran kustom dengan izin settings.can_create_edit."""
    tenant_id = require_user_tenant_id(current_user)
    if current_user.role in ("owner", "branch_admin"):
        return tenant_id
    perms, _ = get_effective_permissions(db, current_user)
    if not bool(perms.get("settings", {}).get("can_create_edit", False)):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Hanya pemilik, admin cabang, atau staf berizin Pengaturan yang dapat mengubah gambar QRIS.",
        )
    return tenant_id


def _save_and_audit_qris_path(
    request: Request,
    db: Session,
    current_user: User,
    tenant_id: str,
    new_path: str,
    audit_action: str,
) -> PosSettingsResponse:
    setting = _get_or_create_pos_setting(db, tenant_id)
    old_path = setting.qris_image_path
    setting.qris_image_path = new_path

    log_audit(
        db,
        user_id=current_user.id,
        tenant_id=tenant_id,
        action=audit_action,
        entity_type="tenant_setting",
        entity_public_id=tenant_id,
        before_data={"qris_image_path": old_path},
        after_data={"qris_image_path": new_path},
        ip_address=_client_ip(request),
    )
    db.commit()
    db.refresh(setting)
    if old_path and old_path != new_path:
        delete_uploaded_media_file(old_path)
    return _to_pos_response(setting)


@router.post("/qris", response_model=PosSettingsResponse)
async def upload_qris_image(
    request: Request,
    file: UploadFile = File(...),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> PosSettingsResponse:
    tenant_id = _assert_qris_upload_permission(db, current_user)
    raw_bytes = await file.read(MAX_QRIS_RAW_BYTES + 1)
    if len(raw_bytes) > MAX_QRIS_RAW_BYTES:
        raise HTTPException(
            status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
            detail="Ukuran gambar QRIS terlalu besar (maksimal 20 MB). Gunakan screenshot QRIS yang lebih ringkas.",
        )
    new_path = validate_and_save_qris_webp(raw_bytes, tenant_id)
    return _save_and_audit_qris_path(
        request,
        db,
        current_user,
        tenant_id,
        new_path,
        audit_action="SETTINGS_QRIS_UPLOAD",
    )


@router.post("/qris/fallback", response_model=PosSettingsResponse)
def upload_qris_image_fallback(
    request: Request,
    payload: QrisBase64UploadRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> PosSettingsResponse:
    """Endpoint cadangan JSON/Base64 tervalidasi saat Android WebView gagal mengirim stream multipart."""
    tenant_id = _assert_qris_upload_permission(db, current_user)
    new_path = save_qris_base64(payload.image_data_url, tenant_id)
    return _save_and_audit_qris_path(
        request,
        db,
        current_user,
        tenant_id,
        new_path,
        audit_action="SETTINGS_QRIS_UPLOAD",
    )


# --- 3. Multi-Rekening Bank ---


@router.get("/bank-accounts", response_model=List[PaymentAccountResponse])
def list_payment_accounts(
    current_user: User = Depends(require_tenant_user("owner", "branch_admin", "staff")),
    db: Session = Depends(get_db),
) -> List[PaymentAccountResponse]:
    repo = TenantScopedRepository(db, PaymentAccount, current_user.tenant_id)
    stmt = repo.base_query().order_by(
        PaymentAccount.sort_order.asc(), PaymentAccount.created_at.asc()
    )
    rows = db.execute(stmt).scalars().all()
    return [PaymentAccountResponse.model_validate(r) for r in rows]


@router.post(
    "/bank-accounts",
    response_model=PaymentAccountResponse,
    status_code=status.HTTP_201_CREATED,
)
def create_payment_account(
    payload: PaymentAccountCreateRequest,
    request: Request,
    current_user: User = Depends(require_tenant_user("owner")),
    db: Session = Depends(get_db),
) -> PaymentAccountResponse:
    account = PaymentAccount(
        tenant_id=current_user.tenant_id,
        bank_name=payload.bank_name.strip(),
        account_number=payload.account_number.strip(),
        account_holder=payload.account_holder.strip(),
        is_active=payload.is_active,
        sort_order=payload.sort_order,
    )
    db.add(account)
    db.flush()

    if account.is_active:
        tenant_row = db.execute(
            select(Tenant).where(Tenant.public_id == current_user.tenant_id)
        ).scalar_one_or_none()
        if tenant_row is not None and not (tenant_row.bank_account_number or "").strip():
            tenant_row.bank_name = account.bank_name
            tenant_row.bank_account_number = account.account_number
            tenant_row.bank_account_holder = account.account_holder

    log_audit(
        db,
        user_id=current_user.id,
        tenant_id=current_user.tenant_id,
        action="PAYMENT_ACCOUNT_CREATE",
        entity_type="payment_account",
        entity_public_id=account.public_id,
        after_data={
            "bank_name": account.bank_name,
            "account_number": account.account_number,
            "account_holder": account.account_holder,
            "is_active": account.is_active,
        },
        ip_address=_client_ip(request),
    )
    db.commit()
    db.refresh(account)
    return PaymentAccountResponse.model_validate(account)


@router.put("/bank-accounts/{public_id}", response_model=PaymentAccountResponse)
def update_payment_account(
    public_id: str,
    payload: PaymentAccountUpdateRequest,
    request: Request,
    current_user: User = Depends(require_tenant_user("owner")),
    db: Session = Depends(get_db),
) -> PaymentAccountResponse:
    repo = TenantScopedRepository(db, PaymentAccount, current_user.tenant_id)
    account = repo.get_by_public_id(public_id)
    if account is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Rekening bank tidak ditemukan.",
        )

    before_data = {
        "bank_name": account.bank_name,
        "account_number": account.account_number,
        "account_holder": account.account_holder,
        "is_active": account.is_active,
        "sort_order": account.sort_order,
    }

    if payload.bank_name is not None:
        account.bank_name = payload.bank_name.strip()
    if payload.account_number is not None:
        account.account_number = payload.account_number.strip()
    if payload.account_holder is not None:
        account.account_holder = payload.account_holder.strip()
    if payload.is_active is not None:
        account.is_active = payload.is_active
    if payload.sort_order is not None:
        account.sort_order = payload.sort_order

    after_data = {
        "bank_name": account.bank_name,
        "account_number": account.account_number,
        "account_holder": account.account_holder,
        "is_active": account.is_active,
        "sort_order": account.sort_order,
    }
    log_audit(
        db,
        user_id=current_user.id,
        tenant_id=current_user.tenant_id,
        action="PAYMENT_ACCOUNT_UPDATE",
        entity_type="payment_account",
        entity_public_id=account.public_id,
        before_data=before_data,
        after_data=after_data,
        ip_address=_client_ip(request),
    )
    db.commit()
    db.refresh(account)
    return PaymentAccountResponse.model_validate(account)


@router.delete("/bank-accounts/{public_id}")
def delete_payment_account(
    public_id: str,
    request: Request,
    current_user: User = Depends(require_tenant_user("owner")),
    db: Session = Depends(get_db),
) -> dict:
    repo = TenantScopedRepository(db, PaymentAccount, current_user.tenant_id)
    account = repo.get_by_public_id(public_id)
    if account is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Rekening bank tidak ditemukan.",
        )

    log_audit(
        db,
        user_id=current_user.id,
        tenant_id=current_user.tenant_id,
        action="PAYMENT_ACCOUNT_DELETE",
        entity_type="payment_account",
        entity_public_id=account.public_id,
        before_data={
            "bank_name": account.bank_name,
            "account_number": account.account_number,
        },
        ip_address=_client_ip(request),
    )
    db.delete(account)
    db.commit()
    return {"status": "ok"}


# --- 4. Tim & Akses RBAC (Khusus Owner atau Super Admin untuk tenant terkait) ---


@router.get("/team", response_model=List[TeamMemberResponse])
def list_team_members(
    tenant_id: Optional[str] = Query(default=None),
    current_user: User = Depends(require_roles("owner", "superadmin")),
    db: Session = Depends(get_db),
) -> List[TeamMemberResponse]:
    target_tenant_id = _resolve_team_tenant_id(db, current_user, tenant_id)
    branches = db.execute(
        select(Branch).where(Branch.tenant_id == target_tenant_id)
    ).scalars().all()
    branch_name_map = {b.public_id: b.name for b in branches}
    custom_roles = db.execute(
        select(TenantRole).where(TenantRole.tenant_id == target_tenant_id)
    ).scalars().all()
    role_name_map = {r.id: r.name for r in custom_roles}

    members = db.execute(
        select(User)
        .where(User.tenant_id == target_tenant_id, User.role.in_(["branch_admin", "staff"]))
        .order_by(User.created_at.desc())
    ).scalars().all()
    return [_to_team_response(m, branch_name_map, role_name_map) for m in members]


@router.post("/team", response_model=TeamMemberResponse, status_code=status.HTTP_201_CREATED)
def create_team_member(
    payload: TeamMemberCreateRequest,
    request: Request,
    tenant_id: Optional[str] = Query(default=None),
    current_user: User = Depends(require_roles("owner", "superadmin")),
    db: Session = Depends(get_db),
) -> TeamMemberResponse:
    target_tenant_id = _resolve_team_tenant_id(db, current_user, tenant_id)
    identifier_clean = payload.identifier.strip()
    existing = db.execute(
        select(User).where(User.identifier == identifier_clean)
    ).scalar_one_or_none()
    if existing is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Email/HP/username staf sudah terdaftar pada akun lain.",
        )

    branch_name = None
    if payload.branch_id:
        branch_repo = TenantScopedRepository(db, Branch, target_tenant_id)
        branch = branch_repo.get_by_public_id(payload.branch_id)
        if branch is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Cabang tidak ditemukan pada farm ini.",
            )
        branch_name = branch.name

    custom_role_name = None
    if payload.custom_role_id is not None:
        crole = _validate_custom_role(db, target_tenant_id, payload.custom_role_id)
        custom_role_name = crole.name

    raw_member_pin = (payload.pin if payload.pin is not None else payload.password) or ""
    clean_member_pin = raw_member_pin.strip()
    if not is_valid_pin_6(clean_member_pin):
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="PIN masuk staf wajib berupa tepat 6 angka (0-9).",
        )
    member_pin_hash = hash_password(clean_member_pin)

    member = User(
        tenant_id=target_tenant_id,
        branch_id=payload.branch_id,
        full_name=payload.full_name.strip(),
        identifier=identifier_clean,
        password_hash=member_pin_hash,
        pin_hash=member_pin_hash,
        role=payload.role,
        custom_role_id=payload.custom_role_id,
        is_active=True,
    )
    db.add(member)
    db.flush()

    log_audit(
        db,
        user_id=current_user.id,
        tenant_id=target_tenant_id,
        action="TEAM_MEMBER_CREATE",
        entity_type="user",
        entity_public_id=member.public_id,
        after_data={
            "full_name": member.full_name,
            "identifier": member.identifier,
            "role": member.role,
            "custom_role_id": member.custom_role_id,
            "branch_id": member.branch_id,
        },
        ip_address=_client_ip(request),
    )
    db.commit()
    db.refresh(member)
    return _to_team_response(
        member,
        {member.branch_id: branch_name} if member.branch_id else {},
        {member.custom_role_id: custom_role_name} if member.custom_role_id else {},
    )


@router.patch("/team/{public_id}", response_model=TeamMemberResponse)
def update_team_member(
    public_id: str,
    payload: TeamMemberUpdateRequest,
    request: Request,
    tenant_id: Optional[str] = Query(default=None),
    current_user: User = Depends(require_roles("owner", "superadmin")),
    db: Session = Depends(get_db),
) -> TeamMemberResponse:
    target_tenant_id = _resolve_team_tenant_id(db, current_user, tenant_id)
    if public_id == current_user.public_id and payload.is_active is False:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Anda tidak dapat menonaktifkan akun diri sendiri.",
        )

    member = db.execute(
        select(User).where(
            User.public_id == public_id,
            User.tenant_id == target_tenant_id,
        )
    ).scalar_one_or_none()
    if member is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Akun staf tidak ditemukan pada farm ini.",
        )

    if member.role in ("owner", "superadmin"):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Akun owner atau superadmin tidak dapat diubah melalui menu staf.",
        )

    before_data = {
        "full_name": member.full_name,
        "role": member.role,
        "custom_role_id": member.custom_role_id,
        "branch_id": member.branch_id,
        "is_active": member.is_active,
    }

    if payload.full_name is not None:
        member.full_name = payload.full_name.strip()
    if payload.role is not None:
        member.role = payload.role
    if payload.custom_role_id is not None:
        if payload.custom_role_id == 0:
            member.custom_role_id = None
        else:
            _validate_custom_role(db, target_tenant_id, payload.custom_role_id)
            member.custom_role_id = payload.custom_role_id
    if payload.branch_id is not None:
        cleaned_branch = payload.branch_id.strip()
        if cleaned_branch == "":
            member.branch_id = None
        else:
            branch_repo = TenantScopedRepository(db, Branch, target_tenant_id)
            if branch_repo.get_by_public_id(cleaned_branch) is None:
                raise HTTPException(
                    status_code=status.HTTP_404_NOT_FOUND,
                    detail="Cabang tidak ditemukan pada farm ini.",
                )
            member.branch_id = cleaned_branch

    revoke_sessions = False
    raw_update_pin = payload.pin if payload.pin is not None else payload.password
    if raw_update_pin is not None and raw_update_pin.strip():
        clean_update_pin = raw_update_pin.strip()
        if not is_valid_pin_6(clean_update_pin):
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail="PIN baru staf wajib berupa tepat 6 angka (0-9).",
            )
        hashed_update = hash_password(clean_update_pin)
        member.password_hash = hashed_update
        member.pin_hash = hashed_update
        revoke_sessions = True
    if payload.is_active is not None:
        member.is_active = payload.is_active
        if not payload.is_active:
            revoke_sessions = True

    if revoke_sessions:
        db.execute(
            update(RefreshToken)
            .where(RefreshToken.user_id == member.id, RefreshToken.revoked_at.is_(None))
            .values(revoked_at=utcnow())
        )

    after_data = {
        "full_name": member.full_name,
        "role": member.role,
        "branch_id": member.branch_id,
        "is_active": member.is_active,
        "pin_reset": raw_update_pin is not None and bool(raw_update_pin.strip()),
    }
    log_audit(
        db,
        user_id=current_user.id,
        tenant_id=target_tenant_id,
        action="TEAM_MEMBER_UPDATE",
        entity_type="user",
        entity_public_id=member.public_id,
        before_data=before_data,
        after_data=after_data,
        ip_address=_client_ip(request),
    )
    db.commit()
    db.refresh(member)

    branches = db.execute(
        select(Branch).where(Branch.tenant_id == target_tenant_id)
    ).scalars().all()
    branch_name_map = {b.public_id: b.name for b in branches}
    custom_roles = db.execute(
        select(TenantRole).where(TenantRole.tenant_id == target_tenant_id)
    ).scalars().all()
    role_name_map = {r.id: r.name for r in custom_roles}
    return _to_team_response(member, branch_name_map, role_name_map)


def _save_and_audit_team_signature(
    db: Session,
    *,
    request: Request,
    current_user: User,
    target_tenant_id: str,
    member: User,
    new_path: Optional[str],
    audit_action: str,
) -> TeamMemberResponse:
    old_sig = getattr(member, "signature_path", None)
    member.signature_path = new_path
    log_audit(
        db,
        user_id=current_user.id,
        tenant_id=target_tenant_id,
        action=audit_action,
        entity_type="user_signature",
        entity_public_id=member.public_id,
        before_data={"signature_path": old_sig},
        after_data={"signature_path": new_path},
        ip_address=_client_ip(request),
    )
    db.commit()
    db.refresh(member)
    if old_sig and old_sig != new_path:
        delete_uploaded_media_file(old_sig)
    branches = db.execute(
        select(Branch).where(Branch.tenant_id == target_tenant_id)
    ).scalars().all()
    branch_name_map = {b.public_id: b.name for b in branches}
    custom_roles = db.execute(
        select(TenantRole).where(TenantRole.tenant_id == target_tenant_id)
    ).scalars().all()
    role_name_map = {r.id: r.name for r in custom_roles}
    return _to_team_response(member, branch_name_map, role_name_map)


@router.post("/team/{public_id}/signature", response_model=TeamMemberResponse)
async def upload_team_member_signature(
    public_id: str,
    request: Request,
    file: UploadFile = File(...),
    tenant_id: Optional[str] = Query(default=None),
    current_user: User = Depends(require_roles("owner", "superadmin")),
    db: Session = Depends(get_db),
) -> TeamMemberResponse:
    """Unggah gambar tanda tangan basah pegawai/petugas tertentu dalam tenant aktif."""
    target_tenant_id = _resolve_team_tenant_id(db, current_user, tenant_id)
    member = db.execute(
        select(User).where(User.public_id == public_id, User.tenant_id == target_tenant_id)
    ).scalar_one_or_none()
    if member is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Akun staf tidak ditemukan pada farm ini.",
        )
    raw_bytes = await file.read()
    new_path = validate_and_save_signature_webp(raw_bytes, target_tenant_id)
    return _save_and_audit_team_signature(
        db,
        request=request,
        current_user=current_user,
        target_tenant_id=target_tenant_id,
        member=member,
        new_path=new_path,
        audit_action="TEAM_MEMBER_SIGNATURE_UPLOAD",
    )


@router.post("/team/{public_id}/signature/draw", response_model=TeamMemberResponse)
def draw_team_member_signature(
    public_id: str,
    payload: SignatureBase64UploadRequest,
    request: Request,
    tenant_id: Optional[str] = Query(default=None),
    current_user: User = Depends(require_roles("owner", "superadmin")),
    db: Session = Depends(get_db),
) -> TeamMemberResponse:
    """Simpan goresan kanvas tanda tangan basah untuk petugas/admin cabang tertentu."""
    target_tenant_id = _resolve_team_tenant_id(db, current_user, tenant_id)
    member = db.execute(
        select(User).where(User.public_id == public_id, User.tenant_id == target_tenant_id)
    ).scalar_one_or_none()
    if member is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Akun staf tidak ditemukan pada farm ini.",
        )
    new_path = save_signature_base64(payload.image_data_url, target_tenant_id)
    return _save_and_audit_team_signature(
        db,
        request=request,
        current_user=current_user,
        target_tenant_id=target_tenant_id,
        member=member,
        new_path=new_path,
        audit_action="TEAM_MEMBER_SIGNATURE_DRAW",
    )


@router.delete("/team/{public_id}/signature", response_model=TeamMemberResponse)
def clear_team_member_signature(
    public_id: str,
    request: Request,
    tenant_id: Optional[str] = Query(default=None),
    current_user: User = Depends(require_roles("owner", "superadmin")),
    db: Session = Depends(get_db),
) -> TeamMemberResponse:
    """Hapus tanda tangan petugas sehingga otomatis kembali fallback ke tanda tangan Owner."""
    target_tenant_id = _resolve_team_tenant_id(db, current_user, tenant_id)
    member = db.execute(
        select(User).where(User.public_id == public_id, User.tenant_id == target_tenant_id)
    ).scalar_one_or_none()
    if member is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Akun staf tidak ditemukan pada farm ini.",
        )
    return _save_and_audit_team_signature(
        db,
        request=request,
        current_user=current_user,
        target_tenant_id=target_tenant_id,
        member=member,
        new_path=None,
        audit_action="TEAM_MEMBER_SIGNATURE_DELETE",
    )


@router.get("/signatures", response_model=SignatureOverviewResponse)
def get_signature_settings_overview(
    branch_public_id: Optional[str] = Query(default=None, max_length=36),
    current_user: User = Depends(require_tenant_user("owner", "branch_admin", "staff")),
    db: Session = Depends(get_db),
) -> SignatureOverviewResponse:
    """Ambil status tanda tangan Owner & Staf per tenant/cabang lengkap dengan fallback & missing_signature."""
    tenant_id = require_user_tenant_id(current_user)
    return get_tenant_signature_overview(
        db,
        tenant_id=tenant_id,
        current_user=current_user,
        branch_public_id=branch_public_id,
    )


@router.post("/signatures/qr-token", response_model=SignatureQrTokenResponse)
def generate_document_signature_qr_token(
    payload: SignatureQrTokenRequest,
    current_user: User = Depends(require_tenant_user("owner", "branch_admin", "staff")),
    db: Session = Depends(get_db),
) -> SignatureQrTokenResponse:
    """Terbitkan token QR terenkripsi verifikasi tanda tangan untuk dokumen usaha tenant aktif."""
    tenant_id = require_user_tenant_id(current_user)
    return issue_signature_qr_token_for_document(
        db,
        tenant_id=tenant_id,
        current_user=current_user,
        doc_type=payload.doc_type,
        doc_number=payload.doc_number,
        doc_public_id=payload.doc_public_id,
        doc_date=payload.doc_date,
        branch_public_id=payload.branch_public_id,
        staff_user_public_id=payload.staff_user_public_id,
    )


# --- 6. Pengaturan API AI Vendor (Rekap Harian) ---

ALLOWED_VENDOR_AI_PROVIDERS = {
    "gemini",
    "openai",
    "anthropic",
    "groq",
    "deepseek",
    "openrouter",
    "custom_compatible",
}


def _to_tenant_ai_config_response(
    db: Session, tenant: Tenant
) -> TenantAiConfigResponse:
    has_key = bool(tenant.ai_api_key)
    masked = mask_encrypted_secret(tenant.ai_api_key) if has_key else ""
    is_conn, resolved_provider, resolved_model, _, conn_msg = resolve_tenant_ai_credentials(
        db, tenant.public_id
    )
    effective_provider = tenant.ai_provider or resolved_provider
    effective_raw_model = tenant.ai_model or resolved_model
    normalized_model = (
        normalize_ai_model_name(effective_provider, effective_raw_model)
        if effective_provider and effective_raw_model
        else effective_raw_model
    )
    addon_ok, _ = is_addon_enabled(db, tenant.public_id, "ai_assistant")
    effective_connected = bool(is_conn and addon_ok)
    conn_label = (
        "Terkoneksi"
        if effective_connected
        else ("Perlu Add-On Asisten AI" if not addon_ok else conn_msg)
    )
    return TenantAiConfigResponse(
        ai_api_enabled=bool(tenant.ai_api_enabled and addon_ok),
        ai_provider=effective_provider,
        ai_model=normalized_model,
        has_api_key=has_key or is_conn,
        api_key_masked=masked or ("••••••••" if is_conn else ""),
        is_connected=effective_connected,
        connection_label=conn_label,
    )


@router.get("/ai-config", response_model=TenantAiConfigResponse)
def get_tenant_ai_config(
    current_user: User = Depends(require_tenant_user("owner", "branch_admin", "staff")),
    db: Session = Depends(get_db),
) -> TenantAiConfigResponse:
    tenant = db.execute(
        select(Tenant).where(Tenant.public_id == current_user.tenant_id)
    ).scalar_one_or_none()
    if tenant is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Farm tidak ditemukan.")
    return _to_tenant_ai_config_response(db, tenant)


@router.put("/ai-config", response_model=TenantAiConfigResponse)
def update_tenant_ai_config(
    payload: TenantAiConfigUpdateRequest,
    request: Request,
    current_user: User = Depends(require_tenant_user("owner")),
    db: Session = Depends(get_db),
) -> TenantAiConfigResponse:
    tenant = db.execute(
        select(Tenant).where(Tenant.public_id == current_user.tenant_id)
    ).scalar_one_or_none()
    if tenant is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Farm tidak ditemukan.")
    require_active_addon_for_api_config(
        db,
        current_user,
        tenant.public_id,
        "ai_assistant",
        addon_label="Asisten AI",
    )

    provider_val: Optional[str] = None
    if payload.ai_provider and payload.ai_provider.strip():
        cleaned_provider = payload.ai_provider.strip().lower()
        if cleaned_provider not in ALLOWED_VENDOR_AI_PROVIDERS:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Provider AI tidak dikenal. Pilih gemini, openai, atau custom_compatible.",
            )
        provider_val = cleaned_provider
    elif payload.ai_api_enabled:
        provider_val = (tenant.ai_provider or "gemini").strip().lower()

    raw_model = payload.ai_model.strip() if payload.ai_model and payload.ai_model.strip() else None
    target_provider = provider_val if provider_val is not None else tenant.ai_provider
    model_val = (
        normalize_ai_model_name(target_provider, raw_model)
        if raw_model and target_provider
        else raw_model
    )

    if payload.clear_api_key:
        tenant.ai_api_key = None
    elif payload.ai_api_key is not None and not is_masked_or_empty(payload.ai_api_key):
        tenant.ai_api_key = encrypt_secret(payload.ai_api_key.strip())

    tenant.ai_api_enabled = bool(payload.ai_api_enabled)
    tenant.ai_provider = provider_val if provider_val is not None else tenant.ai_provider
    tenant.ai_model = model_val

    log_audit(
        db,
        user_id=current_user.id,
        tenant_id=tenant.public_id,
        action="SETTINGS_AI_CONFIG_UPDATE",
        entity_type="tenant",
        entity_public_id=tenant.public_id,
        after_data={
            "ai_api_enabled": tenant.ai_api_enabled,
            "ai_provider": tenant.ai_provider,
            "ai_model": tenant.ai_model,
            "has_api_key": bool(tenant.ai_api_key),
        },
        ip_address=_client_ip(request),
    )
    db.commit()
    db.refresh(tenant)
    return _to_tenant_ai_config_response(db, tenant)
