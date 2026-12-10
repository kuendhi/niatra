import io
import math
from decimal import Decimal, ROUND_HALF_UP
from typing import Any, Dict, List, Optional, Set, Tuple

from fastapi import APIRouter, Depends, File, HTTPException, Query, Request, UploadFile, status
from sqlalchemy import case, func, or_, select
from sqlalchemy.orm import Session

from app.core.database import TenantScopedRepository, get_db
from app.middlewares.auth_guard import get_current_user, require_permission
from app.models.branch import Branch
from app.models.core_operations import InventoryMovement, SalesItem, SalesTransaction
from app.models.customer_invoice import CustomerInvoice, CustomerInvoiceItem
from app.models.master_item import MasterItem
from app.models.pond_warehouse import PondWarehouse
from app.models.tenant import Tenant
from app.models.user import User
from app.schemas.master_item_schema import (
    MasterItemCategorySummary,
    MasterItemCreateRequest,
    MasterItemImportResponse,
    MasterItemListResponse,
    MasterItemLocationSummary,
    MasterItemLookupItem,
    MasterItemLookupResponse,
    MasterItemResponse,
    MasterItemUpdateMarketplaceRequest,
    MasterItemUpdateRequest,
)
from app.services.audit_service import log_audit
from app.services.barcode_service import detect_barcode_format, normalize_barcode_code
from app.services.entitlement_service import (
    get_effective_permissions,
    is_tenant_marketplace_public_effective,
    require_active_addon_for_action_or_raise,
)
from app.services.master_item_import_service import (
    MONEY_QUANT,
    import_master_items_from_xlsx,
    normalize_item_name,
)
from app.services.pos_finance_helpers import (
    client_ip,
    get_user_can_view_cost,
    require_user_tenant_id,
    resolve_tenant_branch,
)
from app.services.security_utils import ensure_utc

router = APIRouter(prefix="/api/v1/master-items", tags=["MasterItems"])

MAX_EXCEL_UPLOAD_BYTES = 15 * 1024 * 1024


def _is_tenant_marketplace_public(db: Session, tenant_id: str) -> bool:
    return is_tenant_marketplace_public_effective(db, tenant_id)


def _sync_movements_marketplace_flag(
    db: Session, *, tenant_id: str, norm_name: str, is_listed_online: bool
) -> None:
    if not norm_name:
        return
    rows = (
        db.execute(
            select(InventoryMovement).where(
                InventoryMovement.tenant_id == tenant_id,
                InventoryMovement.koi_item_id.is_(None),
            )
        )
        .scalars()
        .all()
    )
    for row in rows:
        if normalize_item_name(row.item_name)[1] == norm_name:
            row.is_listed_online = is_listed_online


def _to_master_item_response(
    item: MasterItem,
    *,
    include_cost: bool,
    outlet_public: bool = False,
    branch_name: Optional[str] = None,
    warehouse_names: Optional[List[str]] = None,
    live_stock_qty: Optional[int] = None,
) -> MasterItemResponse:
    listed = bool(getattr(item, "is_listed_online", True))
    return MasterItemResponse(
        public_id=item.public_id,
        branch_id=item.branch_id,
        branch_name=branch_name,
        warehouse_names=warehouse_names if warehouse_names is not None else [],
        live_stock_qty=live_stock_qty,
        item_code=item.item_code,
        barcode=getattr(item, "barcode", None),
        barcode_format=getattr(item, "barcode_format", None),
        name=item.name,
        category=item.category,
        unit_label=item.unit_label,
        default_cost_price=item.default_cost_price if include_cost else None,
        default_sell_price=item.default_sell_price,
        default_stock_qty=int(item.default_stock_qty),
        source_tag=item.source_tag,
        is_listed_online=listed,
        effective_marketplace_visible=bool(outlet_public and listed),
        is_active=bool(item.is_active),
        created_at=ensure_utc(item.created_at),
        updated_at=ensure_utc(item.updated_at),
    )


