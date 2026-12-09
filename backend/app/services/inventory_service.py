import math
from decimal import Decimal, ROUND_HALF_UP
from typing import Any, Dict, List, Optional, Tuple

from fastapi import HTTPException, status
from sqlalchemy import or_, select
from sqlalchemy.orm import Session

from app.models.core_operations import InventoryMovement
from app.models.koi_item import KoiItem
from app.models.master_item import MasterItem
from app.models.pond_warehouse import PondWarehouse
from app.services.addon_registry_service import (
    BRIDGE_POND_CULTIVATION,
    BRIDGE_WAREHOUSE,
    get_source_module_badge,
)
from app.services.master_item_import_service import normalize_item_name
from app.services.security_utils import ensure_utc

CRITICAL_STOCK_THRESHOLD = 10

ZERO_MONEY = Decimal("0.00")
MONEY_QUANT = Decimal("0.01")


def _to_money(val: Optional[Decimal]) -> Decimal:
    if val is None:
        return ZERO_MONEY
    return Decimal(str(val)).quantize(MONEY_QUANT, rounding=ROUND_HALF_UP)


def get_or_create_default_warehouse(
    db: Session, tenant_id: str, branch_id: str
) -> PondWarehouse:
    """Ambil atau buat Gudang Default (Fallback Warehouse) untuk POS Sales-First pada cabang terkait."""
    existing_default = db.execute(
        select(PondWarehouse)
        .where(
            PondWarehouse.tenant_id == tenant_id,
            PondWarehouse.branch_id == branch_id,
            PondWarehouse.type == "GUDANG",
            PondWarehouse.is_default_warehouse.is_(True),
        )
        .order_by(PondWarehouse.id.asc())
    ).scalars().first()
    if existing_default is not None:
        return existing_default

    existing_warehouse = db.execute(
        select(PondWarehouse)
        .where(
            PondWarehouse.tenant_id == tenant_id,
            PondWarehouse.branch_id == branch_id,
            PondWarehouse.type == "GUDANG",
        )
        .order_by(PondWarehouse.id.asc())
    ).scalars().first()
    if existing_warehouse is not None:
        existing_warehouse.is_default_warehouse = True
        db.flush()
        return existing_warehouse

    fallback = PondWarehouse(
        tenant_id=tenant_id,
        branch_id=branch_id,
        name="Gudang Utama (Default)",
        type="GUDANG",
        capacity_info="Otomatis POS Sales-First",
        notes="Gudang fallback otomatis untuk pencatatan penjualan langsung.",
        status="AKTIF",
        is_default_warehouse=True,
    )
    db.add(fallback)
    db.flush()
    return fallback


def compute_warehouse_item_available_qty(
    db: Session,
    tenant_id: str,
    *,
    item_name: str,
    warehouse_id: Optional[int] = None,
    allow_negative: bool = False,
) -> Tuple[int, Decimal, Optional[int], Optional[str], Optional[str]]:
    """
    Hitung sisa stok gudang bersih untuk item non-katalog (`koi_item_id IS NULL`)
    secara terisolasi per `tenant_id`.
    """
    norm = item_name.strip().lower()
    if not norm:
        return 0, ZERO_MONEY, warehouse_id, None, None

    stmt = select(InventoryMovement).where(
        InventoryMovement.tenant_id == tenant_id,
        InventoryMovement.koi_item_id.is_(None),
    )
    if warehouse_id is not None:
        stmt = stmt.where(InventoryMovement.warehouse_id == warehouse_id)

    rows = db.execute(stmt.order_by(InventoryMovement.id.asc())).scalars().all()

    net_by_wh: Dict[int, int] = {}
    latest_cost_by_wh: Dict[int, Decimal] = {}
    latest_src_mod_by_wh: Dict[int, Optional[str]] = {}
    latest_src_ref_by_wh: Dict[int, Optional[str]] = {}

    for row in rows:
        if row.item_name.strip().lower() != norm:
            continue
        wh_id = row.warehouse_id
        delta = (
            -int(row.qty)
            if row.movement_type == "sale_out"
            else int(row.qty)
        )
        net_by_wh[wh_id] = net_by_wh.get(wh_id, 0) + delta
        if row.movement_type in ("stock_in", "auto_in", "adjustment"):
            latest_cost_by_wh[wh_id] = _to_money(row.unit_cost)
            if row.source_module:
                latest_src_mod_by_wh[wh_id] = row.source_module
            if row.source_ref_id:
                latest_src_ref_by_wh[wh_id] = row.source_ref_id

    if not net_by_wh:
        return 0, ZERO_MONEY, warehouse_id, None, None

    # Pilih gudang dengan sisa terbanyak (atau gudang yang diminta)
    best_wh_id = max(net_by_wh.keys(), key=lambda wid: net_by_wh[wid])
    best_qty = net_by_wh[best_wh_id] if allow_negative else max(0, net_by_wh[best_wh_id])
    return (
        best_qty,
        latest_cost_by_wh.get(best_wh_id, ZERO_MONEY),
        best_wh_id,
        latest_src_mod_by_wh.get(best_wh_id),
        latest_src_ref_by_wh.get(best_wh_id),
    )


