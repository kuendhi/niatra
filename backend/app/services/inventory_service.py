from decimal import Decimal, ROUND_HALF_UP
from typing import Any, Dict, List, Optional, Tuple

from fastapi import HTTPException, status
from sqlalchemy import or_, select
from sqlalchemy.orm import Session

from app.models.core_operations import InventoryMovement
from app.models.koi_item import KoiItem
from app.models.pond_warehouse import PondWarehouse
from app.services.addon_registry_service import (
    BRIDGE_POND_CULTIVATION,
    BRIDGE_WAREHOUSE,
    get_source_module_badge,
)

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
