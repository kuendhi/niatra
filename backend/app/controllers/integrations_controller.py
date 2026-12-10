from typing import Dict, List, Optional

from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from sqlalchemy import select, update
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.crypto_vault import (
    decrypt_secret,
    encrypt_secret,
    is_masked_or_empty,
    mask_encrypted_secret,
)
from app.core.database import TenantScopedRepository, get_db
from app.middlewares.auth_guard import require_roles
from app.models.tenant import Tenant
from app.models.tenant_integration import (
    TenantAiProvider,
    TenantEmailSetting,
    TenantPaymentGateway,
    TenantWhatsappGateway,
)
from app.models.user import User
from app.schemas.integrations_schema import (
    AiProviderCode,
    AiProviderResponse,
    AiProviderUpdateRequest,
    EmailSettingResponse,
    EmailSettingUpdateRequest,
    EmailTestRequest,
    IntegrationTestResponse,
    PaymentGatewayCode,
    PaymentGatewayResponse,
    PaymentGatewayUpdateRequest,
    WhatsappGatewayCode,
    WhatsappGatewayResponse,
    WhatsappGatewayUpdateRequest,
    WhatsappTestRequest,
)
from app.services.audit_service import log_audit
from app.services.entitlement_service import require_active_addon_for_api_config
from app.services.integration_tester import (
    AI_PROVIDER_PRESETS,
    ALLOWED_AI_HOSTS,
    PAYMENT_GATEWAY_PRESETS,
    WHATSAPP_GATEWAY_PRESETS,
    normalize_ai_model_name,
    test_ai_provider_connection,
    test_payment_gateway_connection,
    test_smtp_connection,
    test_whatsapp_gateway_connection,
    validate_smtp_host,
    validate_whitelisted_url,
)
from app.services.security_utils import utcnow
from app.services.tenant_ai_sync_service import sync_provider_row_to_tenant_ai_fields

router = APIRouter(prefix="/api/v1/settings/integrations", tags=["Integrations"])

AI_PRESET_MAP: Dict[str, Dict[str, object]] = {
    str(item["provider_code"]): item for item in AI_PROVIDER_PRESETS
}
PAYMENT_PRESET_MAP: Dict[str, str] = {
    item["provider_code"]: item["display_name"] for item in PAYMENT_GATEWAY_PRESETS
}
WA_PRESET_MAP: Dict[str, str] = {
    item["provider_code"]: item["display_name"] for item in WHATSAPP_GATEWAY_PRESETS
}


def _client_ip(request: Request) -> Optional[str]:
    forwarded = request.headers.get("X-Forwarded-For")
    if forwarded:
        return forwarded.split(",")[0].strip()[:45]
    return request.client.host[:45] if request.client else None


def _resolve_target_tenant_id(
    current_user: User,
    db: Session,
    tenant_id: Optional[str] = None,
) -> str:
    """Kunci tenant_id dari sesi untuk owner; izinkan superadmin jika memilih tenant eksplisit."""
    if current_user.role == "superadmin":
        if not tenant_id:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Parameter tenant_id wajib diisi untuk Super Admin.",
            )
        exists = db.execute(
            select(Tenant.public_id).where(Tenant.public_id == tenant_id)
        ).scalar_one_or_none()
        if not exists:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Tenant tidak ditemukan.")
        return str(exists)

    if not current_user.tenant_id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Akun tidak terhubung ke tenant farm mana pun.",
        )
    return current_user.tenant_id


def _build_pg_callback_url(provider_code: str, tenant_public_id: str) -> str:
    app_url = get_settings().APP_URL.rstrip("/")
    return f"{app_url}/api/webhooks/payment/{provider_code}/{tenant_public_id}"