def lookup_tenant_stock_items(
    db: Session,
    tenant_id: str,
    query: str,
    *,
    include_cost: bool = False,
    limit: int = 8,
) -> List[Dict[str, Any]]:
    """
    Deteksi cepat item yang sudah ada di katalog/kolam atau gudang/hasil panen
    saat user mengetik nama item (isolasi `tenant_id` mutlak).
    """
    cleaned = (query or "").strip()
    if len(cleaned) == 1:
        return []

    tokens = [tok for tok in cleaned.lower().split() if tok]

    wh_rows = db.execute(
        select(PondWarehouse).where(PondWarehouse.tenant_id == tenant_id)
    ).scalars().all()
    wh_by_id: Dict[int, PondWarehouse] = {w.id: w for w in wh_rows}
    wh_by_pub: Dict[str, PondWarehouse] = {w.public_id: w for w in wh_rows}

    results: List[Dict[str, Any]] = []

    # 1. Cek Katalog Koi / Kolam dengan stok > 0
    koi_stmt = select(KoiItem).where(
        KoiItem.tenant_id == tenant_id,
        KoiItem.deleted_at.is_(None),
        KoiItem.stock_qty > 0,
        KoiItem.status != "sold",
    )
    if tokens:
        kw = f"%{tokens[0]}%"
        koi_stmt = koi_stmt.where(
            or_(
                KoiItem.name.ilike(kw),
                KoiItem.variety.ilike(kw),
                KoiItem.sku.ilike(kw),
            )
        )
    koi_rows = (
        db.execute(
            koi_stmt.order_by(KoiItem.stock_qty.desc(), KoiItem.id.desc()).limit(
                max(30, limit)
            )
        )
        .scalars()
        .all()
    )

    for koi in koi_rows:
        haystack = f"{koi.name} {koi.variety} {koi.sku}".lower()
        if tokens and not all(tok in haystack for tok in tokens):
            continue
        pond_wh = wh_by_pub.get(koi.pond_id) if koi.pond_id else None
        src_mod = (
            BRIDGE_POND_CULTIVATION
            if (pond_wh is not None and pond_wh.type == "KOLAM") or koi.pond_id
            else BRIDGE_WAREHOUSE
        )
        eff_sell = _to_money(koi.promo_price if koi.promo_price is not None else koi.sell_price)
        results.append(
            {
                "stock_source": "koi_catalog",
                "item_name": koi.name,
                "sku": koi.sku,
                "variety": koi.variety,
                "available_qty": int(koi.stock_qty),
                "unit_label": "ekor",
                "unit_cost": _to_money(koi.cost_price) if include_cost else None,
                "sell_price": eff_sell,
                "koi_item_public_id": koi.public_id,
                "warehouse_public_id": pond_wh.public_id if pond_wh is not None else None,
                "warehouse_name": pond_wh.name if pond_wh is not None else "Katalog Farm",
                "source_module": src_mod,
                "source_badge": get_source_module_badge(src_mod),
                "source_ref_id": f"koi:{koi.public_id}",
            }
        )

    # 2. Cek stok gudang / hasil panen non-katalog di `inventory_movements`
    mov_stmt = select(InventoryMovement).where(
        InventoryMovement.tenant_id == tenant_id,
        InventoryMovement.koi_item_id.is_(None),
    )
    if tokens:
        mov_stmt = mov_stmt.where(InventoryMovement.item_name.ilike(f"%{tokens[0]}%"))
    mov_rows = (
        db.execute(mov_stmt.order_by(InventoryMovement.id.asc()))
        .scalars()
        .all()
    )

    agg: Dict[Tuple[str, int], Dict[str, Any]] = {}
    for mov in mov_rows:
        norm_name = mov.item_name.strip().lower()
        if tokens and not all(tok in norm_name for tok in tokens):
            continue
        key = (norm_name, mov.warehouse_id)
        entry = agg.get(key)
        if entry is None:
            entry = {
                "item_name": mov.item_name.strip(),
                "warehouse_id": mov.warehouse_id,
                "net_qty": 0,
                "unit_cost": _to_money(mov.unit_cost),
                "source_module": mov.source_module or BRIDGE_WAREHOUSE,
                "source_ref_id": mov.source_ref_id,
            }
            agg[key] = entry
        delta = -int(mov.qty) if mov.movement_type == "sale_out" else int(mov.qty)
        entry["net_qty"] += delta
        if mov.movement_type in ("stock_in", "adjustment"):
            entry["item_name"] = mov.item_name.strip()
            if _to_money(mov.unit_cost) > ZERO_MONEY:
                entry["unit_cost"] = _to_money(mov.unit_cost)
            if mov.source_module:
                entry["source_module"] = mov.source_module
            if mov.source_ref_id:
                entry["source_ref_id"] = mov.source_ref_id

    for (_norm_name, wh_id), entry in agg.items():
        net_qty = int(entry["net_qty"])
        if net_qty <= 0:
            continue
        wh_obj = wh_by_id.get(wh_id)
        src_mod = str(entry["source_module"] or BRIDGE_WAREHOUSE)
        wh_pub = wh_obj.public_id if wh_obj is not None else ""
        ref_id = entry["source_ref_id"] or f"wh:{wh_pub or wh_id}:{_norm_name[:32]}"
        results.append(
            {
                "stock_source": "warehouse_stock",
                "item_name": str(entry["item_name"]),
                "sku": None,
                "variety": None,
                "available_qty": net_qty,
                "unit_label": "unit",
                "unit_cost": entry["unit_cost"] if include_cost else None,
                "sell_price": None,
                "koi_item_public_id": None,
                "warehouse_public_id": wh_pub or None,
                "warehouse_name": wh_obj.name if wh_obj is not None else "Gudang Utama",
                "source_module": src_mod,
                "source_badge": get_source_module_badge(src_mod),
                "source_ref_id": str(ref_id)[:64],
            }
        )

    lower_q = cleaned.lower()
    results.sort(
        key=lambda r: (
            0 if str(r["item_name"]).lower().startswith(lower_q) else 1,
            -int(r["available_qty"]),
            str(r["item_name"]).lower(),
        )
    )
    return results[:limit]


