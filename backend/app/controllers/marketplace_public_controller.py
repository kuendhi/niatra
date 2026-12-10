import math
from datetime import datetime
from decimal import Decimal
from typing import Dict, List, Optional, Set, Tuple

from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session, selectinload

from app.core.database import get_db
from app.middlewares.security import limiter
from app.models.core_operations import InventoryMovement, SalesItem, SalesTransaction
from app.models.koi_item import KoiItem
from app.models.master_item import MasterItem
from app.models.tenant import Tenant
from app.schemas.marketplace_schema import (
    PublicMarketplaceKoiItem,
    PublicMarketplaceListResponse,
    PublicMediaItem,
    PublicStoreInfo,
)
from app.services.entitlement_service import is_addon_enabled
from app.services.master_item_import_service import normalize_item_name
from app.services.security_utils import ensure_utc, utcnow

router = APIRouter(prefix="/api/public/marketplace", tags=["PublicMarketplace"])


def _tenant_marketplace_addon_active(
    db: Session, cache: Dict[str, bool], tenant_id: str
) -> bool:
    if tenant_id not in cache:
        enabled, _ = is_addon_enabled(db, tenant_id, "public_marketplace")
        cache[tenant_id] = bool(enabled)
    return cache[tenant_id]


def _store_info(tenant: Tenant) -> PublicStoreInfo:
    return PublicStoreInfo(
        name=tenant.name,
        store_slug=tenant.store_slug or tenant.slug,
        store_city=tenant.store_city or tenant.city,
        store_whatsapp=tenant.store_whatsapp or tenant.phone_wa,
    )


def _to_public_item(koi: KoiItem, tenant: Tenant) -> PublicMarketplaceKoiItem:
    ordered_media = sorted(koi.media, key=lambda m: (not m.is_primary, m.sort_order, m.id))
    media_list = [
        PublicMediaItem(
            url=f"/{m.file_path}",
            sort_order=m.sort_order,
            is_primary=m.is_primary,
        )
        for m in ordered_media
    ]
    primary_url = media_list[0].url if media_list else None

    return PublicMarketplaceKoiItem(
        public_id=koi.public_id,
        sku=koi.sku,
        name=koi.name,
        variety=koi.variety,
        size_cm=koi.size_cm,
        gender=koi.gender,
        age_months=koi.age_months,
        breeder=koi.breeder,
        certificate_info=koi.certificate_info,
        sell_price=koi.sell_price,
        promo_price=koi.promo_price,
        stock_qty=koi.stock_qty,
        video_url=koi.video_url,
        description=koi.description,
        primary_photo_url=primary_url,
        media=media_list,
        store=_store_info(tenant),
        item_source="koi_catalog",
        unit_label="ekor",
    )


def _master_to_public_item(master: MasterItem, tenant: Tenant) -> PublicMarketplaceKoiItem:
    return PublicMarketplaceKoiItem(
        public_id=master.public_id,
        sku=master.item_code or f"BRG-{master.id}",
        name=master.name,
        variety=master.category or "Gudang",
        size_cm=Decimal("0.00"),
        gender="unknown",
        age_months=None,
        breeder=None,
        certificate_info=None,
        sell_price=master.default_sell_price or Decimal("0.00"),
        promo_price=None,
        stock_qty=max(1, int(master.default_stock_qty)),
        video_url=None,
        description=None,
        primary_photo_url=None,
        media=[],
        store=_store_info(tenant),
        item_source="warehouse",
        unit_label=master.unit_label or "pcs",
    )


def _movement_to_public_item(
    mov: InventoryMovement, tenant: Tenant, sell_price: Decimal
) -> PublicMarketplaceKoiItem:
    return PublicMarketplaceKoiItem(
        public_id=mov.public_id,
        sku=f"GDG-{mov.id}",
        name=mov.item_name,
        variety="Gudang",
        size_cm=Decimal("0.00"),
        gender="unknown",
        age_months=None,
        breeder=None,
        certificate_info=None,
        sell_price=sell_price,
        promo_price=None,
        stock_qty=max(1, int(mov.qty)),
        video_url=None,
        description=None,
        primary_photo_url=None,
        media=[],
        store=_store_info(tenant),
        item_source="warehouse",
        unit_label="pcs",
    )


