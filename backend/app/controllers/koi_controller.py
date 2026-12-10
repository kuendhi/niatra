from typing import List, Optional

from fastapi import APIRouter, Body, Depends, File, HTTPException, Query, Request, UploadFile, status
from sqlalchemy import or_, select
from sqlalchemy.orm import Session, selectinload

from app.core.database import TenantScopedRepository, get_db
from app.middlewares.auth_guard import require_addon, require_tenant_user
from app.models.branch import Branch
from app.models.koi_item import KoiItem
from app.models.koi_media import KoiMedia
from app.models.pond_warehouse import PondWarehouse
from app.models.tenant import Tenant
from app.models.user import User
from app.schemas.koi_schema import (
    KoiCreateRequest,
    KoiMediaResponse,
    KoiPrivateResponse,
    KoiStatus,
    KoiToggleOnlineRequest,
    KoiUpdateRequest,
    MarketplaceSettingsResponse,
    MarketplaceSettingsUpdateRequest,
)
from app.services.audit_service import log_audit
from app.services.entitlement_service import (
    is_tenant_marketplace_public_effective,
    require_active_addon_for_action_or_raise,
)
from app.services.media_service import (
    delete_koi_media_file,
    validate_and_save_koi_webp,
    validate_video_url,
)
from app.services.security_utils import ensure_utc, slugify_name, utcnow

router = APIRouter(prefix="/api/v1", tags=["KoiERP"])

MAX_KOI_MEDIA_COUNT = 4


def _client_ip(request: Request) -> Optional[str]:
    forwarded = request.headers.get("X-Forwarded-For")
    if forwarded:
        return forwarded.split(",")[0].strip()[:45]
    return request.client.host[:45] if request.client else None


def _to_media_response(media: KoiMedia) -> KoiMediaResponse:
    return KoiMediaResponse(
        id=media.id,
        file_path=media.file_path,
        url=f"/{media.file_path}",
        sort_order=media.sort_order,
        is_primary=media.is_primary,
        created_at=ensure_utc(media.created_at),
    )


def _to_koi_private_response(koi: KoiItem) -> KoiPrivateResponse:
    ordered_media = sorted(koi.media, key=lambda m: (m.sort_order, m.id))
    return KoiPrivateResponse(
        public_id=koi.public_id,
        branch_id=koi.branch_id,
        pond_id=koi.pond_id,
        sku=koi.sku,
        name=koi.name,
        variety=koi.variety,
        size_cm=koi.size_cm,
        gender=koi.gender,
        age_months=koi.age_months,
        breeder=koi.breeder,
        certificate_info=koi.certificate_info,
        cost_price=koi.cost_price,
        sell_price=koi.sell_price,
        promo_price=koi.promo_price,
        stock_qty=koi.stock_qty,
        status=koi.status,
        is_listed_online=koi.is_listed_online,
        video_url=koi.video_url,
        description=koi.description,
        media=[_to_media_response(m) for m in ordered_media],
        created_at=ensure_utc(koi.created_at),
        updated_at=ensure_utc(koi.updated_at),
    )


def _get_active_koi_for_tenant(
    db: Session, tenant_id: str, public_id: str
) -> KoiItem:
    stmt = (
        select(KoiItem)
        .options(selectinload(KoiItem.media))
        .where(
            KoiItem.tenant_id == tenant_id,
            KoiItem.public_id == public_id,
            KoiItem.deleted_at.is_(None),
        )
    )
    koi = db.execute(stmt).scalar_one_or_none()
    if koi is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Data ikan koi tidak ditemukan.",
        )
    return koi


@router.get("/koi", response_model=List[KoiPrivateResponse])
def list_koi(
    variety: Optional[str] = Query(default=None),
    pond_id: Optional[str] = Query(default=None),
    status_filter: Optional[KoiStatus] = Query(default=None, alias="status"),
    is_listed_online: Optional[bool] = Query(default=None),
    q: Optional[str] = Query(default=None, max_length=100),
    _: User = Depends(require_addon("pond_management")),
    current_user: User = Depends(require_tenant_user("owner", "branch_admin", "staff")),
    db: Session = Depends(get_db),
) -> List[KoiPrivateResponse]:
    repo = TenantScopedRepository(db, KoiItem, current_user.tenant_id)
    stmt = (
        repo.base_query()
        .options(selectinload(KoiItem.media))
        .where(KoiItem.deleted_at.is_(None))
    )
    if variety:
        stmt = stmt.where(KoiItem.variety.ilike(f"%{variety.strip()}%"))
    if pond_id:
        stmt = stmt.where(KoiItem.pond_id == pond_id)
    if status_filter:
        stmt = stmt.where(KoiItem.status == status_filter)
    if is_listed_online is not None:
        stmt = stmt.where(KoiItem.is_listed_online.is_(is_listed_online))
    if q and q.strip():
        like = f"%{q.strip()}%"
        stmt = stmt.where(
            or_(
                KoiItem.sku.ilike(like),
                KoiItem.name.ilike(like),
                KoiItem.variety.ilike(like),
                KoiItem.breeder.ilike(like),
            )
        )
    stmt = stmt.order_by(KoiItem.created_at.desc())
    rows = db.execute(stmt).scalars().all()
    return [_to_koi_private_response(row) for row in rows]


