import math
from datetime import date, datetime, timedelta, timezone
from decimal import Decimal, ROUND_HALF_UP
from typing import Any, Dict, List, Optional, Set, Tuple

from fastapi import HTTPException, status
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session, selectinload

from app.models.core_operations import InventoryMovement, SalesItem, SalesTransaction
from app.models.customer_invoice import CustomerInvoice, CustomerInvoiceItem
from app.models.koi_item import KoiItem
from app.models.master_item import MasterItem
from app.models.pond_warehouse import PondWarehouse
from app.models.stock_opname import StockOpnameItem, StockOpnameSession
from app.schemas.stock_opname_schema import (
    StockOpnameAnalyticsSummary,
    StockOpnameCreateRequest,
    StockOpnameItemResponse,
    StockOpnameListResponse,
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
from app.services.master_item_import_service import normalize_item_name
from app.services.security_utils import ensure_utc, utcnow, wib_today

UNRECORDED_HPP_NOTE = "Selisih keuntungan dan kerugian belum dicatat karena HPP belum diinput."


def _norm_key(raw: Any) -> str:
    return normalize_item_name(raw)[1]


def _to_qty_decimal(val: Decimal) -> Decimal:
    return Decimal(str(val)).quantize(MONEY_QUANT, rounding=ROUND_HALF_UP)


def _matches_tokens(haystack: str, tokens: List[str]) -> bool:
    if not tokens:
        return True
    low = (haystack or "").lower()
    return all(tok in low for tok in tokens)


def _load_latest_sales_het_map(
    db: Session,
    tenant_id: str,
) -> Tuple[Dict[int, Decimal], Dict[str, Decimal]]:
    """
    Kumpulkan harga jual terakhir (`> 0`) per `koi_item_id` dan nama item ter-normalisasi
    dari transaksi POS/Wizard Penjualan dan Kuitansi/Tagihan tenant aktif.
    """
    het_by_koi_id: Dict[int, Decimal] = {}
    het_by_norm_name: Dict[str, Decimal] = {}

    sale_rows = db.execute(
        select(SalesItem.koi_item_id, SalesItem.item_name, SalesItem.unit_price)
        .join(SalesTransaction, SalesItem.sale_id == SalesTransaction.id)
        .where(
            SalesTransaction.tenant_id == tenant_id,
            SalesItem.unit_price > ZERO_MONEY,
        )
        .order_by(SalesTransaction.sale_date.desc(), SalesItem.id.desc())
    ).all()

    for koi_id, item_name, unit_price in sale_rows:
        price_dec = to_decimal(unit_price)
        if price_dec <= ZERO_MONEY:
            continue
        if koi_id is not None and int(koi_id) not in het_by_koi_id:
            het_by_koi_id[int(koi_id)] = price_dec
        norm = _norm_key(item_name or "")
        if norm and norm not in het_by_norm_name:
            het_by_norm_name[norm] = price_dec

    inv_rows = db.execute(
        select(CustomerInvoiceItem.item_name, CustomerInvoiceItem.unit_price)
        .join(CustomerInvoice, CustomerInvoiceItem.invoice_id == CustomerInvoice.id)
        .where(
            CustomerInvoice.tenant_id == tenant_id,
            CustomerInvoiceItem.unit_price > ZERO_MONEY,
            CustomerInvoiceItem.item_type != "service",
        )
        .order_by(CustomerInvoiceItem.id.desc())
    ).all()

    for item_name, unit_price in inv_rows:
        price_dec = to_decimal(unit_price)
        if price_dec <= ZERO_MONEY:
            continue
        norm = _norm_key(item_name or "")
        if norm and norm not in het_by_norm_name:
            het_by_norm_name[norm] = price_dec

    return het_by_koi_id, het_by_norm_name


def _resolve_het_and_sync(
    *,
    existing_het: Decimal,
    norm_name: str,
    koi_row: Optional[KoiItem],
    master_item: Optional[MasterItem],
    het_by_koi: Dict[int, Decimal],
    het_by_name: Dict[str, Decimal],
    explicit_het: Optional[Decimal] = None,
) -> Tuple[Optional[Decimal], bool]:
    """
    Selesaikan HET tanpa menimpa HET master/katalog yang sudah ada.
    Jika master HET masih <= 0, ambil dari riwayat penjualan POS/Wizard lalu sinkronkan.
    """
    if existing_het > ZERO_MONEY:
        return existing_het, False

    sales_het = ZERO_MONEY
    if koi_row is not None and koi_row.id in het_by_koi:
        sales_het = het_by_koi[koi_row.id]
    if sales_het <= ZERO_MONEY and norm_name in het_by_name:
        sales_het = het_by_name[norm_name]

    if sales_het > ZERO_MONEY:
        if master_item is not None and to_decimal(master_item.default_sell_price) <= ZERO_MONEY:
            master_item.default_sell_price = sales_het
        if koi_row is not None and to_decimal(koi_row.sell_price) <= ZERO_MONEY:
            koi_row.sell_price = sales_het
        return sales_het, True

    if explicit_het is not None and to_decimal(explicit_het) > ZERO_MONEY:
        exp_dec = to_decimal(explicit_het)
        if master_item is not None and to_decimal(master_item.default_sell_price) <= ZERO_MONEY:
            master_item.default_sell_price = exp_dec
        if koi_row is not None and to_decimal(koi_row.sell_price) <= ZERO_MONEY:
            koi_row.sell_price = exp_dec
        return exp_dec, False

    return None, False


def list_stock_opname_sources(
    db: Session,
    tenant_id: str,
    *,
    include_cost: bool = False,
    q: Optional[str] = None,
) -> StockOpnameSourcesResponse:
    """
    Kumpulkan seluruh sumber stok & master item milik tenant aktif—termasuk item dengan
    stok 0 maupun minus—beserta auto-HET dari riwayat penjualan POS/Wizard.
    """
    active_modules = set(get_active_bridge_modules(db, tenant_id))
    registry = get_tenant_addon_registry(db, tenant_id)
    tokens = [tok for tok in _norm_key(q or "").split() if tok][:4]

    wh_rows = (
        db.execute(select(PondWarehouse).where(PondWarehouse.tenant_id == tenant_id))
        .scalars()
        .all()
    )
    wh_by_id: Dict[int, PondWarehouse] = {w.id: w for w in wh_rows}
    wh_by_pub: Dict[str, PondWarehouse] = {w.public_id: w for w in wh_rows}

    het_by_koi, het_by_name = _load_latest_sales_het_map(db, tenant_id)
    items: List[StockOpnameSourceStockItem] = []

    # 1. Seluruh item Katalog (Koi / Hasil Kolam atau Gudang), termasuk stok 0 / sold / minus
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
        if not _matches_tokens(f"{koi.name} {koi.variety} {koi.sku}", tokens):
            continue
        pond_wh = wh_by_pub.get(koi.pond_id) if koi.pond_id else None
        inferred_mod = (
            BRIDGE_POND_CULTIVATION
            if (koi.pond_id or (pond_wh is not None and pond_wh.type == "KOLAM"))
            and BRIDGE_POND_CULTIVATION in active_modules
            else BRIDGE_WAREHOUSE
        )
        raw_sell = (
            to_decimal(koi.promo_price)
            if koi.promo_price is not None and to_decimal(koi.promo_price) > ZERO_MONEY
            else to_decimal(koi.sell_price)
        )
        resolved_het, het_auto = _resolve_het_and_sync(
            existing_het=raw_sell,
            norm_name=_norm_key(koi.name),
            koi_row=koi,
            master_item=None,
            het_by_koi=het_by_koi,
            het_by_name=het_by_name,
        )
        raw_cost = to_decimal(koi.cost_price)
        has_hpp = raw_cost > ZERO_MONEY
        items.append(
            StockOpnameSourceStockItem(
                item_name=koi.name,
                stock_source="koi_catalog",
                source_module=inferred_mod,
                source_ref_id=f"koi:{koi.public_id}",
                system_qty=_to_qty_decimal(Decimal(str(koi.stock_qty))),
                unit_label="ekor",
                unit_cost=raw_cost if include_cost else None,
                has_hpp=has_hpp,
                selling_price=resolved_het,
                het_auto_filled=het_auto,
                warehouse_public_id=pond_wh.public_id if pond_wh is not None else None,
                warehouse_name=pond_wh.name if pond_wh is not None else "Katalog Farm",
                koi_item_public_id=koi.public_id,
            )
        )

    # 2. Item Gudang / Non-Katalog dari InventoryMovement (termasuk stok 0 & minus)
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
    mov_norm_names: Set[str] = set()
    for mov in mov_rows:
        norm = _norm_key(mov.item_name)
        if not norm:
            continue
        mov_norm_names.add(norm)
        key = (norm, mov.warehouse_id)
        entry = agg.get(key)
        if entry is None:
            raw_mod = mov.source_module or BRIDGE_WAREHOUSE
            eff_mod = raw_mod if raw_mod in active_modules and raw_mod != BRIDGE_CORE else BRIDGE_WAREHOUSE
            entry = {
                "item_name": mov.item_name.strip(),
                "norm_name": norm,
                "warehouse_id": mov.warehouse_id,
                "net_qty": 0,
                "unit_cost": to_decimal(mov.unit_cost),
                "source_module": eff_mod,
                "source_ref_id": mov.source_ref_id,
            }
            agg[key] = entry
        delta = -int(mov.qty) if mov.movement_type == "sale_out" else int(mov.qty)
        entry["net_qty"] += delta
        if mov.movement_type in ("stock_in", "adjustment", "auto_in"):
            entry["item_name"] = mov.item_name.strip()
            if to_decimal(mov.unit_cost) > ZERO_MONEY:
                entry["unit_cost"] = to_decimal(mov.unit_cost)
            if mov.source_module and mov.source_module in active_modules and mov.source_module != BRIDGE_CORE:
                entry["source_module"] = mov.source_module
            if mov.source_ref_id:
                entry["source_ref_id"] = mov.source_ref_id

    master_by_norm: Dict[str, MasterItem] = {}
    if mov_norm_names:
        matched_masters = (
            db.execute(
                select(MasterItem).where(
                    MasterItem.tenant_id == tenant_id,
                    MasterItem.is_active.is_(True),
                    MasterItem.normalized_name.in_(list(mov_norm_names)),
                )
            )
            .scalars()
            .all()
        )
        for mi in matched_masters:
            master_by_norm[mi.normalized_name] = mi

    warehouse_seen_norms: Set[str] = set()
    for (norm, wh_id), entry in agg.items():
        warehouse_seen_norms.add(norm)
        if not _matches_tokens(str(entry["item_name"]), tokens):
            continue
        wh_obj = wh_by_id.get(wh_id)
        wh_pub = wh_obj.public_id if wh_obj is not None else None
        src_mod = str(entry["source_module"] or BRIDGE_WAREHOUSE)
        mi = master_by_norm.get(norm)
        unit_cost_val = to_decimal(entry["unit_cost"])
        if unit_cost_val <= ZERO_MONEY and mi is not None and to_decimal(mi.default_cost_price) > ZERO_MONEY:
            unit_cost_val = to_decimal(mi.default_cost_price)
        resolved_het, het_auto = _resolve_het_and_sync(
            existing_het=to_decimal(mi.default_sell_price) if mi is not None else ZERO_MONEY,
            norm_name=norm,
            koi_row=None,
            master_item=mi,
            het_by_koi=het_by_koi,
            het_by_name=het_by_name,
        )
        has_hpp = unit_cost_val > ZERO_MONEY
        net_qty = int(entry["net_qty"])
        items.append(
            StockOpnameSourceStockItem(
                item_name=str(entry["item_name"]),
                stock_source="warehouse_stock",
                source_module=src_mod,
                source_ref_id=str(entry["source_ref_id"])[:64] if entry["source_ref_id"] else None,
                system_qty=_to_qty_decimal(Decimal(str(net_qty))),
                unit_label=mi.unit_label if mi is not None else "unit",
                unit_cost=unit_cost_val if include_cost else None,
                has_hpp=has_hpp,
                selling_price=resolved_het,
                het_auto_filled=het_auto,
                warehouse_public_id=wh_pub,
                warehouse_name=wh_obj.name if wh_obj is not None else "Gudang Utama",
                koi_item_public_id=None,
            )
        )

    # 3. Master Barang Utama milik tenant yang belum tercatat pergerakan (termasuk stok 0 / minus)
    total_master = int(
        db.execute(
            select(func.count(MasterItem.id)).where(
                MasterItem.tenant_id == tenant_id,
                MasterItem.is_active.is_(True),
            )
        ).scalar_one()
    )
    extra_masters: List[MasterItem] = []
    if total_master > 0:
        mi_stmt = select(MasterItem).where(
            MasterItem.tenant_id == tenant_id,
            MasterItem.is_active.is_(True),
        )
        if tokens:
            for tok in tokens:
                like = f"%{tok}%"
                mi_stmt = mi_stmt.where(
                    or_(
                        MasterItem.normalized_name.like(like),
                        MasterItem.item_code.like(like),
                    )
                )
            extra_masters = (
                db.execute(mi_stmt.order_by(MasterItem.normalized_name.asc()).limit(100))
                .scalars()
                .all()
            )
        elif total_master <= 300:
            extra_masters = (
                db.execute(mi_stmt.order_by(MasterItem.normalized_name.asc()))
                .scalars()
                .all()
            )
        else:
            extra_masters = (
                db.execute(
                    mi_stmt.where(
                        or_(
                            MasterItem.source_tag != "excel_import",
                            MasterItem.default_stock_qty != 0,
                        )
                    )
                    .order_by(MasterItem.id.desc())
                    .limit(200)
                )
                .scalars()
                .all()
            )

    default_wh = next(
        (w for w in wh_rows if w.type == "GUDANG" and w.is_default_warehouse),
        next((w for w in wh_rows if w.type == "GUDANG"), None),
    )
    for mi in extra_masters:
        if mi.normalized_name in warehouse_seen_norms:
            continue
        warehouse_seen_norms.add(mi.normalized_name)
        resolved_het, het_auto = _resolve_het_and_sync(
            existing_het=to_decimal(mi.default_sell_price),
            norm_name=mi.normalized_name,
            koi_row=None,
            master_item=mi,
            het_by_koi=het_by_koi,
            het_by_name=het_by_name,
        )
        mi_cost = to_decimal(mi.default_cost_price)
        has_hpp = mi_cost > ZERO_MONEY
        items.append(
            StockOpnameSourceStockItem(
                item_name=mi.name,
                stock_source="master_item",
                source_module=BRIDGE_WAREHOUSE,
                source_ref_id=f"master:{mi.public_id}",
                system_qty=_to_qty_decimal(Decimal(str(int(mi.default_stock_qty)))),
                unit_label=mi.unit_label or "pcs",
                unit_cost=mi_cost if include_cost else None,
                has_hpp=has_hpp,
                selling_price=resolved_het,
                het_auto_filled=het_auto,
                warehouse_public_id=default_wh.public_id if default_wh is not None else None,
                warehouse_name=default_wh.name if default_wh is not None else "Gudang Utama",
                koi_item_public_id=None,
            )
        )

    if db.dirty:
        db.commit()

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
            row_sell = to_decimal(getattr(row, "selling_price", ZERO_MONEY))
            serialized_items.append(
                StockOpnameItemResponse(
                    id=row.id,
                    item_name=row.item_name,
                    source_ref_id=row.source_ref_id,
                    system_qty=_to_qty_decimal(row.system_qty),
                    physical_qty=_to_qty_decimal(row.physical_qty),
                    diff_qty=_to_qty_decimal(row.diff_qty),
                    unit_cost=to_decimal(row.unit_cost) if can_view_cost else None,
                    selling_price=row_sell if row_sell > ZERO_MONEY else None,
                    diff_value=to_decimal(row.diff_value) if can_view_cost else None,
                    estimated_profit_loss=(
                        to_decimal(getattr(row, "estimated_profit_loss", ZERO_MONEY))
                        if can_view_cost
                        else None
                    ),
                    hpp_missing=bool(getattr(row, "hpp_missing", False)),
                    profit_loss_note=getattr(row, "profit_loss_note", None),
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
        has_unrecorded_hpp=bool(getattr(session, "has_unrecorded_hpp", False)),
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
    """
    Simpan hasil Stock Opname, perbarui stok fisik & kartu gudang (termasuk dari 0/minus),
    auto-sinkron HET/HPP ke master jika belum ada, dan buat Jurnal SAK bila HPP tersedia.
    """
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
    opname_day = payload.opname_date or wib_today()
    het_by_koi, het_by_name = _load_latest_sales_het_map(db, tenant_id)

    session = StockOpnameSession(
        tenant_id=tenant_id,
        branch_id=branch_id,
        source_module=payload.source_module,
        opname_date=opname_day,
        status="completed",
        notes=payload.notes.strip() if payload.notes and payload.notes.strip() else None,
        total_discrepancy_value=ZERO_MONEY,
        has_unrecorded_hpp=False,
        created_by=user_id,
        client_request_id=clean_req_id,
    )
    db.add(session)
    db.flush()

    saved_items: List[StockOpnameItem] = []
    total_discrepancy = ZERO_MONEY
    session_unrecorded_hpp = False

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

        norm_name = _norm_key(koi_row.name if koi_row is not None else clean_name)
        master_row: Optional[MasterItem] = None
        if koi_row is None and norm_name:
            master_row = db.execute(
                select(MasterItem).where(
                    MasterItem.tenant_id == tenant_id,
                    MasterItem.normalized_name == norm_name,
                )
            ).scalar_one_or_none()

        if koi_row is not None:
            system_qty = _to_qty_decimal(Decimal(str(koi_row.stock_qty)))
            server_unit_cost = to_decimal(koi_row.cost_price)
            existing_het = (
                to_decimal(koi_row.promo_price)
                if koi_row.promo_price is not None and to_decimal(koi_row.promo_price) > ZERO_MONEY
                else to_decimal(koi_row.sell_price)
            )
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
                    allow_negative=True,
                )
            )
            if matched_wh_id is None and master_row is not None:
                avail_int = int(master_row.default_stock_qty)
                if latest_wh_cost <= ZERO_MONEY:
                    latest_wh_cost = to_decimal(master_row.default_cost_price)
            elif latest_wh_cost <= ZERO_MONEY and master_row is not None:
                latest_wh_cost = to_decimal(master_row.default_cost_price)

            system_qty = _to_qty_decimal(Decimal(str(avail_int)))
            server_unit_cost = latest_wh_cost
            existing_het = (
                to_decimal(master_row.default_sell_price) if master_row is not None else ZERO_MONEY
            )
            target_wh_id = (
                explicit_wh.id
                if explicit_wh is not None
                else (matched_wh_id if matched_wh_id is not None else default_wh.id)
            )
            resolved_ref_id = (
                item_in.source_ref_id
                or matched_ref
                or (f"master:{master_row.public_id}" if master_row is not None else None)
                or f"opname:{session.public_id[:12]}:{idx}"
            )

        if can_view_cost and item_in.unit_cost is not None:
            req_cost = to_decimal(item_in.unit_cost)
            effective_unit_cost = req_cost if req_cost > ZERO_MONEY else server_unit_cost
        else:
            effective_unit_cost = server_unit_cost

        resolved_het_opt, _ = _resolve_het_and_sync(
            existing_het=existing_het,
            norm_name=norm_name,
            koi_row=koi_row,
            master_item=master_row,
            het_by_koi=het_by_koi,
            het_by_name=het_by_name,
            explicit_het=item_in.selling_price,
        )
        resolved_het = resolved_het_opt if resolved_het_opt is not None else ZERO_MONEY

        physical_qty = _to_qty_decimal(Decimal(str(item_in.physical_qty)))
        physical_int = int(physical_qty.to_integral_value(rounding=ROUND_HALF_UP))
        diff_qty = (physical_qty - system_qty).quantize(MONEY_QUANT, rounding=ROUND_HALF_UP)

        is_hpp_missing = effective_unit_cost <= ZERO_MONEY
        if is_hpp_missing:
            diff_value = ZERO_MONEY
            est_profit_loss = ZERO_MONEY
            pl_note: Optional[str] = UNRECORDED_HPP_NOTE
            session_unrecorded_hpp = True
        else:
            diff_value = (diff_qty * effective_unit_cost).quantize(MONEY_QUANT, rounding=ROUND_HALF_UP)
            if resolved_het > ZERO_MONEY:
                est_profit_loss = (diff_qty * (resolved_het - effective_unit_cost)).quantize(
                    MONEY_QUANT, rounding=ROUND_HALF_UP
                )
            else:
                est_profit_loss = diff_value
            pl_note = None

        reason_clean = (
            item_in.reason.strip()
            if item_in.reason and item_in.reason.strip()
            else ("sesuai" if diff_qty == ZERO_MONEY else ("lebih_hitung" if diff_qty > ZERO_MONEY else "susut"))
        )

        # Sinkronkan HPP & stok fisik pada Katalog / Master Barang Utama milik tenant
        if koi_row is not None:
            if can_view_cost and effective_unit_cost > ZERO_MONEY and to_decimal(koi_row.cost_price) <= ZERO_MONEY:
                koi_row.cost_price = effective_unit_cost
        elif norm_name:
            if master_row is None:
                if effective_unit_cost > ZERO_MONEY or resolved_het > ZERO_MONEY or diff_qty != ZERO_MONEY:
                    master_row = MasterItem(
                        tenant_id=tenant_id,
                        branch_id=branch_id,
                        name=clean_name[:140],
                        normalized_name=norm_name[:140],
                        category="Umum",
                        unit_label="pcs",
                        default_cost_price=effective_unit_cost,
                        default_sell_price=resolved_het,
                        default_stock_qty=physical_int,
                        source_tag="stock_opname",
                        is_active=True,
                    )
                    db.add(master_row)
                    db.flush()
            else:
                master_row.default_stock_qty = physical_int
                if can_view_cost and effective_unit_cost > ZERO_MONEY and (
                    (item_in.unit_cost is not None and to_decimal(item_in.unit_cost) > ZERO_MONEY)
                    or to_decimal(master_row.default_cost_price) <= ZERO_MONEY
                ):
                    master_row.default_cost_price = effective_unit_cost
                if resolved_het > ZERO_MONEY and to_decimal(master_row.default_sell_price) <= ZERO_MONEY:
                    master_row.default_sell_price = resolved_het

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
            selling_price=resolved_het,
            diff_value=diff_value,
            estimated_profit_loss=est_profit_loss,
            hpp_missing=is_hpp_missing,
            profit_loss_note=pl_note,
            reason=reason_clean[:100],
        )
        db.add(opname_item)
        saved_items.append(opname_item)
        total_discrepancy += diff_value

        int_diff = int(diff_qty.to_integral_value(rounding=ROUND_HALF_UP))
        if int_diff != 0:
            if koi_row is not None:
                koi_row.stock_qty = max(0, physical_int)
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
    session.has_unrecorded_hpp = session_unrecorded_hpp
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
            "has_unrecorded_hpp": session.has_unrecorded_hpp,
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


