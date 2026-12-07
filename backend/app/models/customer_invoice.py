from datetime import date, datetime
from decimal import Decimal
from typing import List, Optional

from sqlalchemy import (
    BigInteger,
    Boolean,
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


class CustomerInvoice(TenantMixin, Base):
    """Tagihan Pelanggan Satu Kali & Rutin Tanpa Cron Job beserta pelunasan bertahap."""

    __tablename__ = "customer_invoices"
    __table_args__ = (
        ForeignKeyConstraint(["tenant_id"], ["tenants.public_id"], ondelete="CASCADE"),
        UniqueConstraint("tenant_id", "invoice_no", name="uq_cust_inv_tenant_no"),
        UniqueConstraint("tenant_id", "client_request_id", name="uq_cust_inv_tenant_client_req"),
        UniqueConstraint(
            "parent_recurring_id",
            "recurring_cycle_date",
            name="uq_cust_inv_parent_cycle",
        ),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    branch_id: Mapped[Optional[str]] = mapped_column(
        String(36),
        ForeignKey("branches.public_id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )
    invoice_no: Mapped[str] = mapped_column(String(50), nullable=False)
    customer_id: Mapped[int] = mapped_column(
        Integer,
        ForeignKey("customers.id", ondelete="RESTRICT"),
        nullable=False,
        index=True,
    )
    invoice_date: Mapped[date] = mapped_column(Date, nullable=False, index=True)
    due_date: Mapped[Optional[date]] = mapped_column(Date, nullable=True, index=True)

    billing_mode: Mapped[str] = mapped_column(
        String(20), nullable=False, default="one_time", index=True
    )
    recurring_frequency: Mapped[Optional[str]] = mapped_column(String(20), nullable=True)
    recurring_interval_days: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    next_run_date: Mapped[Optional[date]] = mapped_column(Date, nullable=True, index=True)
    is_recurring_active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    parent_recurring_id: Mapped[Optional[int]] = mapped_column(
        BigInteger, nullable=True, index=True
    )
    recurring_cycle_date: Mapped[Optional[date]] = mapped_column(Date, nullable=True)

    total_amount: Mapped[Decimal] = mapped_column(Numeric(18, 2), nullable=False)
    paid_amount: Mapped[Decimal] = mapped_column(
        Numeric(18, 2), nullable=False, default=Decimal("0.00")
    )
    remaining_amount: Mapped[Decimal] = mapped_column(Numeric(18, 2), nullable=False)
    overpaid_amount: Mapped[Decimal] = mapped_column(
        Numeric(18, 2), nullable=False, default=Decimal("0.00")
    )
    last_payment_method: Mapped[Optional[str]] = mapped_column(String(20), nullable=True)
    last_payment_method_label: Mapped[Optional[str]] = mapped_column(String(80), nullable=True)
    status: Mapped[str] = mapped_column(
        String(20), nullable=False, default="unpaid", index=True
    )
    notes: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    client_request_id: Mapped[Optional[str]] = mapped_column(String(64), nullable=True)
    created_by: Mapped[Optional[int]] = mapped_column(
        Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )

    items: Mapped[List["CustomerInvoiceItem"]] = relationship(
        "CustomerInvoiceItem",
        back_populates="invoice",
        cascade="all, delete-orphan",
        order_by="CustomerInvoiceItem.id.asc()",
    )
    payments: Mapped[List["CustomerInvoicePayment"]] = relationship(
        "CustomerInvoicePayment",
        back_populates="invoice",
        cascade="all, delete-orphan",
        order_by="CustomerInvoicePayment.id.asc()",
    )


class CustomerInvoiceItem(Base):
    """Rincian item barang/aset gudang atau jasa pada CustomerInvoice."""

    __tablename__ = "customer_invoice_items"
    __table_args__ = (
        ForeignKeyConstraint(["tenant_id"], ["tenants.public_id"], ondelete="CASCADE"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    invoice_id: Mapped[int] = mapped_column(
        Integer,
        ForeignKey("customer_invoices.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    tenant_id: Mapped[str] = mapped_column(String(36), nullable=False, index=True)
    item_id: Mapped[Optional[int]] = mapped_column(
        Integer,
        ForeignKey("koi_items.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )
    item_name: Mapped[str] = mapped_column(String(150), nullable=False)
    item_notes: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    item_type: Mapped[str] = mapped_column(String(20), nullable=False, default="goods")
    qty: Mapped[Decimal] = mapped_column(Numeric(18, 2), nullable=False)
    unit: Mapped[str] = mapped_column(String(30), nullable=False, default="unit")
    unit_price: Mapped[Decimal] = mapped_column(Numeric(18, 2), nullable=False)
    subtotal: Mapped[Decimal] = mapped_column(Numeric(18, 2), nullable=False)
    stock_action: Mapped[str] = mapped_column(
        String(30), nullable=False, default="service_only"
    )
    source_module: Mapped[Optional[str]] = mapped_column(String(40), nullable=True)
    source_ref_id: Mapped[Optional[str]] = mapped_column(String(64), nullable=True)

    invoice: Mapped[CustomerInvoice] = relationship("CustomerInvoice", back_populates="items")


class CustomerInvoicePayment(TenantMixin, Base):
    """Riwayat pembayaran tagihan pelanggan (QRIS, Tunai, Transfer, Lainnya) & titipan kelebihan bayar."""

    __tablename__ = "customer_invoice_payments"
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
    invoice_id: Mapped[int] = mapped_column(
        Integer,
        ForeignKey("customer_invoices.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    customer_id: Mapped[int] = mapped_column(
        Integer,
        ForeignKey("customers.id", ondelete="RESTRICT"),
        nullable=False,
        index=True,
    )
    payment_date: Mapped[date] = mapped_column(Date, nullable=False, index=True)
    amount_received: Mapped[Decimal] = mapped_column(Numeric(18, 2), nullable=False)
    applied_amount: Mapped[Decimal] = mapped_column(Numeric(18, 2), nullable=False)
    overpaid_amount: Mapped[Decimal] = mapped_column(
        Numeric(18, 2), nullable=False, default=Decimal("0.00")
    )
    payment_method: Mapped[str] = mapped_column(
        String(20), nullable=False, default="transfer", index=True
    )
    payment_method_label: Mapped[Optional[str]] = mapped_column(String(80), nullable=True)
    payment_account_id: Mapped[Optional[int]] = mapped_column(
        Integer, ForeignKey("payment_accounts.id", ondelete="SET NULL"), nullable=True
    )
    journal_entry_id: Mapped[Optional[int]] = mapped_column(
        Integer, ForeignKey("journal_entries.id", ondelete="SET NULL"), nullable=True
    )
    notes: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    attachment_url: Mapped[Optional[str]] = mapped_column(String(255), nullable=True)
    created_by: Mapped[Optional[int]] = mapped_column(
        Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )

    invoice: Mapped[CustomerInvoice] = relationship("CustomerInvoice", back_populates="payments")
