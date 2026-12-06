import re
from decimal import Decimal
from typing import Dict, List, Optional, Tuple

from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from app.models.core_operations import InventoryMovement
from app.models.koi_item import KoiItem
from app.models.master_item import MasterItem
from app.models.pond_warehouse import PondWarehouse
from app.services.inventory_service import (
    compute_warehouse_item_available_qty,
    get_or_create_default_warehouse,
)
from app.services.master_item_import_service import normalize_item_name

ALLOWED_BARCODE_FORMATS = ("EAN-13", "EAN-8", "UPC-A", "CODE-128", "QR", "CUSTOM")


def normalize_barcode_code(raw: Optional[str]) -> Optional[str]:
    """Bersihkan input hasil scan atau ketikan manual tanpa merusak isi kode."""
    if raw is None:
        return None
    cleaned = " ".join(str(raw).replace("\r", " ").replace("\n", " ").strip().split())
    if not cleaned:
        return None
    return cleaned[:80]


def _ean_checksum_ok(digits: str) -> bool:
    """Validasi digit pemeriksa GS1 (EAN-13 / EAN-8 / UPC-A) agar deteksi presisi."""
    if not digits.isdigit() or len(digits) < 2:
        return False
    body = digits[:-1]
    check_digit = int(digits[-1])
    total = 0
    for idx, ch in enumerate(reversed(body)):
        weight = 3 if idx % 2 == 0 else 1
        total += int(ch) * weight
    expected = (10 - (total % 10)) % 10
    return expected == check_digit


def detect_barcode_format(code: str, explicit_format: Optional[str] = None) -> str:
    """Deteksi otomatis format barcode/QR standar ritel Indonesia maupun kode kustom."""
    if explicit_format:
        upper = explicit_format.strip().upper().replace("_", "-")
        if upper in ALLOWED_BARCODE_FORMATS:
            return upper

    clean = normalize_barcode_code(code) or ""
    if not clean:
        return "CUSTOM"

    if clean.isdigit():
        if len(clean) == 13 and _ean_checksum_ok(clean):
            return "EAN-13"
        if len(clean) == 8 and _ean_checksum_ok(clean):
            return "EAN-8"
        if len(clean) == 12 and _ean_checksum_ok(clean):
            return "UPC-A"
        if len(clean) == 13:
            return "EAN-13"
        if len(clean) == 8:
            return "EAN-8"
        if len(clean) == 12:
            return "UPC-A"
        return "CODE-128"

    lowered = clean.lower()
    if (
        lowered.startswith("http://")
        or lowered.startswith("https://")
        or lowered.startswith("{")
        or len(clean) > 28
        or " " in clean
    ):
        return "QR"

    if re.fullmatch(r"[A-Za-z0-9\-._/+]+", clean):
        return "CODE-128"

    return "QR"