@router.get("/koi/{public_id}", response_model=KoiPrivateResponse)
def get_koi_detail(
    public_id: str,
    _: User = Depends(require_addon("pond_management")),
    current_user: User = Depends(require_tenant_user("owner", "branch_admin", "staff")),
    db: Session = Depends(get_db),
) -> KoiPrivateResponse:
    koi = _get_active_koi_for_tenant(db, current_user.tenant_id, public_id)
    return _to_koi_private_response(koi)


@router.post("/koi", response_model=KoiPrivateResponse, status_code=status.HTTP_201_CREATED)
def create_koi(
    payload: KoiCreateRequest,
    request: Request,
    _: User = Depends(require_addon("pond_management")),
    current_user: User = Depends(require_tenant_user("owner", "branch_admin")),
    db: Session = Depends(get_db),
) -> KoiPrivateResponse:
    branch_repo = TenantScopedRepository(db, Branch, current_user.tenant_id)
    branch = branch_repo.get_by_public_id(payload.branch_id)
    if branch is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Cabang tidak ditemukan pada farm Anda.",
        )

    if payload.pond_id:
        pond_repo = TenantScopedRepository(db, PondWarehouse, current_user.tenant_id)
        pond = pond_repo.get_by_public_id(payload.pond_id)
        if pond is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Kolam tidak ditemukan pada farm Anda.",
            )

    sku_clean = payload.sku.strip().upper()
    existing_sku = db.execute(
        select(KoiItem).where(
            KoiItem.tenant_id == current_user.tenant_id,
            KoiItem.sku == sku_clean,
            KoiItem.deleted_at.is_(None),
        )
    ).scalar_one_or_none()
    if existing_sku is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"SKU '{sku_clean}' sudah digunakan pada farm ini.",
        )

    if payload.is_listed_online:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Minimal 1 foto wajib diunggah sebelum mengaktifkan tampil online.",
        )

    validated_video = validate_video_url(payload.video_url)

    koi = KoiItem(
        tenant_id=current_user.tenant_id,
        branch_id=branch.public_id,
        pond_id=payload.pond_id,
        sku=sku_clean,
        name=payload.name.strip(),
        variety=payload.variety.strip(),
        size_cm=payload.size_cm,
        gender=payload.gender,
        age_months=payload.age_months,
        breeder=payload.breeder.strip() if payload.breeder else None,
        certificate_info=payload.certificate_info.strip() if payload.certificate_info else None,
        cost_price=payload.cost_price,
        sell_price=payload.sell_price,
        promo_price=payload.promo_price,
        stock_qty=payload.stock_qty,
        status=payload.status,
        is_listed_online=False,
        video_url=validated_video,
        description=payload.description.strip() if payload.description else None,
    )
    db.add(koi)
    db.flush()

    log_audit(
        db,
        user_id=current_user.id,
        tenant_id=current_user.tenant_id,
        action="KOI_CREATE",
        entity_type="koi_item",
        entity_public_id=koi.public_id,
        after_data={
            "sku": koi.sku,
            "name": koi.name,
            "cost_price": koi.cost_price,
            "sell_price": koi.sell_price,
            "promo_price": koi.promo_price,
            "stock_qty": koi.stock_qty,
            "status": koi.status,
        },
        ip_address=_client_ip(request),
    )
    db.commit()
    db.refresh(koi)
    return _to_koi_private_response(koi)


