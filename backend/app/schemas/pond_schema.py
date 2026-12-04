from datetime import datetime
from typing import Literal, Optional
from pydantic import BaseModel, ConfigDict, Field


class PondWarehouseCreateRequest(BaseModel):
    branch_id: str = Field(..., min_length=36, max_length=36)
    name: str = Field(..., min_length=2, max_length=150)
    type: Literal["KOLAM", "GUDANG"]
    capacity_info: Optional[str] = Field(default=None, max_length=150)
    notes: Optional[str] = Field(default=None, max_length=500)
    status: Literal["AKTIF", "PERBAIKAN", "NONAKTIF"] = "AKTIF"


class PondWarehouseUpdateRequest(BaseModel):
    branch_id: Optional[str] = Field(default=None, min_length=36, max_length=36)
    name: Optional[str] = Field(default=None, min_length=2, max_length=150)
    type: Optional[Literal["KOLAM", "GUDANG"]] = None
    capacity_info: Optional[str] = Field(default=None, max_length=150)
    notes: Optional[str] = Field(default=None, max_length=500)
    status: Optional[Literal["AKTIF", "PERBAIKAN", "NONAKTIF"]] = None


class PondWarehouseResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    public_id: str
    branch_id: str
    name: str
    type: Literal["KOLAM", "GUDANG"]
    capacity_info: Optional[str]
    notes: Optional[str]
    status: Literal["AKTIF", "PERBAIKAN", "NONAKTIF"]
    created_at: datetime
    updated_at: datetime
