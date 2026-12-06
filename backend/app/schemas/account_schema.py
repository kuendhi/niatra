from typing import Optional
from pydantic import BaseModel, Field


class AccountProfileUpdateRequest(BaseModel):
    full_name: str = Field(..., min_length=2, max_length=120)
    email: str = Field(..., min_length=5, max_length=150)
    phone: Optional[str] = Field(default=None, max_length=30)
    current_password: Optional[str] = Field(default=None, max_length=128)


class AvatarUploadResponse(BaseModel):
    avatar_url: Optional[str] = None


class AccountPasswordUpdateRequest(BaseModel):
    current_password: Optional[str] = Field(default=None, max_length=128)
    new_password: Optional[str] = Field(default=None, max_length=128)
    confirm_password: Optional[str] = Field(default=None, max_length=128)
    current_pin: Optional[str] = Field(default=None, max_length=6)
    new_pin: Optional[str] = Field(default=None, max_length=6)
    confirm_pin: Optional[str] = Field(default=None, max_length=6)


class AccountPasswordResponse(BaseModel):
    status: str
    message: str