def _sync_missing_master_items_from_operations(db: Session, tenant_id: str) -> int:
    """
    Sinkronkan item gudang non-katalog, POS direct, & tagihan pelanggan yang belum tercatat
    di Master Barang (idempoten, aman dari duplikasi maupun item yang sengaja dinonaktifkan).
    """
    existing_norms: Set[str] = set(
        db.execute(
            select(MasterItem.normalized_name).where(MasterItem.tenant_id == tenant_id)
        )
        .scalars()
        .all()
    )
    candidates: Dict[str, Dict[str, Any]] = {}

    mov_rows = (
        db.execute(
            select(InventoryMovement)
            .where(
                InventoryMovement.tenant_id == tenant_id,
                InventoryMovement.koi_item_id.is_(None),
            )
            .order_by(InventoryMovement.id.desc())
        )
        .scalars()
        .all()
    )
    for mov in mov_rows:
        disp, norm = normalize_item_name(mov.item_name)
        if not norm or norm in existing_norms:
            continue
        cost_dec = Decimal(str(mov.unit_cost or 0)).quantize(MONEY_QUANT, rounding=ROUND_HALF_UP)
        entry = candidates.get(norm)
        if entry is None:
            candidates[norm] = {
                "name": disp,
                "branch_id": mov.branch_id,
                "cost_price": cost_dec if cost_dec > Decimal("0.00") else Decimal("0.00"),
                "sell_price": Decimal("0.00"),
                "unit_label": "pcs",
                "source_tag": "auto_sync",
                "is_listed_online": bool(getattr(mov, "is_listed_online", True)),
            }
        elif entry["cost_price"] <= Decimal("0.00") and cost_dec > Decimal("0.00"):
            entry["cost_price"] = cost_dec

    sale_rows = db.execute(
        select(SalesItem, SalesTransaction.branch_id)
        .join(SalesTransaction, SalesTransaction.id == SalesItem.sale_id)
        .where(
            SalesItem.tenant_id == tenant_id,
            SalesTransaction.tenant_id == tenant_id,
            SalesItem.source_mode == "direct",
            or_(
                SalesTransaction.transaction_kind.is_(None),
                SalesTransaction.transaction_kind != "return",
            ),
            or_(
                SalesItem.item_bucket.is_(None),
                SalesItem.item_bucket != "return",
            ),
        )
        .order_by(SalesItem.id.desc())
    ).all()
    for s_item, br_id in sale_rows:
        disp, norm = normalize_item_name(s_item.item_name)
        if not norm or norm in existing_norms:
            continue
        cost_dec = Decimal(str(s_item.unit_hpp or 0)).quantize(MONEY_QUANT, rounding=ROUND_HALF_UP)
        sell_dec = Decimal(str(s_item.unit_price or 0)).quantize(MONEY_QUANT, rounding=ROUND_HALF_UP)
        entry = candidates.get(norm)
        if entry is None:
            candidates[norm] = {
                "name": disp,
                "branch_id": br_id,
                "cost_price": cost_dec if cost_dec > Decimal("0.00") else Decimal("0.00"),
                "sell_price": sell_dec if sell_dec > Decimal("0.00") else Decimal("0.00"),
                "unit_label": "pcs",
                "source_tag": "auto_pos",
                "is_listed_online": True,
            }
        else:
            if entry["cost_price"] <= Decimal("0.00") and cost_dec > Decimal("0.00"):
                entry["cost_price"] = cost_dec
            if entry["sell_price"] <= Decimal("0.00") and sell_dec > Decimal("0.00"):
                entry["sell_price"] = sell_dec

    inv_rows = db.execute(
        select(CustomerInvoiceItem, CustomerInvoice.branch_id)
        .join(CustomerInvoice, CustomerInvoice.id == CustomerInvoiceItem.invoice_id)
        .where(
            CustomerInvoiceItem.tenant_id == tenant_id,
            CustomerInvoice.tenant_id == tenant_id,
            CustomerInvoiceItem.item_type == "goods",
        )
        .order_by(CustomerInvoiceItem.id.desc())
    ).all()
    for inv_item, br_id in inv_rows:
        disp, norm = normalize_item_name(inv_item.item_name)
        if not norm or norm in existing_norms:
            continue
        sell_dec = Decimal(str(inv_item.unit_price or 0)).quantize(MONEY_QUANT, rounding=ROUND_HALF_UP)
        unit_lbl = (inv_item.unit or "").strip()[:30] or "pcs"
        entry = candidates.get(norm)
        if entry is None:
            candidates[norm] = {
                "name": disp,
                "branch_id": br_id,
                "cost_price": Decimal("0.00"),
                "sell_price": sell_dec if sell_dec > Decimal("0.00") else Decimal("0.00"),
                "unit_label": unit_lbl,
                "source_tag": "auto_invoice",
                "is_listed_online": True,
            }
        elif entry["sell_price"] <= Decimal("0.00") and sell_dec > Decimal("0.00"):
            entry["sell_price"] = sell_dec

    inserted = 0
    for norm, meta in candidates.items():
        if norm in existing_norms:
            continue
        db.add(
            MasterItem(
                tenant_id=tenant_id,
                branch_id=meta["branch_id"],
                name=str(meta["name"])[:140],
                normalized_name=norm,
                category="Umum",
                unit_label=str(meta["unit_label"])[:30] or "pcs",
                default_cost_price=meta["cost_price"],
                default_sell_price=meta["sell_price"],
                default_stock_qty=0,
                source_tag=str(meta["source_tag"])[:40],
                is_listed_online=bool(meta["is_listed_online"]),
                is_active=True,
            )
        )
        existing_norms.add(norm)
        inserted += 1

    if inserted > 0:
        db.commit()
    return inserted