@router.put("/koi/{public_id}", response_model=KoiPrivateResponse)
def update_koi(
    public_id: str,
    payload: KoiUpdateRequest,
    request: Request,
    _: User = Depends(require_addon("pond_management")),
    current_user: User = Depends(require_tenant_user("owner", "branch_admin")),
    db: Session = Depends(get_db),
) -> KoiPrivateResponse:
    koi = _get_active_koi_for_tenant(db, current_user.tenant_id, public_id)

    before_data = {
        "sku": koi.sku,
        "name": koi.name,
        "cost_price": koi.cost_price,
        "sell_price": koi.sell_price,
        "promo_price": koi.promo_price,
        "stock_qty": koi.stock_qty,
        "status": koi.status,
        "is_listed_online": koi.is_listed_online,
    }

    if payload.branch_id is not None:
        branch_repo = TenantScopedRepository(db, Branch, current_user.tenant_id)
        if branch_repo.get_by_public_id(payload.branch_id) is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Cabang tidak ditemukan pada farm Anda.",
            )
        koi.branch_id = payload.branch_id

    if payload.pond_id is not None:
        cleaned_pond = payload.pond_id.strip()
        if cleaned_pond == "":
            koi.pond_id = None
        else:
            pond_repo = TenantScopedRepository(db, PondWarehouse, current_user.tenant_id)
            if pond_repo.get_by_public_id(cleaned_pond) is None:
                raise HTTPException(
                    status_code=status.HTTP_404_NOT_FOUND,
                    detail="Kolam tidak ditemukan pada farm Anda.",
                )
            koi.pond_id = cleaned_pond

    if payload.sku is not None:
        sku_clean = payload.sku.strip().upper()
        conflict = db.execute(
            select(KoiItem).where(
                KoiItem.tenant_id == current_user.tenant_id,
                KoiItem.sku == sku_clean,
                KoiItem.public_id != koi.public_id,
                KoiItem.deleted_at.is_(None),
            )
        ).scalar_one_or_none()
        if conflict is not None:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=f"SKU '{sku_clean}' sudah digunakan ikan lain.",
            )
        koi.sku = sku_clean

    if payload.name is not None:
        koi.name = payload.name.strip()
    if payload.variety is not None:
        koi.variety = payload.variety.strip()
    if payload.size_cm is not None:
        koi.size_cm = payload.size_cm
    if payload.gender is not None:
        koi.gender = payload.gender
    if payload.age_months is not None:
        koi.age_months = payload.age_months
    if payload.breeder is not None:
        koi.breeder = payload.breeder.strip() or None
    if payload.certificate_info is not None:
        koi.certificate_info = payload.certificate_info.strip() or None
    if payload.cost_price is not None:
        koi.cost_price = payload.cost_price
    if payload.sell_price is not None:
        koi.sell_price = payload.sell_price
    if payload.clear_promo_price:
        koi.promo_price = None
    elif payload.promo_price is not None:
        koi.promo_price = payload.promo_price

    if koi.promo_price is not None and koi.promo_price >= koi.sell_price:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Harga promo harus lebih rendah dari harga jual.",
        )

    if payload.stock_qty is not None:
        koi.stock_qty = payload.stock_qty
    if payload.status is not None:
        koi.status = payload.status
    if payload.video_url is not None:
        koi.video_url = validate_video_url(payload.video_url)
    if payload.description is not None:
        koi.description = payload.description.strip() or None
    if payload.is_listed_online is not None:
        if payload.is_listed_online and len(koi.media) < 1:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Minimal 1 foto wajib diunggah sebelum tampil di Marketplace.",
            )
        koi.is_listed_online = payload.is_listed_online

    after_data = {
        "sku": koi.sku,
        "name": koi.name,
        "cost_price": koi.cost_price,
        "sell_price": koi.sell_price,
        "promo_price": koi.promo_price,
        "stock_qty": koi.stock_qty,
        "status": koi.status,
        "is_listed_online": koi.is_listed_online,
    }
    log_audit(
        db,
        user_id=current_user.id,
        tenant_id=current_user.tenant_id,
        action="KOI_UPDATE",
        entity_type="koi_item",
        entity_public_id=koi.public_id,
        before_data=before_data,
        after_data=after_data,
        ip_address=_client_ip(request),
    )
    db.commit()
    db.refresh(koi)
    return _to_koi_private_response(koi)


