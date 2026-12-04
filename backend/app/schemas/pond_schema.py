from datetime import datetime
from typing import Literal
from pydantic import BaseModel, ConfigDict, Field


class PondWarehouseCreateRequest(BaseModel):
    branch_id: str = Field(..., min_length=36, max_length=36)
    name: str = Field(..., min_length=2, max_length=150)
    type: Literal["KOLAM", "GUDANG"]
    capacity_info: str | None = Field(default=None, max_length=150)
    notes: str | None = Field(default=None, max_length=500)
    status: Literal["AKTIF", "PERBAIKAN", "NONAKTIF"] = "AKTIF"


class PondWarehouseUpdateRequest(BaseModel):
    branch_id: str | None = Field(default=None, min_length=36, max_length=36)
    name: str | None = Field(default=None, min_length=2, max_length=150)
    type: Literal["KOLAM", "GUDANG"] | None = None
    capacity_info: str | None = Field(default=None, max_length=150)
    notes: str | None = Field(default=None, max_length=500)
    status: Literal["AKTIF", "PERBAIKAN", "NONAKTIF"] | None = None


class PondWarehouseResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    public_id: str
    branch_id: str
    name: str
    type: Literal["KOLAM", "GUDANG"]
    capacity_info: str | None
    notes: str | None
    status: Literal["AKTIF", "PERBAIKAN", "NONAKTIF"]
    created_at: datetime
    updated_at: datetime
