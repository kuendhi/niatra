from typing import Optional

from sqlalchemy import Boolean, Enum, ForeignKey, ForeignKeyConstraint, Integer, String, Text
from sqlalchemy.orm import Mapped, mapped_column

from app.core.database import Base, TenantMixin


class PondWarehouse(TenantMixin, Base):
    """Kolam koi atau gudang pakan/perlengkapan dalam satu cabang."""

    __tablename__ = "ponds_warehouses"
    __table_args__ = (
        ForeignKeyConstraint(["tenant_id"], ["tenants.public_id"], ondelete="CASCADE"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    branch_id: Mapped[str] = mapped_column(
        String(36),
        ForeignKey("branches.public_id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    name: Mapped[str] = mapped_column(String(150), nullable=False)
    type: Mapped[str] = mapped_column(
        Enum("KOLAM", "GUDANG", name="pond_warehouse_type_enum"),
        nullable=False,
    )
    capacity_info: Mapped[Optional[str]] = mapped_column(String(150), nullable=True)
    notes: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    status: Mapped[str] = mapped_column(
        Enum("AKTIF", "PERBAIKAN", "NONAKTIF", name="pond_warehouse_status_enum"),
        nullable=False,
        default="AKTIF",
    )
    is_default_warehouse: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
