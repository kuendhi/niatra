import io
import math
from decimal import Decimal
from typing import List, Optional

from fastapi import APIRouter, Depends, File, HTTPException, Query, Request, UploadFile, status
from sqlalchemy import case, func, or_, select
from sqlalchemy.orm import Session

from app.core.database import TenantScopedRepository, get_db
from app.middlewares.auth_guard import get_current_user, require_permission
from app.models.core_operations import InventoryMovement
from app.models.master_item import MasterItem
from app.models.tenant import Tenant
from app.models.user import User
from app.schemas.master_item_schema import (
    MasterItemCreateRequest,
    MasterItemImportResponse,
    MasterItemListResponse,
    MasterItemLookupItem,
    MasterItemLookupResponse,
    MasterItemResponse,
    MasterItemUpdateMarketplaceRequest,
    MasterItemUpdateRequest,
)
from app.services.audit_service import log_audit
from app.services.barcode_service import detect_barcode_format, normalize_barcode_code
from app.services.entitlement_service import get_effective_permissions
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
    flag = db.execute(
        select(Tenant.is_public_marketplace).where(Tenant.public_id == tenant_id)
    ).scalar_one_or_none()
    return bool(flag)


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
    item: MasterItem, *, include_cost: bool, outlet_public: bool = False
) -> MasterItemResponse:
    listed = bool(getattr(item, "is_listed_online", True))
    return MasterItemResponse(
        public_id=item.public_id,
        branch_id=item.branch_id,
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


@router.get("", response_model=MasterItemListResponse)
def list_master_items(
    q: str = Query(default="", max_length=120),
    category: Optional[str] = Query(default=None, max_length=60),
    missing_hpp: bool = Query(default=False),
    page: int = Query(default=1, ge=1, le=5000),
    page_size: int = Query(default=25, ge=5, le=100),
    include_inactive: bool = Query(default=False),
    current_user: User = Depends(require_permission("inventory", "view")),
    db: Session = Depends(get_db),
) -> MasterItemListResponse:
    """Daftar Master Barang Utama terpaginasi cepat dan terisolasi per tenant_id."""
    tenant_id = require_user_tenant_id(current_user)
    can_view_cost = get_user_can_view_cost(db, current_user, "inventory")
    outlet_public = _is_tenant_marketplace_public(db, tenant_id)

    filters = [MasterItem.tenant_id == tenant_id]
    if not include_inactive:
        filters.append(MasterItem.is_active.is_(True))
    if category and category.strip():
        filters.append(MasterItem.category == category.strip())
    if missing_hpp and can_view_cost:
        filters.append(MasterItem.default_cost_price <= Decimal("0.00"))

    cleaned_q = " ".join((q or "").strip().lower().split())
    tokens = [tok for tok in cleaned_q.split() if tok][:4]
    if tokens:
        for tok in tokens:
            like = f"%{tok}%"
            filters.append(
                or_(
                    MasterItem.normalized_name.like(like),
                    MasterItem.item_code.like(like),
                    MasterItem.barcode.like(like),
                )
            )

    total = int(
        db.execute(select(func.count(MasterItem.id)).where(*filters)).scalar_one()
    )
    total_pages = max(1, math.ceil(total / page_size))
    safe_page = min(page, total_pages)
    offset = (safe_page - 1) * page_size

    base_stmt = select(MasterItem).where(*filters)
    if cleaned_q:
        prefix_rank = case(
            (MasterItem.normalized_name.like(f"{cleaned_q}%"), 0),
            else_=1,
        )
        rows = (
            db.execute(
                base_stmt.order_by(prefix_rank.asc(), MasterItem.normalized_name.asc(), MasterItem.id.asc())
                .offset(offset)
                .limit(page_size)
            )
            .scalars()
            .all()
        )
    else:
        rows = (
            db.execute(
                base_stmt.order_by(MasterItem.normalized_name.asc(), MasterItem.id.asc())
                .offset(offset)
                .limit(page_size)
            )
            .scalars()
            .all()
        )

    cat_rows = (
        db.execute(
            select(MasterItem.category)
            .where(MasterItem.tenant_id == tenant_id, MasterItem.is_active.is_(True))
            .distinct()
            .order_by(MasterItem.category.asc())
            .limit(40)
        )
        .scalars()
        .all()
    )

    missing_hpp_count: Optional[int] = None
    if can_view_cost:
        missing_hpp_filters = [
            MasterItem.tenant_id == tenant_id,
            MasterItem.default_cost_price <= Decimal("0.00"),
        ]
        if not include_inactive:
            missing_hpp_filters.append(MasterItem.is_active.is_(True))
        missing_hpp_count = int(
            db.execute(select(func.count(MasterItem.id)).where(*missing_hpp_filters)).scalar_one()
        )

    return MasterItemListResponse(
        items=[
            _to_master_item_response(row, include_cost=can_view_cost, outlet_public=outlet_public)
            for row in rows
        ],
        total=total,
        page=safe_page,
        page_size=page_size,
        total_pages=total_pages,
        categories=[str(c) for c in cat_rows if c],
        can_view_cost=can_view_cost,
        missing_hpp_count=missing_hpp_count,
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
