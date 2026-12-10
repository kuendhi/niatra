from typing import Any, Dict, List, Optional, Tuple

from sqlalchemy import select, update
from sqlalchemy.orm import Session

from app.core.crypto_vault import (
    decrypt_secret,
    encrypt_secret,
    is_masked_or_empty,
    mask_encrypted_secret,
)
from app.models.tenant import Tenant
from app.models.tenant_integration import TenantAiProvider
from app.schemas.integrations_schema import AiProviderResponse, IntegrationTestResponse
from app.schemas.settings_schema import TenantAiConfigResponse
from app.services.ai_recap_service import resolve_tenant_ai_credentials
from app.services.business_mode_service import normalize_business_mode
from app.services.entitlement_service import get_pending_addon_order_status, is_addon_enabled
from app.services.integration_tester import (
    AI_PROVIDER_PRESETS,
    ALLOWED_AI_HOSTS,
    normalize_ai_model_name,
    test_ai_provider_connection,
    validate_whitelisted_url,
)
from app.services.package_catalog_service import normalize_plan_code
from app.services.security_utils import utcnow

AI_PRESET_MAP: Dict[str, Dict[str, object]] = {
    str(item["provider_code"]): item for item in AI_PROVIDER_PRESETS
}
DEFAULT_AI_MODELS: Dict[str, str] = {
    str(item["provider_code"]): str(item["model_name"]) for item in AI_PROVIDER_PRESETS
}

ALLOWED_VENDOR_AI_PROVIDERS = {
    "gemini",
    "openai",
    "anthropic",
    "groq",
    "deepseek",
    "openrouter",
    "custom_compatible",
}


