from datetime import date, datetime
from decimal import Decimal
from typing import List, Literal, Optional

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

from app.schemas.auth_schema import SignerInfoResponse

from app.schemas.settings_schema import ActivePaymentGatewaySummary
from app.services.addon_registry_service import validate_source_module
from app.services.media_service import sanitize_internal_attachment_url
from app.services.payment_method_service import normalize_payment_method

SaleSourceMode = Literal["direct", "catalog"]
SaleTransactionKind = Literal["sale", "return"]
SaleItemBucket = Literal["analytic", "return"]
SalePaymentMethod = Literal["cash", "transfer", "qris", "payment_gateway", "tempo"]
SaleDpChannel = Literal["cash", "transfer", "qris", "payment_gateway"]
_SALE_METHODS_TUPLE = ("cash", "transfer", "qris", "payment_gateway", "tempo")
_SALE_DP_CHANNELS_TUPLE = ("cash", "transfer", "qris", "payment_gateway")
SalePaymentStatus = Literal["paid", "partial", "unpaid"]
ShippingPayer = Literal["buyer", "vendor"]
InventoryMovementType = Literal["auto_in", "stock_in", "sale_out", "adjustment"]
ManualStockMovementType = Literal["stock_in", "adjustment"]
ManualStockCreditAccount = Literal["1101", "1102", "2101", "3101"]


def _reject_float_money(value: object) -> object:
    if isinstance(value, (bool, float)):
        raise ValueError("Nominal uang wajib berupa angka desimal presisi/string, bukan float.")
    return value


class PosSaleItemCreate(BaseModel):
    source_mode: SaleSourceMode = "direct"
    koi_item_public_id: Optional[str] = Field(default=None, max_length=36)
    koi_item_id: Optional[int] = Field(default=None, ge=1)
    warehouse_public_id: Optional[str] = Field(default=None, max_length=36)
    warehouse_id: Optional[int] = Field(default=None, ge=1)
    item_code: Optional[str] = Field(default=None, max_length=60)
    barcode: Optional[str] = Field(default=None, max_length=80)
    unit_label: Optional[str] = Field(default=None, max_length=30)
    item_name: Optional[str] = Field(default=None, min_length=1, max_length=150)
    qty: int = Field(..., ge=1, le=100000)
    unit_hpp: Optional[Decimal] = Field(default=None, ge=Decimal("0.00"))
    unit_price: Optional[Decimal] = Field(default=None, ge=Decimal("0.00"))
    attachment_url: Optional[str] = Field(default=None, max_length=255)
    source_module: Optional[str] = Field(default=None, max_length=40)
    source_ref_id: Optional[str] = Field(default=None, max_length=64)
    use_existing_stock: bool = False
    is_listed_online: Optional[bool] = None
    item_bucket: SaleItemBucket = "analytic"
    return_reason: Optional[str] = Field(default=None, max_length=255)

    @field_validator("unit_hpp", "unit_price", mode="before")
    @classmethod
    def check_no_float(cls, value: object) -> object:
        return _reject_float_money(value)

    @field_validator("attachment_url", mode="before")
    @classmethod
    def check_attachment_url(cls, value: Optional[str]) -> Optional[str]:
        return sanitize_internal_attachment_url(value)

    @field_validator("source_module", mode="before")
    @classmethod
    def check_source_module(cls, value: Optional[str]) -> Optional[str]:
        return validate_source_module(value)