def _serialize_ai_item(
    preset: Dict[str, object], row: Optional[TenantAiProvider]
) -> AiProviderResponse:
    if row is None:
        return AiProviderResponse(
            public_id=None,
            provider_code=str(preset["provider_code"]),
            display_name=str(preset["display_name"]),
            model_name=str(preset["model_name"]),
            api_key_masked="",
            has_api_key=False,
            base_url=None,
            is_active=False,
            is_primary=False,
            priority_order=int(preset["priority_order"]),
        )
    return AiProviderResponse(
        public_id=row.public_id,
        provider_code=row.provider_code,
        display_name=row.display_name,
        model_name=normalize_ai_model_name(row.provider_code, row.model_name),
        api_key_masked=mask_encrypted_secret(row.api_key_enc),
        has_api_key=bool(row.api_key_enc),
        base_url=row.base_url,
        is_active=row.is_active,
        is_primary=row.is_primary,
        priority_order=row.priority_order,
        last_test_status=row.last_test_status,
        last_test_message=row.last_test_message,
        last_tested_at=row.last_tested_at,
        updated_at=row.updated_at,
    )


def _serialize_email(row: Optional[TenantEmailSetting]) -> EmailSettingResponse:
    if row is None:
        return EmailSettingResponse()
    return EmailSettingResponse(
        smtp_host=row.smtp_host,
        smtp_port=row.smtp_port,
        encryption=row.encryption,  # type: ignore[arg-type]
        smtp_username=row.smtp_username,
        smtp_password_masked=mask_encrypted_secret(row.smtp_password_enc),
        has_password=bool(row.smtp_password_enc),
        from_name=row.from_name,
        from_email=row.from_email,
        is_active=row.is_active,
        last_test_status=row.last_test_status,
        last_test_message=row.last_test_message,
        last_tested_at=row.last_tested_at,
        updated_at=row.updated_at,
    )


def _serialize_payment_item(
    preset: Dict[str, str],
    row: Optional[TenantPaymentGateway],
    tenant_id: str,
) -> PaymentGatewayResponse:
    code = preset["provider_code"]
    callback_url = _build_pg_callback_url(code, tenant_id)
    if row is None:
        return PaymentGatewayResponse(
            public_id=None,
            provider_code=code,
            display_name=preset["display_name"],
            callback_url=callback_url,
        )
    return PaymentGatewayResponse(
        public_id=row.public_id,
        provider_code=row.provider_code,
        display_name=preset["display_name"],
        environment=row.environment,  # type: ignore[arg-type]
        merchant_code=row.merchant_code,
        api_key_masked=mask_encrypted_secret(row.api_key_enc),
        has_api_key=bool(row.api_key_enc),
        client_key_masked=mask_encrypted_secret(row.client_key_enc),
        has_client_key=bool(row.client_key_enc),
        webhook_secret_masked=mask_encrypted_secret(row.webhook_secret_enc),
        has_webhook_secret=bool(row.webhook_secret_enc),
        callback_url=callback_url,
        is_active=row.is_active,
        is_primary=row.is_primary,
        last_test_status=row.last_test_status,
        last_test_message=row.last_test_message,
        last_tested_at=row.last_tested_at,
        updated_at=row.updated_at,
    )


def _serialize_wa_item(
    preset: Dict[str, str], row: Optional[TenantWhatsappGateway]
) -> WhatsappGatewayResponse:
    code = preset["provider_code"]
    if row is None:
        return WhatsappGatewayResponse(
            public_id=None,
            provider_code=code,
            display_name=preset["display_name"],
        )
    return WhatsappGatewayResponse(
        public_id=row.public_id,
        provider_code=row.provider_code,
        display_name=preset["display_name"],
        api_token_masked=mask_encrypted_secret(row.api_token_enc),
        has_api_token=bool(row.api_token_enc),
        secret_key_masked=mask_encrypted_secret(row.secret_key_enc),
        has_secret_key=bool(row.secret_key_enc),
        sender_number=row.sender_number,
        base_url=row.base_url,
        is_active=row.is_active,
        is_primary=row.is_primary,
        last_test_status=row.last_test_status,
        last_test_message=row.last_test_message,
        last_tested_at=row.last_tested_at,
        updated_at=row.updated_at,
    )