def serialize_ai_provider_item(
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


def list_tenant_ai_providers(db: Session, tenant_id: str) -> List[AiProviderResponse]:
    rows = (
        db.execute(select(TenantAiProvider).where(TenantAiProvider.tenant_id == tenant_id))
        .scalars()
        .all()
    )
    row_map = {row.provider_code: row for row in rows}
    items = [
        serialize_ai_provider_item(preset, row_map.get(str(preset["provider_code"])))
        for preset in AI_PROVIDER_PRESETS
    ]
    items.sort(key=lambda x: (not x.is_primary, x.priority_order))
    return items


def build_tenant_ai_config_response(
    db: Session, tenant: Tenant
) -> TenantAiConfigResponse:
    has_key = bool(tenant.ai_api_key)
    masked = mask_encrypted_secret(tenant.ai_api_key) if has_key else ""
    is_conn, resolved_provider, resolved_model, _, conn_msg = resolve_tenant_ai_credentials(
        db, tenant.public_id
    )
    if not has_key and resolved_provider:
        row = (
            db.execute(
                select(TenantAiProvider).where(
                    TenantAiProvider.tenant_id == tenant.public_id,
                    TenantAiProvider.provider_code == resolved_provider,
                )
            )
            .scalars()
            .first()
        )
        if row is not None and row.api_key_enc:
            has_key = True
            masked = mask_encrypted_secret(row.api_key_enc)

    effective_provider = tenant.ai_provider or resolved_provider
    effective_raw_model = tenant.ai_model or resolved_model
    normalized_model = (
        normalize_ai_model_name(effective_provider, effective_raw_model)
        if effective_provider and effective_raw_model
        else effective_raw_model
    )
    addon_ok, _ = is_addon_enabled(db, tenant.public_id, "ai_assistant")
    effective_enabled = bool((tenant.ai_api_enabled or is_conn) and addon_ok)
    effective_connected = bool(is_conn and addon_ok)
    conn_label = (
        "Terkoneksi"
        if effective_connected
        else ("Perlu Add-On Asisten AI" if not addon_ok else conn_msg)
    )
    return TenantAiConfigResponse(
        ai_api_enabled=effective_enabled,
        ai_provider=effective_provider,
        ai_model=normalized_model,
        has_api_key=has_key or is_conn,
        api_key_masked=masked or ("••••••••" if is_conn else ""),
        is_connected=effective_connected,
        connection_label=conn_label,
    )


def get_tenant_ai_addon_status(db: Session, tenant: Tenant) -> Dict[str, Any]:
    ai_addon_active, _ = is_addon_enabled(db, tenant.public_id, "ai_assistant")
    pending_status = get_pending_addon_order_status(db, tenant.public_id, "ai_assistant")
    ai_order_pending = pending_status in ("pending", "waiting_verification", "paid")
    if ai_addon_active:
        label = "Aktif"
    elif ai_order_pending:
        label = "Menunggu ACC Super Admin"
    else:
        label = "Belum Aktif (Perlu Add-On Asisten AI)"
    return {
        "ai_addon_active": bool(ai_addon_active),
        "ai_order_pending": bool(ai_order_pending),
        "ai_addon_status_label": label,
    }


def sync_provider_row_to_tenant_ai_fields(
    db: Session,
    tenant: Optional[Tenant],
    row: TenantAiProvider,
) -> None:
    """Sinkronkan perubahan pada TenantAiProvider ke kolom AI pada Tenant agar konsisten dua arah."""
    if tenant is None:
        return
    normalized_model = normalize_ai_model_name(row.provider_code, row.model_name)
    should_promote = bool(row.is_primary) or (
        bool(row.is_active) and bool(row.api_key_enc) and not bool(tenant.ai_api_key)
    )
    if should_promote:
        tenant.ai_provider = row.provider_code
        tenant.ai_model = normalized_model
        if row.api_key_enc:
            tenant.ai_api_key = row.api_key_enc
        tenant.ai_api_enabled = bool(row.is_active)
        return

    if (tenant.ai_provider or "").strip().lower() == row.provider_code:
        tenant.ai_model = normalized_model
        if row.api_key_enc:
            tenant.ai_api_key = row.api_key_enc
        if row.is_active:
            tenant.ai_api_enabled = True
        else:
            fallback = (
                db.execute(
                    select(TenantAiProvider)
                    .where(
                        TenantAiProvider.tenant_id == tenant.public_id,
                        TenantAiProvider.provider_code != row.provider_code,
                        TenantAiProvider.is_active.is_(True),
                        TenantAiProvider.api_key_enc.is_not(None),
                    )
                    .order_by(
                        TenantAiProvider.is_primary.desc(),
                        TenantAiProvider.priority_order.asc(),
                    )
                    .limit(1)
                )
                .scalars()
                .first()
            )
            if fallback is not None:
                fallback.is_primary = True
                tenant.ai_provider = fallback.provider_code
                tenant.ai_model = normalize_ai_model_name(
                    fallback.provider_code, fallback.model_name
                )
                tenant.ai_api_key = fallback.api_key_enc
                tenant.ai_api_enabled = True
            else:
                tenant.ai_api_enabled = False


def sync_tenant_ai_fields_to_provider_row(
    db: Session,
    tenant: Tenant,
    *,
    provider_code: str,
    model_name: Optional[str],
    encrypted_api_key: Optional[str],
    is_active: bool,
    base_url: Optional[str] = None,
    set_primary: bool = True,
    clear_api_key: bool = False,
) -> Optional[TenantAiProvider]:
    """Sinkronkan konfigurasi AI pada Tenant ke tabel TenantAiProvider untuk provider standar."""
    code = (provider_code or "").strip().lower()
    preset = AI_PRESET_MAP.get(code)
    if preset is None:
        return None

    row = (
        db.execute(
            select(TenantAiProvider).where(
                TenantAiProvider.tenant_id == tenant.public_id,
                TenantAiProvider.provider_code == code,
            )
        )
        .scalars()
        .first()
    )

    if set_primary:
        db.execute(
            update(TenantAiProvider)
            .where(
                TenantAiProvider.tenant_id == tenant.public_id,
                TenantAiProvider.provider_code != code,
            )
            .values(is_primary=False)
        )

    effective_model = normalize_ai_model_name(
        code,
        (model_name or "").strip() or (row.model_name if row else str(preset["model_name"])),
    )

    if row is None:
        if clear_api_key and not encrypted_api_key:
            return None
        row = TenantAiProvider(
            tenant_id=tenant.public_id,
            provider_code=code,
            display_name=str(preset["display_name"]),
            model_name=effective_model,
            api_key_enc=None if clear_api_key else encrypted_api_key,
            base_url=base_url,
            is_active=bool(is_active),
            is_primary=bool(set_primary),
            priority_order=int(preset["priority_order"]),
        )
        db.add(row)
        db.flush()
        return row

    row.model_name = effective_model
    if base_url is not None:
        row.base_url = base_url
    if clear_api_key:
        row.api_key_enc = None
        row.is_active = False
    elif encrypted_api_key:
        row.api_key_enc = encrypted_api_key
        row.is_active = bool(is_active)
    else:
        row.is_active = bool(is_active)

    if set_primary:
        row.is_primary = True
    db.flush()
    return row


def apply_superadmin_tenant_ai_update(
    db: Session,
    tenant: Tenant,
    *,
    provider_code: str,
    model_name: Optional[str],
    raw_api_key: Optional[str],
    base_url: Optional[str],
    is_active: bool,
    is_primary: bool,
    clear_api_key: bool,
) -> Tuple[Dict[str, Any], Dict[str, Any], Optional[TenantAiProvider]]:
    """Simpan konfigurasi API AI vendor oleh Super Admin dan sinkronkan ke Tenant + TenantAiProvider."""
    cleaned_provider = (provider_code or "").strip().lower()
    if cleaned_provider not in ALLOWED_VENDOR_AI_PROVIDERS:
        raise ValueError("Provider AI tidak dikenal.")

    clean_base_url: Optional[str] = None
    if base_url and base_url.strip():
        clean_base_url = validate_whitelisted_url(
            base_url.strip(),
            allowed_exact_hosts=ALLOWED_AI_HOSTS.get(cleaned_provider, ()),
        )

    existing_provider_row = (
        db.execute(
            select(TenantAiProvider).where(
                TenantAiProvider.tenant_id == tenant.public_id,
                TenantAiProvider.provider_code == cleaned_provider,
            )
        )
        .scalars()
        .first()
    )

    before_data = {
        "ai_api_enabled": bool(tenant.ai_api_enabled),
        "ai_provider": tenant.ai_provider,
        "ai_model": tenant.ai_model,
        "has_api_key": bool(tenant.ai_api_key),
    }

    encrypted_new: Optional[str] = None
    if not clear_api_key and raw_api_key is not None and not is_masked_or_empty(raw_api_key):
        encrypted_new = encrypt_secret(raw_api_key.strip())

    # Tentukan API key terenkripsi efektif untuk disinkronkan antara Tenant & TenantAiProvider
    fallback_existing_enc = (
        (existing_provider_row.api_key_enc if existing_provider_row is not None else None)
        or (
            tenant.ai_api_key
            if (tenant.ai_provider or "").strip().lower() == cleaned_provider
            else None
        )
        or (tenant.ai_api_key if is_primary else None)
    )
    effective_enc = None if clear_api_key else (encrypted_new or fallback_existing_enc)

    default_model = str(
        AI_PRESET_MAP.get(cleaned_provider, {}).get(
            "model_name", DEFAULT_AI_MODELS.get(cleaned_provider, "")
        )
    )
    raw_model_val = (model_name or "").strip() or (
        existing_provider_row.model_name if existing_provider_row is not None else default_model
    )
    normalized_model = (
        normalize_ai_model_name(cleaned_provider, raw_model_val) if raw_model_val else None
    )

    effective_active = False if clear_api_key else bool(is_active)

    provider_row = sync_tenant_ai_fields_to_provider_row(
        db,
        tenant,
        provider_code=cleaned_provider,
        model_name=normalized_model,
        encrypted_api_key=effective_enc,
        is_active=effective_active,
        base_url=clean_base_url if base_url is not None else (
            existing_provider_row.base_url if existing_provider_row is not None else None
        ),
        set_primary=bool(is_primary),
        clear_api_key=clear_api_key,
    )

    if is_primary or (tenant.ai_provider or "").strip().lower() == cleaned_provider or not tenant.ai_provider:
        tenant.ai_provider = cleaned_provider
        tenant.ai_model = normalized_model
        if clear_api_key:
            tenant.ai_api_key = None
            tenant.ai_api_enabled = False
        else:
            if effective_enc:
                tenant.ai_api_key = effective_enc
            tenant.ai_api_enabled = effective_active

    if not clear_api_key and not effective_active and provider_row is not None:
        sync_provider_row_to_tenant_ai_fields(db, tenant, provider_row)

    after_data = {
        "ai_api_enabled": bool(tenant.ai_api_enabled),
        "ai_provider": tenant.ai_provider,
        "ai_model": tenant.ai_model,
        "has_api_key": bool(tenant.ai_api_key),
        "provider_code": cleaned_provider,
        "clear_api_key": bool(clear_api_key),
    }
    return before_data, after_data, provider_row


def build_superadmin_tenant_ai_overview(db: Session, tenant: Tenant) -> Dict[str, Any]:
    addon_status = get_tenant_ai_addon_status(db, tenant)
    ai_cfg = build_tenant_ai_config_response(db, tenant)
    providers = list_tenant_ai_providers(db, tenant.public_id)

    has_any_provider_key = any(p.has_api_key for p in providers)
    effective_raw_masked = mask_encrypted_secret(tenant.ai_api_key) if tenant.ai_api_key else ""
    if not effective_raw_masked:
        for p in providers:
            if p.has_api_key and p.api_key_masked:
                effective_raw_masked = p.api_key_masked
                break

    return {
        "tenant_public_id": tenant.public_id,
        "tenant_name": tenant.name,
        "subscription_plan": normalize_plan_code(tenant.subscription_plan),
        "business_mode": normalize_business_mode(getattr(tenant, "business_mode", None)),
        "ai_addon_active": addon_status["ai_addon_active"],
        "ai_order_pending": addon_status["ai_order_pending"],
        "ai_addon_status_label": addon_status["ai_addon_status_label"],
        "raw_ai_api_enabled": bool(tenant.ai_api_enabled),
        "raw_has_api_key": bool(tenant.ai_api_key) or has_any_provider_key,
        "raw_api_key_masked": effective_raw_masked,
        "ai_config": ai_cfg,
        "providers": providers,
    }


def run_superadmin_tenant_ai_test(
    db: Session,
    tenant: Tenant,
    *,
    provider_code: Optional[str] = None,
) -> IntegrationTestResponse:
    target_code = (provider_code or tenant.ai_provider or "").strip().lower()
    row: Optional[TenantAiProvider] = None
    if target_code and target_code in AI_PRESET_MAP:
        row = (
            db.execute(
                select(TenantAiProvider).where(
                    TenantAiProvider.tenant_id == tenant.public_id,
                    TenantAiProvider.provider_code == target_code,
                )
            )
            .scalars()
            .first()
        )
    if row is None and not target_code:
        row = (
            db.execute(
                select(TenantAiProvider)
                .where(
                    TenantAiProvider.tenant_id == tenant.public_id,
                    TenantAiProvider.api_key_enc.is_not(None),
                )
                .order_by(TenantAiProvider.is_primary.desc(), TenantAiProvider.priority_order.asc())
                .limit(1)
            )
            .scalars()
            .first()
        )
        if row is not None:
            target_code = row.provider_code

    plain_key: Optional[str] = None
    model_name = ""
    base_url: Optional[str] = None

    if row is not None and row.api_key_enc:
        plain_key = decrypt_secret(row.api_key_enc)
        model_name = normalize_ai_model_name(row.provider_code, row.model_name)
        base_url = row.base_url
        target_code = row.provider_code
    elif tenant.ai_api_key and (
        not target_code or (tenant.ai_provider or "").strip().lower() == target_code
    ):
        plain_key = decrypt_secret(tenant.ai_api_key)
        if not plain_key and not tenant.ai_api_key.startswith("gAAAAA"):
            plain_key = tenant.ai_api_key.strip()
        target_code = (tenant.ai_provider or target_code or "gemini").strip().lower()
        model_name = normalize_ai_model_name(
            target_code,
            tenant.ai_model or DEFAULT_AI_MODELS.get(target_code, ""),
        )

    if not plain_key:
        raise ValueError("Simpan API Key provider AI vendor ini terlebih dahulu sebelum mengetes.")

    if target_code == "custom_compatible":
        raise ValueError("Tes koneksi otomatis hanya mendukung 6 provider preset AI standar.")

    test_status, message, latency_ms = test_ai_provider_connection(
        provider_code=target_code,
        model_name=model_name,
        api_key=plain_key,
        base_url=base_url,
    )
    now = utcnow()
    if row is not None:
        row.last_test_status = test_status
        row.last_test_message = message[:255]
        row.last_tested_at = now

    return IntegrationTestResponse(
        provider_code=target_code,
        status=test_status,  # type: ignore[arg-type]
        message=message,
        latency_ms=latency_ms,
        tested_at=now,
    )