@router.get("", response_model=MasterItemListResponse)
def list_master_items(
    q: str = Query(default="", max_length=120),
    category: Optional[str] = Query(default=None, max_length=60),
    branch_id: Optional[str] = Query(default=None, max_length=36),
    warehouse_public_id: Optional[str] = Query(default=None, max_length=36),
    location_key: Optional[str] = Query(default=None, max_length=80),
    missing_hpp: bool = Query(default=False),
    missing_barcode: bool = Query(default=False),
    page: int = Query(default=1, ge=1, le=5000),
    page_size: int = Query(default=20, ge=5, le=100),
    include_inactive: bool = Query(default=False),
    current_user: User = Depends(require_permission("inventory", "view")),
    db: Session = Depends(get_db),
) -> MasterItemListResponse:
    """Daftar Master Barang Utama tersinkronisasi, lengkap dengan kartu analitik & paginasi 20 item."""
    tenant_id = require_user_tenant_id(current_user)
    can_view_cost = get_user_can_view_cost(db, current_user, "inventory")
    outlet_public = _is_tenant_marketplace_public(db, tenant_id)

    synced_missing_count = _sync_missing_master_items_from_operations(db, tenant_id)

    scoped_branch_id: Optional[str] = None
    if branch_id and branch_id.strip():
        resolved_br = resolve_tenant_branch(db, tenant_id, current_user, branch_id.strip())
        scoped_branch_id = resolved_br.public_id

    scoped_wh: Optional[PondWarehouse] = None
    if warehouse_public_id and warehouse_public_id.strip():
        scoped_wh = db.execute(
            select(PondWarehouse).where(
                PondWarehouse.tenant_id == tenant_id,
                PondWarehouse.public_id == warehouse_public_id.strip(),
            )
        ).scalar_one_or_none()
        if scoped_wh is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Gudang tidak ditemukan pada outlet/vendor Anda.",
            )

    clean_loc_key = location_key.strip() if location_key and location_key.strip() else None
    if clean_loc_key and clean_loc_key.startswith("wh:"):
        wh_pub_from_key = clean_loc_key[3:]
        wh_check = db.execute(
            select(PondWarehouse).where(
                PondWarehouse.tenant_id == tenant_id,
                PondWarehouse.public_id == wh_pub_from_key,
            )
        ).scalar_one_or_none()
        if wh_check is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Lokasi gudang tidak ditemukan pada tenant ini.",
            )
    elif clean_loc_key and clean_loc_key.startswith("branch:"):
        br_pub_from_key = clean_loc_key[7:]
        resolve_tenant_branch(db, tenant_id, current_user, br_pub_from_key)

    branch_rows = (
        db.execute(select(Branch).where(Branch.tenant_id == tenant_id))
        .scalars()
        .all()
    )
    branch_map: Dict[str, Branch] = {b.public_id: b for b in branch_rows}

    wh_rows = (
        db.execute(select(PondWarehouse).where(PondWarehouse.tenant_id == tenant_id))
        .scalars()
        .all()
    )
    wh_by_id: Dict[int, PondWarehouse] = {w.id: w for w in wh_rows}

    mov_rows = (
        db.execute(
            select(InventoryMovement).where(
                InventoryMovement.tenant_id == tenant_id,
                InventoryMovement.koi_item_id.is_(None),
            )
        )
        .scalars()
        .all()
    )
    wh_pubs_by_norm: Dict[str, Set[str]] = {}
    wh_names_by_norm: Dict[str, List[str]] = {}
    mov_net_by_norm: Dict[str, int] = {}
    for mov in mov_rows:
        _, norm_m = normalize_item_name(mov.item_name)
        if not norm_m:
            continue
        q_val = max(0, int(mov.qty or 0))
        if mov.movement_type in ("stock_in", "auto_in", "adjustment"):
            mov_net_by_norm[norm_m] = mov_net_by_norm.get(norm_m, 0) + q_val
        elif mov.movement_type == "sale_out":
            mov_net_by_norm[norm_m] = mov_net_by_norm.get(norm_m, 0) - q_val

        wh_obj = wh_by_id.get(mov.warehouse_id)
        if wh_obj is not None:
            pub_set = wh_pubs_by_norm.setdefault(norm_m, set())
            if wh_obj.public_id not in pub_set:
                pub_set.add(wh_obj.public_id)
                wh_names_by_norm.setdefault(norm_m, []).append(wh_obj.name)

    base_scope_filters = [MasterItem.tenant_id == tenant_id]
    if not include_inactive:
        base_scope_filters.append(MasterItem.is_active.is_(True))

    all_scope_rows = (
        db.execute(
            select(MasterItem)
            .where(*base_scope_filters)
            .order_by(MasterItem.normalized_name.asc(), MasterItem.id.asc())
        )
        .scalars()
        .all()
    )

    total_master_count = len(all_scope_rows)
    listed_online_count = 0
    hidden_count = 0
    missing_hpp_count_val = 0
    missing_barcode_count = 0
    complete_master_count = 0
    cat_counts: Dict[str, int] = {}
    loc_buckets: Dict[str, Dict[str, Any]] = {}
    row_location_keys: Dict[int, Set[str]] = {}

    for row in all_scope_rows:
        cat_label = (row.category or "").strip() or "Umum"
        cat_counts[cat_label] = cat_counts.get(cat_label, 0) + 1

        if bool(getattr(row, "is_listed_online", True)):
            listed_online_count += 1
        else:
            hidden_count += 1

        has_cost = Decimal(str(row.default_cost_price or 0)) > Decimal("0.00")
        has_bc = bool((row.barcode or "").strip())
        if not has_cost:
            missing_hpp_count_val += 1
        if not has_bc:
            missing_barcode_count += 1
        if (has_cost or not can_view_cost) and has_bc:
            complete_master_count += 1

        wh_pubs = wh_pubs_by_norm.get(row.normalized_name, set())
        keys_for_row: Set[str] = set()
        if wh_pubs:
            for w_pub in wh_pubs:
                w_obj = next((w for w in wh_rows if w.public_id == w_pub), None)
                if w_obj is None:
                    continue
                l_key = f"wh:{w_obj.public_id}"
                keys_for_row.add(l_key)
                b_obj = loc_buckets.setdefault(
                    l_key,
                    {
                        "location_key": l_key,
                        "location_type": "warehouse",
                        "location_name": w_obj.name,
                        "branch_id": w_obj.branch_id,
                        "warehouse_public_id": w_obj.public_id,
                        "count": 0,
                    },
                )
                b_obj["count"] += 1
        elif row.branch_id and row.branch_id in branch_map:
            br_obj = branch_map[row.branch_id]
            l_key = f"branch:{br_obj.public_id}"
            keys_for_row.add(l_key)
            b_obj = loc_buckets.setdefault(
                l_key,
                {
                    "location_key": l_key,
                    "location_type": "branch",
                    "location_name": br_obj.name,
                    "branch_id": br_obj.public_id,
                    "warehouse_public_id": None,
                    "count": 0,
                },
            )
            b_obj["count"] += 1
        else:
            l_key = "unassigned"
            keys_for_row.add(l_key)
            b_obj = loc_buckets.setdefault(
                l_key,
                {
                    "location_key": l_key,
                    "location_type": "unassigned",
                    "location_name": "Master Umum (Semua Outlet)",
                    "branch_id": None,
                    "warehouse_public_id": None,
                    "count": 0,
                },
            )
            b_obj["count"] += 1
        row_location_keys[row.id] = keys_for_row

    categories_sorted = sorted(cat_counts.keys(), key=lambda c: c.lower())
    categories_summary = [
        MasterItemCategorySummary(category=cat, count=cnt)
        for cat, cnt in sorted(cat_counts.items(), key=lambda kv: (-kv[1], kv[0].lower()))
    ]
    locations_summary = [
        MasterItemLocationSummary(**b)
        for b in sorted(
            loc_buckets.values(),
            key=lambda x: (-int(x["count"]), str(x["location_name"]).lower()),
        )
    ]

    cleaned_q = " ".join((q or "").strip().lower().split())
    tokens = [tok for tok in cleaned_q.split() if tok][:4]
    clean_cat = category.strip() if category and category.strip() else None

    filtered_rows: List[MasterItem] = []
    for row in all_scope_rows:
        if clean_cat and ((row.category or "").strip() or "Umum").lower() != clean_cat.lower():
            continue
        if missing_hpp and can_view_cost and Decimal(str(row.default_cost_price or 0)) > Decimal("0.00"):
            continue
        if missing_barcode and bool((row.barcode or "").strip()):
            continue
        if scoped_branch_id is not None:
            row_wh_match = any(
                wh_by_id[m.warehouse_id].branch_id == scoped_branch_id
                for m in mov_rows
                if normalize_item_name(m.item_name)[1] == row.normalized_name and m.warehouse_id in wh_by_id
            )
            if row.branch_id != scoped_branch_id and not row_wh_match:
                continue
        if scoped_wh is not None:
            if scoped_wh.public_id not in wh_pubs_by_norm.get(row.normalized_name, set()):
                continue
        if clean_loc_key is not None:
            if clean_loc_key not in row_location_keys.get(row.id, set()):
                continue
        if tokens:
            hay_name = row.normalized_name or ""
            hay_code = (row.item_code or "").lower()
            hay_bc = (row.barcode or "").lower()
            hay_cat = (row.category or "").lower()
            if not all(
                (tok in hay_name) or (tok in hay_code) or (tok in hay_bc) or (tok in hay_cat)
                for tok in tokens
            ):
                continue
        filtered_rows.append(row)

    if cleaned_q:
        filtered_rows.sort(
            key=lambda r: (
                0 if (r.normalized_name or "").startswith(cleaned_q) else 1,
                r.normalized_name or "",
                r.id,
            )
        )

    total = len(filtered_rows)
    total_pages = max(1, math.ceil(total / page_size))
    safe_page = min(page, total_pages)
    offset = (safe_page - 1) * page_size
    paged_rows = filtered_rows[offset : offset + page_size]

    resp_items: List[MasterItemResponse] = []
    for row in paged_rows:
        br_name = branch_map[row.branch_id].name if row.branch_id and row.branch_id in branch_map else None
        wh_list = list(wh_names_by_norm.get(row.normalized_name, []))
        if row.normalized_name in mov_net_by_norm:
            live_qty = max(0, int(mov_net_by_norm[row.normalized_name]))
        else:
            live_qty = max(0, int(row.default_stock_qty or 0))
        resp_items.append(
            _to_master_item_response(
                row,
                include_cost=can_view_cost,
                outlet_public=outlet_public,
                branch_name=br_name,
                warehouse_names=wh_list,
                live_stock_qty=live_qty,
            )
        )

    return MasterItemListResponse(
        items=resp_items,
        total=total,
        page=safe_page,
        page_size=page_size,
        total_pages=total_pages,
        categories=categories_sorted[:60],
        can_view_cost=can_view_cost,
        missing_hpp_count=missing_hpp_count_val if can_view_cost else None,
        missing_barcode_count=missing_barcode_count,
        complete_master_count=complete_master_count,
        total_master_count=total_master_count,
        listed_online_count=listed_online_count,
        hidden_count=hidden_count,
        categories_summary=categories_summary,
        locations_summary=locations_summary,
        synced_missing_count=synced_missing_count,
        outlet_is_public_marketplace=outlet_public,
    )


