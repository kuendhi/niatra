from decimal import Decimal
from typing import List, Literal, Optional

from pydantic import BaseModel

KoiGender = Literal["male", "female", "unknown"]


class PublicStoreInfo(BaseModel):
    name: str
    store_slug: Optional[str]
    store_city: Optional[str]
    store_whatsapp: Optional[str]


class PublicMediaItem(BaseModel):
    url: str
    sort_order: int
    is_primary: bool


class PublicMarketplaceKoiItem(BaseModel):
    public_id: str
    sku: str
    name: str
    variety: str
    size_cm: Decimal
    gender: KoiGender
    age_months: Optional[int]
    breeder: Optional[str]
    certificate_info: Optional[str]
    sell_price: Decimal
    promo_price: Optional[Decimal]
    stock_qty: int
    video_url: Optional[str]
    description: Optional[str]
    primary_photo_url: Optional[str]
    media: List[PublicMediaItem]
    store: PublicStoreInfo
    item_source: str = "koi_catalog"
    unit_label: Optional[str] = None


class PublicMarketplaceListResponse(BaseModel):
    items: List[PublicMarketplaceKoiItem]
    total: int
    page: int
    page_size: int
    total_pages: int
