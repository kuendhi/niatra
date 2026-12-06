from datetime import date
from typing import Any, Dict, Optional

from sqlalchemy import (
    JSON,
    BigInteger,
    Date,
    ForeignKeyConstraint,
    Integer,
    String,
    Text,
    UniqueConstraint,
)
from sqlalchemy.orm import Mapped, mapped_column

from app.core.database import Base, TenantMixin


class AiDailyRecap(TenantMixin, Base):
    """Arsip hasil analisa rekapitulasi harian berbasis AI (maksimal 3x/hari per tenant)."""

    __tablename__ = "ai_daily_recaps"
    __table_args__ = (
        ForeignKeyConstraint(["tenant_id"], ["tenants.public_id"], ondelete="CASCADE"),
        UniqueConstraint(
            "tenant_id",
            "recap_date",
            "run_sequence",
            name="uq_ai_recap_tenant_date_seq",
        ),
    )

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    recap_date: Mapped[date] = mapped_column(Date, nullable=False, index=True)
    recap_type: Mapped[str] = mapped_column(
        String(32), nullable=False, default="daily_summary", index=True
    )
    run_sequence: Mapped[int] = mapped_column(Integer, nullable=False)
    provider_used: Mapped[Optional[str]] = mapped_column(String(40), nullable=True)
    model_used: Mapped[Optional[str]] = mapped_column(String(80), nullable=True)
    snapshot_json: Mapped[Dict[str, Any]] = mapped_column(JSON, nullable=False)
    insights_json: Mapped[Dict[str, Any]] = mapped_column(JSON, nullable=False)
    spending_meta_json: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    summary_text: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
