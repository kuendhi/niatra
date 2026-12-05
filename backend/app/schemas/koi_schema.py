from datetime import datetime
from decimal import Decimal
from typing import List, Literal, Optional

from pydantic import BaseModel, ConfigDict, Field, model_validator

KoiGender = Literal["male", "female", "unknown"]
KoiStatus = Literal["available", "reserved", "sold", "quarantine"]


class KoiMediaResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    file_path: str
    url: str
    sort_order: int
    is_primary: bool
    created_at: datetime


class KoiCreateRequest(BaseModel):
    branch_id: str = Field(..., min_length=36, max_length=36)
    pond_id: Optional[str] = Field(default=None, min_length=36, max_length=36)
    sku: str = Field(..., min_length=2, max_length=60)
    name: str = Field(..., min_length=2, max_length=150)
    variety: str = Field(..., min_length=2, max_length=80)
    size_cm: Decimal = Field(..., gt=Decimal("0"), le=Decimal("250.00"))
    gender: KoiGender = "unknown"
    age_months: Optional[int] = Field(default=None, ge=0, le=600)
    breeder: Optional[str] = Field(default=None, max_length=100)
    certificate_info: Optional[str] = Field(default=None, max_length=150)
    cost_price: Decimal = Field(default=Decimal("0.00"), ge=Decimal("0"))
    sell_price: Decimal = Field(..., gt=Decimal("0"))
    promo_price: Optional[Decimal] = Field(default=None, gt=Decimal("0"))
    stock_qty: int = Field(default=1, ge=0, le=100000)
    status: KoiStatus = "available"
    is_listed_online: bool = False
    video_url: Optional[str] = Field(default=None, max_length=500)
    description: Optional[str] = Field(default=None, max_length=3000)

    @model_validator(mode="after")
    def validate_prices(self) -> "KoiCreateRequest":
        if self.promo_price is not None and self.promo_price >= self.sell_price:
            raise ValueError("Harga promo harus lebih rendah dari harga jual.")
        return self


class KoiUpdateRequest(BaseModel):
    branch_id: Optional[str] = Field(default=None, min_length=36, max_length=36)
    pond_id: Optional[str] = Field(default=None, max_length=36)
    sku: Optional[str] = Field(default=None, min_length=2, max_length=60)
    name: Optional[str] = Field(default=None, min_length=2, max_length=150)
    variety: Optional[str] = Field(default=None, min_length=2, max_length=80)
    size_cm: Optional[Decimal] = Field(default=None, gt=Decimal("0"), le=Decimal("250.00"))
    gender: Optional[KoiGender] = None
    age_months: Optional[int] = Field(default=None, ge=0, le=600)
    breeder: Optional[str] = Field(default=None, max_length=100)
    certificate_info: Optional[str] = Field(default=None, max_length=150)
    cost_price: Optional[Decimal] = Field(default=None, ge=Decimal("0"))
    sell_price: Optional[Decimal] = Field(default=None, gt=Decimal("0"))
    promo_price: Optional[Decimal] = Field(default=None, gt=Decimal("0"))
    clear_promo_price: bool = False
    stock_qty: Optional[int] = Field(default=None, ge=0, le=100000)
    status: Optional[KoiStatus] = None
    is_listed_online: Optional[bool] = None
    video_url: Optional[str] = Field(default=None, max_length=500)
    description: Optional[str] = Field(default=None, max_length=3000)


class KoiToggleOnlineRequest(BaseModel):
    is_listed_online: Optional[bool] = None


class KoiPrivateResponse(BaseModel):
    public_id: str
    branch_id: str
    pond_id: Optional[str]
    sku: str
    name: str
    variety: str
    size_cm: Decimal
    gender: KoiGender
    age_months: Optional[int]
    breeder: Optional[str]
    certificate_info: Optional[str]
    cost_price: Decimal
    sell_price: Decimal
    promo_price: Optional[Decimal]
    stock_qty: int
    status: KoiStatus
    is_listed_online: bool
    video_url: Optional[str]
    description: Optional[str]
    media: List[KoiMediaResponse]
    created_at: datetime
    updated_at: datetime


class MarketplaceSettingsResponse(BaseModel):
    is_public_marketplace: bool
    store_slug: Optional[str]
    store_city: Optional[str]
    store_whatsapp: Optional[str]


class MarketplaceSettingsUpdateRequest(BaseModel):
    is_public_marketplace: Optional[bool] = None
    store_slug: Optional[str] = Field(default=None, min_length=3, max_length=100)
    store_city: Optional[str] = Field(default=None, max_length=100)
    store_whatsapp: Optional[str] = Field(default=None, max_length=30)