# ==================== 1. AI LLM ====================


@router.get("/ai", response_model=List[AiProviderResponse])
def list_ai_integrations(
    tenant_id: Optional[str] = Query(default=None),
    current_user: User = Depends(require_roles("owner", "superadmin")),
    db: Session = Depends(get_db),
) -> List[AiProviderResponse]:
    target_tenant = _resolve_target_tenant_id(current_user, db, tenant_id)
    repo = TenantScopedRepository(db, TenantAiProvider, target_tenant)
    rows = db.execute(repo.base_query()).scalars().all()
    row_map = {row.provider_code: row for row in rows}
    items = [_serialize_ai_item(preset, row_map.get(str(preset["provider_code"]))) for preset in AI_PROVIDER_PRESETS]
    items.sort(key=lambda x: (not x.is_primary, x.priority_order))
    return items


@router.put("/ai/{provider_code}", response_model=AiProviderResponse)
def upsert_ai_integration(
    provider_code: AiProviderCode,
    payload: AiProviderUpdateRequest,
    request: Request,
    tenant_id: Optional[str] = Query(default=None),
    current_user: User = Depends(require_roles("owner", "superadmin")),
    db: Session = Depends(get_db),
) -> AiProviderResponse:
    target_tenant = _resolve_target_tenant_id(current_user, db, tenant_id)
    require_active_addon_for_api_config(
        db,
        current_user,
        target_tenant,
        "ai_assistant",
        addon_label="Asisten AI",
    )
    preset = AI_PRESET_MAP[provider_code]

    clean_base_url: Optional[str] = None
    if payload.base_url and payload.base_url.strip():
        try:
            clean_base_url = validate_whitelisted_url(
                payload.base_url.strip(),
                allowed_exact_hosts=ALLOWED_AI_HOSTS.get(provider_code, ()),
            )
        except ValueError as exc:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc

    repo = TenantScopedRepository(db, TenantAiProvider, target_tenant)
    row = db.execute(
        repo.base_query().where(TenantAiProvider.provider_code == provider_code)
    ).scalar_one_or_none()

    if payload.is_primary:
        db.execute(
            update(TenantAiProvider)
            .where(
                TenantAiProvider.tenant_id == target_tenant,
                TenantAiProvider.provider_code != provider_code,
            )
            .values(is_primary=False)
        )

    before_state = (
        {
            "model_name": row.model_name,
            "is_active": row.is_active,
            "is_primary": row.is_primary,
            "has_api_key": bool(row.api_key_enc),
        }
        if row
        else None
    )

    normalized_model = normalize_ai_model_name(provider_code, payload.model_name)

    if row is None:
        row = TenantAiProvider(
            tenant_id=target_tenant,
            provider_code=provider_code,
            display_name=(payload.display_name or str(preset["display_name"])).strip(),
            model_name=normalized_model,
            api_key_enc=None if is_masked_or_empty(payload.api_key) else encrypt_secret(payload.api_key),
            base_url=clean_base_url,
            is_active=payload.is_active,
            is_primary=payload.is_primary,
            priority_order=payload.priority_order,
        )
        db.add(row)
        db.flush()
    else:
        if payload.display_name:
            row.display_name = payload.display_name.strip()
        row.model_name = normalized_model
        if not is_masked_or_empty(payload.api_key):
            row.api_key_enc = encrypt_secret(payload.api_key)
        row.base_url = clean_base_url
        row.is_active = payload.is_active
        row.is_primary = payload.is_primary
        row.priority_order = payload.priority_order

    target_tenant_obj = db.execute(
        select(Tenant).where(Tenant.public_id == target_tenant)
    ).scalar_one_or_none()
    sync_provider_row_to_tenant_ai_fields(db, target_tenant_obj, row)

    log_audit(
        db,
        user_id=current_user.id,
        tenant_id=target_tenant,
        action="AI_INTEGRATION_SAVE",
        entity_type="tenant_ai_provider",
        entity_public_id=row.public_id,
        before_data=before_state,
        after_data={
            "provider_code": provider_code,
            "model_name": row.model_name,
            "is_active": row.is_active,
            "is_primary": row.is_primary,
            "has_api_key": bool(row.api_key_enc),
        },
        ip_address=_client_ip(request),
    )
    db.commit()
    db.refresh(row)
    return _serialize_ai_item(preset, row)


