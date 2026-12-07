from decimal import Decimal, ROUND_HALF_UP
from typing import Any, Dict, Optional, Tuple

from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.models.core_operations import InventoryMovement
from app.models.master_item import MasterItem
from app.models.pond_warehouse import PondWarehouse
from app.services.addon_registry_service import BRIDGE_WAREHOUSE
from app.services.barcode_service import detect_barcode_format, normalize_barcode_code
from app.services.inventory_service import get_or_create_default_warehouse
from app.services.master_item_import_service import MAX_ITEM_NAME_LEN, normalize_item_name

ZERO_MONEY = Decimal("0.00")
MONEY_QUANT = Decimal("0.01")


def _q2(value: Optional[Decimal]) -> Decimal:
    if value is None:
        return ZERO_MONEY
    return Decimal(str(value)).quantize(MONEY_QUANT, rounding=ROUND_HALF_UP)


def _clean_item_code(raw: Optional[str]) -> Optional[str]:
    if not raw:
        return None
    cleaned = " ".join(str(raw).strip().split())[:60]
    return cleaned or None


def resolve_or_register_master_item(
    db: Session,
    *,
    tenant_id: str,
    branch_id: str,
    item_name: str,
    item_code: Optional[str] = None,
    barcode: Optional[str] = None,
    category: str = "Umum",
    unit_label: str = "pcs",
    cost_price: Decimal = ZERO_MONEY,
    sell_price: Decimal = ZERO_MONEY,
    source_tag: str = "auto_pos",
    is_listed_online: bool = True,
    sync_missing_prices: bool = False,
) -> Tuple[Optional[MasterItem], bool]:
    """
    Cari barang pada Master Barang (tenant_id) berdasarkan nama ternormalisasi, barcode, atau item_code.
    Jika sudah ada: gunakan entri yang ada tanpa menggandakan, dan lengkapi harga/kode bila masih kosong/nol.
    Jika belum ada: daftarkan entri baru secara otomatis dengan presisi Decimal(18,2).
    """
    display_name, norm_name = normalize_item_name(item_name)
    clean_code = _clean_item_code(item_code)
    clean_barcode = normalize_barcode_code(barcode)

    if not norm_name and not clean_barcode and not clean_code:
        return None, False

    existing: Optional[MasterItem] = None

    # 1. Pencarian utama lewat normalized_name (unique per tenant_id)
    if norm_name:
        existing = db.execute(
            select(MasterItem).where(
                MasterItem.tenant_id == tenant_id,
                MasterItem.normalized_name == norm_name[:MAX_ITEM_NAME_LEN],
            )
        ).scalar_one_or_none()

    # 2. Cadangan lewat barcode bila nama belum cocok persis
    if existing is None and clean_barcode:
        existing = (
            db.execute(
                select(MasterItem)
                .where(
                    MasterItem.tenant_id == tenant_id,
                    func.lower(MasterItem.barcode) == clean_barcode.lower(),
                )
                .order_by(MasterItem.is_active.desc(), MasterItem.id.asc())
                .limit(1)
            )
            .scalars()
            .first()
        )

    # 3. Cadangan lewat item_code bila nama & barcode belum cocok
    if existing is None and clean_code:
        existing = (
            db.execute(
                select(MasterItem)
                .where(
                    MasterItem.tenant_id == tenant_id,
                    func.lower(MasterItem.item_code) == clean_code.lower(),
                )
                .order_by(MasterItem.is_active.desc(), MasterItem.id.asc())
                .limit(1)
            )
            .scalars()
            .first()
        )

    cost_val = max(ZERO_MONEY, _q2(cost_price))
    sell_val = max(ZERO_MONEY, _q2(sell_price))
    clean_cat = (category or "Umum").strip()[:60] or "Umum"
    clean_unit = (unit_label or "pcs").strip()[:30] or "pcs"
    clean_tag = (source_tag or "auto_pos").strip()[:40] or "auto_pos"

    if existing is not None:
        if not existing.is_active:
            existing.is_active = True
        if not existing.branch_id and branch_id:
            existing.branch_id = branch_id
        if sync_missing_prices:
            if _q2(existing.default_cost_price) <= ZERO_MONEY and cost_val > ZERO_MONEY:
                existing.default_cost_price = cost_val
            if _q2(existing.default_sell_price) <= ZERO_MONEY and sell_val > ZERO_MONEY:
                existing.default_sell_price = sell_val
        if clean_code and not (existing.item_code and existing.item_code.strip()):
            existing.item_code = clean_code
        if clean_barcode and not (existing.barcode and existing.barcode.strip()):
            dup_bc = db.execute(
                select(MasterItem.id).where(
                    MasterItem.tenant_id == tenant_id,
                    MasterItem.id != existing.id,
                    MasterItem.is_active.is_(True),
                    func.lower(MasterItem.barcode) == clean_barcode.lower(),
                )
            ).scalar_one_or_none()
            if dup_bc is None:
                existing.barcode = clean_barcode
                existing.barcode_format = detect_barcode_format(clean_barcode)
        db.flush()
        return existing, False

    if len(display_name) < 1:
        display_name = clean_code or clean_barcode or "Item Baru"
        _, norm_name = normalize_item_name(display_name)
    if not norm_name:
        return None, False

    resolved_barcode: Optional[str] = None
    resolved_format: Optional[str] = None
    if clean_barcode:
        dup_bc = db.execute(
            select(MasterItem.id).where(
                MasterItem.tenant_id == tenant_id,
                MasterItem.is_active.is_(True),
                func.lower(MasterItem.barcode) == clean_barcode.lower(),
            )
        ).scalar_one_or_none()
        if dup_bc is None:
            resolved_barcode = clean_barcode
            resolved_format = detect_barcode_format(clean_barcode)

    new_master = MasterItem(
        tenant_id=tenant_id,
        branch_id=branch_id,
        item_code=clean_code,
        barcode=resolved_barcode,
        barcode_format=resolved_format,
        name=display_name[:MAX_ITEM_NAME_LEN],
        normalized_name=norm_name[:MAX_ITEM_NAME_LEN],
        category=clean_cat,
        unit_label=clean_unit,
        default_cost_price=cost_val,
        default_sell_price=sell_val,
        default_stock_qty=0,
        source_tag=clean_tag,
        is_listed_online=bool(is_listed_online),
        is_active=True,
    )
    try:
        with db.begin_nested():
            db.add(new_master)
            db.flush()
        return new_master, True
    except IntegrityError:
        concurrent = db.execute(
            select(MasterItem).where(
                MasterItem.tenant_id == tenant_id,
                MasterItem.normalized_name == norm_name[:MAX_ITEM_NAME_LEN],
            )
        ).scalar_one_or_none()
        if concurrent is not None:
            return concurrent, False
        raise