def _base_public_tenant_filters():
    return (
        Tenant.is_public_marketplace.is_(True),
        Tenant.is_active.is_(True),
        Tenant.subscription_status == "AKTIF",
    )


def _base_public_filters():
    return (
        Tenant.public_id == KoiItem.tenant_id,
        *_base_public_tenant_filters(),
        KoiItem.is_listed_online.is_(True),
        KoiItem.status == "available",
        KoiItem.stock_qty > 0,
        KoiItem.deleted_at.is_(None),
    )


def _apply_tenant_filters(stmt, city: Optional[str], store_slug: Optional[str]):
    if city and city.strip():
        city_like = f"%{city.strip()}%"
        stmt = stmt.where(
            or_(Tenant.store_city.ilike(city_like), Tenant.city.ilike(city_like))
        )
    if store_slug and store_slug.strip():
        slug_val = store_slug.strip()
        stmt = stmt.where(or_(Tenant.store_slug == slug_val, Tenant.slug == slug_val))
    return stmt


def _matches_public_filters(
    item: PublicMarketplaceKoiItem,
    *,
    variety: Optional[str],
    min_size: Optional[Decimal],
    max_size: Optional[Decimal],
    min_price: Optional[Decimal],
    max_price: Optional[Decimal],
    q: Optional[str],
) -> bool:
    if variety and variety.strip() and variety.strip().lower() not in item.variety.lower():
        return False
    if min_size is not None and item.size_cm < min_size:
        return False
    if max_size is not None and item.size_cm > max_size:
        return False
    effective_price = item.promo_price if item.promo_price is not None else item.sell_price
    if min_price is not None and effective_price < min_price:
        return False
    if max_price is not None and effective_price > max_price:
        return False
    if q and q.strip():
        kw = q.strip().lower()
        haystack = " ".join(
            [
                item.name or "",
                item.variety or "",
                item.sku or "",
                item.breeder or "",
                item.store.name or "",
            ]
        ).lower()
        if kw not in haystack:
            return False
    return True


def _resolve_movement_sell_price(db: Session, mov: InventoryMovement) -> Decimal:
    if mov.movement_type == "auto_in" and mov.reference_type == "pos_sale" and mov.reference_id:
        sale_price = db.execute(
            select(SalesItem.unit_price)
            .join(SalesTransaction, SalesTransaction.id == SalesItem.sale_id)
            .where(
                SalesTransaction.tenant_id == mov.tenant_id,
                SalesTransaction.public_id == mov.reference_id,
                SalesItem.item_name == mov.item_name,
            )
            .limit(1)
        ).scalar_one_or_none()
        if sale_price is not None:
            return Decimal(str(sale_price))
    return Decimal("0.00")


