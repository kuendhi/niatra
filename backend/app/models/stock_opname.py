from datetime import date
from decimal import Decimal
from typing import List, Optional

from sqlalchemy import (
    Boolean,
    Date,
    ForeignKey,
    ForeignKeyConstraint,
    Integer,
    Numeric,
    String,
    Text,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.database import Base, TenantMixin


class StockOpnameSession(TenantMixin, Base):
    """Sesi pencatatan Stock Opname per sumber stok/add-on yang tersinkron ke Jurnal SAK."""

    __tablename__ = "stock_opname_sessions"
    __table_args__ = (
        ForeignKeyConstraint(["tenant_id"], ["tenants.public_id"], ondelete="CASCADE"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    branch_id: Mapped[Optional[str]] = mapped_column(
        String(36),
        ForeignKey("branches.public_id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )
    source_module: Mapped[str] = mapped_column(
        String(40), nullable=False, default="warehouse", index=True
    )
    opname_date: Mapped[date] = mapped_column(Date, nullable=False, index=True)
    status: Mapped[str] = mapped_column(String(20), nullable=False, default="completed")
    notes: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    total_discrepancy_value: Mapped[Decimal] = mapped_column(
        Numeric(18, 2), nullable=False, default=Decimal("0.00")
    )
    journal_entry_id: Mapped[Optional[int]] = mapped_column(
        Integer, ForeignKey("journal_entries.id", ondelete="SET NULL"), nullable=True
    )
    has_unrecorded_hpp: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    created_by: Mapped[Optional[int]] = mapped_column(
        Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    client_request_id: Mapped[Optional[str]] = mapped_column(String(64), nullable=True, index=True)

    items: Mapped[List["StockOpnameItem"]] = relationship(
        "StockOpnameItem",
        back_populates="session",
        cascade="all, delete-orphan",
        order_by="StockOpnameItem.id.asc()",
    )


class StockOpnameItem(Base):
    """Baris item hasil penghitungan fisik pada sesi Stock Opname."""

    __tablename__ = "stock_opname_items"
    __table_args__ = (
        ForeignKeyConstraint(["tenant_id"], ["tenants.public_id"], ondelete="CASCADE"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    session_id: Mapped[int] = mapped_column(
        Integer,
        ForeignKey("stock_opname_sessions.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    tenant_id: Mapped[str] = mapped_column(String(36), nullable=False, index=True)
    item_name: Mapped[str] = mapped_column(String(150), nullable=False)
    source_ref_id: Mapped[Optional[str]] = mapped_column(String(64), nullable=True, index=True)
    warehouse_id: Mapped[Optional[int]] = mapped_column(
        Integer, ForeignKey("ponds_warehouses.id", ondelete="SET NULL"), nullable=True
    )
    koi_item_id: Mapped[Optional[int]] = mapped_column(
        Integer, ForeignKey("koi_items.id", ondelete="SET NULL"), nullable=True
    )
    system_qty: Mapped[Decimal] = mapped_column(Numeric(18, 2), nullable=False)
    physical_qty: Mapped[Decimal] = mapped_column(Numeric(18, 2), nullable=False)
    diff_qty: Mapped[Decimal] = mapped_column(Numeric(18, 2), nullable=False)
    unit_cost: Mapped[Decimal] = mapped_column(
        Numeric(18, 2), nullable=False, default=Decimal("0.00")
    )
    selling_price: Mapped[Decimal] = mapped_column(
        Numeric(18, 2), nullable=False, default=Decimal("0.00")
    )
    diff_value: Mapped[Decimal] = mapped_column(
        Numeric(18, 2), nullable=False, default=Decimal("0.00")
    )
    estimated_profit_loss: Mapped[Decimal] = mapped_column(
        Numeric(18, 2), nullable=False, default=Decimal("0.00")
    )
    hpp_missing: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    profit_loss_note: Mapped[Optional[str]] = mapped_column(String(255), nullable=True)
    reason: Mapped[Optional[str]] = mapped_column(String(100), nullable=True)

    session: Mapped["StockOpnameSession"] = relationship(
        "StockOpnameSession", back_populates="items"
    )
