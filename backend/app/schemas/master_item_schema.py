from datetime import datetime
from decimal import Decimal
from typing import List, Optional

from pydantic import BaseModel, ConfigDict, Field, field_validator


def _reject_float_money(value: object) -> object:
    if isinstance(value, (bool, float)):
        raise ValueError("Nominal harga wajib berupa angka desimal presisi/string, bukan float.")
    return value


class MasterItemCategorySummary(BaseModel):
    category: str
    count: int


class MasterItemLocationSummary(BaseModel):
    location_key: str
    location_type: str
    location_name: str
    branch_id: Optional[str] = None
    warehouse_public_id: Optional[str] = None
    count: int


class MasterItemResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    public_id: str
    branch_id: Optional[str] = None
    branch_name: Optional[str] = None
    warehouse_names: List[str] = Field(default_factory=list)
    live_stock_qty: Optional[int] = None
    item_code: Optional[str] = None
    barcode: Optional[str] = None
    barcode_format: Optional[str] = None
    name: str
    category: str
    unit_label: str
    default_cost_price: Optional[Decimal] = None
    default_sell_price: Decimal
    default_stock_qty: int
    source_tag: str
    is_listed_online: bool = True
    effective_marketplace_visible: bool = False
    is_active: bool
    created_at: datetime
    updated_at: datetime


class MasterItemListResponse(BaseModel):
    items: List[MasterItemResponse]
    total: int
    page: int
    page_size: int
    total_pages: int
    categories: List[str]
    can_view_cost: bool
    missing_hpp_count: Optional[int] = None
    missing_barcode_count: int = 0
    complete_master_count: int = 0
    total_master_count: int = 0
    listed_online_count: int = 0
    hidden_count: int = 0
    categories_summary: List[MasterItemCategorySummary] = Field(default_factory=list)
    locations_summary: List[MasterItemLocationSummary] = Field(default_factory=list)
    synced_missing_count: int = 0
    outlet_is_public_marketplace: bool = False


class MasterItemLookupItem(BaseModel):
    public_id: str
    item_code: Optional[str] = None
    barcode: Optional[str] = None
    barcode_format: Optional[str] = None
    name: str
    category: str
    unit_label: str
    default_cost_price: Optional[Decimal] = None
    default_sell_price: Decimal
    default_stock_qty: int
    source_tag: str


class MasterItemLookupResponse(BaseModel):
    query: str
    items: List[MasterItemLookupItem]
    can_view_cost: bool


class MasterItemCreateRequest(BaseModel):
    branch_id: Optional[str] = Field(default=None, max_length=36)
    item_code: Optional[str] = Field(default=None, max_length=60)
    barcode: Optional[str] = Field(default=None, max_length=80)
    barcode_format: Optional[str] = Field(default=None, max_length=30)
    name: str = Field(..., min_length=2, max_length=140)
    category: str = Field(default="Umum", min_length=1, max_length=60)
    unit_label: str = Field(default="pcs", min_length=1, max_length=30)
    default_cost_price: Decimal = Field(default=Decimal("0.00"), ge=Decimal("0"))
    default_sell_price: Decimal = Field(default=Decimal("0.00"), ge=Decimal("0"))
    default_stock_qty: int = Field(default=0, ge=0, le=1000000)
    is_listed_online: bool = True

    @field_validator("default_cost_price", "default_sell_price", mode="before")
    @classmethod
    def check_no_float_create(cls, value: object) -> object:
        return _reject_float_money(value)


class MasterItemUpdateRequest(BaseModel):
    item_code: Optional[str] = Field(default=None, max_length=60)
    barcode: Optional[str] = Field(default=None, max_length=80)
    barcode_format: Optional[str] = Field(default=None, max_length=30)
    name: Optional[str] = Field(default=None, min_length=2, max_length=140)
    category: Optional[str] = Field(default=None, min_length=1, max_length=60)
    unit_label: Optional[str] = Field(default=None, min_length=1, max_length=30)
    default_cost_price: Optional[Decimal] = Field(default=None, ge=Decimal("0"))
    default_sell_price: Optional[Decimal] = Field(default=None, ge=Decimal("0"))
    default_stock_qty: Optional[int] = Field(default=None, ge=0, le=1000000)
    is_listed_online: Optional[bool] = None
    is_active: Optional[bool] = None

    @field_validator("default_cost_price", "default_sell_price", mode="before")
    @classmethod
    def check_no_float_update(cls, value: object) -> object:
        return _reject_float_money(value)


class MasterItemUpdateMarketplaceRequest(BaseModel):
    is_listed_online: Optional[bool] = None


class MasterItemImportResponse(BaseModel):
    total_rows_read: int
    unique_items_processed: int
    inserted_count: int
    updated_count: int
    unchanged_count: int = 0
    skipped_duplicate_in_file: int
    skipped_empty_or_invalid: int
    sample_items: List[str]
    elapsed_seconds: str
    journal_entries_created: int
    dry_run: bool
    message: str