def deduct_existing_stock_for_finance(
    db: Session,
    *,
    tenant_id: str,
    branch_id: str,
    item_name: str,
    qty: int,
    koi_item_public_id: Optional[str] = None,
    warehouse_public_id: Optional[str] = None,
    reference_type: str,
    reference_id: str,
    source_module: Optional[str] = None,
    source_ref_id: Optional[str] = None,
    notes: str,
) -> Tuple[Decimal, Optional[int], int, str, Optional[str], str]:
    """
    Potong stok gudang / hasil panen saat pencatatan pengeluaran atau pemasukan non-POS.
    Mengembalikan `(total_cost, koi_item_id, warehouse_id, resolved_source_module, resolved_source_ref_id, resolved_item_name)`.
    """
    default_wh = get_or_create_default_warehouse(db, tenant_id, branch_id)
    explicit_wh: Optional[PondWarehouse] = None
    if warehouse_public_id:
        explicit_wh = db.execute(
            select(PondWarehouse).where(
                PondWarehouse.tenant_id == tenant_id,
                PondWarehouse.public_id == warehouse_public_id,
            )
        ).scalar_one_or_none()
        if explicit_wh is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Gudang/kolam sumber tidak ditemukan pada farm Anda.",
            )

    if koi_item_public_id:
        koi = db.execute(
            select(KoiItem).where(
                KoiItem.tenant_id == tenant_id,
                KoiItem.public_id == koi_item_public_id,
                KoiItem.deleted_at.is_(None),
            )
        ).scalar_one_or_none()
        if koi is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Item katalog stok tidak ditemukan pada farm Anda.",
            )
        if koi.stock_qty < qty:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Stok '{koi.name}' tidak mencukupi (tersisa {koi.stock_qty}).",
            )
        koi.stock_qty -= qty
        if koi.stock_qty == 0:
            koi.status = "sold"

        target_wh_id = explicit_wh.id if explicit_wh is not None else default_wh.id
        if explicit_wh is None and koi.pond_id:
            pond_row = db.execute(
                select(PondWarehouse).where(
                    PondWarehouse.tenant_id == tenant_id,
                    PondWarehouse.public_id == koi.pond_id,
                )
            ).scalar_one_or_none()
            if pond_row is not None:
                target_wh_id = pond_row.id

        unit_cost = _to_money(koi.cost_price)
        total_cost = (unit_cost * qty).quantize(MONEY_QUANT, rounding=ROUND_HALF_UP)
        resolved_mod = source_module or (BRIDGE_POND_CULTIVATION if koi.pond_id else BRIDGE_WAREHOUSE)
        resolved_ref = source_ref_id or f"koi:{koi.public_id}"
        db.add(
            InventoryMovement(
                tenant_id=tenant_id,
                branch_id=branch_id,
                warehouse_id=target_wh_id,
                koi_item_id=koi.id,
                item_name=koi.name,
                movement_type="sale_out",
                qty=qty,
                unit_cost=unit_cost,
                total_cost=total_cost,
                reference_type=reference_type,
                reference_id=reference_id,
                source_module=resolved_mod,
                source_ref_id=resolved_ref[:64],
                notes=notes[:255],
            )
        )
        db.flush()
        return total_cost, koi.id, target_wh_id, resolved_mod, resolved_ref, koi.name

    clean_name = item_name.strip()
    available_qty, latest_cost, matched_wh_id, matched_mod, matched_ref = (
        compute_warehouse_item_available_qty(
            db,
            tenant_id,
            item_name=clean_name,
            warehouse_id=explicit_wh.id if explicit_wh is not None else None,
        )
    )
    if available_qty < qty:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Stok '{clean_name}' di gudang tidak mencukupi (tersisa {available_qty}).",
        )

    target_wh_id = (
        explicit_wh.id
        if explicit_wh is not None
        else (matched_wh_id if matched_wh_id is not None else default_wh.id)
    )
    total_cost = (latest_cost * qty).quantize(MONEY_QUANT, rounding=ROUND_HALF_UP)
    resolved_mod = source_module or matched_mod or BRIDGE_WAREHOUSE
    resolved_ref = source_ref_id or matched_ref or f"wh:{target_wh_id}:{clean_name.lower()[:32]}"

    db.add(
        InventoryMovement(
            tenant_id=tenant_id,
            branch_id=branch_id,
            warehouse_id=target_wh_id,
            koi_item_id=None,
            item_name=clean_name,
            movement_type="sale_out",
            qty=qty,
            unit_cost=latest_cost,
            total_cost=total_cost,
            reference_type=reference_type,
            reference_id=reference_id,
            source_module=resolved_mod,
            source_ref_id=resolved_ref[:64],
            notes=notes[:255],
        )
    )
    db.flush()
    return total_cost, None, target_wh_id, resolved_mod, resolved_ref, clean_name