@router.get("/items", response_model=PublicMarketplaceListResponse)
@limiter.limit("60/minute")
def list_public_marketplace_items(
    request: Request,
    page: int = Query(default=1, ge=1, le=500),
    page_size: int = Query(default=12, ge=1, le=48),
    variety: Optional[str] = Query(default=None, max_length=80),
    min_size: Optional[Decimal] = Query(default=None, ge=Decimal("0")),
    max_size: Optional[Decimal] = Query(default=None, ge=Decimal("0")),
    city: Optional[str] = Query(default=None, max_length=100),
    min_price: Optional[Decimal] = Query(default=None, ge=Decimal("0")),
    max_price: Optional[Decimal] = Query(default=None, ge=Decimal("0")),
    store_slug: Optional[str] = Query(default=None, max_length=100),
    q: Optional[str] = Query(default=None, max_length=100),
    db: Session = Depends(get_db),
) -> PublicMarketplaceListResponse:
    koi_stmt = _apply_tenant_filters(
        select(KoiItem, Tenant)
        .join(Tenant, Tenant.public_id == KoiItem.tenant_id)
        .options(selectinload(KoiItem.media))
        .where(*_base_public_filters())
        .order_by(KoiItem.created_at.desc()),
        city,
        store_slug,
    )
    koi_rows = db.execute(koi_stmt).all()

    master_stmt = _apply_tenant_filters(
        select(MasterItem, Tenant)
        .join(Tenant, Tenant.public_id == MasterItem.tenant_id)
        .where(
            *_base_public_tenant_filters(),
            MasterItem.is_active.is_(True),
        )
        .order_by(MasterItem.created_at.desc()),
        city,
        store_slug,
    )
    all_master_rows = db.execute(master_stmt).all()
    master_known_keys: Set[Tuple[str, str]] = {
        (m.tenant_id, m.normalized_name) for m, _ in all_master_rows
    }

    mov_stmt = _apply_tenant_filters(
        select(InventoryMovement, Tenant)
        .join(Tenant, Tenant.public_id == InventoryMovement.tenant_id)
        .where(
            *_base_public_tenant_filters(),
            InventoryMovement.koi_item_id.is_(None),
            InventoryMovement.movement_type.in_(("stock_in", "auto_in", "adjustment")),
            InventoryMovement.is_listed_online.is_(True),
        )
        .order_by(InventoryMovement.created_at.desc(), InventoryMovement.id.desc()),
        city,
        store_slug,
    )
    mov_rows = db.execute(mov_stmt).all()

    pos_ref_ids = [
        m.reference_id
        for m, _ in mov_rows
        if m.movement_type == "auto_in" and m.reference_type == "pos_sale" and m.reference_id
    ]
    pos_price_map: Dict[Tuple[str, str, str], Decimal] = {}
    if pos_ref_ids:
        sale_price_rows = db.execute(
            select(SalesTransaction.tenant_id, SalesTransaction.public_id, SalesItem.item_name, SalesItem.unit_price)
            .join(SalesItem, SalesItem.sale_id == SalesTransaction.id)
            .where(SalesTransaction.public_id.in_(pos_ref_ids))
        ).all()
        for tid, pub_id, s_name, s_price in sale_price_rows:
            pos_price_map[(tid, pub_id, normalize_item_name(s_name)[1])] = Decimal(str(s_price))

    addon_cache: Dict[str, bool] = {}
    combined: List[Tuple[datetime, PublicMarketplaceKoiItem]] = []
    for koi, tenant in koi_rows:
        if not _tenant_marketplace_addon_active(db, addon_cache, tenant.public_id):
            continue
        pub = _to_public_item(koi, tenant)
        if _matches_public_filters(
            pub,
            variety=variety,
            min_size=min_size,
            max_size=max_size,
            min_price=min_price,
            max_price=max_price,
            q=q,
        ):
            combined.append((ensure_utc(koi.created_at) or utcnow(), pub))

    for master, tenant in all_master_rows:
        if not bool(getattr(master, "is_listed_online", True)):
            continue
        if not _tenant_marketplace_addon_active(db, addon_cache, tenant.public_id):
            continue
        pub = _master_to_public_item(master, tenant)
        if _matches_public_filters(
            pub,
            variety=variety,
            min_size=min_size,
            max_size=max_size,
            min_price=min_price,
            max_price=max_price,
            q=q,
        ):
            combined.append((ensure_utc(master.created_at) or utcnow(), pub))

    seen_mov_keys: Set[Tuple[str, str]] = set()
    for mov, tenant in mov_rows:
        if not _tenant_marketplace_addon_active(db, addon_cache, tenant.public_id):
            continue
        norm_n = normalize_item_name(mov.item_name)[1]
        key = (mov.tenant_id, norm_n)
        if not norm_n or key in master_known_keys or key in seen_mov_keys:
            continue
        seen_mov_keys.add(key)
        sell_price = pos_price_map.get(
            (mov.tenant_id, mov.reference_id or "", norm_n), Decimal("0.00")
        )
        pub = _movement_to_public_item(mov, tenant, sell_price)
        if _matches_public_filters(
            pub,
            variety=variety,
            min_size=min_size,
            max_size=max_size,
            min_price=min_price,
            max_price=max_price,
            q=q,
        ):
            combined.append((ensure_utc(mov.created_at) or utcnow(), pub))

    combined.sort(key=lambda pair: pair[0], reverse=True)
    total = len(combined)
    offset = (page - 1) * page_size
    items = [pair[1] for pair in combined[offset : offset + page_size]]
    total_pages = max(1, math.ceil(total / page_size)) if total > 0 else 1

    return PublicMarketplaceListResponse(
        items=items,
        total=total,
        page=page,
        page_size=page_size,
        total_pages=total_pages,
    )


