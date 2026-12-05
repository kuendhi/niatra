from datetime import datetime
from decimal import Decimal
from typing import Literal, Optional

from pydantic import BaseModel, ConfigDict, Field


TemplateCode = Literal["receipt_paid", "debt_reminder", "shipping_info", "order_confirm"]
MessageChannel = Literal["whatsapp", "email", "both"]
ShippingMethodType = Literal["bus", "kereta", "kargo_udara", "kurir_lokal", "ambil_farm"]
ExportDataset = Literal["koi", "branches_ponds", "shipping_packing", "transactions"]


class MessageTemplateResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    public_id: str
    template_code: str
    channel: MessageChannel
    title: str
    subject: Optional[str]
    body_text: str
    is_active: bool
    updated_at: datetime


class MessageTemplateUpdateRequest(BaseModel):
    channel: Optional[MessageChannel] = None
    title: Optional[str] = Field(default=None, min_length=2, max_length=100)
    subject: Optional[str] = Field(default=None, max_length=150)
    body_text: str = Field(..., min_length=5, max_length=3000)
    is_active: Optional[bool] = None


class ShippingRateCreateRequest(BaseModel):
    method_type: ShippingMethodType = "kereta"
    provider_name: str = Field(..., min_length=2, max_length=100)
    region_note: Optional[str] = Field(default=None, max_length=120)
    base_fee: Decimal = Field(default=Decimal("0.00"), ge=Decimal("0.00"))
    is_active: bool = True
    sort_order: int = Field(default=0, ge=0, le=9999)


class ShippingRateUpdateRequest(BaseModel):
    method_type: Optional[ShippingMethodType] = None
    provider_name: Optional[str] = Field(default=None, min_length=2, max_length=100)
    region_note: Optional[str] = Field(default=None, max_length=120)
    base_fee: Optional[Decimal] = Field(default=None, ge=Decimal("0.00"))
    is_active: Optional[bool] = None
    sort_order: Optional[int] = Field(default=None, ge=0, le=9999)


class ShippingRateResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    public_id: str
    method_type: ShippingMethodType
    provider_name: str
    region_note: Optional[str]
    base_fee: Decimal
    is_active: bool
    sort_order: int
    created_at: datetime
    updated_at: datetime


class PackingFeeCreateRequest(BaseModel):
    pack_name: str = Field(..., min_length=2, max_length=100)
    capacity_note: Optional[str] = Field(default=None, max_length=120)
    fee_amount: Decimal = Field(default=Decimal("0.00"), ge=Decimal("0.00"))
    is_active: bool = True
    sort_order: int = Field(default=0, ge=0, le=9999)


class PackingFeeUpdateRequest(BaseModel):
    pack_name: Optional[str] = Field(default=None, min_length=2, max_length=100)
    capacity_note: Optional[str] = Field(default=None, max_length=120)
    fee_amount: Optional[Decimal] = Field(default=None, ge=Decimal("0.00"))
    is_active: Optional[bool] = None
    sort_order: Optional[int] = Field(default=None, ge=0, le=9999)


class PackingFeeResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    public_id: str
    pack_name: str
    capacity_note: Optional[str]
    fee_amount: Decimal
    is_active: bool
    sort_order: int
    created_at: datetime
    updated_at: datetime