@router.get("/lookup", response_model=MasterItemLookupResponse)
def lookup_master_items(
    q: str = Query(default="", max_length=120),
    limit: int = Query(default=10, ge=1, le=30),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> MasterItemLookupResponse:
    """Lookup autocomplete cepat Master Barang (>= 2 karakter) untuk Kasir, Kuitansi, & Gudang."""
    tenant_id = require_user_tenant_id(current_user)
    if current_user.role not in ("superadmin", "owner"):
        perms, _ = get_effective_permissions(db, current_user)
        allowed = any(
            bool(perms.get(mod, {}).get("can_view", False))
            or bool(perms.get(mod, {}).get("can_create_edit", False))
            for mod in ("pos", "inventory", "finance_sak")
        )
        if not allowed:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Peran Anda belum memiliki izin mengakses daftar barang.",
            )

    cleaned = " ".join((q or "").strip().lower().split())
    if len(cleaned) < 2:
        return MasterItemLookupResponse(query=cleaned, items=[], can_view_cost=False)

    can_view_cost = (
        get_user_can_view_cost(db, current_user, "inventory")
        or get_user_can_view_cost(db, current_user, "pos")
    )

    tokens = [tok for tok in cleaned.split() if tok][:4]

    # Fase 1A (Ultra-cepat B-Tree Range Scan langsung pada (tenant_id, normalized_name))
    prefix_filters = [
        MasterItem.tenant_id == tenant_id,
        MasterItem.is_active.is_(True),
        MasterItem.normalized_name.like(f"{tokens[0]}%"),
    ]
    for tok in tokens[1:]:
        like = f"%{tok}%"
        prefix_filters.append(MasterItem.normalized_name.like(like))

    rows = list(
        db.execute(
            select(MasterItem)
            .where(*prefix_filters)
            .order_by(MasterItem.normalized_name.asc(), MasterItem.id.asc())
            .limit(limit)
        )
        .scalars()
        .all()
    )

    # Fase 1B: cek kecocokan awal barcode atau kode/SKU jika slot masih tersisa
    if len(rows) < limit:
        seen_ids = [r.id for r in rows]
        code_filters = [
            MasterItem.tenant_id == tenant_id,
            MasterItem.is_active.is_(True),
            or_(
                MasterItem.barcode.like(f"{tokens[0]}%"),
                MasterItem.item_code.like(f"{tokens[0]}%"),
            ),
        ]
        if seen_ids:
            code_filters.append(MasterItem.id.notin_(seen_ids))
        code_rows = (
            db.execute(
                select(MasterItem)
                .where(*code_filters)
                .order_by(MasterItem.normalized_name.asc(), MasterItem.id.asc())
                .limit(limit - len(rows))
            )
            .scalars()
            .all()
        )
        rows.extend(code_rows)

    # Fase 2: hanya cari infix jika awalan nama/kode tidak menemukan satupun kecocokan (mis. cari kata tengah "kaldu")
    if not rows:
        infix_filters = [
            MasterItem.tenant_id == tenant_id,
            MasterItem.is_active.is_(True),
        ]
        for tok in tokens:
            like = f"%{tok}%"
            infix_filters.append(
                or_(
                    MasterItem.normalized_name.like(like),
                    MasterItem.item_code.like(like),
                    MasterItem.barcode.like(like),
                )
            )
        extra_rows = (
            db.execute(
                select(MasterItem)
                .where(*infix_filters)
                .order_by(MasterItem.normalized_name.asc(), MasterItem.id.asc())
                .limit(limit)
            )
            .scalars()
            .all()
        )
        rows.extend(extra_rows)

    rows.sort(
        key=lambda r: (
            0 if r.normalized_name.startswith(cleaned) else 1,
            r.normalized_name,
        )
    )

    return MasterItemLookupResponse(
        query=cleaned,
        items=[
            MasterItemLookupItem(
                public_id=row.public_id,
                item_code=row.item_code,
                barcode=getattr(row, "barcode", None),
                barcode_format=getattr(row, "barcode_format", None),
                name=row.name,
                category=row.category,
                unit_label=row.unit_label,
                default_cost_price=row.default_cost_price if can_view_cost else None,
                default_sell_price=row.default_sell_price,
                default_stock_qty=int(row.default_stock_qty),
                source_tag=row.source_tag,
            )
            for row in rows
        ],
        can_view_cost=can_view_cost,
    )


