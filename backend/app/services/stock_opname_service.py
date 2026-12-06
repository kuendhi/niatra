from decimal import Decimal, ROUND_HALF_UP
from typing import Any, Dict, List, Optional, Tuple

from fastapi import HTTPException, status
from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from app.models.core_operations import InventoryMovement
from app.models.koi_item import KoiItem
from app.models.pond_warehouse import PondWarehouse
from app.models.stock_opname import StockOpnameItem, StockOpnameSession
from app.schemas.stock_opname_schema import (
    StockOpnameCreateRequest,
    StockOpnameItemResponse,
    StockOpnameSessionResponse,
    StockOpnameSourceModuleMeta,
    StockOpnameSourceStockItem,
    StockOpnameSourcesResponse,
)
from app.services.accounting_service import (
    MONEY_QUANT,
    ZERO_MONEY,
    post_stock_opname_journal,
    to_decimal,
)
from app.services.addon_registry_service import (
    BRIDGE_CORE,
    BRIDGE_POND_CULTIVATION,
    BRIDGE_WAREHOUSE,
    get_active_bridge_modules,
    get_source_module_badge,
    get_tenant_addon_registry,
)
from app.services.audit_service import log_audit
from app.services.inventory_service import (
    compute_warehouse_item_available_qty,
    get_or_create_default_warehouse,
)
from app.services.security_utils import ensure_utc, utcnow


def _to_qty_decimal(val: Decimal) -> Decimal:
    return Decimal(str(val)).quantize(MONEY_QUANT, rounding=ROUND_HALF_UP)


