from datetime import date
from decimal import Decimal
from typing import List, Optional

from sqlalchemy import (
    Date,
    ForeignKey,
    ForeignKeyConstraint,
    Integer,
    Numeric,
    String,
    Text,
    UniqueConstraint,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.database import Base, TenantMixin


class PriceEstimate(TenantMixin, Base):
    """Dokumen Perkiraan Harga / Penawaran (Non-Transaksi, Non-Jurnal SAK, Non-Potong Stok)."""

    __tablename__ = "price_estimates"
    __table_args__ = (
        ForeignKeyConstraint(["tenant_id"], ["tenants.public_id"], ondelete="CASCADE"),
        UniqueConstraint("tenant_id", "estimate_no", name="uq_price_est_tenant_no"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    branch_id: Mapped[Optional[str]] = mapped_column(
        String(36),
        ForeignKey("branches.public_id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )
    estimate_no: Mapped[str] = mapped_column(String(50), nullable=False)
    recipient_name: Mapped[Optional[str]] = mapped_column(String(120), nullable=True)
    recipient_whatsapp: Mapped[Optional[str]] = mapped_column(String(30), nullable=True)
    estimate_date: Mapped[date] = mapped_column(Date, nullable=False, index=True)
    valid_until: Mapped[Optional[date]] = mapped_column(Date, nullable=True)
    total_amount: Mapped[Decimal] = mapped_column(Numeric(18, 2), nullable=False)
    notes: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    status: Mapped[str] = mapped_column(
        String(20), nullable=False, default="draft", index=True
    )
    converted_invoice_public_id: Mapped[Optional[str]] = mapped_column(
        String(36), nullable=True
    )
    converted_invoice_no: Mapped[Optional[str]] = mapped_column(String(50), nullable=True)
    created_by: Mapped[Optional[int]] = mapped_column(
        Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )

    items: Mapped[List["PriceEstimateItem"]] = relationship(
        "PriceEstimateItem",
        back_populates="estimate",
        cascade="all, delete-orphan",
        order_by="PriceEstimateItem.id.asc()",
    )


class PriceEstimateItem(Base):
    """Rincian item pada dokumen Perkiraan Harga (hanya penawaran, tanpa efek stok/SAK)."""

    __tablename__ = "price_estimate_items"
    __table_args__ = (
        ForeignKeyConstraint(["tenant_id"], ["tenants.public_id"], ondelete="CASCADE"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    estimate_id: Mapped[int] = mapped_column(
        Integer,
        ForeignKey("price_estimates.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    tenant_id: Mapped[str] = mapped_column(String(36), nullable=False, index=True)
    item_name: Mapped[str] = mapped_column(String(150), nullable=False)
    item_notes: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    item_type: Mapped[str] = mapped_column(String(20), nullable=False, default="goods")
    qty: Mapped[Decimal] = mapped_column(Numeric(18, 2), nullable=False)
    unit: Mapped[str] = mapped_column(String(30), nullable=False, default="unit")
    unit_price: Mapped[Decimal] = mapped_column(Numeric(18, 2), nullable=False)
    subtotal: Mapped[Decimal] = mapped_column(Numeric(18, 2), nullable=False)

    estimate: Mapped[PriceEstimate] = relationship("PriceEstimate", back_populates="items")
