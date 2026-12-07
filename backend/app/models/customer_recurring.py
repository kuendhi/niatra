from datetime import date, datetime
from decimal import Decimal
from typing import Optional

from sqlalchemy import (
    Boolean,
    Date,
    DateTime,
    Enum,
    ForeignKey,
    ForeignKeyConstraint,
    Index,
    Integer,
    Numeric,
    String,
    Text,
    UniqueConstraint,
)
from sqlalchemy.orm import Mapped, mapped_column

from app.core.database import Base, TenantMixin


class Customer(TenantMixin, Base):
    """Data Pelanggan milik tenant untuk POS Sales-First & Pemasukan Tetap."""

    __tablename__ = "customers"
    __table_args__ = (
        ForeignKeyConstraint(["tenant_id"], ["tenants.public_id"], ondelete="CASCADE"),
        Index("ix_customers_tenant_norm_name", "tenant_id", "normalized_name"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    branch_id: Mapped[str] = mapped_column(
        String(36),
        ForeignKey("branches.public_id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    name: Mapped[str] = mapped_column(String(120), nullable=False, index=True)
    normalized_name: Mapped[str] = mapped_column(
        String(150), nullable=False, default="", index=True
    )
    company_name: Mapped[Optional[str]] = mapped_column(String(120), nullable=True)
    whatsapp: Mapped[Optional[str]] = mapped_column(String(30), nullable=True)
    email: Mapped[Optional[str]] = mapped_column(String(150), nullable=True)
    address: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    city: Mapped[Optional[str]] = mapped_column(String(80), nullable=True)
    notes: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    deposit_balance: Mapped[Decimal] = mapped_column(
        Numeric(18, 2), nullable=False, default=Decimal("0.00")
    )
    client_request_id: Mapped[Optional[str]] = mapped_column(String(64), nullable=True, index=True)
    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)


class RecurringSchedule(TenantMixin, Base):
    """Master jadwal Pengeluaran Tetap & Pemasukan Tetap rutin berulang."""

    __tablename__ = "recurring_schedules"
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
    schedule_type: Mapped[str] = mapped_column(
        Enum("income", "expense", name="rec_schedule_type_enum"),
        nullable=False,
        index=True,
    )
    customer_id: Mapped[Optional[int]] = mapped_column(
        Integer, ForeignKey("customers.id", ondelete="SET NULL"), nullable=True, index=True
    )
    counterparty_name: Mapped[Optional[str]] = mapped_column(String(120), nullable=True)
    title: Mapped[str] = mapped_column(String(150), nullable=False)
    description: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    category_account_code: Mapped[str] = mapped_column(String(20), nullable=False)
    amount: Mapped[Decimal] = mapped_column(Numeric(18, 2), nullable=False)
    apply_tax_if_pkp: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    billing_cycle: Mapped[str] = mapped_column(
        Enum("weekly", "monthly", "quarterly", "yearly", name="rec_billing_cycle_enum"),
        nullable=False,
        default="monthly",
    )
    billing_day: Mapped[int] = mapped_column(Integer, nullable=False, default=1)
    due_days: Mapped[int] = mapped_column(Integer, nullable=False, default=7)
    start_date: Mapped[date] = mapped_column(Date, nullable=False)
    next_run_date: Mapped[date] = mapped_column(Date, nullable=False, index=True)
    last_run_date: Mapped[Optional[date]] = mapped_column(Date, nullable=True)
    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    created_by: Mapped[Optional[int]] = mapped_column(
        Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )


class RecurringInvoice(TenantMixin, Base):
    """Tagihan / Bukti Invoice A4 hasil jadwal rutin Pengeluaran & Pemasukan Tetap."""

    __tablename__ = "recurring_invoices"
    __table_args__ = (
        ForeignKeyConstraint(["tenant_id"], ["tenants.public_id"], ondelete="CASCADE"),
        UniqueConstraint("tenant_id", "invoice_number", name="uq_rec_inv_tenant_number"),
        UniqueConstraint("schedule_id", "period_key", name="uq_rec_inv_schedule_period"),
        UniqueConstraint("tenant_id", "client_request_id", name="uq_rec_inv_tenant_client_req"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    branch_id: Mapped[str] = mapped_column(
        String(36),
        ForeignKey("branches.public_id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    schedule_id: Mapped[int] = mapped_column(
        Integer,
        ForeignKey("recurring_schedules.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    customer_id: Mapped[Optional[int]] = mapped_column(
        Integer, ForeignKey("customers.id", ondelete="SET NULL"), nullable=True, index=True
    )
    invoice_type: Mapped[str] = mapped_column(
        Enum("income", "expense", name="rec_invoice_type_enum"),
        nullable=False,
        index=True,
    )
    invoice_number: Mapped[str] = mapped_column(String(50), nullable=False)
    period_key: Mapped[str] = mapped_column(String(30), nullable=False)
    period_label: Mapped[str] = mapped_column(String(80), nullable=False)
    counterparty_name: Mapped[str] = mapped_column(String(120), nullable=False)
    title: Mapped[str] = mapped_column(String(150), nullable=False)
    description: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    category_account_code: Mapped[str] = mapped_column(String(20), nullable=False)
    issue_date: Mapped[date] = mapped_column(Date, nullable=False, index=True)
    due_date: Mapped[date] = mapped_column(Date, nullable=False, index=True)
    subtotal_amount: Mapped[Decimal] = mapped_column(Numeric(18, 2), nullable=False)
    is_pkp_applied: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    tax_percent: Mapped[Decimal] = mapped_column(
        Numeric(5, 2), nullable=False, default=Decimal("0.00")
    )
    tax_amount: Mapped[Decimal] = mapped_column(
        Numeric(18, 2), nullable=False, default=Decimal("0.00")
    )
    grand_total: Mapped[Decimal] = mapped_column(Numeric(18, 2), nullable=False)
    status: Mapped[str] = mapped_column(
        Enum("unpaid", "paid", "cancelled", name="rec_invoice_status_enum"),
        nullable=False,
        default="unpaid",
        index=True,
    )
    paid_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    payment_method: Mapped[Optional[str]] = mapped_column(
        String(30),
        nullable=True,
    )
    payment_account_id: Mapped[Optional[int]] = mapped_column(
        Integer, ForeignKey("payment_accounts.id", ondelete="SET NULL"), nullable=True
    )
    payment_notes: Mapped[Optional[str]] = mapped_column(String(255), nullable=True)
    attachment_url: Mapped[Optional[str]] = mapped_column(String(255), nullable=True)
    client_request_id: Mapped[Optional[str]] = mapped_column(String(36), nullable=True)
