from datetime import date, datetime
from decimal import Decimal
from typing import List, Optional

from sqlalchemy import (
    Boolean,
    Date,
    DateTime,
    Enum,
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


class InventoryMovement(TenantMixin, Base):
    """Kartu stok & pergerakan Gudang Fallback maupun gudang/kolam konvensional."""

    __tablename__ = "inventory_movements"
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
    warehouse_id: Mapped[int] = mapped_column(
        Integer,
        ForeignKey("ponds_warehouses.id", ondelete="RESTRICT"),
        nullable=False,
        index=True,
    )
    koi_item_id: Mapped[Optional[int]] = mapped_column(
        Integer,
        ForeignKey("koi_items.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )
    item_name: Mapped[str] = mapped_column(String(150), nullable=False)
    movement_type: Mapped[str] = mapped_column(
        Enum(
            "auto_in",
            "stock_in",
            "sale_out",
            "adjustment",
            name="inventory_movement_type_enum",
        ),
        nullable=False,
    )
    qty: Mapped[int] = mapped_column(Integer, nullable=False)
    unit_cost: Mapped[Decimal] = mapped_column(
        Numeric(18, 2), nullable=False, default=Decimal("0.00")
    )
    total_cost: Mapped[Decimal] = mapped_column(
        Numeric(18, 2), nullable=False, default=Decimal("0.00")
    )
    reference_type: Mapped[str] = mapped_column(String(40), nullable=False, index=True)
    reference_id: Mapped[Optional[str]] = mapped_column(String(36), nullable=True, index=True)
    source_module: Mapped[Optional[str]] = mapped_column(String(40), nullable=True, index=True)
    source_ref_id: Mapped[Optional[str]] = mapped_column(String(64), nullable=True, index=True)
    is_listed_online: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=True, index=True
    )
    notes: Mapped[Optional[str]] = mapped_column(String(255), nullable=True)


class SalesTransaction(TenantMixin, Base):
    """Header transaksi POS Sales-First beserta perhitungan pajak, packing, ongkir, & tempo."""

    __tablename__ = "sales_transactions"
    __table_args__ = (
        ForeignKeyConstraint(["tenant_id"], ["tenants.public_id"], ondelete="CASCADE"),
        UniqueConstraint("tenant_id", "client_request_id", name="uq_sales_tenant_client_req"),
        UniqueConstraint("tenant_id", "invoice_number", name="uq_sales_tenant_invoice"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    branch_id: Mapped[str] = mapped_column(
        String(36),
        ForeignKey("branches.public_id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    client_request_id: Mapped[str] = mapped_column(String(36), nullable=False)
    invoice_number: Mapped[str] = mapped_column(String(50), nullable=False)
    sale_date: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, index=True)

    customer_id: Mapped[Optional[int]] = mapped_column(
        Integer, ForeignKey("customers.id", ondelete="SET NULL"), nullable=True, index=True
    )
    customer_name: Mapped[str] = mapped_column(
        String(120), nullable=False, default="Pelanggan Umum"
    )
    customer_whatsapp: Mapped[Optional[str]] = mapped_column(String(30), nullable=True)
    shipping_recipient_name: Mapped[Optional[str]] = mapped_column(String(150), nullable=True)
    shipping_recipient_phone: Mapped[Optional[str]] = mapped_column(String(30), nullable=True)
    shipping_address: Mapped[Optional[str]] = mapped_column(Text, nullable=True)

    shipping_provider: Mapped[Optional[str]] = mapped_column(String(100), nullable=True)
    shipping_fee: Mapped[Decimal] = mapped_column(
        Numeric(18, 2), nullable=False, default=Decimal("0.00")
    )
    packing_name: Mapped[Optional[str]] = mapped_column(String(100), nullable=True)
    packing_fee: Mapped[Decimal] = mapped_column(
        Numeric(18, 2), nullable=False, default=Decimal("0.00")
    )
    has_shipping: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    shipping_payer: Mapped[str] = mapped_column(
        String(20), nullable=False, default="buyer"
    )
    packing_payer: Mapped[str] = mapped_column(
        String(20), nullable=False, default="buyer"
    )
    estimated_shipping_days: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    shipping_date: Mapped[Optional[date]] = mapped_column(Date, nullable=True)
    estimated_arrival_date: Mapped[Optional[date]] = mapped_column(Date, nullable=True)
    shipping_receipt_url: Mapped[Optional[str]] = mapped_column(String(255), nullable=True)

    subtotal_sales: Mapped[Decimal] = mapped_column(Numeric(18, 2), nullable=False)
    discount_amount: Mapped[Decimal] = mapped_column(
        Numeric(18, 2), nullable=False, default=Decimal("0.00")
    )
    dpp_amount: Mapped[Decimal] = mapped_column(Numeric(18, 2), nullable=False)

    is_pkp_applied: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    tax_percent: Mapped[Decimal] = mapped_column(
        Numeric(5, 2), nullable=False, default=Decimal("0.00")
    )
    tax_amount: Mapped[Decimal] = mapped_column(
        Numeric(18, 2), nullable=False, default=Decimal("0.00")
    )
    grand_total: Mapped[Decimal] = mapped_column(Numeric(18, 2), nullable=False)
    total_hpp: Mapped[Decimal] = mapped_column(
        Numeric(18, 2), nullable=False, default=Decimal("0.00")
    )

    payment_method: Mapped[str] = mapped_column(
        String(30),
        nullable=False,
        default="cash",
    )
    payment_account_id: Mapped[Optional[int]] = mapped_column(
        Integer, ForeignKey("payment_accounts.id", ondelete="SET NULL"), nullable=True
    )
    paid_amount: Mapped[Decimal] = mapped_column(
        Numeric(18, 2), nullable=False, default=Decimal("0.00")
    )
    remaining_debt: Mapped[Decimal] = mapped_column(
        Numeric(18, 2), nullable=False, default=Decimal("0.00")
    )
    due_date: Mapped[Optional[date]] = mapped_column(Date, nullable=True)
    payment_status: Mapped[str] = mapped_column(
        Enum("paid", "partial", "unpaid", name="sale_payment_status_enum"),
        nullable=False,
        default="paid",
    )
    notes: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    attachment_url: Mapped[Optional[str]] = mapped_column(String(255), nullable=True)
    transaction_kind: Mapped[str] = mapped_column(
        String(20), nullable=False, default="sale", index=True
    )
    return_reference_sale_id: Mapped[Optional[int]] = mapped_column(
        Integer, nullable=True, index=True
    )
    return_reason: Mapped[Optional[str]] = mapped_column(String(255), nullable=True)
    created_by: Mapped[Optional[int]] = mapped_column(
        Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )

    items: Mapped[List["SalesItem"]] = relationship(
        "SalesItem",
        back_populates="sale",
        cascade="all, delete-orphan",
        order_by="SalesItem.id.asc()",
    )


class SalesItem(Base):
    """Detail item terjual pada transaksi POS (Penjualan Langsung maupun dari Katalog)."""

    __tablename__ = "sales_items"
    __table_args__ = (
        ForeignKeyConstraint(["tenant_id"], ["tenants.public_id"], ondelete="CASCADE"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    tenant_id: Mapped[str] = mapped_column(String(36), nullable=False, index=True)
    sale_id: Mapped[int] = mapped_column(
        Integer,
        ForeignKey("sales_transactions.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    source_mode: Mapped[str] = mapped_column(
        Enum("direct", "catalog", name="sale_item_source_mode_enum"),
        nullable=False,
        default="direct",
    )
    koi_item_id: Mapped[Optional[int]] = mapped_column(
        Integer, ForeignKey("koi_items.id", ondelete="SET NULL"), nullable=True
    )
    warehouse_id: Mapped[Optional[int]] = mapped_column(
        Integer, ForeignKey("ponds_warehouses.id", ondelete="SET NULL"), nullable=True
    )
    item_name: Mapped[str] = mapped_column(String(150), nullable=False)
    qty: Mapped[int] = mapped_column(Integer, nullable=False)
    unit_hpp: Mapped[Decimal] = mapped_column(
        Numeric(18, 2), nullable=False, default=Decimal("0.00")
    )
    unit_price: Mapped[Decimal] = mapped_column(Numeric(18, 2), nullable=False)
    subtotal_hpp: Mapped[Decimal] = mapped_column(
        Numeric(18, 2), nullable=False, default=Decimal("0.00")
    )
    subtotal_price: Mapped[Decimal] = mapped_column(Numeric(18, 2), nullable=False)
    attachment_url: Mapped[Optional[str]] = mapped_column(String(255), nullable=True)
    source_module: Mapped[Optional[str]] = mapped_column(String(40), nullable=True, index=True)
    source_ref_id: Mapped[Optional[str]] = mapped_column(String(64), nullable=True, index=True)
    item_bucket: Mapped[str] = mapped_column(
        String(20), nullable=False, default="analytic", index=True
    )
    return_reason: Mapped[Optional[str]] = mapped_column(String(255), nullable=True)

    sale: Mapped["SalesTransaction"] = relationship("SalesTransaction", back_populates="items")


class ReceivablePayment(TenantMixin, Base):
    """Riwayat pelunasan cicilan/kasbon piutang penjualan."""

    __tablename__ = "receivable_payments"
    __table_args__ = (
        ForeignKeyConstraint(["tenant_id"], ["tenants.public_id"], ondelete="CASCADE"),
        UniqueConstraint("tenant_id", "client_request_id", name="uq_recv_pay_tenant_client_req"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    branch_id: Mapped[str] = mapped_column(
        String(36),
        ForeignKey("branches.public_id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    sale_id: Mapped[int] = mapped_column(
        Integer,
        ForeignKey("sales_transactions.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    client_request_id: Mapped[Optional[str]] = mapped_column(String(36), nullable=True)
    payment_date: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    amount: Mapped[Decimal] = mapped_column(Numeric(18, 2), nullable=False)
    payment_method: Mapped[str] = mapped_column(
        String(30),
        nullable=False,
        default="cash",
    )
    payment_account_id: Mapped[Optional[int]] = mapped_column(
        Integer, ForeignKey("payment_accounts.id", ondelete="SET NULL"), nullable=True
    )
    notes: Mapped[Optional[str]] = mapped_column(String(255), nullable=True)
    attachment_url: Mapped[Optional[str]] = mapped_column(String(255), nullable=True)
    created_by: Mapped[Optional[int]] = mapped_column(
        Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )


class OperationalExpense(TenantMixin, Base):
    """Pengeluaran operasional harian serta penyetoran Titipan Ongkir ke ekspedisi."""

    __tablename__ = "operational_expenses"
    __table_args__ = (
        ForeignKeyConstraint(["tenant_id"], ["tenants.public_id"], ondelete="CASCADE"),
        UniqueConstraint("tenant_id", "client_request_id", name="uq_op_exp_tenant_client_req"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    branch_id: Mapped[str] = mapped_column(
        String(36),
        ForeignKey("branches.public_id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    client_request_id: Mapped[Optional[str]] = mapped_column(String(36), nullable=True)
    expense_date: Mapped[date] = mapped_column(Date, nullable=False, index=True)
    category_account_code: Mapped[str] = mapped_column(String(20), nullable=False)
    title: Mapped[str] = mapped_column(String(150), nullable=False)
    amount: Mapped[Decimal] = mapped_column(Numeric(18, 2), nullable=False)
    payment_method: Mapped[str] = mapped_column(
        String(30),
        nullable=False,
        default="cash",
    )
    payment_account_id: Mapped[Optional[int]] = mapped_column(
        Integer, ForeignKey("payment_accounts.id", ondelete="SET NULL"), nullable=True
    )
    notes: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    attachment_url: Mapped[Optional[str]] = mapped_column(String(255), nullable=True)
    source_module: Mapped[Optional[str]] = mapped_column(String(40), nullable=True, index=True)
    source_ref_id: Mapped[Optional[str]] = mapped_column(String(64), nullable=True, index=True)
    created_by: Mapped[Optional[int]] = mapped_column(
        Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )


class OperationalIncome(TenantMixin, Base):
    """Pemasukan operasional non-POS (jasa, komisi/lelang, penjualan non-kasir) & tambahan modal."""

    __tablename__ = "operational_incomes"
    __table_args__ = (
        ForeignKeyConstraint(["tenant_id"], ["tenants.public_id"], ondelete="CASCADE"),
        UniqueConstraint("tenant_id", "client_request_id", name="uq_op_inc_tenant_client_req"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    branch_id: Mapped[str] = mapped_column(
        String(36),
        ForeignKey("branches.public_id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    client_request_id: Mapped[Optional[str]] = mapped_column(String(36), nullable=True)
    income_date: Mapped[date] = mapped_column(Date, nullable=False, index=True)
    category_account_code: Mapped[str] = mapped_column(String(20), nullable=False)
    title: Mapped[str] = mapped_column(String(150), nullable=False)
    payer_name: Mapped[Optional[str]] = mapped_column(String(120), nullable=True)
    amount: Mapped[Decimal] = mapped_column(Numeric(18, 2), nullable=False)
    payment_method: Mapped[str] = mapped_column(
        String(30),
        nullable=False,
        default="cash",
    )
    payment_account_id: Mapped[Optional[int]] = mapped_column(
        Integer, ForeignKey("payment_accounts.id", ondelete="SET NULL"), nullable=True
    )
    notes: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    attachment_url: Mapped[Optional[str]] = mapped_column(String(255), nullable=True)
    source_module: Mapped[Optional[str]] = mapped_column(String(40), nullable=True, index=True)
    source_ref_id: Mapped[Optional[str]] = mapped_column(String(64), nullable=True, index=True)
    created_by: Mapped[Optional[int]] = mapped_column(
        Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )


class TaxRecord(TenantMixin, Base):
    """Catatan kewajiban, status pelunasan, & bukti pembayaran pajak per periode tenant."""

    __tablename__ = "tax_records"
    __table_args__ = (
        ForeignKeyConstraint(["tenant_id"], ["tenants.public_id"], ondelete="CASCADE"),
        UniqueConstraint(
            "tenant_id",
            "period_key",
            "tax_type",
            name="uq_tax_record_tenant_period_type",
        ),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    branch_id: Mapped[str] = mapped_column(
        String(36),
        ForeignKey("branches.public_id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    period_key: Mapped[str] = mapped_column(String(60), nullable=False, index=True)
    tax_type: Mapped[str] = mapped_column(String(20), nullable=False, default="UMKM")
    period_start: Mapped[date] = mapped_column(Date, nullable=False)
    period_end: Mapped[date] = mapped_column(Date, nullable=False)
    due_date: Mapped[date] = mapped_column(Date, nullable=False, index=True)
    taxable_turnover: Mapped[Decimal] = mapped_column(
        Numeric(18, 2), nullable=False, default=Decimal("0.00")
    )
    tax_due_amount: Mapped[Decimal] = mapped_column(
        Numeric(18, 2), nullable=False, default=Decimal("0.00")
    )

    is_paid: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    paid_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    paid_amount: Mapped[Optional[Decimal]] = mapped_column(Numeric(18, 2), nullable=True)
    payment_method: Mapped[Optional[str]] = mapped_column(String(20), nullable=True)
    payment_account_id: Mapped[Optional[int]] = mapped_column(
        Integer, ForeignKey("payment_accounts.id", ondelete="SET NULL"), nullable=True
    )
    payment_notes: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    payment_proof_url: Mapped[Optional[str]] = mapped_column(String(255), nullable=True)
    journal_entry_id: Mapped[Optional[int]] = mapped_column(
        Integer, ForeignKey("journal_entries.id", ondelete="SET NULL"), nullable=True
    )
    paid_by: Mapped[Optional[int]] = mapped_column(
        Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    client_request_id: Mapped[Optional[str]] = mapped_column(String(64), nullable=True, index=True)