@router.delete("/koi/{public_id}")
def delete_koi(
    public_id: str,
    request: Request,
    _: User = Depends(require_addon("pond_management")),
    current_user: User = Depends(require_tenant_user("owner", "branch_admin")),
    db: Session = Depends(get_db),
) -> dict:
    koi = _get_active_koi_for_tenant(db, current_user.tenant_id, public_id)
    koi.deleted_at = utcnow()
    koi.is_listed_online = False

    log_audit(
        db,
        user_id=current_user.id,
        tenant_id=current_user.tenant_id,
        action="KOI_DELETE",
        entity_type="koi_item",
        entity_public_id=koi.public_id,
        before_data={"sku": koi.sku, "name": koi.name, "status": koi.status},
        ip_address=_client_ip(request),
    )
    db.commit()
    return {"status": "ok"}


@router.post("/koi/{public_id}/media", response_model=KoiMediaResponse, status_code=status.HTTP_201_CREATED)
async def upload_koi_media(
    public_id: str,
    request: Request,
    file: UploadFile = File(...),
    _: User = Depends(require_addon("pond_management")),
    current_user: User = Depends(require_tenant_user("owner", "branch_admin")),
    db: Session = Depends(get_db),
) -> KoiMediaResponse:
    koi = _get_active_koi_for_tenant(db, current_user.tenant_id, public_id)
    if len(koi.media) >= MAX_KOI_MEDIA_COUNT:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Maksimal 4 foto per ikan koi.",
        )

    raw_bytes = await file.read()
    rel_path = validate_and_save_koi_webp(raw_bytes, current_user.tenant_id)

    next_order = max((m.sort_order for m in koi.media), default=0) + 1
    is_primary = len(koi.media) == 0

    media = KoiMedia(
        tenant_id=current_user.tenant_id,
        koi_item_id=koi.id,
        file_path=rel_path,
        sort_order=next_order,
        is_primary=is_primary,
    )
    db.add(media)
    db.flush()

    log_audit(
        db,
        user_id=current_user.id,
        tenant_id=current_user.tenant_id,
        action="KOI_MEDIA_UPLOAD",
        entity_type="koi_item",
        entity_public_id=koi.public_id,
        after_data={"media_id": media.id, "file_path": rel_path, "is_primary": is_primary},
        ip_address=_client_ip(request),
    )
    db.commit()
    db.refresh(media)
    return _to_media_response(media)


@router.delete("/koi/{public_id}/media/{media_id}")
def delete_koi_media(
    public_id: str,
    media_id: int,
    request: Request,
    _: User = Depends(require_addon("pond_management")),
    current_user: User = Depends(require_tenant_user("owner", "branch_admin")),
    db: Session = Depends(get_db),
) -> dict:
    koi = _get_active_koi_for_tenant(db, current_user.tenant_id, public_id)
    target = db.execute(
        select(KoiMedia).where(
            KoiMedia.id == media_id,
            KoiMedia.koi_item_id == koi.id,
            KoiMedia.tenant_id == current_user.tenant_id,
        )
    ).scalar_one_or_none()
    if target is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Foto tidak ditemukan.",
        )

    was_primary = target.is_primary
    removed_path = target.file_path
    db.delete(target)
    db.flush()

    remaining = db.execute(
        select(KoiMedia)
        .where(KoiMedia.koi_item_id == koi.id, KoiMedia.tenant_id == current_user.tenant_id)
        .order_by(KoiMedia.sort_order.asc(), KoiMedia.id.asc())
    ).scalars().all()

    if len(remaining) == 0:
        koi.is_listed_online = False
    elif was_primary:
        remaining[0].is_primary = True

    log_audit(
        db,
        user_id=current_user.id,
        tenant_id=current_user.tenant_id,
        action="KOI_MEDIA_DELETE",
        entity_type="koi_item",
        entity_public_id=koi.public_id,
        before_data={"media_id": media_id, "file_path": removed_path},
        ip_address=_client_ip(request),
    )
    db.commit()
    delete_koi_media_file(removed_path)
    return {"status": "ok"}