@router.post("", response_model=MasterItemResponse, status_code=status.HTTP_201_CREATED)
def create_master_item(
    payload: MasterItemCreateRequest,
    request: Request,
    current_user: User = Depends(require_permission("inventory", "create_edit")),
    db: Session = Depends(get_db),
) -> MasterItemResponse:
    """Tambah satu barang ke Master Barang Utama tenant (tanpa membuat jurnal palsu)."""
    tenant_id = require_user_tenant_id(current_user)
    can_view_cost = get_user_can_view_cost(db, current_user, "inventory")
    outlet_public = _is_tenant_marketplace_public(db, tenant_id)
    branch = resolve_tenant_branch(db, tenant_id, current_user, payload.branch_id)

    display_name, norm_name = normalize_item_name(payload.name)
    if len(display_name) < 2:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Nama barang minimal 2 karakter.",
        )

    existing = db.execute(
        select(MasterItem).where(
            MasterItem.tenant_id == tenant_id,
            MasterItem.normalized_name == norm_name,
        )
    ).scalar_one_or_none()

    if existing is not None and existing.is_active:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Barang '{display_name}' sudah ada di Master Barang.",
        )

    cost_val = (
        Decimal(str(payload.default_cost_price)).quantize(MONEY_QUANT)
        if can_view_cost
        else Decimal("0.00")
    )
    sell_val = Decimal(str(payload.default_sell_price)).quantize(MONEY_QUANT)
    clean_code = " ".join((payload.item_code or "").strip().split())[:60] or None
    clean_barcode = normalize_barcode_code(payload.barcode)
    resolved_format = (
        detect_barcode_format(clean_barcode, payload.barcode_format)
        if clean_barcode
        else None
    )

    if existing is not None:
        existing.branch_id = branch.public_id
        existing.item_code = clean_code
        existing.barcode = clean_barcode
        existing.barcode_format = resolved_format
        existing.name = display_name
        existing.category = payload.category.strip()[:60] or "Umum"
        existing.unit_label = payload.unit_label.strip()[:30] or "pcs"
        if can_view_cost:
            existing.default_cost_price = cost_val
        existing.default_sell_price = sell_val
        existing.default_stock_qty = payload.default_stock_qty
        existing.source_tag = "manual"
        existing.is_listed_online = bool(payload.is_listed_online)
        existing.is_active = True
        item = existing
    else:
        item = MasterItem(
            tenant_id=tenant_id,
            branch_id=branch.public_id,
            item_code=clean_code,
            barcode=clean_barcode,
            barcode_format=resolved_format,
            name=display_name,
            normalized_name=norm_name,
            category=payload.category.strip()[:60] or "Umum",
            unit_label=payload.unit_label.strip()[:30] or "pcs",
            default_cost_price=cost_val,
            default_sell_price=sell_val,
            default_stock_qty=payload.default_stock_qty,
            source_tag="manual",
            is_listed_online=bool(payload.is_listed_online),
            is_active=True,
        )
        db.add(item)

    db.flush()
    log_audit(
        db,
        tenant_id=tenant_id,
        user_id=current_user.id,
        action="MASTER_ITEM_CREATE",
        entity_type="master_item",
        entity_public_id=item.public_id,
        after_data={
            "name": item.name,
            "category": item.category,
            "unit_label": item.unit_label,
            "is_listed_online": item.is_listed_online,
        },
        ip_address=client_ip(request),
    )
    db.commit()
    db.refresh(item)
    outlet_public = _is_tenant_marketplace_public(db, tenant_id)
    return _to_master_item_response(item, include_cost=can_view_cost, outlet_public=outlet_public)