@router.post("/ai/{provider_code}/test", response_model=IntegrationTestResponse)
def test_ai_integration(
    provider_code: AiProviderCode,
    request: Request,
    tenant_id: Optional[str] = Query(default=None),
    current_user: User = Depends(require_roles("owner", "superadmin")),
    db: Session = Depends(get_db),
) -> IntegrationTestResponse:
    target_tenant = _resolve_target_tenant_id(current_user, db, tenant_id)
    require_active_addon_for_api_config(
        db,
        current_user,
        target_tenant,
        "ai_assistant",
        addon_label="Asisten AI",
    )
    repo = TenantScopedRepository(db, TenantAiProvider, target_tenant)
    row = db.execute(
        repo.base_query().where(TenantAiProvider.provider_code == provider_code)
    ).scalar_one_or_none()
    if row is None:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Simpan konfigurasi dan API Key provider ini sebelum melakukan tes.",
        )

    api_key = decrypt_secret(row.api_key_enc)
    test_status, message, latency_ms = test_ai_provider_connection(
        provider_code=provider_code,
        model_name=row.model_name,
        api_key=api_key,
        base_url=row.base_url,
    )
    now = utcnow()
    row.last_test_status = test_status
    row.last_test_message = message[:255]
    row.last_tested_at = now

    log_audit(
        db,
        user_id=current_user.id,
        tenant_id=target_tenant,
        action="AI_INTEGRATION_TEST",
        entity_type="tenant_ai_provider",
        entity_public_id=row.public_id,
        after_data={"provider_code": provider_code, "status": test_status, "latency_ms": latency_ms},
        ip_address=_client_ip(request),
    )
    db.commit()
    return IntegrationTestResponse(
        provider_code=provider_code,
        status=test_status,  # type: ignore[arg-type]
        message=message,
        latency_ms=latency_ms,
        tested_at=now,
    )


# ==================== 2. EMAIL SMTP ====================


@router.get("/email", response_model=EmailSettingResponse)
def get_email_integration(
    tenant_id: Optional[str] = Query(default=None),
    current_user: User = Depends(require_roles("owner", "superadmin")),
    db: Session = Depends(get_db),
) -> EmailSettingResponse:
    target_tenant = _resolve_target_tenant_id(current_user, db, tenant_id)
    row = db.execute(
        select(TenantEmailSetting).where(TenantEmailSetting.tenant_id == target_tenant)
    ).scalar_one_or_none()
    return _serialize_email(row)