@router.patch("/koi/{public_id}/toggle-online", response_model=KoiPrivateResponse)
def toggle_koi_online(
    public_id: str,
    request: Request,
    payload: Optional[KoiToggleOnlineRequest] = Body(default=None),
    _: User = Depends(require_addon("pond_management")),
    current_user: User = Depends(require_tenant_user("owner", "branch_admin")),
    db: Session = Depends(get_db),
) -> KoiPrivateResponse:
    koi = _get_active_koi_for_tenant(db, current_user.tenant_id, public_id)
    next_state = (
        payload.is_listed_online
        if payload is not None and payload.is_listed_online is not None
        else not koi.is_listed_online
    )

    if next_state and current_user.tenant_id:
        require_active_addon_for_action_or_raise(
            db,
            current_user,
            current_user.tenant_id,
            "public_marketplace",
            addon_label="Etalase Toko Online (Marketplace)",
            action_desc="Menampilkan koi ke toko online/marketplace",
        )

    if next_state and len(koi.media) < 1:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Minimal 1 foto wajib diunggah sebelum tampil di Marketplace.",
        )

    before_state = koi.is_listed_online
    koi.is_listed_online = next_state

    log_audit(
        db,
        user_id=current_user.id,
        tenant_id=current_user.tenant_id,
        action="KOI_TOGGLE_ONLINE",
        entity_type="koi_item",
        entity_public_id=koi.public_id,
        before_data={"is_listed_online": before_state},
        after_data={"is_listed_online": next_state},
        ip_address=_client_ip(request),
    )
    db.commit()
    db.refresh(koi)
    return _to_koi_private_response(koi)


@router.get("/tenant/marketplace-settings", response_model=MarketplaceSettingsResponse)
def get_marketplace_settings(
    current_user: User = Depends(require_tenant_user("owner", "branch_admin", "staff")),
    db: Session = Depends(get_db),
) -> MarketplaceSettingsResponse:
    tenant = db.execute(
        select(Tenant).where(Tenant.public_id == current_user.tenant_id)
    ).scalar_one_or_none()
    if tenant is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Farm tidak ditemukan.")
    return MarketplaceSettingsResponse(
        is_public_marketplace=is_tenant_marketplace_public_effective(db, tenant.public_id),
        store_slug=tenant.store_slug or tenant.slug,
        store_city=tenant.store_city or tenant.city,
        store_whatsapp=tenant.store_whatsapp or tenant.phone_wa,
    )


@router.patch("/tenant/marketplace-settings", response_model=MarketplaceSettingsResponse)
def update_marketplace_settings(
    payload: MarketplaceSettingsUpdateRequest,
    request: Request,
    current_user: User = Depends(require_tenant_user("owner")),
    db: Session = Depends(get_db),
) -> MarketplaceSettingsResponse:
    tenant = db.execute(
        select(Tenant).where(Tenant.public_id == current_user.tenant_id)
    ).scalar_one_or_none()
    if tenant is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Farm tidak ditemukan.")

    before_data = {
        "is_public_marketplace": tenant.is_public_marketplace,
        "store_slug": tenant.store_slug,
        "store_city": tenant.store_city,
        "store_whatsapp": tenant.store_whatsapp,
    }

    if payload.is_public_marketplace is not None:
        if payload.is_public_marketplace:
            require_active_addon_for_action_or_raise(
                db,
                current_user,
                tenant.public_id,
                "public_marketplace",
                addon_label="Etalase Toko Online (Marketplace)",
                action_desc="Fitur toko online/marketplace",
            )
        tenant.is_public_marketplace = payload.is_public_marketplace

    if payload.store_slug is not None:
        clean_slug = slugify_name(payload.store_slug)[:100]
        existing = db.execute(
            select(Tenant).where(
                Tenant.store_slug == clean_slug,
                Tenant.public_id != tenant.public_id,
            )
        ).scalar_one_or_none()
        if existing is not None:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="Slug toko sudah digunakan farm lain.",
            )
        tenant.store_slug = clean_slug

    if payload.store_city is not None:
        clean_city = payload.store_city.strip() or None
        tenant.store_city = clean_city
        tenant.city = clean_city

    if payload.store_whatsapp is not None:
        clean_wa = payload.store_whatsapp.strip() or None
        tenant.store_whatsapp = clean_wa
        tenant.phone_wa = clean_wa

    after_data = {
        "is_public_marketplace": tenant.is_public_marketplace,
        "store_slug": tenant.store_slug,
        "store_city": tenant.store_city,
        "store_whatsapp": tenant.store_whatsapp,
    }
    log_audit(
        db,
        user_id=current_user.id,
        tenant_id=current_user.tenant_id,
        action="TENANT_MARKETPLACE_SETTINGS",
        entity_type="tenant",
        entity_public_id=tenant.public_id,
        before_data=before_data,
        after_data=after_data,
        ip_address=_client_ip(request),
    )
    db.commit()
    db.refresh(tenant)
    return MarketplaceSettingsResponse(
        is_public_marketplace=is_tenant_marketplace_public_effective(db, tenant.public_id),
        store_slug=tenant.store_slug,
        store_city=tenant.store_city,
        store_whatsapp=tenant.store_whatsapp,
    )
