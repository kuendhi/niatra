from datetime import datetime
from decimal import Decimal
from typing import Optional
from sqlalchemy import Boolean, DateTime, Enum, Integer, Numeric, String, Text
from sqlalchemy.orm import Mapped, mapped_column

from app.core.database import Base, _utcnow, generate_uuid


class Tenant(Base):
    """Entitas Farm/Vendor SaaS Niatra beserta kontrol sewa dan privasi marketplace Lapis 1."""

    __tablename__ = "tenants"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    public_id: Mapped[str] = mapped_column(
        String(36), unique=True, nullable=False, default=generate_uuid, index=True
    )
    name: Mapped[str] = mapped_column(String(150), nullable=False)
    slug: Mapped[str] = mapped_column(String(120), unique=True, nullable=False, index=True)
    phone_wa: Mapped[Optional[str]] = mapped_column(String(30), nullable=True)
    city: Mapped[Optional[str]] = mapped_column(String(100), nullable=True)
    address: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    farm_address: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    logo_path: Mapped[Optional[str]] = mapped_column(String(255), nullable=True)
    owner_signature_path: Mapped[Optional[str]] = mapped_column(String(255), nullable=True)

    subscription_plan: Mapped[str] = mapped_column(String(50), nullable=False, default="BASIC")
    subscription_status: Mapped[str] = mapped_column(
        Enum("AKTIF", "EXPIRED", "SUSPENDED", name="subscription_status_enum"),
        nullable=False,
        default="AKTIF",
    )
    subscription_start_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    subscription_expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    grace_period_days: Mapped[int] = mapped_column(Integer, nullable=False, default=3)
    billing_amount: Mapped[Decimal] = mapped_column(
        Numeric(18, 2), nullable=False, default=Decimal("0.00")
    )
    max_branches: Mapped[int] = mapped_column(Integer, nullable=False, default=1)
    business_mode: Mapped[str] = mapped_column(String(32), nullable=False, default="koi_farm")
    notes: Mapped[Optional[str]] = mapped_column(Text, nullable=True)

    is_public_marketplace: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    biometric_login_enabled: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    store_slug: Mapped[Optional[str]] = mapped_column(
        String(100), unique=True, nullable=True, index=True
    )
    store_whatsapp: Mapped[Optional[str]] = mapped_column(String(30), nullable=True)
    store_city: Mapped[Optional[str]] = mapped_column(String(100), nullable=True)
    bank_name: Mapped[Optional[str]] = mapped_column(String(80), nullable=True)
    bank_account_number: Mapped[Optional[str]] = mapped_column(String(60), nullable=True)
    bank_account_holder: Mapped[Optional[str]] = mapped_column(String(120), nullable=True)

    ai_api_enabled: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    ai_provider: Mapped[Optional[str]] = mapped_column(String(40), nullable=True)
    ai_model: Mapped[Optional[str]] = mapped_column(String(80), nullable=True)
    ai_api_key: Mapped[Optional[str]] = mapped_column(Text, nullable=True)

    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=_utcnow
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=_utcnow, onupdate=_utcnow
    )
