from datetime import datetime
from typing import Optional

from sqlalchemy import (
    Boolean,
    DateTime,
    Enum,
    ForeignKey,
    ForeignKeyConstraint,
    Integer,
    String,
    Text,
    UniqueConstraint,
)
from sqlalchemy.orm import Mapped, mapped_column

from app.core.database import Base, TenantMixin, _utcnow


class TenantAiProvider(TenantMixin, Base):
    """Konfigurasi multiple penyedia AI LLM per tenant (API key terenkripsi)."""

    __tablename__ = "tenant_ai_providers"
    __table_args__ = (
        ForeignKeyConstraint(["tenant_id"], ["tenants.public_id"], ondelete="CASCADE"),
        UniqueConstraint("tenant_id", "provider_code", name="uq_tenant_ai_provider"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    provider_code: Mapped[str] = mapped_column(String(40), nullable=False)
    display_name: Mapped[str] = mapped_column(String(80), nullable=False)
    model_name: Mapped[str] = mapped_column(String(120), nullable=False)
    api_key_enc: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    base_url: Mapped[Optional[str]] = mapped_column(String(255), nullable=True)
    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    is_primary: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    priority_order: Mapped[int] = mapped_column(Integer, nullable=False, default=1)
    last_test_status: Mapped[Optional[str]] = mapped_column(String(20), nullable=True)
    last_test_message: Mapped[Optional[str]] = mapped_column(String(255), nullable=True)
    last_tested_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)


class TenantEmailSetting(Base):
    """Konfigurasi SMTP email per tenant (1 baris per vendor)."""

    __tablename__ = "tenant_email_settings"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    tenant_id: Mapped[str] = mapped_column(
        String(36),
        ForeignKey("tenants.public_id", ondelete="CASCADE"),
        unique=True,
        nullable=False,
        index=True,
    )
    smtp_host: Mapped[str] = mapped_column(String(150), nullable=False, default="")
    smtp_port: Mapped[int] = mapped_column(Integer, nullable=False, default=587)
    encryption: Mapped[str] = mapped_column(
        Enum("tls", "ssl", "none", name="smtp_encryption_enum"),
        nullable=False,
        default="tls",
    )
    smtp_username: Mapped[str] = mapped_column(String(150), nullable=False, default="")
    smtp_password_enc: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    from_name: Mapped[str] = mapped_column(String(120), nullable=False, default="")
    from_email: Mapped[str] = mapped_column(String(150), nullable=False, default="")
    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    last_test_status: Mapped[Optional[str]] = mapped_column(String(20), nullable=True)
    last_test_message: Mapped[Optional[str]] = mapped_column(String(255), nullable=True)
    last_tested_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=_utcnow, onupdate=_utcnow
    )


class TenantPaymentGateway(TenantMixin, Base):
    """Konfigurasi multiple Payment Gateway Indonesia per tenant."""

    __tablename__ = "tenant_payment_gateways"
    __table_args__ = (
        ForeignKeyConstraint(["tenant_id"], ["tenants.public_id"], ondelete="CASCADE"),
        UniqueConstraint("tenant_id", "provider_code", name="uq_tenant_payment_gateway"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    provider_code: Mapped[str] = mapped_column(String(40), nullable=False)
    environment: Mapped[str] = mapped_column(
        Enum("sandbox", "production", name="pg_environment_enum"),
        nullable=False,
        default="sandbox",
    )
    merchant_code: Mapped[Optional[str]] = mapped_column(String(120), nullable=True)
    api_key_enc: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    client_key_enc: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    webhook_secret_enc: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    is_primary: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    last_test_status: Mapped[Optional[str]] = mapped_column(String(20), nullable=True)
    last_test_message: Mapped[Optional[str]] = mapped_column(String(255), nullable=True)
    last_tested_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)


class TenantWhatsappGateway(TenantMixin, Base):
    """Konfigurasi multiple WhatsApp Gateway Indonesia per tenant."""

    __tablename__ = "tenant_whatsapp_gateways"
    __table_args__ = (
        ForeignKeyConstraint(["tenant_id"], ["tenants.public_id"], ondelete="CASCADE"),
        UniqueConstraint("tenant_id", "provider_code", name="uq_tenant_wa_gateway"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    provider_code: Mapped[str] = mapped_column(String(40), nullable=False)
    api_token_enc: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    secret_key_enc: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    sender_number: Mapped[Optional[str]] = mapped_column(String(30), nullable=True)
    base_url: Mapped[Optional[str]] = mapped_column(String(255), nullable=True)
    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    is_primary: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    last_test_status: Mapped[Optional[str]] = mapped_column(String(20), nullable=True)
    last_test_message: Mapped[Optional[str]] = mapped_column(String(255), nullable=True)
    last_tested_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