def has_warehouse_item_record(
    db: Session,
    *,
    tenant_id: str,
    warehouse_id: int,
    item_name: str,
) -> bool:
    """Periksa apakah nama item (ternormalisasi) sudah memiliki catatan mutasi pada gudang tertentu."""
    _, norm_name = normalize_item_name(item_name)
    if not norm_name:
        return False
    rows = (
        db.execute(
            select(InventoryMovement.item_name).where(
                InventoryMovement.tenant_id == tenant_id,
                InventoryMovement.warehouse_id == warehouse_id,
                InventoryMovement.koi_item_id.is_(None),
            )
        )
        .scalars()
        .all()
    )
    for row_name in rows:
        if normalize_item_name(row_name)[1] == norm_name:
            return True
    return False


def ensure_transaction_item_registered(
    db: Session,
    *,
    tenant_id: str,
    branch_id: str,
    item_name: str,
    item_code: Optional[str] = None,
    barcode: Optional[str] = None,
    category: str = "Umum",
    unit_label: str = "pcs",
    cost_price: Decimal = ZERO_MONEY,
    sell_price: Decimal = ZERO_MONEY,
    source_tag: str = "auto_pos",
    warehouse: Optional[PondWarehouse] = None,
    warehouse_movement_handled: bool = True,
    reference_type: str = "auto_registry",
    reference_id: Optional[str] = None,
    qty: int = 0,
    is_listed_online: bool = True,
) -> Dict[str, Any]:
    """
    Layanan terpusat pendaftaran item baru pada transaksi POS, Invoice, & Kuitansi:
    1. Menjaga 1 entri MasterItem unik per (tenant_id, normalized_name).
    2. Memastikan gudang outlet/cabang aktif siap menerima atau sudah mencatat pergerakan item terkait.
    """
    target_wh = warehouse or get_or_create_default_warehouse(db, tenant_id, branch_id)
    master_row, master_created = resolve_or_register_master_item(
        db,
        tenant_id=tenant_id,
        branch_id=branch_id,
        item_name=item_name,
        item_code=item_code,
        barcode=barcode,
        category=category,
        unit_label=unit_label,
        cost_price=cost_price,
        sell_price=sell_price,
        source_tag=source_tag,
        is_listed_online=is_listed_online,
    )
    canonical_name = master_row.name if master_row is not None else item_name.strip()[:MAX_ITEM_NAME_LEN]

    wh_record_created = False
    if not warehouse_movement_handled and canonical_name:
        if not has_warehouse_item_record(
            db,
            tenant_id=tenant_id,
            warehouse_id=target_wh.id,
            item_name=canonical_name,
        ):
            cost_dec = max(ZERO_MONEY, _q2(cost_price))
            safe_qty = max(0, int(qty))
            total_cost = _q2(cost_dec * safe_qty) if safe_qty > 0 else ZERO_MONEY
            db.add(
                InventoryMovement(
                    tenant_id=tenant_id,
                    branch_id=branch_id,
                    warehouse_id=target_wh.id,
                    koi_item_id=None,
                    item_name=canonical_name,
                    movement_type="auto_in",
                    qty=safe_qty,
                    unit_cost=cost_dec,
                    total_cost=total_cost,
                    reference_type=reference_type,
                    reference_id=reference_id,
                    source_module=BRIDGE_WAREHOUSE,
                    source_ref_id=f"master:{master_row.public_id}"[:64] if master_row is not None else None,
                    is_listed_online=bool(is_listed_online),
                    notes="Auto-daftar item ke gudang outlet aktif.",
                )
            )
            db.flush()
            wh_record_created = True

    return {
        "master_item": master_row,
        "master_created": master_created,
        "canonical_name": canonical_name,
        "warehouse_id": target_wh.id,
        "warehouse_created": wh_record_created,
    }
