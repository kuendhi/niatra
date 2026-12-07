from typing import Dict, List, Literal, Optional, Tuple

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