def compute_tenant_stock_cards(
    db: Session,
    tenant_id: str,
    *,
    branch_id: Optional[str] = None,
    q: Optional[str] = None,
    category: Optional[str] = None,
    critical_only: bool = False,
    can_view_cost: bool = True,
    outlet_is_public_marketplace: bool = False,
    page: int = 1,
    page_size: int = 20,
    paginate: bool = True,
) -> Dict[str, Any]:
    """
    Hitung Kartu Stok & Gudang aktif tenant (termasuk fallback MasterItem & Katalog Koi)
    dengan isolasi tenant_id & opsional branch_id serta guard HPP (Decimal 18,2).
    """
    clean_branch_id = branch_id.strip() if branch_id and branch_id.strip() else None

    wh_rows = (
        db.execute(select(PondWarehouse).where(PondWarehouse.tenant_id == tenant_id))
        .scalars()
        .all()
    )
    wh_by_id: Dict[int, PondWarehouse] = {w.id: w for w in wh_rows}
    wh_by_pub: Dict[str, PondWarehouse] = {w.public_id: w for w in wh_rows}

    master_rows = (
        db.execute(
            select(MasterItem).where(
                MasterItem.tenant_id == tenant_id,
                MasterItem.is_active.is_(True),
            )
        )
        .scalars()
        .all()
    )
    master_by_norm: Dict[str, MasterItem] = {m.normalized_name: m for m in master_rows}

    koi_stmt = select(KoiItem).where(
        KoiItem.tenant_id == tenant_id,
        KoiItem.deleted_at.is_(None),
    )
    if clean_branch_id:
        koi_stmt = koi_stmt.where(KoiItem.branch_id == clean_branch_id)
    koi_rows = db.execute(koi_stmt.order_by(KoiItem.name.asc(), KoiItem.id.asc())).scalars().all()

    mov_stmt = select(InventoryMovement).where(InventoryMovement.tenant_id == tenant_id)
    if clean_branch_id:
        mov_stmt = mov_stmt.where(InventoryMovement.branch_id == clean_branch_id)
    mov_rows = (
        db.execute(mov_stmt.order_by(InventoryMovement.created_at.asc(), InventoryMovement.id.asc()))
        .scalars()
        .all()
    )

    koi_mov_stats: Dict[int, Dict[str, Any]] = {}
    wh_mov_stats: Dict[str, Dict[str, Any]] = {}

    for mov in mov_rows:
        qty_val = max(0, int(mov.qty or 0))
        mov_dt = ensure_utc(mov.created_at)
        if mov.koi_item_id is not None:
            km = koi_mov_stats.setdefault(
                mov.koi_item_id,
                {"total_in": 0, "total_out": 0, "last_movement_at": None},
            )
            if mov.movement_type in ("stock_in", "auto_in", "adjustment"):
                km["total_in"] += qty_val
            elif mov.movement_type == "sale_out":
                km["total_out"] += qty_val
            if mov_dt is not None:
                km["last_movement_at"] = mov_dt
            continue

        disp_name, norm_name = normalize_item_name(mov.item_name)
        if not norm_name:
            continue
        wm = wh_mov_stats.setdefault(
            norm_name,
            {
                "display_name": disp_name,
                "total_in": 0,
                "total_out": 0,
                "latest_cost": ZERO_MONEY,
                "warehouse_id": mov.warehouse_id,
                "branch_id": mov.branch_id,
                "is_listed_online": bool(getattr(mov, "is_listed_online", True)),
                "last_movement_at": mov_dt,
            },
        )
        if mov.movement_type in ("stock_in", "auto_in", "adjustment"):
            wm["total_in"] += qty_val
        elif mov.movement_type == "sale_out":
            wm["total_out"] += qty_val
        cost_val = _to_money(mov.unit_cost)
        if cost_val > ZERO_MONEY:
            wm["latest_cost"] = cost_val
        wm["display_name"] = disp_name
        wm["warehouse_id"] = mov.warehouse_id
        wm["branch_id"] = mov.branch_id
        wm["is_listed_online"] = bool(getattr(mov, "is_listed_online", True))
        if mov_dt is not None:
            wm["last_movement_at"] = mov_dt

    all_cards: List[Dict[str, Any]] = []
    koi_norm_names: set = set()

    for koi in koi_rows:
        stock_qty = max(0, int(koi.stock_qty or 0))
        if koi.status == "sold" and stock_qty <= 0:
            continue
        _, koi_norm = normalize_item_name(koi.name)
        if koi_norm:
            koi_norm_names.add(koi_norm)
        km = koi_mov_stats.get(koi.id, {})
        total_in = int(km.get("total_in", stock_qty) or stock_qty)
        total_out = int(km.get("total_out", 0) or 0)
        if total_in < stock_qty + total_out:
            total_in = stock_qty + total_out
        clean_var = (koi.variety or "").strip()
        koi_category = f"Ikan Koi - {clean_var}" if clean_var else "Ikan Koi"
        unit_hpp_dec = _to_money(koi.cost_price)
        sell_price_dec = _to_money(koi.promo_price if koi.promo_price is not None else koi.sell_price)
        inv_value_dec = (unit_hpp_dec * Decimal(stock_qty)).quantize(
            MONEY_QUANT, rounding=ROUND_HALF_UP
        )
        wh_obj = wh_by_pub.get(koi.pond_id) if koi.pond_id else None
        is_crit = stock_qty < CRITICAL_STOCK_THRESHOLD
        stock_status = "habis" if stock_qty == 0 else ("kritis" if is_crit else "aman")
        listed_flag = bool(koi.is_listed_online)
        all_cards.append(
            {
                "public_id": f"koi:{koi.public_id}",
                "source_kind": "koi_catalog",
                "branch_id": koi.branch_id,
                "warehouse_id": wh_obj.id if wh_obj is not None else None,
                "warehouse_name": wh_obj.name if wh_obj is not None else "Katalog Kolam Koi",
                "koi_item_id": koi.id,
                "master_item_public_id": None,
                "item_name": koi.name,
                "category": koi_category,
                "item_code": koi.sku,
                "barcode": koi.barcode,
                "barcode_format": koi.barcode_format,
                "unit_label": "ekor",
                "stock_qty": stock_qty,
                "total_in": total_in,
                "total_out": total_out,
                "unit_hpp": unit_hpp_dec if can_view_cost else None,
                "sell_price": sell_price_dec,
                "inventory_value": inv_value_dec if can_view_cost else None,
                "_raw_unit_hpp": unit_hpp_dec,
                "_raw_inventory_value": inv_value_dec,
                "is_critical": is_crit,
                "stock_status": stock_status,
                "is_listed_online": listed_flag,
                "effective_marketplace_visible": bool(outlet_is_public_marketplace and listed_flag),
                "last_movement_at": km.get("last_movement_at") or ensure_utc(koi.updated_at or koi.created_at),
            }
        )

    all_non_koi_norms = sorted(set(wh_mov_stats.keys()) | set(master_by_norm.keys()))
    for norm in all_non_koi_norms:
        wm = wh_mov_stats.get(norm)
        master = master_by_norm.get(norm)
        if wm is None:
            if norm in koi_norm_names:
                continue
            if master is None:
                continue
            if clean_branch_id and master.branch_id and master.branch_id != clean_branch_id:
                continue
            stock_qty = max(0, int(master.default_stock_qty or 0))
            total_in = stock_qty
            total_out = 0
            unit_hpp_dec = _to_money(master.default_cost_price)
            wh_id: Optional[int] = None
            wh_name: Optional[str] = "Master Barang"
            card_branch_id = master.branch_id or clean_branch_id
            listed_flag = bool(getattr(master, "is_listed_online", True))
            last_mov_at = ensure_utc(master.updated_at or master.created_at)
        else:
            total_in = int(wm["total_in"])
            total_out = int(wm["total_out"])
            stock_qty = max(0, total_in - total_out)
            unit_hpp_dec = (
                wm["latest_cost"]
                if wm["latest_cost"] > ZERO_MONEY
                else (_to_money(master.default_cost_price) if master is not None else ZERO_MONEY)
            )
            wh_id = wm["warehouse_id"]
            wh_obj = wh_by_id.get(wh_id) if wh_id is not None else None
            wh_name = wh_obj.name if wh_obj is not None else "Gudang Utama"
            card_branch_id = wm["branch_id"]
            listed_flag = (
                bool(getattr(master, "is_listed_online", True))
                if master is not None
                else bool(wm["is_listed_online"])
            )
            last_mov_at = wm["last_movement_at"]

        disp_name = master.name if master is not None else str(wm["display_name"])  # type: ignore[index]
        cat_label = (
            master.category.strip()
            if master is not None and master.category and master.category.strip()
            else "Umum"
        )
        unit_label = (
            master.unit_label.strip()
            if master is not None and master.unit_label and master.unit_label.strip()
            else "pcs"
        )
        sell_price_dec = (
            _to_money(master.default_sell_price) if master is not None else ZERO_MONEY
        )
        inv_value_dec = (unit_hpp_dec * Decimal(stock_qty)).quantize(
            MONEY_QUANT, rounding=ROUND_HALF_UP
        )
        is_crit = stock_qty < CRITICAL_STOCK_THRESHOLD
        stock_status = "habis" if stock_qty == 0 else ("kritis" if is_crit else "aman")
        card_pub_id = (
            f"master:{master.public_id}" if master is not None else f"mov:{norm[:40]}"
        )

        all_cards.append(
            {
                "public_id": card_pub_id,
                "source_kind": "warehouse_master",
                "branch_id": card_branch_id,
                "warehouse_id": wh_id,
                "warehouse_name": wh_name,
                "koi_item_id": None,
                "master_item_public_id": master.public_id if master is not None else None,
                "item_name": disp_name,
                "category": cat_label,
                "item_code": master.item_code if master is not None else None,
                "barcode": master.barcode if master is not None else None,
                "barcode_format": master.barcode_format if master is not None else None,
                "unit_label": unit_label,
                "stock_qty": stock_qty,
                "total_in": total_in,
                "total_out": total_out,
                "unit_hpp": unit_hpp_dec if can_view_cost else None,
                "sell_price": sell_price_dec,
                "inventory_value": inv_value_dec if can_view_cost else None,
                "_raw_unit_hpp": unit_hpp_dec,
                "_raw_inventory_value": inv_value_dec,
                "is_critical": is_crit,
                "stock_status": stock_status,
                "is_listed_online": listed_flag,
                "effective_marketplace_visible": bool(outlet_is_public_marketplace and listed_flag),
                "last_movement_at": last_mov_at,
            }
        )

    categories = sorted({str(c["category"]) for c in all_cards}, key=lambda s: s.lower())
    critical_stock_count = sum(1 for c in all_cards if int(c["stock_qty"]) < CRITICAL_STOCK_THRESHOLD)

    filtered = list(all_cards)
    clean_cat = category.strip() if category and category.strip() else None
    if clean_cat and clean_cat.lower() not in ("all", "semua"):
        filtered = [c for c in filtered if str(c["category"]).lower() == clean_cat.lower()]

    clean_q = q.strip().lower() if q and q.strip() else None
    if clean_q:
        filtered = [
            c
            for c in filtered
            if clean_q in str(c["item_name"]).lower()
            or clean_q in str(c["category"]).lower()
            or (c["item_code"] and clean_q in str(c["item_code"]).lower())
            or (c["barcode"] and clean_q in str(c["barcode"]).lower())
            or (c["warehouse_name"] and clean_q in str(c["warehouse_name"]).lower())
        ]

    if critical_only:
        filtered = [c for c in filtered if int(c["stock_qty"]) < CRITICAL_STOCK_THRESHOLD]

    filtered.sort(
        key=lambda c: (
            str(c["category"]).lower(),
            str(c["item_name"]).lower(),
            str(c["public_id"]),
        )
    )

    total = len(filtered)
    total_stock_units = sum(int(c["stock_qty"]) for c in filtered)
    total_inv_value_dec = sum(
        (c["_raw_inventory_value"] for c in filtered), ZERO_MONEY
    ).quantize(MONEY_QUANT, rounding=ROUND_HALF_UP)

    if paginate:
        safe_size = max(1, min(100, int(page_size)))
        safe_page = max(1, int(page))
        total_pages = max(1, math.ceil(total / safe_size))
        offset = (safe_page - 1) * safe_size
        paged_rows = filtered[offset : offset + safe_size]
    else:
        safe_size = max(1, total)
        safe_page = 1
        total_pages = 1
        paged_rows = filtered

    public_items: List[Dict[str, Any]] = []
    for row in paged_rows:
        item_copy = {k: v for k, v in row.items() if not k.startswith("_")}
        public_items.append(item_copy)

    return {
        "items": public_items,
        "total": total,
        "page": safe_page,
        "page_size": safe_size,
        "total_pages": total_pages,
        "categories": categories,
        "critical_stock_count": critical_stock_count,
        "total_stock_units": total_stock_units,
        "total_inventory_value": total_inv_value_dec if can_view_cost else None,
        "can_view_cost": can_view_cost,
        "outlet_is_public_marketplace": outlet_is_public_marketplace,
    }