@router.get("/items/{public_id}", response_model=PublicMarketplaceKoiItem)
@limiter.limit("60/minute")
def get_public_marketplace_item_detail(
    public_id: str,
    request: Request,
    db: Session = Depends(get_db),
) -> PublicMarketplaceKoiItem:
    addon_cache: Dict[str, bool] = {}
    koi_stmt = (
        select(KoiItem, Tenant)
        .join(Tenant, Tenant.public_id == KoiItem.tenant_id)
        .options(selectinload(KoiItem.media))
        .where(*_base_public_filters(), KoiItem.public_id == public_id)
    )
    koi_row = db.execute(koi_stmt).first()
    if koi_row is not None:
        koi, tenant = koi_row
        if _tenant_marketplace_addon_active(db, addon_cache, tenant.public_id):
            return _to_public_item(koi, tenant)

    master_stmt = (
        select(MasterItem, Tenant)
        .join(Tenant, Tenant.public_id == MasterItem.tenant_id)
        .where(
            *_base_public_tenant_filters(),
            MasterItem.is_active.is_(True),
            MasterItem.is_listed_online.is_(True),
            MasterItem.public_id == public_id,
        )
    )
    master_row = db.execute(master_stmt).first()
    if master_row is not None:
        master, tenant = master_row
        if _tenant_marketplace_addon_active(db, addon_cache, tenant.public_id):
            return _master_to_public_item(master, tenant)

    mov_stmt = (
        select(InventoryMovement, Tenant)
        .join(Tenant, Tenant.public_id == InventoryMovement.tenant_id)
        .where(
            *_base_public_tenant_filters(),
            InventoryMovement.koi_item_id.is_(None),
            InventoryMovement.movement_type.in_(("stock_in", "auto_in", "adjustment")),
            InventoryMovement.is_listed_online.is_(True),
            InventoryMovement.public_id == public_id,
        )
    )
    mov_row = db.execute(mov_stmt).first()
    if mov_row is not None:
        mov, tenant = mov_row
        if not _tenant_marketplace_addon_active(db, addon_cache, tenant.public_id):
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Item tidak tersedia di marketplace.",
            )
        norm_n = normalize_item_name(mov.item_name)[1]
        if norm_n:
            hidden_master = db.execute(
                select(MasterItem.id).where(
                    MasterItem.tenant_id == mov.tenant_id,
                    MasterItem.normalized_name == norm_n,
                    or_(MasterItem.is_listed_online.is_(False), MasterItem.is_active.is_(False)),
                )
            ).scalar_one_or_none()
            if hidden_master is not None:
                raise HTTPException(
                    status_code=status.HTTP_404_NOT_FOUND,
                    detail="Item tidak tersedia di marketplace.",
                )
        sell_price = _resolve_movement_sell_price(db, mov)
        return _movement_to_public_item(mov, tenant, sell_price)

    raise HTTPException(
        status_code=status.HTTP_404_NOT_FOUND,
        detail="Koi tidak tersedia di marketplace.",
    )
