from datetime import datetime
from decimal import Decimal
from typing import TYPE_CHECKING, List, Optional

from sqlalchemy import (
    Boolean,
    DateTime,
    Enum,
    ForeignKey,
    ForeignKeyConstraint,
    Index,
    Integer,
    Numeric,
    String,
    Text,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.database import Base, TenantMixin

if TYPE_CHECKING:
    from app.models.koi_media import KoiMedia


class KoiItem(TenantMixin, Base):
    """Katalog ikan koi milik tenant dengan harga privat (HPP) dan saklar marketplace Lapis 2."""

    __tablename__ = "koi_items"
    __table_args__ = (
        ForeignKeyConstraint(["tenant_id"], ["tenants.public_id"], ondelete="CASCADE"),
        Index("ix_koi_items_tenant_barcode", "tenant_id", "barcode"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    branch_id: Mapped[str] = mapped_column(
        String(36),
        ForeignKey("branches.public_id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    pond_id: Mapped[Optional[str]] = mapped_column(
        String(36),
        ForeignKey("ponds_warehouses.public_id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )
    sku: Mapped[str] = mapped_column(String(60), nullable=False, index=True)
    barcode: Mapped[Optional[str]] = mapped_column(String(80), nullable=True)
    barcode_format: Mapped[Optional[str]] = mapped_column(String(30), nullable=True)
    name: Mapped[str] = mapped_column(String(150), nullable=False)
    variety: Mapped[str] = mapped_column(String(80), nullable=False, index=True)
    size_cm: Mapped[Decimal] = mapped_column(Numeric(6, 2), nullable=False)
    gender: Mapped[str] = mapped_column(
        Enum("male", "female", "unknown", name="koi_gender_enum"),
        nullable=False,
        default="unknown",
    )
    age_months: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    breeder: Mapped[Optional[str]] = mapped_column(String(100), nullable=True)
    certificate_info: Mapped[Optional[str]] = mapped_column(String(150), nullable=True)

    # Nominal keuangan wajib DECIMAL(18,2) -> Decimal di Python (cost_price PRIVAT)
    cost_price: Mapped[Decimal] = mapped_column(
        Numeric(18, 2), nullable=False, default=Decimal("0.00")
    )
    sell_price: Mapped[Decimal] = mapped_column(Numeric(18, 2), nullable=False)
    promo_price: Mapped[Optional[Decimal]] = mapped_column(Numeric(18, 2), nullable=True)

    stock_qty: Mapped[int] = mapped_column(Integer, nullable=False, default=1)
    status: Mapped[str] = mapped_column(
        Enum("available", "reserved", "sold", "quarantine", name="koi_status_enum"),
        nullable=False,
        default="available",
        index=True,
    )
    is_listed_online: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=False, index=True
    )
    video_url: Mapped[Optional[str]] = mapped_column(String(500), nullable=True)
    description: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    deleted_at: Mapped[Optional[datetime]] = mapped_column(
        DateTime(timezone=True), nullable=True, index=True
    )

    media: Mapped[List["KoiMedia"]] = relationship(
        "KoiMedia",
        back_populates="koi_item",
        cascade="all, delete-orphan",
        order_by="KoiMedia.sort_order.asc()",
    )
