from datetime import date, datetime
from decimal import Decimal
from typing import List, Optional

from sqlalchemy import (
    Date,
    DateTime,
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


class Proposal(TenantMixin, Base):
    """Dokumen Add-On Proposal / Penawaran Usaha (Auto-Save & Non-Jurnal SAK)."""

    __tablename__ = "proposals"
    __table_args__ = (
        ForeignKeyConstraint(["tenant_id"], ["tenants.public_id"], ondelete="CASCADE"),
        UniqueConstraint("tenant_id", "proposal_no", name="uq_proposals_tenant_no"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    branch_id: Mapped[Optional[str]] = mapped_column(
        String(36),
        ForeignKey("branches.public_id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )
    proposal_no: Mapped[str] = mapped_column(String(50), nullable=False)
    title: Mapped[str] = mapped_column(String(200), nullable=False)
    recipient_name: Mapped[Optional[str]] = mapped_column(String(120), nullable=True)
    recipient_company: Mapped[Optional[str]] = mapped_column(String(150), nullable=True)
    recipient_whatsapp: Mapped[Optional[str]] = mapped_column(String(30), nullable=True)
    proposal_date: Mapped[date] = mapped_column(Date, nullable=False, index=True)
    valid_until: Mapped[Optional[date]] = mapped_column(Date, nullable=True)
    status: Mapped[str] = mapped_column(
        String(20), nullable=False, default="draft", index=True
    )
    pdf_template: Mapped[str] = mapped_column(
        String(30), nullable=False, default="brosur_ilustrasi"
    )
    why_text: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    how_text: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    what_text: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    illustration_summary: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    acceptance_reasons_json: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    closing_notes: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    total_amount: Mapped[Decimal] = mapped_column(
        Numeric(18, 2), nullable=False, default=Decimal("0.00")
    )
    ai_generated_at: Mapped[Optional[datetime]] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    last_autosaved_at: Mapped[Optional[datetime]] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    created_by: Mapped[Optional[int]] = mapped_column(
        Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )

    items: Mapped[List["ProposalItem"]] = relationship(
        "ProposalItem",
        back_populates="proposal",
        cascade="all, delete-orphan",
        order_by="ProposalItem.id.asc()",
    )


class ProposalItem(Base):
    """Rincian item barang dan/atau jasa pada Add-On Proposal / Penawaran."""

    __tablename__ = "proposal_items"
    __table_args__ = (
        ForeignKeyConstraint(["tenant_id"], ["tenants.public_id"], ondelete="CASCADE"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    proposal_id: Mapped[int] = mapped_column(
        Integer,
        ForeignKey("proposals.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    tenant_id: Mapped[str] = mapped_column(String(36), nullable=False, index=True)
    branch_id: Mapped[Optional[str]] = mapped_column(String(36), nullable=True)
    item_type: Mapped[str] = mapped_column(String(20), nullable=False, default="goods")
    master_item_public_id: Mapped[Optional[str]] = mapped_column(
        String(36), nullable=True, index=True
    )
    item_name: Mapped[str] = mapped_column(String(150), nullable=False)
    description: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    qty: Mapped[Decimal] = mapped_column(Numeric(18, 2), nullable=False)
    unit: Mapped[str] = mapped_column(String(30), nullable=False, default="unit")
    unit_price: Mapped[Decimal] = mapped_column(Numeric(18, 2), nullable=False)
    subtotal: Mapped[Decimal] = mapped_column(Numeric(18, 2), nullable=False)
    sync_status: Mapped[Optional[str]] = mapped_column(String(40), nullable=True)

    proposal: Mapped[Proposal] = relationship("Proposal", back_populates="items")