class PosSaleCreate(BaseModel):
    client_request_id: Optional[str] = Field(default=None, min_length=8, max_length=36)
    branch_public_id: Optional[str] = Field(default=None, max_length=36)
    sale_date: Optional[datetime] = None
    customer_public_id: Optional[str] = Field(default=None, max_length=36)
    customer_id: Optional[str] = Field(default=None, max_length=36)
    customer_name: str = Field(default="Pelanggan Umum", min_length=1, max_length=120)
    customer_whatsapp: Optional[str] = Field(default=None, max_length=30)
    shipping_recipient_name: Optional[str] = Field(default=None, max_length=150)
    shipping_recipient_phone: Optional[str] = Field(default=None, max_length=30)
    shipping_address: Optional[str] = Field(default=None, max_length=1000)
    shipping_provider: Optional[str] = Field(default=None, max_length=100)
    shipping_fee: Decimal = Field(default=Decimal("0.00"), ge=Decimal("0.00"))
    packing_name: Optional[str] = Field(default=None, max_length=100)
    packing_fee: Decimal = Field(default=Decimal("0.00"), ge=Decimal("0.00"))
    has_shipping: Optional[bool] = None
    shipping_payer: ShippingPayer = "buyer"
    packing_payer: ShippingPayer = "buyer"
    estimated_shipping_days: Optional[int] = Field(default=None, ge=0, le=365)
    shipping_date: Optional[date] = None
    estimated_arrival_date: Optional[date] = None
    shipping_receipt_url: Optional[str] = Field(default=None, max_length=255)
    discount_amount: Decimal = Field(default=Decimal("0.00"), ge=Decimal("0.00"))
    payment_method: SalePaymentMethod = "cash"
    dp_payment_channel: Optional[SaleDpChannel] = None
    payment_account_public_id: Optional[str] = Field(default=None, max_length=36)
    payment_account_id: Optional[int] = Field(default=None, ge=1)
    paid_amount: Optional[Decimal] = Field(default=None, ge=Decimal("0.00"))
    due_date: Optional[date] = None
    notes: Optional[str] = Field(default=None, max_length=1000)
    attachment_url: Optional[str] = Field(default=None, max_length=255)
    transaction_kind: SaleTransactionKind = "sale"
    return_reason: Optional[str] = Field(default=None, max_length=255)
    items: List[PosSaleItemCreate] = Field(..., min_length=1, max_length=200)

    @field_validator("shipping_fee", "packing_fee", "discount_amount", "paid_amount", mode="before")
    @classmethod
    def check_no_float(cls, value: object) -> object:
        return _reject_float_money(value)

    @field_validator("payment_method", mode="before")
    @classmethod
    def norm_sale_payment_method(cls, value: object) -> str:
        return normalize_payment_method(
            str(value) if value is not None else None,
            allowed=_SALE_METHODS_TUPLE,
            default="cash",
        )

    @field_validator("dp_payment_channel", mode="before")
    @classmethod
    def norm_dp_payment_channel(cls, value: object) -> Optional[str]:
        if value is None or str(value).strip() == "":
            return None
        return normalize_payment_method(
            str(value),
            allowed=_SALE_DP_CHANNELS_TUPLE,
            default=None,
        )

    @field_validator("attachment_url", "shipping_receipt_url", mode="before")
    @classmethod
    def check_sale_attachment_url(cls, value: Optional[str]) -> Optional[str]:
        return sanitize_internal_attachment_url(value)

    @model_validator(mode="after")
    def validate_shipping_dates(self) -> "PosSaleCreate":
        if (
            self.has_shipping is not False
            and self.shipping_date is not None
            and self.estimated_arrival_date is not None
            and self.estimated_arrival_date < self.shipping_date
        ):
            raise ValueError(
                "Perkiraan tanggal sampai tidak boleh lebih awal dari tanggal pengiriman."
            )
        return self