@router.put("/email", response_model=EmailSettingResponse)
def update_email_integration(
    payload: EmailSettingUpdateRequest,
    request: Request,
    tenant_id: Optional[str] = Query(default=None),
    current_user: User = Depends(require_roles("owner", "superadmin")),
    db: Session = Depends(get_db),
) -> EmailSettingResponse:
    target_tenant = _resolve_target_tenant_id(current_user, db, tenant_id)
    clean_host = ""
    if payload.smtp_host.strip():
        try:
            clean_host = validate_smtp_host(payload.smtp_host)
        except ValueError as exc:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc

    row = db.execute(
        select(TenantEmailSetting).where(TenantEmailSetting.tenant_id == target_tenant)
    ).scalar_one_or_none()

    before_state = (
        {
            "smtp_host": row.smtp_host,
            "smtp_port": row.smtp_port,
            "encryption": row.encryption,
            "is_active": row.is_active,
            "has_password": bool(row.smtp_password_enc),
        }
        if row
        else None
    )

    if row is None:
        row = TenantEmailSetting(
            tenant_id=target_tenant,
            smtp_host=clean_host,
            smtp_port=payload.smtp_port,
            encryption=payload.encryption,
            smtp_username=payload.smtp_username.strip(),
            smtp_password_enc=None
            if is_masked_or_empty(payload.smtp_password)
            else encrypt_secret(payload.smtp_password),
            from_name=payload.from_name.strip(),
            from_email=(payload.from_email or "").strip(),
            is_active=payload.is_active,
        )
        db.add(row)
        db.flush()
    else:
        row.smtp_host = clean_host
        row.smtp_port = payload.smtp_port
        row.encryption = payload.encryption
        row.smtp_username = payload.smtp_username.strip()
        if not is_masked_or_empty(payload.smtp_password):
            row.smtp_password_enc = encrypt_secret(payload.smtp_password)
        row.from_name = payload.from_name.strip()
        row.from_email = (payload.from_email or "").strip()
        row.is_active = payload.is_active

    log_audit(
        db,
        user_id=current_user.id,
        tenant_id=target_tenant,
        action="EMAIL_INTEGRATION_SAVE",
        entity_type="tenant_email_setting",
        entity_public_id=target_tenant,
        before_data=before_state,
        after_data={
            "smtp_host": row.smtp_host,
            "smtp_port": row.smtp_port,
            "encryption": row.encryption,
            "is_active": row.is_active,
            "has_password": bool(row.smtp_password_enc),
        },
        ip_address=_client_ip(request),
    )
    db.commit()
    db.refresh(row)
    return _serialize_email(row)


@router.post("/email/test", response_model=IntegrationTestResponse)
def test_email_integration(
    payload: EmailTestRequest,
    request: Request,
    tenant_id: Optional[str] = Query(default=None),
    current_user: User = Depends(require_roles("owner", "superadmin")),
    db: Session = Depends(get_db),
) -> IntegrationTestResponse:
    target_tenant = _resolve_target_tenant_id(current_user, db, tenant_id)
    row = db.execute(
        select(TenantEmailSetting).where(TenantEmailSetting.tenant_id == target_tenant)
    ).scalar_one_or_none()
    if row is None or not row.smtp_host:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Simpan konfigurasi SMTP terlebih dahulu sebelum tes kirim email.",
        )

    plain_password = decrypt_secret(row.smtp_password_enc)
    test_status, message, latency_ms = test_smtp_connection(
        smtp_host=row.smtp_host,
        smtp_port=row.smtp_port,
        encryption=row.encryption,
        smtp_username=row.smtp_username,
        smtp_password=plain_password,
        from_name=row.from_name,
        from_email=row.from_email,
        test_recipient_email=str(payload.test_recipient_email),
    )
    now = utcnow()
    row.last_test_status = test_status
    row.last_test_message = message[:255]
    row.last_tested_at = now

    log_audit(
        db,
        user_id=current_user.id,
        tenant_id=target_tenant,
        action="EMAIL_INTEGRATION_TEST",
        entity_type="tenant_email_setting",
        entity_public_id=target_tenant,
        after_data={
            "recipient": str(payload.test_recipient_email),
            "status": test_status,
            "latency_ms": latency_ms,
        },
        ip_address=_client_ip(request),
    )
    db.commit()
    return IntegrationTestResponse(
        provider_code="smtp",
        status=test_status,  # type: ignore[arg-type]
        message=message,
        latency_ms=latency_ms,
        tested_at=now,
    )


# ==================== 3. PAYMENT GATEWAY INDONESIA ====================