def list_stock_opname_sources(
    db: Session,
    tenant_id: str,
    *,
    include_cost: bool = False,
) -> StockOpnameSourcesResponse:
    """Kumpulkan sumber stok aktif (Gudang + Add-On aktif) beserta item & stok sistem terkini."""
    active_modules = set(get_active_bridge_modules(db, tenant_id))
    registry = get_tenant_addon_registry(db, tenant_id)

    wh_rows = (
        db.execute(select(PondWarehouse).where(PondWarehouse.tenant_id == tenant_id))
        .scalars()
        .all()
    )
    wh_by_id: Dict[int, PondWarehouse] = {w.id: w for w in wh_rows}
    wh_by_pub: Dict[str, PondWarehouse] = {w.public_id: w for w in wh_rows}

    items: List[StockOpnameSourceStockItem] = []

    # 1. Item Katalog (Koi / Hasil Kolam atau Gudang)
    koi_rows = (
        db.execute(
            select(KoiItem)
            .where(
                KoiItem.tenant_id == tenant_id,
                KoiItem.deleted_at.is_(None),
            )
            .order_by(KoiItem.name.asc(), KoiItem.id.asc())
        )
        .scalars()
        .all()
    )
    for koi in koi_rows:
        if koi.status == "sold" and koi.stock_qty <= 0:
            continue
        pond_wh = wh_by_pub.get(koi.pond_id) if koi.pond_id else None
        inferred_mod = (
            BRIDGE_POND_CULTIVATION
            if (koi.pond_id or (pond_wh is not None and pond_wh.type == "KOLAM"))
            and BRIDGE_POND_CULTIVATION in active_modules
            else BRIDGE_WAREHOUSE
        )
        items.append(
            StockOpnameSourceStockItem(
                item_name=koi.name,
                stock_source="koi_catalog",
                source_module=inferred_mod,
                source_ref_id=f"koi:{koi.public_id}",
                system_qty=_to_qty_decimal(Decimal(str(koi.stock_qty))),
                unit_label="ekor",
                unit_cost=to_decimal(koi.cost_price) if include_cost else None,
                warehouse_public_id=pond_wh.public_id if pond_wh is not None else None,
                warehouse_name=pond_wh.name if pond_wh is not None else "Katalog Farm",
                koi_item_public_id=koi.public_id,
            )
        )

    # 2. Item Gudang / Non-Katalog dari InventoryMovement
    mov_rows = (
        db.execute(
            select(InventoryMovement)
            .where(
                InventoryMovement.tenant_id == tenant_id,
                InventoryMovement.koi_item_id.is_(None),
            )
            .order_by(InventoryMovement.id.asc())
        )
        .scalars()
        .all()
    )
    agg: Dict[Tuple[str, int], Dict[str, Any]] = {}
    for mov in mov_rows:
        norm = mov.item_name.strip().lower()
        if not norm:
            continue
        key = (norm, mov.warehouse_id)
        entry = agg.get(key)
        if entry is None:
            raw_mod = mov.source_module or BRIDGE_WAREHOUSE
            eff_mod = raw_mod if raw_mod in active_modules and raw_mod != BRIDGE_CORE else BRIDGE_WAREHOUSE
            entry = {
                "item_name": mov.item_name.strip(),
                "warehouse_id": mov.warehouse_id,
                "net_qty": 0,
                "unit_cost": to_decimal(mov.unit_cost),
                "source_module": eff_mod,
                "source_ref_id": mov.source_ref_id,
                "had_manual_stock": False,
            }
            agg[key] = entry
        delta = -int(mov.qty) if mov.movement_type == "sale_out" else int(mov.qty)
        entry["net_qty"] += delta
        if mov.movement_type in ("stock_in", "adjustment"):
            entry["had_manual_stock"] = True
            entry["item_name"] = mov.item_name.strip()
            if to_decimal(mov.unit_cost) > ZERO_MONEY:
                entry["unit_cost"] = to_decimal(mov.unit_cost)
            if mov.source_module and mov.source_module in active_modules and mov.source_module != BRIDGE_CORE:
                entry["source_module"] = mov.source_module
            if mov.source_ref_id:
                entry["source_ref_id"] = mov.source_ref_id

    for (_norm, wh_id), entry in agg.items():
        net_qty = int(entry["net_qty"])
        if net_qty <= 0 and not entry["had_manual_stock"]:
            continue
        wh_obj = wh_by_id.get(wh_id)
        wh_pub = wh_obj.public_id if wh_obj is not None else None
        src_mod = str(entry["source_module"] or BRIDGE_WAREHOUSE)
        items.append(
            StockOpnameSourceStockItem(
                item_name=str(entry["item_name"]),
                stock_source="warehouse_stock",
                source_module=src_mod,
                source_ref_id=str(entry["source_ref_id"])[:64] if entry["source_ref_id"] else None,
                system_qty=_to_qty_decimal(Decimal(str(max(0, net_qty)))),
                unit_label="unit",
                unit_cost=entry["unit_cost"] if include_cost else None,
                warehouse_public_id=wh_pub,
                warehouse_name=wh_obj.name if wh_obj is not None else "Gudang Utama",
                koi_item_public_id=None,
            )
        )

    counts_by_mod: Dict[str, int] = {}
    for it in items:
        counts_by_mod[it.source_module] = counts_by_mod.get(it.source_module, 0) + 1

    sources_meta: List[StockOpnameSourceModuleMeta] = []
    for mod in registry:
        code = str(mod["code"])
        if code == BRIDGE_CORE:
            continue
        if not bool(mod["is_active"]):
            continue
        sources_meta.append(
            StockOpnameSourceModuleMeta(
                code=code,
                name=str(mod["name"]),
                short_label=str(mod["short_label"]),
                source_badge=str(mod["source_badge"]),
                is_active=True,
                item_count=counts_by_mod.get(code, 0),
            )
        )

    return StockOpnameSourcesResponse(
        sources=sources_meta,
        items=items,
        can_view_cost=include_cost,
    )


def serialize_opname_session(
    session: StockOpnameSession,
    *,
    can_view_cost: bool,
    include_items: bool = True,
) -> StockOpnameSessionResponse:
    serialized_items: List[StockOpnameItemResponse] = []
    if include_items:
        for row in session.items:
            serialized_items.append(
                StockOpnameItemResponse(
                    id=row.id,
                    item_name=row.item_name,
                    source_ref_id=row.source_ref_id,
                    system_qty=_to_qty_decimal(row.system_qty),
                    physical_qty=_to_qty_decimal(row.physical_qty),
                    diff_qty=_to_qty_decimal(row.diff_qty),
                    unit_cost=to_decimal(row.unit_cost) if can_view_cost else None,
                    diff_value=to_decimal(row.diff_value) if can_view_cost else None,
                    reason=row.reason,
                )
            )

    return StockOpnameSessionResponse(
        public_id=session.public_id,
        branch_id=session.branch_id,
        source_module=session.source_module,
        source_badge=get_source_module_badge(session.source_module),
        opname_date=session.opname_date,
        status=session.status,
        notes=session.notes,
        total_discrepancy_value=(
            to_decimal(session.total_discrepancy_value) if can_view_cost else None
        ),
        journal_entry_id=session.journal_entry_id,
        item_count=len(session.items),
        can_view_cost=can_view_cost,
        created_at=ensure_utc(session.created_at) or utcnow(),
        items=serialized_items,
    )