def list_stock_opname_history(
    db: Session,
    tenant_id: str,
    *,
    branch_id: Optional[str] = None,
    source_module: Optional[str] = None,
    q: Optional[str] = None,
    discrepancy_only: bool = False,
    today_only: bool = False,
    page: int = 1,
    page_size: int = 20,
    limit: Optional[int] = None,
    can_view_cost: bool = True,
) -> StockOpnameListResponse:
    """
    Ambil riwayat sesi Stock Opname berpaginasi 20 item/halaman beserta kartu ringkasan analitik fisik
    (hari ini, total opname, total nilai nominal Decimal(18,2), selisih, & item belum opname).
    """
    wib_today = (datetime.now(timezone.utc) + timedelta(hours=7)).date()
    clean_branch = branch_id.strip() if branch_id and branch_id.strip() else None
    clean_mod = source_module.strip().lower() if source_module and source_module.strip() else None

    base_stmt = (
        select(StockOpnameSession)
        .options(selectinload(StockOpnameSession.items))
        .where(StockOpnameSession.tenant_id == tenant_id)
    )
    if clean_branch:
        base_stmt = base_stmt.where(StockOpnameSession.branch_id == clean_branch)
    if clean_mod:
        base_stmt = base_stmt.where(StockOpnameSession.source_module == clean_mod)

    all_sessions = (
        db.execute(
            base_stmt.order_by(StockOpnameSession.opname_date.desc(), StockOpnameSession.id.desc())
        )
        .scalars()
        .all()
    )

    today_session_count = 0
    today_item_count = 0
    today_names_seen: Set[str] = set()
    today_item_names: List[str] = []
    ever_names_seen: Set[str] = set()

    total_opnamed_item_count = 0
    total_physical_nominal = ZERO_MONEY
    total_discrepancy_nominal = ZERO_MONEY
    total_abs_discrepancy_nominal = ZERO_MONEY
    discrepancy_item_count = 0
    discrepancy_session_count = 0

    for sess in all_sessions:
        is_today = sess.opname_date == wib_today
        if is_today:
            today_session_count += 1
        sess_has_diff = False

        if can_view_cost and sess.total_discrepancy_value is not None:
            total_discrepancy_nominal += to_decimal(sess.total_discrepancy_value)

        for it in sess.items:
            total_opnamed_item_count += 1
            norm_it = _norm_key(it.item_name)
            if norm_it:
                ever_names_seen.add(norm_it)
            if is_today:
                today_item_count += 1
                if norm_it and norm_it not in today_names_seen:
                    today_names_seen.add(norm_it)
                    today_item_names.append(it.item_name)

            dq = to_decimal(it.diff_qty)
            if dq != ZERO_MONEY:
                discrepancy_item_count += 1
                sess_has_diff = True

            if can_view_cost:
                unit_c = to_decimal(it.unit_cost)
                phys_q = to_decimal(it.physical_qty)
                if unit_c > ZERO_MONEY and phys_q > ZERO_MONEY:
                    total_physical_nominal += (phys_q * unit_c).quantize(
                        MONEY_QUANT, rounding=ROUND_HALF_UP
                    )
                if it.diff_value is not None:
                    total_abs_discrepancy_nominal += abs(to_decimal(it.diff_value)).quantize(
                        MONEY_QUANT, rounding=ROUND_HALF_UP
                    )

        if sess_has_diff:
            discrepancy_session_count += 1

    # Hitung item aktif yang belum di-opname hari ini / belum pernah di-opname
    src_resp = list_stock_opname_sources(db, tenant_id, include_cost=False)
    unique_active_items: Dict[str, str] = {}
    for src_item in src_resp.items:
        if clean_mod and src_item.source_module != clean_mod:
            continue
        nk = _norm_key(src_item.item_name)
        if nk and nk not in unique_active_items:
            unique_active_items[nk] = src_item.item_name

    not_opnamed_today_names: List[str] = []
    never_opnamed_count = 0
    for nk, disp in unique_active_items.items():
        if nk not in today_names_seen:
            not_opnamed_today_names.append(disp)
        if nk not in ever_names_seen:
            never_opnamed_count += 1

    summary = StockOpnameAnalyticsSummary(
        today_opname_date=wib_today,
        today_session_count=today_session_count,
        today_item_count=today_item_count,
        today_item_names=today_item_names[:16],
        total_session_count=len(all_sessions),
        total_opnamed_item_count=total_opnamed_item_count,
        total_physical_nominal_value=(
            total_physical_nominal.quantize(MONEY_QUANT, rounding=ROUND_HALF_UP)
            if can_view_cost
            else None
        ),
        total_discrepancy_nominal_value=(
            total_discrepancy_nominal.quantize(MONEY_QUANT, rounding=ROUND_HALF_UP)
            if can_view_cost
            else None
        ),
        total_abs_discrepancy_nominal_value=(
            total_abs_discrepancy_nominal.quantize(MONEY_QUANT, rounding=ROUND_HALF_UP)
            if can_view_cost
            else None
        ),
        discrepancy_item_count=discrepancy_item_count,
        discrepancy_session_count=discrepancy_session_count,
        active_source_item_count=len(unique_active_items),
        not_opnamed_today_count=len(not_opnamed_today_names),
        never_opnamed_count=never_opnamed_count,
        unopnamed_sample_names=not_opnamed_today_names[:8],
    )

    clean_q = q.strip().lower() if q and q.strip() else None
    filtered_sessions: List[StockOpnameSession] = []
    for sess in all_sessions:
        if today_only and sess.opname_date != wib_today:
            continue
        if discrepancy_only and not any(to_decimal(it.diff_qty) != ZERO_MONEY for it in sess.items):
            continue
        if clean_q:
            hay = " ".join(
                [
                    sess.notes or "",
                    get_source_module_badge(sess.source_module),
                    str(sess.opname_date),
                    " ".join(it.item_name or "" for it in sess.items),
                ]
            ).lower()
            if clean_q not in hay:
                continue
        filtered_sessions.append(sess)

    total = len(filtered_sessions)
    if limit is not None:
        eff_page = 1
        eff_size = limit
        total_pages = 1
        paged = filtered_sessions[:limit]
    else:
        eff_size = max(1, min(100, int(page_size)))
        total_pages = max(1, math.ceil(total / eff_size))
        eff_page = min(max(1, int(page)), total_pages)
        offset = (eff_page - 1) * eff_size
        paged = filtered_sessions[offset : offset + eff_size]

    serialized = [
        serialize_opname_session(row, can_view_cost=can_view_cost, include_items=True)
        for row in paged
    ]
    return StockOpnameListResponse(
        items=serialized,
        total=total,
        page=eff_page,
        page_size=eff_size,
        total_pages=total_pages,
        can_view_cost=can_view_cost,
        summary=summary,
    )
