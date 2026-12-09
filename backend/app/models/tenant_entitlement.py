from datetime import date, datetime
from decimal import Decimal
from typing import List, Optional

from sqlalchemy import (
    Boolean,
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

from app.core.database import Base, TenantMixin, _utcnow, generate_uuid


class TenantAddon(Base):
    """Entitlement Paket Utama & Add-On berbayar per tenant."""

    __tablename__ = "tenant_addons"
    __table_args__ = (
        ForeignKeyConstraint(["tenant_id"], ["tenants.public_id"], ondelete="CASCADE"),
        UniqueConstraint("tenant_id", "addon_code", name="uq_tenant_addon_code"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    tenant_id: Mapped[str] = mapped_column(String(36), nullable=False, index=True)
    addon_code: Mapped[str] = mapped_column(String(50), nullable=False)
    is_enabled: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    max_branches: Mapped[int] = mapped_column(Integer, nullable=False, default=1)
    started_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    expires_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=_utcnow, onupdate=_utcnow
    )


class TenantRole(TenantMixin, Base):
    """Peran (Role) kustom buatan vendor dengan kontrol akses per modul."""

    __tablename__ = "tenant_roles"
    __table_args__ = (
        ForeignKeyConstraint(["tenant_id"], ["tenants.public_id"], ondelete="CASCADE"),
        UniqueConstraint("tenant_id", "slug", name="uq_tenant_role_slug"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    name: Mapped[str] = mapped_column(String(80), nullable=False)
    slug: Mapped[str] = mapped_column(String(80), nullable=False)
    is_system_owner: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)

    permissions: Mapped[List["TenantRolePermission"]] = relationship(
        "TenantRolePermission",
        back_populates="role",
        cascade="all, delete-orphan",
    )


class TenantRolePermission(Base):
    """Matriks izin terperinci per modul untuk setiap TenantRole."""

    __tablename__ = "tenant_role_permissions"
    __table_args__ = (
        ForeignKeyConstraint(["tenant_id"], ["tenants.public_id"], ondelete="CASCADE"),
        UniqueConstraint("role_id", "module_code", name="uq_role_module_perm"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    tenant_id: Mapped[str] = mapped_column(String(36), nullable=False, index=True)
    role_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("tenant_roles.id", ondelete="CASCADE"), nullable=False, index=True
    )
    module_code: Mapped[str] = mapped_column(String(50), nullable=False)
    can_view: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    can_create_edit: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    can_delete: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    can_view_cost: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=_utcnow, onupdate=_utcnow
    )

    role: Mapped["TenantRole"] = relationship("TenantRole", back_populates="permissions")


class AddonCatalogItem(Base):
    """Katalog master fitur & add-on Niatra (tersedia maupun rencana pengembangan)."""

    __tablename__ = "addon_catalog_items"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    public_id: Mapped[str] = mapped_column(
        String(36), unique=True, nullable=False, default=generate_uuid, index=True
    )
    addon_code: Mapped[str] = mapped_column(String(60), unique=True, nullable=False, index=True)
    name: Mapped[str] = mapped_column(String(120), nullable=False)
    category: Mapped[str] = mapped_column(String(50), nullable=False, default="umum")
    availability_status: Mapped[str] = mapped_column(
        String(30), nullable=False, default="tersedia"
    )
    is_core: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    runtime_addon_code: Mapped[Optional[str]] = mapped_column(String(50), nullable=True)
    monthly_price: Mapped[Decimal] = mapped_column(
        Numeric(18, 2), nullable=False, default=Decimal("0.00")
    )
    summary: Mapped[str] = mapped_column(String(255), nullable=False, default="")
    description: Mapped[str] = mapped_column(Text, nullable=False, default="")
    sort_order: Mapped[int] = mapped_column(Integer, nullable=False, default=100)
    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=_utcnow, onupdate=_utcnow
    )


class SubscriptionPlan(Base):
    """Paket default langganan vendor Niatra (Basic, Bisnis, Tani & Budidaya)."""

    __tablename__ = "subscription_plans"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    public_id: Mapped[str] = mapped_column(
        String(36), unique=True, nullable=False, default=generate_uuid, index=True
    )
    plan_code: Mapped[str] = mapped_column(String(50), unique=True, nullable=False, index=True)
    name: Mapped[str] = mapped_column(String(120), nullable=False)
    badge_label: Mapped[str] = mapped_column(String(60), nullable=False, default="")
    description: Mapped[str] = mapped_column(Text, nullable=False, default="")
    monthly_price: Mapped[Decimal] = mapped_column(
        Numeric(18, 2), nullable=False, default=Decimal("0.00")
    )
    yearly_price: Mapped[Decimal] = mapped_column(
        Numeric(18, 2), nullable=False, default=Decimal("0.00")
    )
    default_max_branches: Mapped[int] = mapped_column(Integer, nullable=False, default=1)
    inherits_core: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    is_recommended: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    sort_order: Mapped[int] = mapped_column(Integer, nullable=False, default=10)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=_utcnow, onupdate=_utcnow
    )

    features: Mapped[List["SubscriptionPlanFeature"]] = relationship(
        "SubscriptionPlanFeature",
        back_populates="plan",
        cascade="all, delete-orphan",
        order_by="SubscriptionPlanFeature.sort_order",
    )


class SubscriptionPlanFeature(Base):
    """Pemetaan fitur/add-on di dalam tiap paket langganan vendor."""

    __tablename__ = "subscription_plan_features"
    __table_args__ = (
        UniqueConstraint("plan_id", "addon_code", name="uq_plan_feature_code"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    plan_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("subscription_plans.id", ondelete="CASCADE"), nullable=False, index=True
    )
    addon_code: Mapped[str] = mapped_column(String(60), nullable=False)
    feature_name: Mapped[str] = mapped_column(String(120), nullable=False)
    availability_status: Mapped[str] = mapped_column(
        String(30), nullable=False, default="tersedia"
    )
    is_inherited_core: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    note: Mapped[Optional[str]] = mapped_column(String(255), nullable=True)
    sort_order: Mapped[int] = mapped_column(Integer, nullable=False, default=100)

    plan: Mapped["SubscriptionPlan"] = relationship("SubscriptionPlan", back_populates="features")


class RentalPricingRule(Base):
    """Aturan variasi harga & ketentuan sewa per cakupan (mode, add-on, outlet, vendor) & durasi."""

    __tablename__ = "rental_pricing_rules"
    __table_args__ = (
        ForeignKeyConstraint(["tenant_id"], ["tenants.public_id"], ondelete="CASCADE"),
        UniqueConstraint(
            "scope_type",
            "scope_target",
            "duration_code",
            name="uq_rental_pricing_scope_duration",
        ),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    public_id: Mapped[str] = mapped_column(
        String(36), unique=True, nullable=False, default=generate_uuid, index=True
    )
    scope_type: Mapped[str] = mapped_column(String(20), nullable=False, index=True)
    scope_target: Mapped[str] = mapped_column(String(80), nullable=False, index=True)
    tenant_id: Mapped[Optional[str]] = mapped_column(String(36), nullable=True, index=True)
    rule_name: Mapped[str] = mapped_column(String(120), nullable=False)
    duration_code: Mapped[str] = mapped_column(String(30), nullable=False, default="1_month")
    duration_days: Mapped[int] = mapped_column(Integer, nullable=False, default=30)
    price_amount: Mapped[Decimal] = mapped_column(
        Numeric(18, 2), nullable=False, default=Decimal("0.00")
    )
    terms_note: Mapped[str] = mapped_column(Text, nullable=False, default="")
    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=_utcnow
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=_utcnow, onupdate=_utcnow
    )


class VendorRentalContract(TenantMixin, Base):
    """Riwayat penetapan paket sewa fleksibel per vendor/outlet beserta ketentuan & total Decimal(18,2)."""

    __tablename__ = "vendor_rental_contracts"
    __table_args__ = (
        ForeignKeyConstraint(["tenant_id"], ["tenants.public_id"], ondelete="CASCADE"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    branch_public_id: Mapped[Optional[str]] = mapped_column(String(36), nullable=True, index=True)
    plan_code: Mapped[str] = mapped_column(String(50), nullable=False)
    business_mode: Mapped[str] = mapped_column(String(32), nullable=False, default="koi_farm")
    addon_codes_json: Mapped[str] = mapped_column(Text, nullable=False, default="[]")
    duration_code: Mapped[str] = mapped_column(String(30), nullable=False, default="1_month")
    duration_days: Mapped[int] = mapped_column(Integer, nullable=False, default=30)
    start_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    end_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    base_plan_price: Mapped[Decimal] = mapped_column(
        Numeric(18, 2), nullable=False, default=Decimal("0.00")
    )
    mode_adjustment_price: Mapped[Decimal] = mapped_column(
        Numeric(18, 2), nullable=False, default=Decimal("0.00")
    )
    addons_total_price: Mapped[Decimal] = mapped_column(
        Numeric(18, 2), nullable=False, default=Decimal("0.00")
    )
    outlet_adjustment_price: Mapped[Decimal] = mapped_column(
        Numeric(18, 2), nullable=False, default=Decimal("0.00")
    )
    vendor_adjustment_price: Mapped[Decimal] = mapped_column(
        Numeric(18, 2), nullable=False, default=Decimal("0.00")
    )
    final_total_price: Mapped[Decimal] = mapped_column(
        Numeric(18, 2), nullable=False, default=Decimal("0.00")
    )
    terms_notes: Mapped[str] = mapped_column(Text, nullable=False, default="")
    status: Mapped[str] = mapped_column(String(20), nullable=False, default="AKTIF")
    created_by_user_id: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)


class TenantBillingPayment(TenantMixin, Base):
    """Catatan konfirmasi pembayaran sewa vendor/outlet (Decimal 18,2) yang mengaktifkan kembali akses."""

    __tablename__ = "tenant_billing_payments"
    __table_args__ = (
        ForeignKeyConstraint(["tenant_id"], ["tenants.public_id"], ondelete="CASCADE"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    branch_public_id: Mapped[Optional[str]] = mapped_column(String(36), nullable=True, index=True)
    plan_code: Mapped[str] = mapped_column(String(50), nullable=False, default="BASIC")
    duration_code: Mapped[str] = mapped_column(String(30), nullable=False, default="1_month")
    duration_days: Mapped[int] = mapped_column(Integer, nullable=False, default=30)
    amount_paid: Mapped[Decimal] = mapped_column(
        Numeric(18, 2), nullable=False, default=Decimal("0.00")
    )
    payment_method: Mapped[str] = mapped_column(String(40), nullable=False, default="transfer")
    payment_notes: Mapped[str] = mapped_column(Text, nullable=False, default="")
    period_start_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    period_end_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    confirmed_by_user_id: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)


class AddonPurchaseOrder(TenantMixin, Base):
    """Catatan pembelian / aktivasi Add-On per outlet/vendor dengan presisi Decimal(18,2)."""

    __tablename__ = "addon_purchase_orders"
    __table_args__ = (
        ForeignKeyConstraint(["tenant_id"], ["tenants.public_id"], ondelete="CASCADE"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    branch_public_id: Mapped[Optional[str]] = mapped_column(String(36), nullable=True, index=True)
    addon_code: Mapped[str] = mapped_column(String(60), nullable=False, index=True)
    runtime_addon_code: Mapped[Optional[str]] = mapped_column(String(50), nullable=True)
    addon_name: Mapped[str] = mapped_column(String(120), nullable=False)
    business_mode: Mapped[str] = mapped_column(String(32), nullable=False, default="koi_farm")
    duration_code: Mapped[str] = mapped_column(String(30), nullable=False, default="1_month")
    duration_days: Mapped[int] = mapped_column(Integer, nullable=False, default=30)
    unit_monthly_price: Mapped[Decimal] = mapped_column(
        Numeric(18, 2), nullable=False, default=Decimal("0.00")
    )
    total_price: Mapped[Decimal] = mapped_column(
        Numeric(18, 2), nullable=False, default=Decimal("0.00")
    )
    paid_amount: Mapped[Decimal] = mapped_column(
        Numeric(18, 2), nullable=False, default=Decimal("0.00")
    )
    payment_status: Mapped[str] = mapped_column(String(24), nullable=False, default="pending")
    payment_method: Mapped[str] = mapped_column(String(40), nullable=False, default="transfer")
    billing_channel: Mapped[Optional[str]] = mapped_column(String(40), nullable=True)
    product_ref: Mapped[Optional[str]] = mapped_column(String(120), nullable=True)
    external_tx_ref: Mapped[Optional[str]] = mapped_column(String(120), nullable=True)
    payment_notes: Mapped[str] = mapped_column(Text, nullable=False, default="")
    requested_start_date: Mapped[Optional[date]] = mapped_column(Date, nullable=True)
    verified_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    verified_by_user_id: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    verification_notes: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    activated_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    period_start_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    period_end_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    created_by_user_id: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    confirmed_by_user_id: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    client_request_id: Mapped[Optional[str]] = mapped_column(String(64), nullable=True, index=True)