def lookup_tenant_items_by_barcode(
    db: Session,
    tenant_id: str,
    raw_code: str,
    *,
    include_cost: bool,
) -> Dict[str, object]:
    """
    Cari kecocokan persis barcode/QR/SKU di MasterItem & KoiItem milik tenant.
    Mengembalikan duplicate_barcode=True jika >1 item berbeda memakai kode yang sama.
    """
    clean_code = normalize_barcode_code(raw_code)
    if not clean_code:
        return {
            "code": "",
            "detected_format": "CUSTOM",
            "duplicate_barcode": False,
            "matches": [],
        }

    detected_format = detect_barcode_format(clean_code)
    matches: List[Dict[str, object]] = []
    seen_keys = set()

    koi_rows = (
        db.execute(
            select(KoiItem)
            .where(
                KoiItem.tenant_id == tenant_id,
                KoiItem.deleted_at.is_(None),
                or_(
                    func.lower(KoiItem.barcode) == clean_code.lower(),
                    func.lower(KoiItem.sku) == clean_code.lower(),
                ),
            )
            .order_by(KoiItem.stock_qty.desc(), KoiItem.id.asc())
            .limit(20)
        )
        .scalars()
        .all()
    )

    for k in koi_rows:
        key = ("koi", k.public_id)
        if key in seen_keys:
            continue
        seen_keys.add(key)
        effective_sell = k.promo_price if k.promo_price is not None else k.sell_price
        matches.append(
            {
                "match_source": "koi_catalog",
                "public_id": k.public_id,
                "koi_item_public_id": k.public_id,
                "warehouse_public_id": None,
                "warehouse_name": "Katalog Koi",
                "item_name": k.name,
                "sku_or_code": k.sku,
                "barcode": k.barcode or k.sku,
                "barcode_format": k.barcode_format or detect_barcode_format(k.barcode or k.sku),
                "unit_label": "ekor",
                "available_qty": int(k.stock_qty),
                "sell_price": effective_sell,
                "unit_cost": k.cost_price if include_cost else None,
                "source_module": "koi_catalog",
                "source_ref_id": k.public_id,
                "use_existing_stock": True,
            }
        )

    master_rows = (
        db.execute(
            select(MasterItem)
            .where(
                MasterItem.tenant_id == tenant_id,
                MasterItem.is_active.is_(True),
                or_(
                    func.lower(MasterItem.barcode) == clean_code.lower(),
                    func.lower(MasterItem.item_code) == clean_code.lower(),
                ),
            )
            .order_by(MasterItem.id.asc())
            .limit(25)
        )
        .scalars()
        .all()
    )

    # Cek stok gudang aktual berdasarkan nama barang jika tersedia
    wh_names: Dict[int, PondWarehouse] = {}
    if master_rows:
        wh_list = (
            db.execute(select(PondWarehouse).where(PondWarehouse.tenant_id == tenant_id))
            .scalars()
            .all()
        )
        wh_names = {w.id: w for w in wh_list}

    for m in master_rows:
        norm = normalize_item_name(m.name)[1]
        # Hindari duplikat apabila nama sudah masuk dari koi_catalog dengan kode barcode identik
        if any(str(existing.get("item_name", "")).strip().lower() == m.name.strip().lower() for existing in matches):
            continue
        key = ("master", m.public_id)
        if key in seen_keys:
            continue
        seen_keys.add(key)

        avail_qty = int(m.default_stock_qty or 0)
        wh_pub_id: Optional[str] = None
        wh_label: Optional[str] = "Master Barang"
        use_stock = False
        src_mod = "core"
        src_ref: Optional[str] = None
        effective_cost = m.default_cost_price

        wh_avail, wh_cost, best_wh_id, wh_src_mod, wh_src_ref = compute_warehouse_item_available_qty(
            db, tenant_id, item_name=m.name
        )
        if wh_avail > 0 and best_wh_id is not None and best_wh_id in wh_names:
            wh_obj = wh_names[best_wh_id]
            avail_qty = int(wh_avail)
            wh_pub_id = wh_obj.public_id
            wh_label = wh_obj.name
            use_stock = True
            src_mod = wh_src_mod or "warehouse"
            src_ref = wh_src_ref
            if (effective_cost is None or effective_cost <= Decimal("0.00")) and wh_cost > Decimal("0.00"):
                effective_cost = wh_cost

        matches.append(
            {
                "match_source": "master_item",
                "public_id": m.public_id,
                "koi_item_public_id": None,
                "warehouse_public_id": wh_pub_id,
                "warehouse_name": wh_label,
                "item_name": m.name,
                "sku_or_code": m.item_code,
                "barcode": m.barcode or m.item_code,
                "barcode_format": m.barcode_format or detect_barcode_format(m.barcode or m.item_code or clean_code),
                "unit_label": m.unit_label or "pcs",
                "available_qty": avail_qty,
                "sell_price": m.default_sell_price or Decimal("0.00"),
                "unit_cost": effective_cost if include_cost else None,
                "source_module": src_mod,
                "source_ref_id": src_ref,
                "use_existing_stock": use_stock,
            }
        )

    # Jika tidak ada di master_items/koi_items, pastikan default warehouse tidak crash bila diperlukan
    if not matches and wh_names:
        pass
    _ = get_or_create_default_warehouse

    return {
        "code": clean_code,
        "detected_format": detected_format,
        "duplicate_barcode": len(matches) > 1,
        "matches": matches,
    }


def resolve_movement_barcodes(
    db: Session,
    tenant_id: str,
    movements: List[InventoryMovement],
) -> Tuple[Dict[int, Tuple[Optional[str], Optional[str]]], Dict[str, Tuple[Optional[str], Optional[str]]]]:
    """Ambil peta barcode dari KoiItem & MasterItem untuk memperkaya daftar pergerakan Gudang tanpa query N+1."""
    koi_ids = {m.koi_item_id for m in movements if m.koi_item_id is not None}
    norm_names = {normalize_item_name(m.item_name)[1] for m in movements if m.item_name}
    norm_names.discard("")

    koi_map: Dict[int, Tuple[Optional[str], Optional[str]]] = {}
    if koi_ids:
        rows = (
            db.execute(
                select(KoiItem.id, KoiItem.barcode, KoiItem.barcode_format).where(
                    KoiItem.tenant_id == tenant_id,
                    KoiItem.id.in_(list(koi_ids)),
                )
            )
            .all()
        )
        for kid, bc, bfmt in rows:
            koi_map[int(kid)] = (bc, bfmt)

    master_map: Dict[str, Tuple[Optional[str], Optional[str]]] = {}
    if norm_names:
        mrows = (
            db.execute(
                select(MasterItem.normalized_name, MasterItem.barcode, MasterItem.barcode_format).where(
                    MasterItem.tenant_id == tenant_id,
                    MasterItem.normalized_name.in_(list(norm_names)),
                )
            )
            .all()
        )
        for nname, bc, bfmt in mrows:
            master_map[str(nname)] = (bc, bfmt)

    return koi_map, master_map
