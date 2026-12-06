from decimal import Decimal
from typing import Optional

from sqlalchemy import (
    Boolean,
    ForeignKey,
    ForeignKeyConstraint,
    Index,
    Integer,
    Numeric,
    String,
    UniqueConstraint,
)
from sqlalchemy.orm import Mapped, mapped_column

from app.core.database import Base, TenantMixin


class MasterItem(TenantMixin, Base):
    """Master Barang Utama milik tenant untuk lookup cepat POS, Kuitansi, & Penggudangan."""

    __tablename__ = "master_items"
    __table_args__ = (
        ForeignKeyConstraint(["tenant_id"], ["tenants.public_id"], ondelete="CASCADE"),
        UniqueConstraint("tenant_id", "normalized_name", name="uq_master_items_tenant_norm_name"),
        Index("ix_master_items_tenant_norm", "tenant_id", "normalized_name"),
        Index("ix_master_items_tenant_active", "tenant_id", "is_active"),
        Index("ix_master_items_tenant_cat", "tenant_id", "is_active", "category"),
        Index("ix_master_items_tenant_code", "tenant_id", "item_code"),
        Index("ix_master_items_tenant_barcode", "tenant_id", "barcode"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    branch_id: Mapped[Optional[str]] = mapped_column(
        String(36),
        ForeignKey("branches.public_id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )
    item_code: Mapped[Optional[str]] = mapped_column(String(60), nullable=True)
    barcode: Mapped[Optional[str]] = mapped_column(String(80), nullable=True)
    barcode_format: Mapped[Optional[str]] = mapped_column(String(30), nullable=True)
    name: Mapped[str] = mapped_column(String(140), nullable=False)
    normalized_name: Mapped[str] = mapped_column(String(140), nullable=False)
    category: Mapped[str] = mapped_column(String(60), nullable=False, default="Umum")
    unit_label: Mapped[str] = mapped_column(String(30), nullable=False, default="pcs")
    default_cost_price: Mapped[Decimal] = mapped_column(
        Numeric(18, 2), nullable=False, default=Decimal("0.00")
    )
    default_sell_price: Mapped[Decimal] = mapped_column(
        Numeric(18, 2), nullable=False, default=Decimal("0.00")
    )
    default_stock_qty: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    source_tag: Mapped[str] = mapped_column(String(40), nullable=False, default="manual")
    is_listed_online: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True, index=True)
    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
