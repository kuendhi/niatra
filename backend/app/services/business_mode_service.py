from typing import Any, Dict, List, Literal, Optional, Tuple

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models.tenant import Tenant
from app.models.tenant_entitlement import TenantAddon

BusinessModeCode = Literal[
    "koi_farm",
    "nila_farm",
    "palawija_farm",
    "grocery_store",
    "general",
]

VALID_BUSINESS_MODES: Tuple[str, ...] = (
    "koi_farm",
    "nila_farm",
    "palawija_farm",
    "grocery_store",
    "general",
)

DEFAULT_BUSINESS_MODE: BusinessModeCode = "koi_farm"

BUSINESS_MODE_CATALOG: List[Dict[str, str]] = [
    {
        "code": "koi_farm",
        "label": "Petani Koi",
        "description": "Budidaya ikan koi, keeping, karantina, kolam, & katalog koi.",
    },
    {
        "code": "nila_farm",
        "label": "Budidaya Nila",
        "description": "Budidaya ikan nila, tebar bibit, pakan, kolam, & hasil panen.",
    },
    {
        "code": "palawija_farm",
        "label": "Budidaya Palawija",
        "description": "Budidaya tanaman palawija, pengelolaan lahan/kebun, & hasil panen.",
    },
    {
        "code": "grocery_store",
        "label": "Toko Kelontong",
        "description": "Penjualan ritel toko kelontong, stok gudang, & kasir cepat.",
    },
    {
        "code": "general",
        "label": "Usaha Umum",
        "description": "Mode serbaguna untuk penjualan produk/jasa, gudang, & akuntansi SAK.",
    },
]


def normalize_business_mode(raw: Optional[str]) -> str:
    """Kembalikan business_mode valid atau fallback aman ke 'koi_farm'."""
    if raw is None:
        return DEFAULT_BUSINESS_MODE
    cleaned = str(raw).strip().lower()
    if cleaned in VALID_BUSINESS_MODES:
        return cleaned
    return DEFAULT_BUSINESS_MODE


def validate_business_mode(raw: Optional[str]) -> str:
    """Validasi ketat business_mode saat disimpan/diubah Superadmin."""
    if raw is None or not str(raw).strip():
        return DEFAULT_BUSINESS_MODE
    cleaned = str(raw).strip().lower()
    if cleaned not in VALID_BUSINESS_MODES:
        allowed = ", ".join(VALID_BUSINESS_MODES)
        raise ValueError(
            f"Mode usaha '{cleaned}' tidak dikenal. Pilihan valid: {allowed}."
        )
    return cleaned


def validate_optional_branch_business_mode(raw: Optional[str]) -> Optional[str]:
    """Validasi mode usaha opsional tingkat outlet; None/kosong/'inherit' berarti ikut mode vendor."""
    if raw is None:
        return None
    cleaned = str(raw).strip().lower()
    if not cleaned or cleaned in ("inherit", "default", "vendor"):
        return None
    return validate_business_mode(cleaned)


def resolve_effective_business_mode(
    tenant_mode: Optional[str], branch_mode: Optional[str] = None
) -> str:
    """Kembalikan mode usaha efektif outlet dengan fallback aman ke mode usaha vendor."""
    if branch_mode is not None:
        cleaned = str(branch_mode).strip().lower()
        if cleaned in VALID_BUSINESS_MODES:
            return cleaned
    return normalize_business_mode(tenant_mode)


BUSINESS_MODE_HIDDEN_ADDONS: Dict[str, Tuple[str, ...]] = {
    "koi_farm": ("land_orchard", "palawija_cultivation"),
    "nila_farm": ("land_orchard", "palawija_cultivation"),
    "palawija_farm": (
        "pond_management",
        "pond_cultivation",
        "fish_keeping",
        "fish_cultivation",
        "ponds",
    ),
    "grocery_store": (
        "pond_management",
        "pond_cultivation",
        "land_orchard",
        "fish_keeping",
        "fish_cultivation",
        "palawija_cultivation",
        "ponds",
    ),
    "general": (),
}

BUSINESS_MODE_RECOMMENDED_ADDONS: Dict[str, Tuple[str, ...]] = {
    "koi_farm": ("pond_management",),
    "nila_farm": ("pond_management",),
    "palawija_farm": (),
    "grocery_store": (),
    "general": (),
}


def get_hidden_addons_for_business_mode(mode: Optional[str]) -> Tuple[str, ...]:
    """Daftar kode add-on / modul yang dinonaktifkan otomatis untuk mode usaha tertentu."""
    normalized = normalize_business_mode(mode)
    return BUSINESS_MODE_HIDDEN_ADDONS.get(normalized, ())


def get_recommended_addons_for_business_mode(mode: Optional[str]) -> Tuple[str, ...]:
    """Daftar kode add-on operasional bawaan yang diaktifkan saat berpindah ke mode usaha ini."""
    normalized = normalize_business_mode(mode)
    return BUSINESS_MODE_RECOMMENDED_ADDONS.get(normalized, ())


def is_addon_allowed_for_business_mode(
    mode: Optional[str], addon_or_module_code: Optional[str]
) -> bool:
    """Periksa apakah add-on atau kode modul relevan & diizinkan untuk mode usaha tenant."""
    if not addon_or_module_code:
        return True
    cleaned = str(addon_or_module_code).strip().lower()
    if cleaned in ("core_erp", "core", "warehouse"):
        return True
    hidden = get_hidden_addons_for_business_mode(mode)
    return cleaned not in hidden


def sync_addons_with_business_mode(
    db: Session,
    tenant: Tenant,
    *,
    enable_recommended: bool = True,
) -> Dict[str, Any]:
    """
    Sinkronkan status aktif/nonaktif add-on milik tenant agar selalu selaras dengan `business_mode`.
    Riwayat baris `TenantAddon`, `expires_at`, dan `max_branches` tetap dijaga (tidak pernah dihapus).
    """
    from app.services.entitlement_service import ensure_tenant_addons
    from app.services.package_catalog_service import get_plan_included_runtime_addons
    from app.services.security_utils import ensure_utc, utcnow

    mode = normalize_business_mode(getattr(tenant, "business_mode", None))
    rows: List[TenantAddon] = ensure_tenant_addons(db, tenant)
    if not rows:
        rows = (
            db.execute(
                select(TenantAddon).where(TenantAddon.tenant_id == tenant.public_id)
            )
            .scalars()
            .all()
        )

    recommended = set(get_recommended_addons_for_business_mode(mode))
    plan_included_addons = (
        get_plan_included_runtime_addons(db, getattr(tenant, "subscription_plan", None))
        if enable_recommended
        else set()
    )
    now = utcnow()
    enabled_addons: List[str] = []
    disabled_addons: List[str] = []

    for row in rows:
        code = str(row.addon_code)
        if code == "core_erp":
            if not row.is_enabled:
                row.is_enabled = True
            enabled_addons.append(code)
            continue

        if not is_addon_allowed_for_business_mode(mode, code):
            if row.is_enabled:
                row.is_enabled = False
                disabled_addons.append(code)
            continue

        if enable_recommended and code in recommended:
            exp = ensure_utc(row.expires_at)
            has_paid_expiry = exp is not None and exp > now
            included_in_plan = code in plan_included_addons
            if (included_in_plan or has_paid_expiry) and (exp is None or exp > now):
                if not row.is_enabled:
                    row.is_enabled = True
                    enabled_addons.append(code)

    db.flush()
    return {
        "business_mode": mode,
        "enabled_addons": enabled_addons,
        "disabled_addons": disabled_addons,
    }