class PosSaleUpdate(BaseModel):
    sale_date: Optional[datetime] = None
    customer_public_id: Optional[str] = Field(default=None, max_length=36)
    customer_id: Optional[str] = Field(default=None, max_length=36)
    customer_name: str = Field(default="Pelanggan Umum", min_length=1, max_length=120)
    customer_whatsapp: Optional[str] = Field(default=None, max_length=30)
    shipping_recipient_name: Optional[str] = Field(default=None, max_length=150)
    shipping_recipient_phone: Optional[str] = Field(default=None, max_length=30)
    shipping_address: Optional[str] = Field(default=None, max_length=1000)
    shipping_provider: Optional[str] = Field(default=None, max_length=100)
    shipping_fee: Decimal = Field(default=Decimal("0.00"), ge=Decimal("0.00"))
    packing_name: Optional[str] = Field(default=None, max_length=100)
    packing_fee: Decimal = Field(default=Decimal("0.00"), ge=Decimal("0.00"))
    has_shipping: Optional[bool] = None
    shipping_payer: ShippingPayer = "buyer"
    packing_payer: ShippingPayer = "buyer"
    estimated_shipping_days: Optional[int] = Field(default=None, ge=0, le=365)
    shipping_date: Optional[date] = None
    estimated_arrival_date: Optional[date] = None
    shipping_receipt_url: Optional[str] = Field(default=None, max_length=255)
    discount_amount: Decimal = Field(default=Decimal("0.00"), ge=Decimal("0.00"))
    payment_method: SalePaymentMethod = "cash"
    dp_payment_channel: Optional[SaleDpChannel] = None
    payment_account_public_id: Optional[str] = Field(default=None, max_length=36)
    payment_account_id: Optional[int] = Field(default=None, ge=1)
    paid_amount: Optional[Decimal] = Field(default=None, ge=Decimal("0.00"))
    due_date: Optional[date] = None
    notes: Optional[str] = Field(default=None, max_length=1000)
    attachment_url: Optional[str] = Field(default=None, max_length=255)
    items: List[PosSaleItemCreate] = Field(..., min_length=1, max_length=200)

    @field_validator("shipping_fee", "packing_fee", "discount_amount", "paid_amount", mode="before")
    @classmethod
    def check_no_float(cls, value: object) -> object:
        return _reject_float_money(value)

    @field_validator("payment_method", mode="before")
    @classmethod
    def norm_sale_update_payment_method(cls, value: object) -> str:
        return normalize_payment_method(
            str(value) if value is not None else None,
            allowed=_SALE_METHODS_TUPLE,
            default="cash",
        )

    @field_validator("dp_payment_channel", mode="before")
    @classmethod
    def norm_sale_update_dp_payment_channel(cls, value: object) -> Optional[str]:
        if value is None or str(value).strip() == "":
            return None
        return normalize_payment_method(
            str(value),
            allowed=_SALE_DP_CHANNELS_TUPLE,
            default=None,
        )

    @field_validator("attachment_url", "shipping_receipt_url", mode="before")
    @classmethod
    def check_sale_update_attachment_url(cls, value: Optional[str]) -> Optional[str]:
        return sanitize_internal_attachment_url(value)

    @model_validator(mode="after")
    def validate_update_shipping_dates(self) -> "PosSaleUpdate":
        if (
            self.has_shipping is not False
            and self.shipping_date is not None
            and self.estimated_arrival_date is not None
            and self.estimated_arrival_date < self.shipping_date
        ):
            raise ValueError(
                "Perkiraan tanggal sampai tidak boleh lebih awal dari tanggal pengiriman."
            )
        return self


class PosReturnItemCreate(BaseModel):
    source_mode: SaleSourceMode = "direct"
    koi_item_public_id: Optional[str] = Field(default=None, max_length=36)
    koi_item_id: Optional[int] = Field(default=None, ge=1)
    warehouse_public_id: Optional[str] = Field(default=None, max_length=36)
    warehouse_id: Optional[int] = Field(default=None, ge=1)
    item_name: str = Field(..., min_length=1, max_length=150)
    qty: int = Field(..., ge=1, le=100000)
    unit_hpp: Decimal = Field(default=Decimal("0.00"), ge=Decimal("0.00"))
    unit_price: Decimal = Field(..., gt=Decimal("0.00"))
    return_reason: Optional[str] = Field(default=None, max_length=255)

    @field_validator("unit_hpp", "unit_price", mode="before")
    @classmethod
    def check_return_item_no_float(cls, value: object) -> object:
        return _reject_float_money(value)


class PosReturnCreate(BaseModel):
    client_request_id: Optional[str] = Field(default=None, min_length=8, max_length=36)
    branch_public_id: Optional[str] = Field(default=None, max_length=36)
    return_date: Optional[datetime] = None
    reference_sale_public_id: Optional[str] = Field(default=None, max_length=36)
    customer_public_id: Optional[str] = Field(default=None, max_length=36)
    customer_name: str = Field(default="Pelanggan Umum", min_length=1, max_length=120)
    customer_whatsapp: Optional[str] = Field(default=None, max_length=30)
    payment_method: SalePaymentMethod = "cash"
    payment_account_public_id: Optional[str] = Field(default=None, max_length=36)
    return_reason: Optional[str] = Field(default=None, max_length=255)
    notes: Optional[str] = Field(default=None, max_length=1000)
    restore_stock: bool = True
    items: List[PosReturnItemCreate] = Field(..., min_length=1, max_length=200)

    @field_validator("payment_method", mode="before")
    @classmethod
    def norm_return_payment_method(cls, value: object) -> str:
        return normalize_payment_method(
            str(value) if value is not None else None,
            allowed=_SALE_METHODS_TUPLE,
            default="cash",
        )


