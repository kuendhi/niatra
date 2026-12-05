import math
from decimal import Decimal
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session, selectinload

from app.core.database import get_db
from app.middlewares.security import limiter
from app.models.koi_item import KoiItem
from app.models.tenant import Tenant
from app.schemas.marketplace_schema import (
    PublicMarketplaceKoiItem,
    PublicMarketplaceListResponse,
    PublicMediaItem,
    PublicStoreInfo,
)

router = APIRouter(prefix="/api/public/marketplace", tags=["PublicMarketplace"])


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
        store=PublicStoreInfo(
            name=tenant.name,
            store_slug=tenant.store_slug or tenant.slug,
            store_city=tenant.store_city or tenant.city,
            store_whatsapp=tenant.store_whatsapp or tenant.phone_wa,
        ),
    )


def _base_public_filters():
    return (
        Tenant.public_id == KoiItem.tenant_id,
        Tenant.is_public_marketplace.is_(True),
        Tenant.is_active.is_(True),
        Tenant.subscription_status == "AKTIF",
        KoiItem.is_listed_online.is_(True),
        KoiItem.status == "available",
        KoiItem.stock_qty > 0,
        KoiItem.deleted_at.is_(None),
    )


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
    effective_price = func.coalesce(KoiItem.promo_price, KoiItem.sell_price)
    conditions = list(_base_public_filters())

    if variety and variety.strip():
        conditions.append(KoiItem.variety.ilike(f"%{variety.strip()}%"))
    if min_size is not None:
        conditions.append(KoiItem.size_cm >= min_size)
    if max_size is not None:
        conditions.append(KoiItem.size_cm <= max_size)
    if city and city.strip():
        city_like = f"%{city.strip()}%"
        conditions.append(
            or_(Tenant.store_city.ilike(city_like), Tenant.city.ilike(city_like))
        )
    if min_price is not None:
        conditions.append(effective_price >= min_price)
    if max_price is not None:
        conditions.append(effective_price <= max_price)
    if store_slug and store_slug.strip():
        slug_val = store_slug.strip()
        conditions.append(or_(Tenant.store_slug == slug_val, Tenant.slug == slug_val))
    if q and q.strip():
        like = f"%{q.strip()}%"
        conditions.append(
            or_(
                KoiItem.name.ilike(like),
                KoiItem.variety.ilike(like),
                KoiItem.breeder.ilike(like),
                Tenant.name.ilike(like),
            )
        )

    total = int(
        db.execute(
            select(func.count(KoiItem.id))
            .select_from(KoiItem)
            .join(Tenant, Tenant.public_id == KoiItem.tenant_id)
            .where(*conditions)
        ).scalar_one()
        or 0
    )

    stmt = (
        select(KoiItem, Tenant)
        .join(Tenant, Tenant.public_id == KoiItem.tenant_id)
        .options(selectinload(KoiItem.media))
        .where(*conditions)
        .order_by(KoiItem.created_at.desc())
        .offset((page - 1) * page_size)
        .limit(page_size)
    )
    rows = db.execute(stmt).all()
    items = [_to_public_item(koi, tenant) for koi, tenant in rows]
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
    stmt = (
        select(KoiItem, Tenant)
        .join(Tenant, Tenant.public_id == KoiItem.tenant_id)
        .options(selectinload(KoiItem.media))
        .where(*_base_public_filters(), KoiItem.public_id == public_id)
    )
    row = db.execute(stmt).first()
    if row is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Koi tidak tersedia di marketplace.",
        )
    koi, tenant = row
    return _to_public_item(koi, tenant)
