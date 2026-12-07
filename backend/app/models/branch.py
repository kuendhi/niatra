from typing import Optional

from sqlalchemy import Boolean, ForeignKeyConstraint, Integer, String, Text
from sqlalchemy.orm import Mapped, mapped_column

from app.core.database import Base, TenantMixin


class Branch(TenantMixin, Base):
    """Cabang farm milik tenant."""

    __tablename__ = "branches"
    __table_args__ = (
        ForeignKeyConstraint(["tenant_id"], ["tenants.public_id"], ondelete="CASCADE"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    name: Mapped[str] = mapped_column(String(150), nullable=False)
    address: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    phone: Mapped[Optional[str]] = mapped_column(String(30), nullable=True)
    logo_path: Mapped[Optional[str]] = mapped_column(String(255), nullable=True)
    business_mode: Mapped[Optional[str]] = mapped_column(String(32), nullable=True, default=None)
    is_main: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    biometric_login_enabled: Mapped[Optional[bool]] = mapped_column(Boolean, nullable=True, default=None)
