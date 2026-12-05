from decimal import Decimal
from typing import Optional

from sqlalchemy import Boolean, Enum, ForeignKeyConstraint, Integer, Numeric, String, Text, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column

from app.core.database import Base, TenantMixin


class TenantMessageTemplate(TenantMixin, Base):
    """Template pesan otomatis WA & Email per tenant."""

    __tablename__ = "tenant_message_templates"
    __table_args__ = (
        ForeignKeyConstraint(["tenant_id"], ["tenants.public_id"], ondelete="CASCADE"),
        UniqueConstraint("tenant_id", "template_code", name="uq_tenant_msg_template"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    template_code: Mapped[str] = mapped_column(String(50), nullable=False)
    channel: Mapped[str] = mapped_column(
        Enum("whatsapp", "email", "both", name="msg_channel_enum"),
        nullable=False,
        default="whatsapp",
    )
    title: Mapped[str] = mapped_column(String(100), nullable=False)
    subject: Mapped[Optional[str]] = mapped_column(String(150), nullable=True)
    body_text: Mapped[str] = mapped_column(Text, nullable=False)
    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)


class TenantShippingRate(TenantMixin, Base):
    """Pengaturan daftar ekspedisi pengiriman ikan koi & tarif dasar per tenant."""

    __tablename__ = "tenant_shipping_rates"
    __table_args__ = (
        ForeignKeyConstraint(["tenant_id"], ["tenants.public_id"], ondelete="CASCADE"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    method_type: Mapped[str] = mapped_column(
        Enum("bus", "kereta", "kargo_udara", "kurir_lokal", "ambil_farm", name="shipping_method_enum"),
        nullable=False,
        default="kereta",
    )
    provider_name: Mapped[str] = mapped_column(String(100), nullable=False)
    region_note: Mapped[Optional[str]] = mapped_column(String(120), nullable=True)
    base_fee: Mapped[Decimal] = mapped_column(
        Numeric(18, 2), nullable=False, default=Decimal("0.00")
    )
    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    sort_order: Mapped[int] = mapped_column(Integer, nullable=False, default=0)


class TenantPackingFee(TenantMixin, Base):
    """Biaya paket packing box styrofoam & oksigen per tenant."""

    __tablename__ = "tenant_packing_fees"
    __table_args__ = (
        ForeignKeyConstraint(["tenant_id"], ["tenants.public_id"], ondelete="CASCADE"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    pack_name: Mapped[str] = mapped_column(String(100), nullable=False)
    capacity_note: Mapped[Optional[str]] = mapped_column(String(120), nullable=True)
    fee_amount: Mapped[Decimal] = mapped_column(
        Numeric(18, 2), nullable=False, default=Decimal("0.00")
    )
    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    sort_order: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