@router.get("/payment", response_model=List[PaymentGatewayResponse])
def list_payment_gateways(
    tenant_id: Optional[str] = Query(default=None),
    current_user: User = Depends(require_roles("owner", "superadmin")),
    db: Session = Depends(get_db),
) -> List[PaymentGatewayResponse]:
    target_tenant = _resolve_target_tenant_id(current_user, db, tenant_id)
    repo = TenantScopedRepository(db, TenantPaymentGateway, target_tenant)
    rows = db.execute(repo.base_query()).scalars().all()
    row_map = {row.provider_code: row for row in rows}
    return [
        _serialize_payment_item(preset, row_map.get(preset["provider_code"]), target_tenant)
        for preset in PAYMENT_GATEWAY_PRESETS
    ]


@router.put("/payment/{provider_code}", response_model=PaymentGatewayResponse)
def upsert_payment_gateway(
    provider_code: PaymentGatewayCode,
    payload: PaymentGatewayUpdateRequest,
    request: Request,
    tenant_id: Optional[str] = Query(default=None),
    current_user: User = Depends(require_roles("owner", "superadmin")),
    db: Session = Depends(get_db),
) -> PaymentGatewayResponse:
    target_tenant = _resolve_target_tenant_id(current_user, db, tenant_id)
    repo = TenantScopedRepository(db, TenantPaymentGateway, target_tenant)
    row = db.execute(
        repo.base_query().where(TenantPaymentGateway.provider_code == provider_code)
    ).scalar_one_or_none()

    if payload.is_primary:
        db.execute(
            update(TenantPaymentGateway)
            .where(
                TenantPaymentGateway.tenant_id == target_tenant,
                TenantPaymentGateway.provider_code != provider_code,
            )
            .values(is_primary=False)
        )

    before_state = (
        {
            "environment": row.environment,
            "is_active": row.is_active,
            "is_primary": row.is_primary,
            "has_api_key": bool(row.api_key_enc),
        }
        if row
        else None
    )

    if row is None:
        row = TenantPaymentGateway(
            tenant_id=target_tenant,
            provider_code=provider_code,
            environment=payload.environment,
            merchant_code=payload.merchant_code.strip() if payload.merchant_code else None,
            api_key_enc=None if is_masked_or_empty(payload.api_key) else encrypt_secret(payload.api_key),
            client_key_enc=None
            if is_masked_or_empty(payload.client_key)
            else encrypt_secret(payload.client_key),
            webhook_secret_enc=None
            if is_masked_or_empty(payload.webhook_secret)
            else encrypt_secret(payload.webhook_secret),
            is_active=payload.is_active,
            is_primary=payload.is_primary,
        )
        db.add(row)
        db.flush()
    else:
        row.environment = payload.environment
        row.merchant_code = payload.merchant_code.strip() if payload.merchant_code else None
        if not is_masked_or_empty(payload.api_key):
            row.api_key_enc = encrypt_secret(payload.api_key)
        if not is_masked_or_empty(payload.client_key):
            row.client_key_enc = encrypt_secret(payload.client_key)
        if not is_masked_or_empty(payload.webhook_secret):
            row.webhook_secret_enc = encrypt_secret(payload.webhook_secret)
        row.is_active = payload.is_active
        row.is_primary = payload.is_primary

    log_audit(
        db,
        user_id=current_user.id,
        tenant_id=target_tenant,
        action="PAYMENT_GATEWAY_SAVE",
        entity_type="tenant_payment_gateway",
        entity_public_id=row.public_id,
        before_data=before_state,
        after_data={
            "provider_code": provider_code,
            "environment": row.environment,
            "is_active": row.is_active,
            "is_primary": row.is_primary,
            "has_api_key": bool(row.api_key_enc),
        },
        ip_address=_client_ip(request),
    )
    db.commit()
    db.refresh(row)
    preset = {"provider_code": provider_code, "display_name": PAYMENT_PRESET_MAP[provider_code]}
    return _serialize_payment_item(preset, row, target_tenant)