def restore_and_clear_movements_by_reference(
    db: Session,
    *,
    tenant_id: str,
    reference_types: Tuple[str, ...],
    reference_id: str,
) -> Decimal:
    """
    Kembalikan stok katalog (`KoiItem.stock_qty`) & hapus mutasi stok lama milik transaksi
    (`operational_income`, `pos_sale`, dll.) secara aman & terisolasi `tenant_id`.
    """
    old_movements = (
        db.execute(
            select(InventoryMovement).where(
                InventoryMovement.tenant_id == tenant_id,
                InventoryMovement.reference_type.in_(list(reference_types)),
                InventoryMovement.reference_id == reference_id,
            )
        )
        .scalars()
        .all()
    )
    if not old_movements:
        return ZERO_MONEY

    koi_restore_map: Dict[int, int] = {}
    restored_cogs = ZERO_MONEY
    for mov in old_movements:
        if mov.movement_type == "sale_out":
            restored_cogs = (restored_cogs + _to_money(mov.total_cost)).quantize(
                MONEY_QUANT, rounding=ROUND_HALF_UP
            )
            if mov.koi_item_id is not None:
                koi_id = int(mov.koi_item_id)
                koi_restore_map[koi_id] = koi_restore_map.get(koi_id, 0) + max(0, int(mov.qty or 0))

    if koi_restore_map:
        koi_rows = (
            db.execute(
                select(KoiItem).where(
                    KoiItem.tenant_id == tenant_id,
                    KoiItem.id.in_(list(koi_restore_map.keys())),
                )
            )
            .scalars()
            .all()
        )
        for koi in koi_rows:
            koi.stock_qty = int(koi.stock_qty or 0) + koi_restore_map.get(int(koi.id), 0)
            if koi.stock_qty > 0 and koi.status == "sold":
                koi.status = "available"

    for mov in old_movements:
        db.delete(mov)
    db.flush()
    return restored_cogs