class PosSaleDeleteResponse(BaseModel):
    public_id: str
    invoice_number: str
    deleted: bool = True
    message: str
    reversal_journal_numbers: List[str] = Field(default_factory=list)


class PosSaleItemResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    source_mode: SaleSourceMode
    koi_item_id: Optional[int]
    warehouse_id: Optional[int]
    item_name: str
    qty: int
    unit_hpp: Optional[Decimal]
    unit_price: Decimal
    subtotal_hpp: Optional[Decimal]
    subtotal_price: Decimal
    attachment_url: Optional[str] = None
    source_module: Optional[str] = None
    source_ref_id: Optional[str] = None
    item_bucket: SaleItemBucket = "analytic"
    return_reason: Optional[str] = None


class PosVendorInfo(BaseModel):
    name: str
    address: Optional[str] = None
    phone: Optional[str] = None
    whatsapp: Optional[str] = None
    logo_url: Optional[str] = None


class PosSaleResponse(BaseModel):
    public_id: str
    branch_id: str
    client_request_id: str
    invoice_number: str
    invoice_no: str = ""
    transaction_code: str = ""
    sale_date: datetime
    customer_public_id: Optional[str] = None
    customer_name: str
    customer_company_name: Optional[str] = None
    customer_whatsapp: Optional[str]
    shipping_recipient_name: Optional[str] = None
    shipping_recipient_phone: Optional[str] = None
    shipping_address: Optional[str]
    vendor_info: Optional[PosVendorInfo] = None
    signer_info: Optional[SignerInfoResponse] = None
    shipping_provider: Optional[str]
    shipping_fee: Decimal
    packing_name: Optional[str]
    packing_fee: Decimal
    has_shipping: bool = False
    shipping_payer: ShippingPayer = "buyer"
    packing_payer: ShippingPayer = "buyer"
    estimated_shipping_days: Optional[int] = None
    shipping_date: Optional[date] = None
    estimated_arrival_date: Optional[date] = None
    shipping_receipt_url: Optional[str] = None
    subtotal_sales: Decimal
    discount_amount: Decimal
    dpp_amount: Decimal
    is_pkp_applied: bool
    tax_percent: Decimal
    tax_amount: Decimal
    grand_total: Decimal
    total_hpp: Optional[Decimal]
    gross_profit: Optional[Decimal]
    payment_method: SalePaymentMethod
    payment_account_id: Optional[int]
    paid_amount: Decimal
    remaining_debt: Decimal
    due_date: Optional[date]
    payment_status: SalePaymentStatus
    notes: Optional[str]
    attachment_url: Optional[str] = None
    transaction_kind: SaleTransactionKind = "sale"
    return_reference_sale_id: Optional[int] = None
    return_reason: Optional[str] = None
    whatsapp_receipt_text: str
    can_view_cost: bool
    items_summary: Optional[str] = None
    items: List[PosSaleItemResponse]
    created_at: datetime


class PosSaleListResponse(BaseModel):
    items: List[PosSaleResponse]
    total: int
    page: int
    page_size: int