@router.post("/payment/{provider_code}/test", response_model=IntegrationTestResponse)
def test_payment_gateway(
    provider_code: PaymentGatewayCode,
    request: Request,
    tenant_id: Optional[str] = Query(default=None),
    current_user: User = Depends(require_roles("owner", "superadmin")),
    db: Session = Depends(get_db),
) -> IntegrationTestResponse:
    target_tenant = _resolve_target_tenant_id(current_user, db, tenant_id)
    repo = TenantScopedRepository(db, TenantPaymentGateway, target_tenant)
    row = db.execute(
        repo.base_query().where(TenantPaymentGateway.provider_code == provider_code)
    ).scalar_one_or_none()
    if row is None:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Simpan konfigurasi Payment Gateway ini sebelum melakukan tes koneksi.",
        )

    api_key = decrypt_secret(row.api_key_enc)
    test_status, message, latency_ms = test_payment_gateway_connection(
        provider_code=provider_code,
        environment=row.environment,
        merchant_code=row.merchant_code,
        api_key=api_key,
    )
    now = utcnow()
    row.last_test_status = test_status
    row.last_test_message = message[:255]
    row.last_tested_at = now

    log_audit(
        db,
        user_id=current_user.id,
        tenant_id=target_tenant,
        action="PAYMENT_GATEWAY_TEST",
        entity_type="tenant_payment_gateway",
        entity_public_id=row.public_id,
        after_data={
            "provider_code": provider_code,
            "environment": row.environment,
            "status": test_status,
            "latency_ms": latency_ms,
        },
        ip_address=_client_ip(request),
    )
    db.commit()
    return IntegrationTestResponse(
        provider_code=provider_code,
        status=test_status,  # type: ignore[arg-type]
        message=message,
        latency_ms=latency_ms,
        tested_at=now,
    )


# ==================== 4. WHATSAPP GATEWAY INDONESIA ====================


@router.get("/whatsapp", response_model=List[WhatsappGatewayResponse])
def list_whatsapp_gateways(
    tenant_id: Optional[str] = Query(default=None),
    current_user: User = Depends(require_roles("owner", "superadmin")),
    db: Session = Depends(get_db),
) -> List[WhatsappGatewayResponse]:
    target_tenant = _resolve_target_tenant_id(current_user, db, tenant_id)
    repo = TenantScopedRepository(db, TenantWhatsappGateway, target_tenant)
    rows = db.execute(repo.base_query()).scalars().all()
    row_map = {row.provider_code: row for row in rows}
    return [
        _serialize_wa_item(preset, row_map.get(preset["provider_code"]))
        for preset in WHATSAPP_GATEWAY_PRESETS
    ]


