from sqlalchemy import Boolean, ForeignKeyConstraint, Integer, String
from sqlalchemy.orm import Mapped, mapped_column

from app.core.database import Base, TenantMixin


class PaymentAccount(TenantMixin, Base):
    """Rekening bank tujuan transfer milik tenant (multi-rekening)."""

    __tablename__ = "payment_accounts"
    __table_args__ = (
        ForeignKeyConstraint(["tenant_id"], ["tenants.public_id"], ondelete="CASCADE"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    bank_name: Mapped[str] = mapped_column(String(80), nullable=False)
    account_number: Mapped[str] = mapped_column(String(60), nullable=False)
    account_holder: Mapped[str] = mapped_column(String(120), nullable=False)
    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    sort_order: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