@router.patch("/{public_id}", response_model=MasterItemResponse)
def update_master_item(
    public_id: str,
    payload: MasterItemUpdateRequest,
    request: Request,
    current_user: User = Depends(require_permission("inventory", "create_edit")),
    db: Session = Depends(get_db),
) -> MasterItemResponse:
    """Perbarui data Master Barang secara terisolasi tenant_id."""
    tenant_id = require_user_tenant_id(current_user)
    can_view_cost = get_user_can_view_cost(db, current_user, "inventory")
    outlet_public = _is_tenant_marketplace_public(db, tenant_id)
    repo = TenantScopedRepository(db, MasterItem, tenant_id)
    item = repo.get_by_public_id(public_id)
    if item is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Barang tidak ditemukan di Master Barang.",
        )

    before_data = {"name": item.name, "sell_price": str(item.default_sell_price), "is_active": item.is_active}

    if payload.name is not None:
        display_name, norm_name = normalize_item_name(payload.name)
        if len(display_name) < 2:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Nama barang minimal 2 karakter.",
            )
        conflict = db.execute(
            select(MasterItem).where(
                MasterItem.tenant_id == tenant_id,
                MasterItem.normalized_name == norm_name,
                MasterItem.id != item.id,
            )
        ).scalar_one_or_none()
        if conflict is not None:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=f"Nama barang '{display_name}' sudah dipakai item lain.",
            )
        item.name = display_name
        item.normalized_name = norm_name

    if payload.item_code is not None:
        item.item_code = " ".join(payload.item_code.strip().split())[:60] or None
    if payload.barcode is not None:
        clean_bc = normalize_barcode_code(payload.barcode)
        item.barcode = clean_bc
        item.barcode_format = (
            detect_barcode_format(clean_bc, payload.barcode_format) if clean_bc else None
        )
    elif payload.barcode_format is not None and item.barcode:
        item.barcode_format = detect_barcode_format(item.barcode, payload.barcode_format)
    if payload.category is not None:
        item.category = payload.category.strip()[:60] or "Umum"
    if payload.unit_label is not None:
        item.unit_label = payload.unit_label.strip()[:30] or "pcs"
    if payload.default_cost_price is not None and can_view_cost:
        item.default_cost_price = Decimal(str(payload.default_cost_price)).quantize(MONEY_QUANT)
    if payload.default_sell_price is not None:
        item.default_sell_price = Decimal(str(payload.default_sell_price)).quantize(MONEY_QUANT)
    if payload.default_stock_qty is not None:
        item.default_stock_qty = payload.default_stock_qty
    if payload.is_listed_online is not None:
        item.is_listed_online = bool(payload.is_listed_online)
        _sync_movements_marketplace_flag(
            db,
            tenant_id=tenant_id,
            norm_name=item.normalized_name,
            is_listed_online=item.is_listed_online,
        )
    if payload.is_active is not None:
        item.is_active = payload.is_active

    log_audit(
        db,
        tenant_id=tenant_id,
        user_id=current_user.id,
        action="MASTER_ITEM_UPDATE",
        entity_type="master_item",
        entity_public_id=item.public_id,
        before_data=before_data,
        after_data={
            "name": item.name,
            "sell_price": str(item.default_sell_price),
            "is_listed_online": item.is_listed_online,
            "is_active": item.is_active,
        },
        ip_address=client_ip(request),
    )
    db.commit()
    db.refresh(item)
    outlet_public = _is_tenant_marketplace_public(db, tenant_id)
    return _to_master_item_response(item, include_cost=can_view_cost, outlet_public=outlet_public)