@router.put("/whatsapp/{provider_code}", response_model=WhatsappGatewayResponse)
def upsert_whatsapp_gateway(
    provider_code: WhatsappGatewayCode,
    payload: WhatsappGatewayUpdateRequest,
    request: Request,
    tenant_id: Optional[str] = Query(default=None),
    current_user: User = Depends(require_roles("owner", "superadmin")),
    db: Session = Depends(get_db),
) -> WhatsappGatewayResponse:
    target_tenant = _resolve_target_tenant_id(current_user, db, tenant_id)

    clean_base_url: Optional[str] = None
    if payload.base_url and payload.base_url.strip():
        if provider_code != "wablas":
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Base URL kustom hanya berlaku untuk Wablas.",
            )
        try:
            clean_base_url = validate_whitelisted_url(
                payload.base_url.strip().rstrip("/"),
                allowed_suffixes=(".wablas.com",),
            )
        except ValueError as exc:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc

    repo = TenantScopedRepository(db, TenantWhatsappGateway, target_tenant)
    row = db.execute(
        repo.base_query().where(TenantWhatsappGateway.provider_code == provider_code)
    ).scalar_one_or_none()

    if payload.is_primary:
        db.execute(
            update(TenantWhatsappGateway)
            .where(
                TenantWhatsappGateway.tenant_id == target_tenant,
                TenantWhatsappGateway.provider_code != provider_code,
            )
            .values(is_primary=False)
        )

    before_state = (
        {
            "is_active": row.is_active,
            "is_primary": row.is_primary,
            "has_api_token": bool(row.api_token_enc),
        }
        if row
        else None
    )

    if row is None:
        row = TenantWhatsappGateway(
            tenant_id=target_tenant,
            provider_code=provider_code,
            api_token_enc=None
            if is_masked_or_empty(payload.api_token)
            else encrypt_secret(payload.api_token),
            secret_key_enc=None
            if is_masked_or_empty(payload.secret_key)
            else encrypt_secret(payload.secret_key),
            sender_number=payload.sender_number.strip() if payload.sender_number else None,
            base_url=clean_base_url,
            is_active=payload.is_active,
            is_primary=payload.is_primary,
        )
        db.add(row)
        db.flush()
    else:
        if not is_masked_or_empty(payload.api_token):
            row.api_token_enc = encrypt_secret(payload.api_token)
        if not is_masked_or_empty(payload.secret_key):
            row.secret_key_enc = encrypt_secret(payload.secret_key)
        row.sender_number = payload.sender_number.strip() if payload.sender_number else None
        row.base_url = clean_base_url
        row.is_active = payload.is_active
        row.is_primary = payload.is_primary

    log_audit(
        db,
        user_id=current_user.id,
        tenant_id=target_tenant,
        action="WA_GATEWAY_SAVE",
        entity_type="tenant_whatsapp_gateway",
        entity_public_id=row.public_id,
        before_data=before_state,
        after_data={
            "provider_code": provider_code,
            "is_active": row.is_active,
            "is_primary": row.is_primary,
            "has_api_token": bool(row.api_token_enc),
        },
        ip_address=_client_ip(request),
    )
    db.commit()
    db.refresh(row)
    preset = {"provider_code": provider_code, "display_name": WA_PRESET_MAP[provider_code]}
    return _serialize_wa_item(preset, row)


@router.post("/whatsapp/{provider_code}/test", response_model=IntegrationTestResponse)
def test_whatsapp_gateway(
    provider_code: WhatsappGatewayCode,
    payload: WhatsappTestRequest,
    request: Request,
    tenant_id: Optional[str] = Query(default=None),
    current_user: User = Depends(require_roles("owner", "superadmin")),
    db: Session = Depends(get_db),
) -> IntegrationTestResponse:
    target_tenant = _resolve_target_tenant_id(current_user, db, tenant_id)
    repo = TenantScopedRepository(db, TenantWhatsappGateway, target_tenant)
    row = db.execute(
        repo.base_query().where(TenantWhatsappGateway.provider_code == provider_code)
    ).scalar_one_or_none()
    if row is None:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Simpan token WhatsApp Gateway ini sebelum mengirim pesan tes.",
        )

    api_token = decrypt_secret(row.api_token_enc)
    secret_key = decrypt_secret(row.secret_key_enc)
    test_status, message, latency_ms = test_whatsapp_gateway_connection(
        provider_code=provider_code,
        api_token=api_token,
        secret_key=secret_key,
        base_url=row.base_url,
        test_phone=payload.test_phone,
    )
    now = utcnow()
    row.last_test_status = test_status
    row.last_test_message = message[:255]
    row.last_tested_at = now

    log_audit(
        db,
        user_id=current_user.id,
        tenant_id=target_tenant,
        action="WA_GATEWAY_TEST",
        entity_type="tenant_whatsapp_gateway",
        entity_public_id=row.public_id,
        after_data={
            "provider_code": provider_code,
            "status": test_status,
            "latency_ms": latency_ms,
        },
        ip_address=_client_ip(request),
    )
    db.commit()
    return IntegrationTestResponse(
        provider_code=provider_code,
        status=test_status,  # type: ignore[arg-type]
        message=message,
        latency_ms=latency_ms,
        tested_at=now,
    )