def create_stock_opname_session(
    db: Session,
    *,
    tenant_id: str,
    branch_id: str,
    payload: StockOpnameCreateRequest,
    user_id: Optional[int],
    ip_address: Optional[str],
    can_view_cost: bool,
) -> StockOpnameSession:
    """Simpan hasil Stock Opname, perbarui saldo stok sistem, dan buat Jurnal SAK bila ada selisih nilai."""
    clean_req_id = (
        payload.client_request_id.strip()
        if payload.client_request_id and payload.client_request_id.strip()
        else None
    )
    if clean_req_id is not None:
        existing_session = (
            db.execute(
                select(StockOpnameSession)
                .options(selectinload(StockOpnameSession.items))
                .where(
                    StockOpnameSession.tenant_id == tenant_id,
                    StockOpnameSession.client_request_id == clean_req_id,
                )
            )
            .scalar_one_or_none()
        )
        if existing_session is not None:
            return existing_session

    default_wh = get_or_create_default_warehouse(db, tenant_id, branch_id)
    opname_day = payload.opname_date or utcnow().date()

    session = StockOpnameSession(
        tenant_id=tenant_id,
        branch_id=branch_id,
        source_module=payload.source_module,
        opname_date=opname_day,
        status="completed",
        notes=payload.notes.strip() if payload.notes and payload.notes.strip() else None,
        total_discrepancy_value=ZERO_MONEY,
        created_by=user_id,
        client_request_id=clean_req_id,
    )
    db.add(session)
    db.flush()

    saved_items: List[StockOpnameItem] = []
    total_discrepancy = ZERO_MONEY

    for idx, item_in in enumerate(payload.items, start=1):
        clean_name = item_in.item_name.strip()
        if not clean_name:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Nama item pada baris ke-{idx} wajib diisi.",
            )

        explicit_wh: Optional[PondWarehouse] = None
        if item_in.warehouse_public_id:
            explicit_wh = db.execute(
                select(PondWarehouse).where(
                    PondWarehouse.tenant_id == tenant_id,
                    PondWarehouse.public_id == item_in.warehouse_public_id,
                )
            ).scalar_one_or_none()
            if explicit_wh is None:
                raise HTTPException(
                    status_code=status.HTTP_404_NOT_FOUND,
                    detail=f"Gudang/kolam untuk '{clean_name}' tidak ditemukan pada farm Anda.",
                )

        koi_row: Optional[KoiItem] = None
        if item_in.koi_item_public_id:
            koi_row = db.execute(
                select(KoiItem).where(
                    KoiItem.tenant_id == tenant_id,
                    KoiItem.public_id == item_in.koi_item_public_id,
                    KoiItem.deleted_at.is_(None),
                )
            ).scalar_one_or_none()
            if koi_row is None:
                raise HTTPException(
                    status_code=status.HTTP_404_NOT_FOUND,
                    detail=f"Item katalog '{clean_name}' tidak ditemukan pada farm Anda.",
                )

        if koi_row is not None:
            system_qty = _to_qty_decimal(Decimal(str(koi_row.stock_qty)))
            server_unit_cost = to_decimal(koi_row.cost_price)
            target_wh_id = explicit_wh.id if explicit_wh is not None else default_wh.id
            if explicit_wh is None and koi_row.pond_id:
                pond_row = db.execute(
                    select(PondWarehouse).where(
                        PondWarehouse.tenant_id == tenant_id,
                        PondWarehouse.public_id == koi_row.pond_id,
                    )
                ).scalar_one_or_none()
                if pond_row is not None:
                    target_wh_id = pond_row.id
            resolved_ref_id = item_in.source_ref_id or f"koi:{koi_row.public_id}"
        else:
            avail_int, latest_wh_cost, matched_wh_id, _matched_mod, matched_ref = (
                compute_warehouse_item_available_qty(
                    db,
                    tenant_id,
                    item_name=clean_name,
                    warehouse_id=explicit_wh.id if explicit_wh is not None else None,
                )
            )
            system_qty = _to_qty_decimal(Decimal(str(avail_int)))
            server_unit_cost = latest_wh_cost
            target_wh_id = (
                explicit_wh.id
                if explicit_wh is not None
                else (matched_wh_id if matched_wh_id is not None else default_wh.id)
            )
            resolved_ref_id = (
                item_in.source_ref_id
                or matched_ref
                or f"opname:{session.public_id[:12]}:{idx}"
            )

        if can_view_cost and item_in.unit_cost is not None:
            req_cost = to_decimal(item_in.unit_cost)
            effective_unit_cost = req_cost if (req_cost > ZERO_MONEY or server_unit_cost == ZERO_MONEY) else server_unit_cost
        else:
            effective_unit_cost = server_unit_cost

        physical_qty = _to_qty_decimal(Decimal(str(item_in.physical_qty)))
        diff_qty = (physical_qty - system_qty).quantize(MONEY_QUANT, rounding=ROUND_HALF_UP)
        diff_value = (diff_qty * effective_unit_cost).quantize(MONEY_QUANT, rounding=ROUND_HALF_UP)
        reason_clean = (
            item_in.reason.strip()
            if item_in.reason and item_in.reason.strip()
            else ("sesuai" if diff_qty == ZERO_MONEY else ("lebih_hitung" if diff_qty > ZERO_MONEY else "susut"))
        )

        opname_item = StockOpnameItem(
            session_id=session.id,
            tenant_id=tenant_id,
            item_name=koi_row.name if koi_row is not None else clean_name,
            source_ref_id=resolved_ref_id[:64] if resolved_ref_id else None,
            warehouse_id=target_wh_id,
            koi_item_id=koi_row.id if koi_row is not None else None,
            system_qty=system_qty,
            physical_qty=physical_qty,
            diff_qty=diff_qty,
            unit_cost=effective_unit_cost,
            diff_value=diff_value,
            reason=reason_clean[:100],
        )
        db.add(opname_item)
        saved_items.append(opname_item)
        total_discrepancy += diff_value

        int_diff = int(diff_qty.to_integral_value(rounding=ROUND_HALF_UP))
        if int_diff != 0:
            if koi_row is not None:
                koi_row.stock_qty = max(0, int(koi_row.stock_qty) + int_diff)
                if koi_row.stock_qty == 0:
                    koi_row.status = "sold"
                elif koi_row.status == "sold" and koi_row.stock_qty > 0:
                    koi_row.status = "available"

            mov_type = "adjustment" if int_diff > 0 else "sale_out"
            abs_qty = abs(int_diff)
            db.add(
                InventoryMovement(
                    tenant_id=tenant_id,
                    branch_id=branch_id,
                    warehouse_id=target_wh_id,
                    koi_item_id=koi_row.id if koi_row is not None else None,
                    item_name=opname_item.item_name,
                    movement_type=mov_type,
                    qty=abs_qty,
                    unit_cost=effective_unit_cost,
                    total_cost=(effective_unit_cost * Decimal(abs_qty)).quantize(
                        MONEY_QUANT, rounding=ROUND_HALF_UP
                    ),
                    reference_type="stock_opname",
                    reference_id=session.public_id,
                    source_module=payload.source_module,
                    source_ref_id=opname_item.source_ref_id,
                    notes=f"Stock Opname ({reason_clean}): fisik {physical_qty} vs sistem {system_qty}"[:255],
                )
            )

    session.total_discrepancy_value = total_discrepancy.quantize(
        MONEY_QUANT, rounding=ROUND_HALF_UP
    )
    db.flush()

    journal_entry = post_stock_opname_journal(
        db,
        session=session,
        items=saved_items,
        created_by=user_id,
    )
    if journal_entry is not None:
        session.journal_entry_id = journal_entry.id

    log_audit(
        db,
        user_id=user_id,
        tenant_id=tenant_id,
        action="STOCK_OPNAME_CREATE",
        entity_type="stock_opname_session",
        entity_public_id=session.public_id,
        after_data={
            "source_module": session.source_module,
            "opname_date": session.opname_date,
            "item_count": len(saved_items),
            "total_discrepancy_value": session.total_discrepancy_value,
            "journal_entry_id": session.journal_entry_id,
        },
        ip_address=ip_address,
    )
    db.commit()

    return (
        db.execute(
            select(StockOpnameSession)
            .options(selectinload(StockOpnameSession.items))
            .where(StockOpnameSession.id == session.id)
        ).scalar_one()
    )
