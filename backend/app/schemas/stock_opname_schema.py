from datetime import date, datetime
from decimal import Decimal
from typing import List, Optional

from pydantic import BaseModel, Field, field_validator

from app.services.addon_registry_service import BRIDGE_WAREHOUSE, validate_source_module


def _reject_float_value(value: object) -> object:
    if isinstance(value, (bool, float)):
        raise ValueError("Nilai stok dan nominal wajib berupa angka desimal/string presisi, bukan float.")
    return value


class StockOpnameSourceStockItem(BaseModel):
    item_name: str
    stock_source: str
    source_module: str
    source_ref_id: Optional[str] = None
    system_qty: Decimal
    unit_label: str
    unit_cost: Optional[Decimal] = None
    has_hpp: bool = False
    selling_price: Optional[Decimal] = None
    het_auto_filled: bool = False
    warehouse_public_id: Optional[str] = None
    warehouse_name: Optional[str] = None
    koi_item_public_id: Optional[str] = None


class StockOpnameSourceModuleMeta(BaseModel):
    code: str
    name: str
    short_label: str
    source_badge: str
    is_active: bool
    item_count: int


class StockOpnameSourcesResponse(BaseModel):
    sources: List[StockOpnameSourceModuleMeta]
    items: List[StockOpnameSourceStockItem]
    can_view_cost: bool


class StockOpnameItemInput(BaseModel):
    item_name: str = Field(..., min_length=1, max_length=150)
    source_ref_id: Optional[str] = Field(default=None, max_length=64)
    warehouse_public_id: Optional[str] = Field(default=None, max_length=36)
    koi_item_public_id: Optional[str] = Field(default=None, max_length=36)
    physical_qty: Decimal = Field(..., ge=Decimal("0.00"))
    unit_cost: Optional[Decimal] = Field(default=None, ge=Decimal("0.00"))
    selling_price: Optional[Decimal] = Field(default=None, ge=Decimal("0.00"))
    reason: Optional[str] = Field(default=None, max_length=100)

    @field_validator("physical_qty", "unit_cost", "selling_price", mode="before")
    @classmethod
    def check_no_float(cls, value: object) -> object:
        return _reject_float_value(value)


class StockOpnameCreateRequest(BaseModel):
    branch_public_id: Optional[str] = Field(default=None, max_length=36)
    source_module: str = Field(default=BRIDGE_WAREHOUSE, max_length=40)
    opname_date: Optional[date] = None
    notes: Optional[str] = Field(default=None, max_length=1000)
    client_request_id: Optional[str] = Field(default=None, max_length=64)
    items: List[StockOpnameItemInput] = Field(..., min_length=1, max_length=100)

    @field_validator("source_module", mode="before")
    @classmethod
    def check_source_module(cls, value: Optional[str]) -> str:
        res = validate_source_module(value or BRIDGE_WAREHOUSE)
        return res or BRIDGE_WAREHOUSE


class StockOpnameItemResponse(BaseModel):
    id: int
    item_name: str
    source_ref_id: Optional[str] = None
    system_qty: Decimal
    physical_qty: Decimal
    diff_qty: Decimal
    unit_cost: Optional[Decimal] = None
    selling_price: Optional[Decimal] = None
    diff_value: Optional[Decimal] = None
    estimated_profit_loss: Optional[Decimal] = None
    hpp_missing: bool = False
    profit_loss_note: Optional[str] = None
    reason: Optional[str] = None


class StockOpnameSessionResponse(BaseModel):
    public_id: str
    branch_id: Optional[str] = None
    source_module: str
    source_badge: str
    opname_date: date
    status: str
    notes: Optional[str] = None
    total_discrepancy_value: Optional[Decimal] = None
    has_unrecorded_hpp: bool = False
    journal_entry_id: Optional[int] = None
    item_count: int
    can_view_cost: bool
    created_at: datetime
    items: List[StockOpnameItemResponse] = []


class StockOpnameAnalyticsSummary(BaseModel):
    today_opname_date: date
    today_session_count: int = 0
    today_item_count: int = 0
    today_item_names: List[str] = Field(default_factory=list)
    total_session_count: int = 0
    total_opnamed_item_count: int = 0
    total_physical_nominal_value: Optional[Decimal] = None
    total_discrepancy_nominal_value: Optional[Decimal] = None
    total_abs_discrepancy_nominal_value: Optional[Decimal] = None
    discrepancy_item_count: int = 0
    discrepancy_session_count: int = 0
    active_source_item_count: int = 0
    not_opnamed_today_count: int = 0
    never_opnamed_count: int = 0
    unopnamed_sample_names: List[str] = Field(default_factory=list)


class StockOpnameListResponse(BaseModel):
    items: List[StockOpnameSessionResponse]
    total: int
    page: int = 1
    page_size: int = 20
    total_pages: int = 1
    can_view_cost: bool
    summary: Optional[StockOpnameAnalyticsSummary] = None
