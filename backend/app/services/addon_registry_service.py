from typing import Any, Dict, List, Optional, Tuple

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models.tenant import Tenant
from app.models.tenant_entitlement import TenantAddon
from app.services.business_mode_service import (
    is_addon_allowed_for_business_mode,
    normalize_business_mode,
)
from app.services.security_utils import ensure_utc, utcnow

BRIDGE_CORE = "core"
BRIDGE_WAREHOUSE = "warehouse"
BRIDGE_POND_CULTIVATION = "pond_cultivation"
BRIDGE_LAND_ORCHARD = "land_orchard"

VALID_BRIDGE_MODULES: Tuple[str, ...] = (
    BRIDGE_CORE,
    BRIDGE_WAREHOUSE,
    BRIDGE_POND_CULTIVATION,
    BRIDGE_LAND_ORCHARD,
)

ADDON_REGISTRY_CATALOG: List[Dict[str, Any]] = [
    {
        "code": BRIDGE_CORE,
        "name": "Core ERP & Keuangan SAK",
        "short_label": "Inti / Langsung",
        "source_badge": "Input Langsung",
        "description": "Pondasi penjualan kasir, pemasukan, pengeluaran, piutang, dan laporan SAK.",
        "default_active": True,
        "legacy_addon_code": "core_erp",
    },
    {
        "code": BRIDGE_WAREHOUSE,
        "name": "Gudang & Stok Barang",
        "short_label": "Gudang / Stok",
        "source_badge": "Gudang",
        "description": "Pelacakan sisa stok gudang, stok masuk, dan pemakaian bahan baku di seluruh transaksi.",
        "default_active": True,
        "legacy_addon_code": None,
    },
    {
        "code": BRIDGE_POND_CULTIVATION,
        "name": "Pengolahan Kolam & Budidaya",
        "short_label": "Kolam / Panen",
        "source_badge": "Hasil Panen Kolam",
        "description": "Jembatan hasil panen kolam & budidaya ikan menuju stok gudang, POS, dan laporan SAK.",
        "default_active": False,
        "legacy_addon_code": "pond_management",
    },
    {
        "code": BRIDGE_LAND_ORCHARD,
        "name": "Pengolahan Lahan & Kebun",
        "short_label": "Lahan / Kebun",
        "source_badge": "Hasil Kebun / Lahan",
        "description": "Jembatan hasil panen lahan/buah menuju stok gudang, penjualan, dan jurnal SAK.",
        "default_active": False,
        "legacy_addon_code": "land_orchard",
    },
]

_META_BY_CODE: Dict[str, Dict[str, Any]] = {
    str(item["code"]): item for item in ADDON_REGISTRY_CATALOG
}


def validate_source_module(value: Optional[str]) -> Optional[str]:
    """Validasi dan normalisasi kode modul asal sumber standar (Python 3.9 strict)."""
    if value is None:
        return None
    cleaned = str(value).strip().lower()
    if not cleaned:
        return None
    if cleaned not in VALID_BRIDGE_MODULES:
        allowed = ", ".join(VALID_BRIDGE_MODULES)
        raise ValueError(
            f"Kode modul asal sumber '{cleaned}' tidak dikenal. Pilihan valid: {allowed}."
        )
    return cleaned


def get_source_module_badge(module_code: Optional[str]) -> str:
    """Kembalikan label singkat ramah petani untuk kode modul asal sumber."""
    if not module_code:
        return "Input Langsung"
    meta = _META_BY_CODE.get(module_code.strip().lower())
    if meta is None:
        return "Input Langsung"
    return str(meta["source_badge"])


def get_active_bridge_modules(db: Session, tenant_id: str) -> List[str]:
    """
    Kembalikan daftar modul standar aktif untuk tenant yang selaras dengan mode usaha.
    `core` dan `warehouse` selalu aktif pada semua paket agar siap tersambung add-on.
    """
    now = utcnow()
    tenant_mode = db.execute(
        select(Tenant.business_mode).where(Tenant.public_id == tenant_id)
    ).scalar_one_or_none()
    mode = normalize_business_mode(tenant_mode)

    rows = db.execute(
        select(TenantAddon).where(TenantAddon.tenant_id == tenant_id)
    ).scalars().all()

    enabled_legacy = set()
    for row in rows:
        exp = ensure_utc(row.expires_at)
        if row.is_enabled and (exp is None or exp > now):
            enabled_legacy.add(row.addon_code)

    active: List[str] = [BRIDGE_CORE, BRIDGE_WAREHOUSE]
    if (
        is_addon_allowed_for_business_mode(mode, BRIDGE_POND_CULTIVATION)
        and is_addon_allowed_for_business_mode(mode, "pond_management")
        and ("pond_management" in enabled_legacy or BRIDGE_POND_CULTIVATION in enabled_legacy)
    ):
        active.append(BRIDGE_POND_CULTIVATION)
    if is_addon_allowed_for_business_mode(mode, BRIDGE_LAND_ORCHARD) and (
        BRIDGE_LAND_ORCHARD in enabled_legacy or mode == "palawija_farm"
    ):
        active.append(BRIDGE_LAND_ORCHARD)
    return active


def is_bridge_module_active(db: Session, tenant_id: str, module_code: str) -> bool:
    """Periksa apakah modul jembatan add-on aktif untuk tenant tertentu."""
    normalized = (module_code or "").strip().lower()
    if normalized not in VALID_BRIDGE_MODULES:
        return False
    return normalized in get_active_bridge_modules(db, tenant_id)


def get_tenant_addon_registry(db: Session, tenant_id: str) -> List[Dict[str, Any]]:
    """Kembalikan katalog lengkap modul bridge add-on beserta status aktif tenant."""
    active_set = set(get_active_bridge_modules(db, tenant_id))
    result: List[Dict[str, Any]] = []
    for item in ADDON_REGISTRY_CATALOG:
        code = str(item["code"])
        result.append(
            {
                "code": code,
                "name": str(item["name"]),
                "short_label": str(item["short_label"]),
                "source_badge": str(item["source_badge"]),
                "description": str(item["description"]),
                "default_active": bool(item["default_active"]),
                "is_active": code in active_set,
                "legacy_addon_code": item["legacy_addon_code"],
            }
        )
    return result