class PosBootstrapPaymentAccount(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    public_id: str
    bank_name: str
    account_number: str
    account_holder: str


class PosBootstrapShippingRate(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    public_id: str
    method_type: str
    provider_name: str
    region_note: Optional[str]
    base_fee: Decimal


class PosBootstrapPackingFee(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    public_id: str
    pack_name: str
    capacity_note: Optional[str]
    fee_amount: Decimal


class PosBootstrapCatalogItem(BaseModel):
    id: int
    public_id: str
    branch_id: str
    pond_id: Optional[str]
    sku: str
    name: str
    variety: str
    size_cm: Decimal
    stock_qty: int
    sell_price: Decimal
    promo_price: Optional[Decimal]
    cost_price: Optional[Decimal]
    primary_photo_url: Optional[str]


class PosBootstrapBranchItem(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    public_id: str
    name: str
    logo_url: Optional[str] = None
    is_main: bool


class PosBootstrapWarehouseItem(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    public_id: str
    branch_id: str
    name: str
    type: str
    is_default_warehouse: bool


class PosBootstrapReceiptSettings(BaseModel):
    farm_name: str
    farm_address: Optional[str]
    store_whatsapp: Optional[str]
    logo_url: Optional[str]
    is_pkp: bool
    tax_enabled: bool
    tax_percent: Decimal
    umkm_final_tax_enabled: bool
    umkm_final_tax_percent: Decimal
    receipt_paper_size: Literal["58mm", "80mm"]
    receipt_show_logo: bool
    receipt_show_whatsapp: bool
    receipt_header_note: Optional[str]
    receipt_footer_note: Optional[str]
    qris_image_url: Optional[str]
    bank_name: Optional[str] = None
    bank_account_number: Optional[str] = None
    bank_account_holder: Optional[str] = None


class PosBootstrapResponse(BaseModel):
    settings: PosBootstrapReceiptSettings
    active_payment_methods: List[SalePaymentMethod]
    payment_accounts: List[PosBootstrapPaymentAccount]
    active_payment_gateways: List[ActivePaymentGatewaySummary] = Field(default_factory=list)
    shipping_rates: List[PosBootstrapShippingRate]
    packing_fees: List[PosBootstrapPackingFee]
    receipt_template_body: str
    catalog_items: List[PosBootstrapCatalogItem]
    branches: List[PosBootstrapBranchItem]
    warehouses: List[PosBootstrapWarehouseItem]
    default_branch_id: str
    can_view_cost: bool


class InventoryStockInCreate(BaseModel):
    branch_public_id: Optional[str] = Field(default=None, max_length=36)
    warehouse_public_id: Optional[str] = Field(default=None, max_length=36)
    warehouse_id: Optional[int] = Field(default=None, ge=1)
    koi_item_public_id: Optional[str] = Field(default=None, max_length=36)
    koi_item_id: Optional[int] = Field(default=None, ge=1)
    item_name: Optional[str] = Field(default=None, min_length=1, max_length=150)
    category: Optional[str] = Field(default=None, max_length=60)
    unit_label: Optional[str] = Field(default=None, max_length=30)
    item_code: Optional[str] = Field(default=None, max_length=60)
    barcode: Optional[str] = Field(default=None, max_length=80)
    movement_type: ManualStockMovementType = "stock_in"
    qty: int = Field(..., ge=1, le=100000)
    unit_cost: Decimal = Field(default=Decimal("0.00"), ge=Decimal("0.00"))
    credit_account_code: ManualStockCreditAccount = "2101"
    source_module: Optional[str] = Field(default=None, max_length=40)
    source_ref_id: Optional[str] = Field(default=None, max_length=64)
    is_listed_online: Optional[bool] = None
    notes: Optional[str] = Field(default=None, max_length=255)

    @field_validator("credit_account_code", mode="before")
    @classmethod
    def normalize_credit_account(cls, value: object) -> object:
        if isinstance(value, str) and value.strip() == "3102":
            return "2101"
        return value

    @field_validator("unit_cost", mode="before")
    @classmethod
    def check_no_float(cls, value: object) -> object:
        return _reject_float_money(value)

    @field_validator("source_module", mode="before")
    @classmethod
    def check_source_module(cls, value: Optional[str]) -> Optional[str]:
        return validate_source_module(value)


class InventoryMovementResponse(BaseModel):
    public_id: str
    branch_id: str
    warehouse_id: int
    warehouse_name: Optional[str]
    koi_item_id: Optional[int]
    item_name: str
    category: str = "Umum"
    unit_label: str = "pcs"
    current_stock_qty: Optional[int] = None
    is_critical: bool = False
    movement_type: InventoryMovementType
    qty: int
    unit_cost: Optional[Decimal]
    total_cost: Optional[Decimal]
    reference_type: str
    reference_id: Optional[str]
    source_module: Optional[str] = None
    source_ref_id: Optional[str] = None
    barcode: Optional[str] = None
    barcode_format: Optional[str] = None
    is_listed_online: bool = True
    effective_marketplace_visible: bool = False
    notes: Optional[str]
    created_at: datetime


class InventoryMovementListResponse(BaseModel):
    items: List[InventoryMovementResponse]
    total: int
    page: int = 1
    page_size: int = 20
    total_pages: int = 1
    categories: List[str] = Field(default_factory=list)
    critical_stock_count: int = 0
    can_view_cost: bool
    missing_hpp_count: Optional[int] = None
    outlet_is_public_marketplace: bool = False


class InventoryStockCardItemResponse(BaseModel):
    public_id: str
    source_kind: Literal["koi_catalog", "warehouse_master"]
    branch_id: Optional[str] = None
    warehouse_id: Optional[int] = None
    warehouse_name: Optional[str] = None
    koi_item_id: Optional[int] = None
    master_item_public_id: Optional[str] = None
    item_name: str
    category: str
    item_code: Optional[str] = None
    barcode: Optional[str] = None
    barcode_format: Optional[str] = None
    unit_label: str
    stock_qty: int
    total_in: int
    total_out: int
    unit_hpp: Optional[Decimal] = None
    sell_price: Decimal
    inventory_value: Optional[Decimal] = None
    is_critical: bool
    stock_status: Literal["aman", "kritis", "habis"]
    is_listed_online: bool = True
    effective_marketplace_visible: bool = False
    last_movement_at: Optional[datetime] = None


class InventoryStockCardListResponse(BaseModel):
    items: List[InventoryStockCardItemResponse]
    total: int
    page: int = 1
    page_size: int = 20
    total_pages: int = 1
    categories: List[str] = Field(default_factory=list)
    critical_stock_count: int = 0
    total_stock_units: int = 0
    total_inventory_value: Optional[Decimal] = None
    can_view_cost: bool
    outlet_is_public_marketplace: bool = False


class InventoryMovementUpdateHppRequest(BaseModel):
    unit_cost: Decimal = Field(..., gt=Decimal("0"))

    @field_validator("unit_cost", mode="before")
    @classmethod
    def check_no_float_hpp(cls, value: object) -> object:
        return _reject_float_money(value)


class InventoryMovementUpdateBarcodeRequest(BaseModel):
    barcode: Optional[str] = Field(default=None, max_length=80)
    barcode_format: Optional[str] = Field(default=None, max_length=30)


class InventoryMovementUpdateMarketplaceRequest(BaseModel):
    is_listed_online: Optional[bool] = None


class BarcodeLookupMatchItem(BaseModel):
    match_source: Literal["koi_catalog", "master_item"]
    public_id: str
    koi_item_public_id: Optional[str] = None
    warehouse_public_id: Optional[str] = None
    warehouse_name: Optional[str] = None
    item_name: str
    sku_or_code: Optional[str] = None
    barcode: Optional[str] = None
    barcode_format: Optional[str] = None
    unit_label: str = "pcs"
    available_qty: int = 0
    sell_price: Decimal = Field(default=Decimal("0.00"))
    unit_cost: Optional[Decimal] = None
    source_module: str = "core"
    source_ref_id: Optional[str] = None
    use_existing_stock: bool = False


class BarcodeLookupResponse(BaseModel):
    code: str
    detected_format: str
    duplicate_barcode: bool
    matches: List[BarcodeLookupMatchItem]


class StockLookupItemResponse(BaseModel):
    stock_source: Literal["koi_catalog", "warehouse_stock"]
    item_name: str
    sku: Optional[str] = None
    variety: Optional[str] = None
    available_qty: int
    unit_label: str
    unit_cost: Optional[Decimal] = None
    sell_price: Optional[Decimal] = None
    koi_item_public_id: Optional[str] = None
    warehouse_public_id: Optional[str] = None
    warehouse_name: Optional[str] = None
    source_module: str
    source_badge: str
    source_ref_id: Optional[str] = None


class StockLookupResponse(BaseModel):
    query: str
    items: List[StockLookupItemResponse]
    active_modules: List[str]
    can_view_cost: bool


class BridgeAddonItemResponse(BaseModel):
    code: str
    name: str
    short_label: str
    source_badge: str
    description: str
    default_active: bool
    is_active: bool
    legacy_addon_code: Optional[str] = None


class AddonRegistryResponse(BaseModel):
    active_modules: List[str]
    modules: List[BridgeAddonItemResponse]