@router.patch("/{public_id}/marketplace", response_model=MasterItemResponse)
def update_master_item_marketplace(
    public_id: str,
    payload: Optional[MasterItemUpdateMarketplaceRequest] = None,
    request: Request = None,  # type: ignore[assignment]
    current_user: User = Depends(require_permission("inventory", "create_edit")),
    db: Session = Depends(get_db),
) -> MasterItemResponse:
    """Atur tampil/sembunyikan Master Barang di marketplace (tunduk pada status outlet/vendor)."""
    tenant_id = require_user_tenant_id(current_user)
    can_view_cost = get_user_can_view_cost(db, current_user, "inventory")
    outlet_public = _is_tenant_marketplace_public(db, tenant_id)

    repo = TenantScopedRepository(db, MasterItem, tenant_id)
    item = repo.get_by_public_id(public_id)
    if item is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Barang tidak ditemukan di Master Barang.",
        )

    before_state = bool(getattr(item, "is_listed_online", True))
    next_state = (
        bool(payload.is_listed_online)
        if payload is not None and payload.is_listed_online is not None
        else not before_state
    )
    if next_state:
        require_active_addon_for_action_or_raise(
            db,
            current_user,
            tenant_id,
            "public_marketplace",
            addon_label="Etalase Toko Online (Marketplace)",
            action_desc="Menampilkan barang gudang ke toko online/marketplace",
        )
    item.is_listed_online = next_state
    _sync_movements_marketplace_flag(
        db,
        tenant_id=tenant_id,
        norm_name=item.normalized_name,
        is_listed_online=next_state,
    )

    log_audit(
        db,
        tenant_id=tenant_id,
        user_id=current_user.id,
        action="MASTER_ITEM_MARKETPLACE_UPDATE",
        entity_type="master_item",
        entity_public_id=item.public_id,
        before_data={"is_listed_online": before_state},
        after_data={
            "is_listed_online": next_state,
            "outlet_is_public_marketplace": outlet_public,
            "effective_marketplace_visible": bool(outlet_public and next_state),
        },
        ip_address=client_ip(request) if request is not None else "unknown",
    )
    db.commit()
    db.refresh(item)
    return _to_master_item_response(item, include_cost=can_view_cost, outlet_public=outlet_public)


@router.delete("/{public_id}", status_code=status.HTTP_200_OK)
def deactivate_master_item(
    public_id: str,
    request: Request,
    current_user: User = Depends(require_permission("inventory", "delete")),
    db: Session = Depends(get_db),
) -> dict:
    """Nonaktifkan barang dari Master Barang Utama tanpa merusak riwayat transaksi."""
    tenant_id = require_user_tenant_id(current_user)
    repo = TenantScopedRepository(db, MasterItem, tenant_id)
    item = repo.get_by_public_id(public_id)
    if item is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Barang tidak ditemukan di Master Barang.",
        )

    item.is_active = False
    log_audit(
        db,
        tenant_id=tenant_id,
        user_id=current_user.id,
        action="MASTER_ITEM_DELETE",
        entity_type="master_item",
        entity_public_id=item.public_id,
        before_data={"name": item.name, "is_active": True},
        after_data={"name": item.name, "is_active": False},
        ip_address=client_ip(request),
    )
    db.commit()
    return {"ok": True, "public_id": item.public_id, "message": f"Barang '{item.name}' dinonaktifkan."}


@router.post("/import-excel", response_model=MasterItemImportResponse)
async def import_master_items_excel_endpoint(
    request: Request,
    file: UploadFile = File(...),
    dry_run: bool = Query(default=False),
    default_category: str = Query(default="Umum", max_length=60),
    default_unit: str = Query(default="pcs", max_length=30),
    current_user: User = Depends(require_permission("inventory", "create_edit")),
    db: Session = Depends(get_db),
) -> MasterItemImportResponse:
    """Impor massal ribuan/puluhan ribu Master Barang dari file Excel (.xlsx) per tenant."""
    tenant_id = require_user_tenant_id(current_user)
    branch = resolve_tenant_branch(db, tenant_id, current_user)

    filename = (file.filename or "").lower()
    if not filename.endswith(".xlsx"):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Format file wajib Excel modern (.xlsx).",
        )

    raw_bytes = await file.read()
    if not raw_bytes:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="File Excel kosong atau tidak dapat dibaca.",
        )
    if len(raw_bytes) > MAX_EXCEL_UPLOAD_BYTES:
        raise HTTPException(
            status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
            detail="Ukuran file maksimal 15 MB.",
        )
    if not raw_bytes[:2] == b"PK":
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Isi file bukan arsip .xlsx yang valid.",
        )

    try:
        summary = import_master_items_from_xlsx(
            db,
            source=io.BytesIO(raw_bytes),
            tenant_id=tenant_id,
            branch_id=branch.public_id,
            batch_size=1000,
            dry_run=dry_run,
            default_category=default_category,
            default_unit=default_unit,
            source_tag="excel_upload",
        )
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="File .xlsx gagal diproses. Pastikan tidak dipassword dan memiliki sheet aktif.",
        ) from exc

    if not dry_run:
        log_audit(
            db,
            tenant_id=tenant_id,
            user_id=current_user.id,
            action="MASTER_ITEM_BULK_IMPORT",
            entity_type="master_item",
            entity_public_id=tenant_id,
            after_data={
                "filename": (file.filename or "")[:120],
                "rows_read": summary["total_rows_read"],
                "inserted": summary["inserted_count"],
                "updated": summary["updated_count"],
                "duplicates_skipped": summary["skipped_duplicate_in_file"],
            },
            ip_address=client_ip(request),
        )
        db.commit()

    return MasterItemImportResponse(**summary)
