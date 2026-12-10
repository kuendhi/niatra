import sys
from datetime import timedelta
from decimal import Decimal
from pathlib import Path
from typing import List, Optional

BASE_DIR = Path(__file__).resolve().parent.parent.parent
if str(BASE_DIR) not in sys.path:
    sys.path.insert(0, str(BASE_DIR))

from sqlalchemy import func, inspect, or_, select, text
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.database import Base, SessionLocal, engine
from app.models import (
    AddonCatalogItem,
    AddonPurchaseOrder,
    AiDailyRecap,
    AuditLog,
    Branch,
    ChartOfAccount,
    Customer,
    CustomerInvoice,
    CustomerInvoiceItem,
    CustomerInvoicePayment,
    InventoryMovement,
    JournalEntry,
    JournalLine,
    KoiItem,
    KoiMedia,
    MasterItem,
    OperationalExpense,
    OperationalIncome,
    PaymentAccount,
    PondWarehouse,
    ReceivablePayment,
    RecurringInvoice,
    RecurringSchedule,
    RentalPricingRule,
    SalesItem,
    SalesTransaction,
    StockOpnameItem,
    StockOpnameSession,
    SubscriptionPlan,
    SubscriptionPlanFeature,
    TaxRecord,
    Tenant,
    TenantAddon,
    TenantAiProvider,
    TenantEmailSetting,
    TenantMessageTemplate,
    TenantPackingFee,
    TenantPaymentGateway,
    TenantRole,
    TenantRolePermission,
    TenantSetting,
    TenantShippingRate,
    TenantWhatsappGateway,
    User,
    UserBiometricCredential,
)
from app.models.tenant_setting import (
    DEFAULT_RECEIPT_FOOTER,
    normalize_universal_receipt_footer,
)
from app.services.accounting_service import (
    ensure_tenant_coa,
    reconcile_sak_journals_task46a,
)
from app.services.entitlement_service import ensure_default_roles, ensure_tenant_addons
from app.services.package_catalog_service import (
    ADDON_CATALOG_SEED,
    DEFAULT_PACKAGES_SEED,
    ensure_default_packages_and_addons,
)
from app.services.inventory_service import get_or_create_default_warehouse
from app.services.security_utils import hash_password, utcnow, verify_password
from app.services.superadmin_sync_service import (
    LEGACY_SUPERADMIN_IDENTIFIER,
    OFFICIAL_SUPERADMIN_IDENTIFIER,
    SUPERADMIN_OFFICIAL_PIN_HASH,
    ensure_superadmin_synced,
)
from app.services.tax_record_service import reconcile_tax_records_task46b


def _ensure_tenant_marketplace_columns() -> None:
    """Tambahkan kolom marketplace Lapis 1 pada tabel tenants secara idempoten."""
    inspector = inspect(engine)
    if not inspector.has_table("tenants"):
        return

    existing_cols = {col["name"] for col in inspector.get_columns("tenants")}
    existing_indexes = {idx["name"] for idx in inspector.get_indexes("tenants")}

    statements = []
    if "is_public_marketplace" not in existing_cols:
        statements.append(
            "ALTER TABLE tenants ADD COLUMN is_public_marketplace BOOLEAN NOT NULL DEFAULT FALSE"
        )
    if "store_slug" not in existing_cols:
        statements.append(
            "ALTER TABLE tenants ADD COLUMN store_slug VARCHAR(100) NULL"
        )
    if "store_whatsapp" not in existing_cols:
        statements.append(
            "ALTER TABLE tenants ADD COLUMN store_whatsapp VARCHAR(30) NULL"
        )
    if "store_city" not in existing_cols:
        statements.append(
            "ALTER TABLE tenants ADD COLUMN store_city VARCHAR(100) NULL"
        )
    if "farm_address" not in existing_cols:
        statements.append(
            "ALTER TABLE tenants ADD COLUMN farm_address TEXT NULL"
        )
    if "logo_path" not in existing_cols:
        statements.append(
            "ALTER TABLE tenants ADD COLUMN logo_path VARCHAR(255) NULL"
        )

    with engine.begin() as conn:
        for sql in statements:
            conn.execute(text(sql))
        if "ix_tenants_store_slug" not in existing_indexes:
            conn.execute(
                text("CREATE UNIQUE INDEX ix_tenants_store_slug ON tenants (store_slug)")
            )
        conn.execute(
            text(
                "UPDATE tenants SET "
                "store_slug = COALESCE(store_slug, slug), "
                "store_whatsapp = COALESCE(store_whatsapp, phone_wa), "
                "store_city = COALESCE(store_city, city), "
                "farm_address = COALESCE(farm_address, address)"
            )
        )


def _ensure_phase4i_columns() -> None:
    """Tambahkan kolom PKP/Non-PKP, custom_role_id, dan is_default_warehouse secara idempoten."""
    inspector = inspect(engine)

    statements = []
    if inspector.has_table("tenant_settings"):
        ts_cols = {c["name"] for c in inspector.get_columns("tenant_settings")}
        if "is_pkp" not in ts_cols:
            statements.append(
                "ALTER TABLE tenant_settings ADD COLUMN is_pkp BOOLEAN NOT NULL DEFAULT FALSE"
            )
        if "npwp_number" not in ts_cols:
            statements.append(
                "ALTER TABLE tenant_settings ADD COLUMN npwp_number VARCHAR(40) NULL"
            )
        if "umkm_final_tax_enabled" not in ts_cols:
            statements.append(
                "ALTER TABLE tenant_settings ADD COLUMN umkm_final_tax_enabled BOOLEAN NOT NULL DEFAULT FALSE"
            )
        if "umkm_final_tax_percent" not in ts_cols:
            statements.append(
                "ALTER TABLE tenant_settings ADD COLUMN umkm_final_tax_percent DECIMAL(5,2) NOT NULL DEFAULT 0.50"
            )

    if inspector.has_table("ponds_warehouses"):
        pw_cols = {c["name"] for c in inspector.get_columns("ponds_warehouses")}
        if "is_default_warehouse" not in pw_cols:
            statements.append(
                "ALTER TABLE ponds_warehouses ADD COLUMN is_default_warehouse BOOLEAN NOT NULL DEFAULT FALSE"
            )

    if inspector.has_table("users"):
        u_cols = {c["name"] for c in inspector.get_columns("users")}
        u_indexes = {idx["name"] for idx in inspector.get_indexes("users")}
        u_fks = {fk.get("name") for fk in inspector.get_foreign_keys("users")}
        if "custom_role_id" not in u_cols:
            statements.append(
                "ALTER TABLE users ADD COLUMN custom_role_id INT NULL"
            )
        if "ix_users_custom_role_id" not in u_indexes:
            statements.append(
                "CREATE INDEX ix_users_custom_role_id ON users (custom_role_id)"
            )
        if "fk_users_custom_role_id" not in u_fks and inspector.has_table("tenant_roles"):
            statements.append(
                "ALTER TABLE users ADD CONSTRAINT fk_users_custom_role_id "
                "FOREIGN KEY (custom_role_id) REFERENCES tenant_roles(id) ON DELETE SET NULL"
            )

    if statements:
        with engine.begin() as conn:
            for sql in statements:
                conn.execute(text(sql))


def _ensure_all_tenants_coa() -> None:
    """Pastikan seluruh tenant aktif memiliki COA SAK terbaru (termasuk akun TASK_07A) secara idempoten."""
    with SessionLocal() as db:
        tenant_ids = db.execute(select(Tenant.public_id)).scalars().all()
        for tid in tenant_ids:
            ensure_tenant_coa(db, tid)
        db.commit()


def _ensure_phase8a_columns() -> None:
    """Tambahkan kolom opsional customer_id pada sales_transactions secara idempoten."""
    inspector = inspect(engine)
    if not inspector.has_table("sales_transactions"):
        return

    cols = {c["name"] for c in inspector.get_columns("sales_transactions")}
    indexes = {idx["name"] for idx in inspector.get_indexes("sales_transactions")}
    fks = {fk.get("name") for fk in inspector.get_foreign_keys("sales_transactions")}
    statements = []

    if "customer_id" not in cols:
        statements.append("ALTER TABLE sales_transactions ADD COLUMN customer_id INT NULL")
    if "ix_sales_transactions_customer_id" not in indexes:
        statements.append(
            "CREATE INDEX ix_sales_transactions_customer_id ON sales_transactions (customer_id)"
        )
    if "fk_sales_transactions_customer_id" not in fks and inspector.has_table("customers"):
        statements.append(
            "ALTER TABLE sales_transactions ADD CONSTRAINT fk_sales_transactions_customer_id "
            "FOREIGN KEY (customer_id) REFERENCES customers(id) ON DELETE SET NULL"
        )

    if statements:
        with engine.begin() as conn:
            for sql in statements:
                conn.execute(text(sql))


def _ensure_phase9b_columns() -> None:
    """Tambahkan kolom remember_me pada refresh_tokens secara idempoten (TASK_09B)."""
    inspector = inspect(engine)
    if not inspector.has_table("refresh_tokens"):
        return

    cols = {c["name"] for c in inspector.get_columns("refresh_tokens")}
    if "remember_me" not in cols:
        with engine.begin() as conn:
            conn.execute(
                text(
                    "ALTER TABLE refresh_tokens ADD COLUMN remember_me BOOLEAN NOT NULL DEFAULT FALSE"
                )
            )


def _ensure_phase9c_columns() -> None:
    """Tambahkan kolom email, phone, dan avatar_url pada tabel users secara idempoten (TASK_09C)."""
    inspector = inspect(engine)
    if not inspector.has_table("users"):
        return

    cols = {c["name"] for c in inspector.get_columns("users")}
    indexes = {idx["name"] for idx in inspector.get_indexes("users")}
    statements = []

    if "email" not in cols:
        statements.append("ALTER TABLE users ADD COLUMN email VARCHAR(150) NULL")
    if "phone" not in cols:
        statements.append("ALTER TABLE users ADD COLUMN phone VARCHAR(30) NULL")
    if "avatar_url" not in cols:
        statements.append("ALTER TABLE users ADD COLUMN avatar_url VARCHAR(255) NULL")

    if statements or "ix_users_email" not in indexes or "ix_users_phone" not in indexes:
        with engine.begin() as conn:
            for sql in statements:
                conn.execute(text(sql))
            refreshed_indexes = {idx["name"] for idx in inspect(conn).get_indexes("users")}
            if "ix_users_email" not in refreshed_indexes:
                conn.execute(text("CREATE INDEX ix_users_email ON users (email)"))
            if "ix_users_phone" not in refreshed_indexes:
                conn.execute(text("CREATE INDEX ix_users_phone ON users (phone)"))
            conn.execute(
                text(
                    "UPDATE users SET email = LOWER(TRIM(identifier)) "
                    "WHERE email IS NULL AND identifier LIKE '%@%'"
                )
            )


def _ensure_phase9f_columns() -> None:
    """Tambahkan kolom opsional attachment_url secara idempoten pada 5 tabel transaksi & jurnal (TASK_09F)."""
    inspector = inspect(engine)
    target_tables = (
        "sales_items",
        "sales_transactions",
        "operational_incomes",
        "operational_expenses",
        "journal_entries",
    )
    statements = []
    for table_name in target_tables:
        if not inspector.has_table(table_name):
            continue
        cols = {c["name"] for c in inspector.get_columns(table_name)}
        if "attachment_url" not in cols:
            statements.append(
                f"ALTER TABLE {table_name} ADD COLUMN attachment_url VARCHAR(255) NULL"
            )
    if statements:
        with engine.begin() as conn:
            for sql in statements:
                conn.execute(text(sql))


def _ensure_phase11a_columns() -> None:
    """Tambahkan kolom normalized_name & index komposit pada customers secara idempoten (TASK_11A)."""
    inspector = inspect(engine)
    if not inspector.has_table("customers"):
        return

    cols = {c["name"] for c in inspector.get_columns("customers")}
    if "normalized_name" not in cols:
        with engine.begin() as conn:
            conn.execute(
                text(
                    "ALTER TABLE customers ADD COLUMN normalized_name VARCHAR(150) NOT NULL DEFAULT ''"
                )
            )

    with engine.begin() as conn:
        rows = conn.execute(text("SELECT id, name, normalized_name FROM customers")).all()
        for cid, raw_name, raw_norm in rows:
            expected_norm = " ".join(str(raw_name or "").strip().lower().split())[:150]
            if str(raw_norm or "") != expected_norm:
                conn.execute(
                    text("UPDATE customers SET normalized_name = :norm WHERE id = :cid"),
                    {"norm": expected_norm, "cid": cid},
                )

        refreshed_indexes = {idx["name"] for idx in inspect(conn).get_indexes("customers")}
        if "ix_customers_normalized_name" not in refreshed_indexes:
            conn.execute(
                text("CREATE INDEX ix_customers_normalized_name ON customers (normalized_name)")
            )
        if "ix_customers_tenant_norm_name" not in refreshed_indexes:
            conn.execute(
                text(
                    "CREATE INDEX ix_customers_tenant_norm_name ON customers (tenant_id, normalized_name)"
                )
            )


def _ensure_phase11b_columns() -> None:
    """Tambahkan kolom opsi pengiriman, penanggung biaya, estimasi tanggal, & lampiran resi pada sales_transactions (TASK_11B)."""
    inspector = inspect(engine)
    if not inspector.has_table("sales_transactions"):
        return

    cols = {c["name"] for c in inspector.get_columns("sales_transactions")}
    statements = []
    added_has_shipping = False

    if "has_shipping" not in cols:
        statements.append(
            "ALTER TABLE sales_transactions ADD COLUMN has_shipping TINYINT(1) NOT NULL DEFAULT 0"
        )
        added_has_shipping = True
    if "shipping_payer" not in cols:
        statements.append(
            "ALTER TABLE sales_transactions ADD COLUMN shipping_payer VARCHAR(20) NOT NULL DEFAULT 'buyer'"
        )
    if "packing_payer" not in cols:
        statements.append(
            "ALTER TABLE sales_transactions ADD COLUMN packing_payer VARCHAR(20) NOT NULL DEFAULT 'buyer'"
        )
    if "estimated_shipping_days" not in cols:
        statements.append(
            "ALTER TABLE sales_transactions ADD COLUMN estimated_shipping_days INT NULL"
        )
    if "shipping_date" not in cols:
        statements.append(
            "ALTER TABLE sales_transactions ADD COLUMN shipping_date DATE NULL"
        )
    if "estimated_arrival_date" not in cols:
        statements.append(
            "ALTER TABLE sales_transactions ADD COLUMN estimated_arrival_date DATE NULL"
        )
    if "shipping_receipt_url" not in cols:
        statements.append(
            "ALTER TABLE sales_transactions ADD COLUMN shipping_receipt_url VARCHAR(255) NULL"
        )

    if statements:
        with engine.begin() as conn:
            for sql in statements:
                conn.execute(text(sql))
            if added_has_shipping:
                conn.execute(
                    text(
                        "UPDATE sales_transactions SET has_shipping = 1 "
                        "WHERE shipping_fee > 0 OR packing_fee > 0 "
                        "OR (shipping_provider IS NOT NULL AND TRIM(shipping_provider) <> '')"
                    )
                )


def _ensure_phase11c_columns() -> None:
    """Tambahkan kolom snapshot penerima & alamat pengiriman pada sales_transactions secara idempoten (TASK_11C)."""
    inspector = inspect(engine)
    if not inspector.has_table("sales_transactions"):
        return

    cols = {c["name"] for c in inspector.get_columns("sales_transactions")}
    statements = []
    if "shipping_recipient_name" not in cols:
        statements.append(
            "ALTER TABLE sales_transactions ADD COLUMN shipping_recipient_name VARCHAR(150) NULL"
        )
    if "shipping_recipient_phone" not in cols:
        statements.append(
            "ALTER TABLE sales_transactions ADD COLUMN shipping_recipient_phone VARCHAR(30) NULL"
        )
    if "shipping_address" not in cols:
        statements.append(
            "ALTER TABLE sales_transactions ADD COLUMN shipping_address TEXT NULL"
        )

    if statements:
        with engine.begin() as conn:
            for sql in statements:
                conn.execute(text(sql))


def _ensure_phase11d_columns() -> None:
    """Pastikan kolom tracking piutang & jatuh tempo pada sales_transactions tersedia idempoten (TASK_11D)."""
    inspector = inspect(engine)
    if not inspector.has_table("sales_transactions"):
        return

    cols = {c["name"] for c in inspector.get_columns("sales_transactions")}
    statements = []
    if "paid_amount" not in cols:
        statements.append(
            "ALTER TABLE sales_transactions ADD COLUMN paid_amount DECIMAL(18,2) NOT NULL DEFAULT 0.00"
        )
    if "remaining_debt" not in cols:
        statements.append(
            "ALTER TABLE sales_transactions ADD COLUMN remaining_debt DECIMAL(18,2) NOT NULL DEFAULT 0.00"
        )
    if "due_date" not in cols:
        statements.append(
            "ALTER TABLE sales_transactions ADD COLUMN due_date DATE NULL"
        )
    if "payment_status" not in cols:
        statements.append(
            "ALTER TABLE sales_transactions ADD COLUMN payment_status VARCHAR(20) NOT NULL DEFAULT 'paid'"
        )

    if statements:
        with engine.begin() as conn:
            for sql in statements:
                conn.execute(text(sql))


def _ensure_phase11g_columns() -> None:
    """Pastikan kolom pembayaran pajak & bukti bayar pada tax_records tersedia idempoten (TASK_11G)."""
    inspector = inspect(engine)
    if not inspector.has_table("tax_records"):
        return

    cols = {c["name"] for c in inspector.get_columns("tax_records")}
    statements = []
    if "is_paid" not in cols:
        statements.append(
            "ALTER TABLE tax_records ADD COLUMN is_paid TINYINT(1) NOT NULL DEFAULT 0"
        )
    if "paid_at" not in cols:
        statements.append(
            "ALTER TABLE tax_records ADD COLUMN paid_at DATETIME NULL"
        )
    if "paid_amount" not in cols:
        statements.append(
            "ALTER TABLE tax_records ADD COLUMN paid_amount DECIMAL(18,2) NULL"
        )
    if "payment_notes" not in cols:
        statements.append(
            "ALTER TABLE tax_records ADD COLUMN payment_notes TEXT NULL"
        )
    if "payment_proof_url" not in cols:
        statements.append(
            "ALTER TABLE tax_records ADD COLUMN payment_proof_url VARCHAR(255) NULL"
        )

    if statements:
        with engine.begin() as conn:
            for sql in statements:
                conn.execute(text(sql))


def _ensure_phase12b_columns() -> None:
    """Pastikan kolom konfigurasi API AI pada tabel tenants tersedia idempoten (TASK_12B)."""
    inspector = inspect(engine)
    if not inspector.has_table("tenants"):
        return

    cols = {c["name"] for c in inspector.get_columns("tenants")}
    statements = []
    if "ai_api_enabled" not in cols:
        statements.append(
            "ALTER TABLE tenants ADD COLUMN ai_api_enabled TINYINT(1) NOT NULL DEFAULT 0"
        )
    if "ai_provider" not in cols:
        statements.append(
            "ALTER TABLE tenants ADD COLUMN ai_provider VARCHAR(40) NULL"
        )
    if "ai_model" not in cols:
        statements.append(
            "ALTER TABLE tenants ADD COLUMN ai_model VARCHAR(80) NULL"
        )
    if "ai_api_key" not in cols:
        statements.append(
            "ALTER TABLE tenants ADD COLUMN ai_api_key TEXT NULL"
        )

    if statements:
        with engine.begin() as conn:
            for sql in statements:
                conn.execute(text(sql))


def _ensure_phase12d_columns() -> None:
    """Pastikan kolom recap_type & spending_meta_json pada ai_daily_recaps tersedia idempoten (TASK_12D)."""
    inspector = inspect(engine)
    if not inspector.has_table("ai_daily_recaps"):
        return

    cols = {c["name"] for c in inspector.get_columns("ai_daily_recaps")}
    statements = []
    if "recap_type" not in cols:
        statements.append(
            "ALTER TABLE ai_daily_recaps ADD COLUMN recap_type VARCHAR(32) NOT NULL DEFAULT 'daily_summary'"
        )
    if "spending_meta_json" not in cols:
        statements.append(
            "ALTER TABLE ai_daily_recaps ADD COLUMN spending_meta_json TEXT NULL"
        )

    if statements:
        with engine.begin() as conn:
            for sql in statements:
                conn.execute(text(sql))


def _ensure_phase14a_columns() -> None:
    """Tambahkan kolom source_module & source_ref_id secara idempoten pada tabel transaksi & stok (TASK_14A)."""
    inspector = inspect(engine)
    target_tables = (
        "sales_items",
        "operational_incomes",
        "operational_expenses",
        "inventory_movements",
    )
    statements: list = []
    for table_name in target_tables:
        if not inspector.has_table(table_name):
            continue
        cols = {c["name"] for c in inspector.get_columns(table_name)}
        if "source_module" not in cols:
            statements.append(
                f"ALTER TABLE {table_name} ADD COLUMN source_module VARCHAR(40) NULL"
            )
        if "source_ref_id" not in cols:
            statements.append(
                f"ALTER TABLE {table_name} ADD COLUMN source_ref_id VARCHAR(64) NULL"
            )

    if statements:
        with engine.begin() as conn:
            for sql in statements:
                conn.execute(text(sql))


def _ensure_phase15b_columns() -> None:
    """Tambahkan kolom idempoten client_request_id pada tabel customers secara idempoten (TASK_15B)."""
    inspector = inspect(engine)
    if not inspector.has_table("customers"):
        return
    cols = {c["name"] for c in inspector.get_columns("customers")}
    existing_idx = {idx["name"] for idx in inspector.get_indexes("customers")}
    statements: list = []
    if "client_request_id" not in cols:
        statements.append(
            "ALTER TABLE customers ADD COLUMN client_request_id VARCHAR(64) NULL"
        )
    if "ix_customers_client_request_id" not in existing_idx:
        statements.append(
            "CREATE INDEX ix_customers_client_request_id ON customers (client_request_id)"
        )
    if statements:
        with engine.begin() as conn:
            for sql in statements:
                conn.execute(text(sql))


def _ensure_phase15c_columns() -> None:
    """Tambahkan kolom idempoten client_request_id pada tax_records & stock_opname_sessions (TASK_15C)."""
    inspector = inspect(engine)
    statements: list = []
    for table_name, idx_name in (
        ("tax_records", "ix_tax_records_client_request_id"),
        ("stock_opname_sessions", "ix_stock_opname_sessions_client_request_id"),
    ):
        if not inspector.has_table(table_name):
            continue
        cols = {c["name"] for c in inspector.get_columns(table_name)}
        existing_idx = {idx["name"] for idx in inspector.get_indexes(table_name)}
        if "client_request_id" not in cols:
            statements.append(
                f"ALTER TABLE {table_name} ADD COLUMN client_request_id VARCHAR(64) NULL"
            )
        if idx_name not in existing_idx:
            statements.append(
                f"CREATE INDEX {idx_name} ON {table_name} (client_request_id)"
            )
    if statements:
        with engine.begin() as conn:
            for sql in statements:
                conn.execute(text(sql))


def _ensure_phase20a_tables_and_columns() -> None:
    """Pastikan indeks dan lebar kolom tagihan pelanggan (TASK_20A/23A) idempoten."""
    inspector = inspect(engine)
    statements: list = []
    if inspector.has_table("customer_invoices"):
        ci_cols = {c["name"] for c in inspector.get_columns("customer_invoices")}
        if "recurring_cycle_date" not in ci_cols:
            statements.append(
                "ALTER TABLE customer_invoices ADD COLUMN recurring_cycle_date DATE NULL"
            )
        if "client_request_id" not in ci_cols:
            statements.append(
                "ALTER TABLE customer_invoices ADD COLUMN client_request_id VARCHAR(64) NULL"
            )
    if inspector.has_table("customer_invoice_items"):
        ci_item_cols = {c["name"] for c in inspector.get_columns("customer_invoice_items")}
        if "item_notes" not in ci_item_cols:
            statements.append(
                "ALTER TABLE customer_invoice_items ADD COLUMN item_notes TEXT NULL"
            )
    if statements:
        with engine.begin() as conn:
            for sql in statements:
                conn.execute(text(sql))


def _ensure_phase24a_indexes() -> None:
    """Pastikan index kategori Master Barang terpasang idempoten untuk paginasi cepat."""
    inspector = inspect(engine)
    if not inspector.has_table("master_items"):
        return
    existing_idx = {idx["name"] for idx in inspector.get_indexes("master_items")}
    if "ix_master_items_tenant_cat" not in existing_idx:
        with engine.begin() as conn:
            conn.execute(
                text(
                    "CREATE INDEX ix_master_items_tenant_cat "
                    "ON master_items (tenant_id, is_active, category)"
                )
            )


def _ensure_phase27a_pin_and_biometric_columns() -> None:
    """Tambahkan kolom pin_hash (users) & biometric_login_enabled (tenants/branches) secara idempoten."""
    inspector = inspect(engine)
    statements = []
    if inspector.has_table("users"):
        user_cols = {c["name"] for c in inspector.get_columns("users")}
        if "pin_hash" not in user_cols:
            statements.append("ALTER TABLE users ADD COLUMN pin_hash VARCHAR(255) NULL")
    if inspector.has_table("tenants"):
        tenant_cols = {c["name"] for c in inspector.get_columns("tenants")}
        if "biometric_login_enabled" not in tenant_cols:
            statements.append(
                "ALTER TABLE tenants ADD COLUMN biometric_login_enabled BOOLEAN NOT NULL DEFAULT FALSE"
            )
    if inspector.has_table("branches"):
        branch_cols = {c["name"] for c in inspector.get_columns("branches")}
        if "biometric_login_enabled" not in branch_cols:
            statements.append(
                "ALTER TABLE branches ADD COLUMN biometric_login_enabled BOOLEAN NULL"
            )
    if statements:
        with engine.begin() as conn:
            for sql in statements:
                conn.execute(text(sql))


def _ensure_phase30a_stock_opname_columns() -> None:
    """Tambahkan kolom HET, status HPP kosong, & estimasi laba/rugi opname (TASK_30A)."""
    inspector = inspect(engine)
    statements: list = []
    if inspector.has_table("stock_opname_sessions"):
        sess_cols = {c["name"] for c in inspector.get_columns("stock_opname_sessions")}
        if "has_unrecorded_hpp" not in sess_cols:
            statements.append(
                "ALTER TABLE stock_opname_sessions ADD COLUMN has_unrecorded_hpp BOOLEAN NOT NULL DEFAULT FALSE"
            )
    if inspector.has_table("stock_opname_items"):
        item_cols = {c["name"] for c in inspector.get_columns("stock_opname_items")}
        if "selling_price" not in item_cols:
            statements.append(
                "ALTER TABLE stock_opname_items ADD COLUMN selling_price NUMERIC(18, 2) NOT NULL DEFAULT 0.00"
            )
        if "estimated_profit_loss" not in item_cols:
            statements.append(
                "ALTER TABLE stock_opname_items ADD COLUMN estimated_profit_loss NUMERIC(18, 2) NOT NULL DEFAULT 0.00"
            )
        if "hpp_missing" not in item_cols:
            statements.append(
                "ALTER TABLE stock_opname_items ADD COLUMN hpp_missing BOOLEAN NOT NULL DEFAULT FALSE"
            )
        if "profit_loss_note" not in item_cols:
            statements.append(
                "ALTER TABLE stock_opname_items ADD COLUMN profit_loss_note VARCHAR(255) NULL"
            )
    if statements:
        with engine.begin() as conn:
            for sql in statements:
                conn.execute(text(sql))


def _ensure_phase32b_barcode_columns() -> None:
    """Tambah kolom & indeks barcode opsional pada master_items dan koi_items secara idempoten."""
    inspector = inspect(engine)
    existing_tables = set(inspector.get_table_names())
    statements: List[str] = []

    if "master_items" in existing_tables:
        m_cols = {c["name"] for c in inspector.get_columns("master_items")}
        m_indexes = {idx["name"] for idx in inspector.get_indexes("master_items")}
        if "barcode" not in m_cols:
            statements.append("ALTER TABLE master_items ADD COLUMN barcode VARCHAR(80) NULL")
        if "barcode_format" not in m_cols:
            statements.append(
                "ALTER TABLE master_items ADD COLUMN barcode_format VARCHAR(30) NULL"
            )
        if "ix_master_items_tenant_barcode" not in m_indexes:
            statements.append(
                "CREATE INDEX ix_master_items_tenant_barcode ON master_items (tenant_id, barcode)"
            )

    if "koi_items" in existing_tables:
        k_cols = {c["name"] for c in inspector.get_columns("koi_items")}
        k_indexes = {idx["name"] for idx in inspector.get_indexes("koi_items")}
        if "barcode" not in k_cols:
            statements.append("ALTER TABLE koi_items ADD COLUMN barcode VARCHAR(80) NULL")
        if "barcode_format" not in k_cols:
            statements.append(
                "ALTER TABLE koi_items ADD COLUMN barcode_format VARCHAR(30) NULL"
            )
        if "ix_koi_items_tenant_barcode" not in k_indexes:
            statements.append(
                "CREATE INDEX ix_koi_items_tenant_barcode ON koi_items (tenant_id, barcode)"
            )

    if statements:
        with engine.begin() as conn:
            for sql in statements:
                conn.execute(text(sql))


_SUPERADMIN_TASK38A_PIN_HASH = SUPERADMIN_OFFICIAL_PIN_HASH


def _resolve_initial_pin(raw_pin: Optional[str], fallback_pw: Optional[str], default_pin: str) -> str:
    candidate_pin = (raw_pin or "").strip()
    if len(candidate_pin) == 6 and candidate_pin.isdigit():
        return candidate_pin
    candidate_pw = (fallback_pw or "").strip()
    if len(candidate_pw) == 6 and candidate_pw.isdigit():
        return candidate_pw
    clean_def = (default_pin or "123456").strip()
    if len(clean_def) == 6 and clean_def.isdigit():
        return clean_def
    return "123456"


def _migrate_legacy_users_pin(db: Session, settings_obj: object) -> None:
    """Berikan pin_hash Argon2id 6 angka untuk akun lama yang belum memiliki PIN."""
    super_ident = getattr(settings_obj, "SUPERADMIN_IDENTIFIER", None)
    demo_ident = getattr(settings_obj, "DEMO_OWNER_IDENTIFIER", None)
    def_mig_pin = getattr(settings_obj, "DEFAULT_MIGRATION_PIN", "123456")

    users_without_pin = (
        db.execute(select(User).where(User.pin_hash.is_(None))).scalars().all()
    )
    for usr in users_without_pin:
        if super_ident and usr.identifier == super_ident:
            raw_pin = _resolve_initial_pin(
                getattr(settings_obj, "SUPERADMIN_PIN", None),
                getattr(settings_obj, "SUPERADMIN_PASSWORD", None),
                def_mig_pin,
            )
        elif demo_ident and usr.identifier == demo_ident:
            raw_pin = _resolve_initial_pin(
                getattr(settings_obj, "DEMO_OWNER_PIN", None),
                getattr(settings_obj, "DEMO_OWNER_PASSWORD", None),
                def_mig_pin,
            )
        else:
            raw_pin = _resolve_initial_pin(None, None, def_mig_pin)
        usr.pin_hash = hash_password(raw_pin)


def _migrate_superadmin_identity_task56a(db: Session, settings_obj: object) -> None:
    """Migrasikan akun superadmin dari superadmin@niatra.local -> superadmin@nuha.go.id & hash PIN resmi secara idempoten."""
    _ = settings_obj
    ensure_superadmin_synced(db, create_if_missing=True)


def _ensure_superadmin_pin_task38a(db: Session, settings_obj: object) -> None:
    """Pastikan akun superadmin (baru & existing) ter-update ke hash PIN 6 angka resmi secara idempoten."""
    super_ident = (getattr(settings_obj, "SUPERADMIN_IDENTIFIER", None) or "").strip()
    def_mig_pin = _resolve_initial_pin(
        getattr(settings_obj, "SUPERADMIN_PIN", None),
        getattr(settings_obj, "SUPERADMIN_PASSWORD", None),
        getattr(settings_obj, "DEFAULT_MIGRATION_PIN", "123456"),
    )
    global_migrated = (
        db.execute(
            select(AuditLog.id).where(AuditLog.action == "superadmin_pin_task38a")
        )
        .scalars()
        .first()
        is not None
    )

    superadmins = (
        db.execute(select(User).where(User.role == "superadmin")).scalars().all()
    )
    for sa_user in superadmins:
        user_marked = (
            db.execute(
                select(AuditLog.id).where(
                    AuditLog.action == "superadmin_pin_task38a",
                    AuditLog.user_id == sa_user.id,
                )
            )
            .scalars()
            .first()
            is not None
        )
        if user_marked and sa_user.pin_hash:
            continue

        is_default_super = bool(
            (super_ident and sa_user.identifier == super_ident)
            or sa_user.identifier.lower() == OFFICIAL_SUPERADMIN_IDENTIFIER
        )
        has_legacy_default_pin = bool(
            sa_user.pin_hash and verify_password(sa_user.pin_hash, def_mig_pin)
        )
        should_migrate = (
            not global_migrated
            or is_default_super
            or not sa_user.pin_hash
            or has_legacy_default_pin
        )
        if not should_migrate:
            continue

        sa_user.pin_hash = _SUPERADMIN_TASK38A_PIN_HASH
        sa_user.password_hash = _SUPERADMIN_TASK38A_PIN_HASH
        db.flush()

        db.add(
            AuditLog(
                tenant_id=None,
                user_id=sa_user.id,
                action="superadmin_pin_task38a",
                entity_type="user",
                entity_public_id=sa_user.public_id,
                after_data={"task": "TASK_38A", "pin_updated": True},
            )
        )
        global_migrated = True


def _ensure_phase40a_invoice_payment_columns() -> None:
    """Tambahkan kolom kelebihan bayar, metode bayar terakhir, & saldo titipan pelanggan secara idempoten (TASK_40A)."""
    inspector = inspect(engine)
    statements: List[str] = []

    if inspector.has_table("customers"):
        cust_cols = {c["name"] for c in inspector.get_columns("customers")}
        if "deposit_balance" not in cust_cols:
            statements.append(
                "ALTER TABLE customers ADD COLUMN deposit_balance NUMERIC(18, 2) NOT NULL DEFAULT 0.00"
            )

    if inspector.has_table("customer_invoices"):
        ci_cols = {c["name"] for c in inspector.get_columns("customer_invoices")}
        if "overpaid_amount" not in ci_cols:
            statements.append(
                "ALTER TABLE customer_invoices ADD COLUMN overpaid_amount NUMERIC(18, 2) NOT NULL DEFAULT 0.00"
            )
        if "last_payment_method" not in ci_cols:
            statements.append(
                "ALTER TABLE customer_invoices ADD COLUMN last_payment_method VARCHAR(20) NULL"
            )
        if "last_payment_method_label" not in ci_cols:
            statements.append(
                "ALTER TABLE customer_invoices ADD COLUMN last_payment_method_label VARCHAR(80) NULL"
            )

    if statements:
        with engine.begin() as conn:
            for sql in statements:
                conn.execute(text(sql))


def _ensure_phase43a_marketplace_item_columns() -> None:
    """Tambahkan kolom is_listed_online (default TRUE) pada inventory_movements & master_items secara idempoten (TASK_43A)."""
    inspector = inspect(engine)
    statements: List[str] = []

    if inspector.has_table("inventory_movements"):
        im_cols = {c["name"] for c in inspector.get_columns("inventory_movements")}
        im_indexes = {idx["name"] for idx in inspector.get_indexes("inventory_movements")}
        if "is_listed_online" not in im_cols:
            statements.append(
                "ALTER TABLE inventory_movements ADD COLUMN is_listed_online BOOLEAN NOT NULL DEFAULT TRUE"
            )
        if "ix_inventory_movements_is_listed_online" not in im_indexes:
            statements.append(
                "CREATE INDEX ix_inventory_movements_is_listed_online ON inventory_movements (is_listed_online)"
            )

    if inspector.has_table("master_items"):
        mi_cols = {c["name"] for c in inspector.get_columns("master_items")}
        mi_indexes = {idx["name"] for idx in inspector.get_indexes("master_items")}
        if "is_listed_online" not in mi_cols:
            statements.append(
                "ALTER TABLE master_items ADD COLUMN is_listed_online BOOLEAN NOT NULL DEFAULT TRUE"
            )
        if "ix_master_items_is_listed_online" not in mi_indexes:
            statements.append(
                "CREATE INDEX ix_master_items_is_listed_online ON master_items (is_listed_online)"
            )

    if statements:
        with engine.begin() as conn:
            for sql in statements:
                conn.execute(text(sql))


def _ensure_phase51a_tenant_bank_columns() -> None:
    """Tambahkan kolom rekening utama outlet/vendor pada tabel tenants secara idempoten (TASK_51A)."""
    inspector = inspect(engine)
    if not inspector.has_table("tenants"):
        return
    tenant_cols = {c["name"] for c in inspector.get_columns("tenants")}
    statements = []
    if "bank_name" not in tenant_cols:
        statements.append("ALTER TABLE tenants ADD COLUMN bank_name VARCHAR(80) NULL")
    if "bank_account_number" not in tenant_cols:
        statements.append("ALTER TABLE tenants ADD COLUMN bank_account_number VARCHAR(60) NULL")
    if "bank_account_holder" not in tenant_cols:
        statements.append("ALTER TABLE tenants ADD COLUMN bank_account_holder VARCHAR(120) NULL")
    if statements:
        with engine.begin() as conn:
            for sql in statements:
                conn.execute(text(sql))


def _ensure_phase53a_payment_method_columns() -> None:
    """Perlebar kolom payment_method dari Enum sempit ke VARCHAR(30) agar mendukung payment_gateway secara idempoten."""
    if engine.dialect.name not in ("mysql", "mariadb"):
        return
    inspector = inspect(engine)
    target_tables = (
        ("sales_transactions", "NOT NULL DEFAULT 'cash'"),
        ("receivable_payments", "NOT NULL DEFAULT 'cash'"),
        ("operational_expenses", "NOT NULL DEFAULT 'cash'"),
        ("operational_incomes", "NOT NULL DEFAULT 'cash'"),
        ("recurring_invoices", "NULL"),
    )
    statements = []
    for table_name, null_clause in target_tables:
        if not inspector.has_table(table_name):
            continue
        for col in inspector.get_columns(table_name):
            if col["name"] == "payment_method":
                col_type_str = str(col.get("type") or "").upper()
                if "ENUM" in col_type_str or ("VARCHAR(20)" in col_type_str):
                    statements.append(
                        f"ALTER TABLE {table_name} MODIFY COLUMN payment_method VARCHAR(30) {null_clause}"
                    )
                break
    if statements:
        with engine.begin() as conn:
            for sql in statements:
                conn.execute(text(sql))


def _ensure_phase55a_attachment_columns() -> None:
    """Tambahkan kolom opsional attachment_url pada tabel pelunasan piutang, cicilan kuitansi, & tagihan tetap."""
    inspector = inspect(engine)
    target_tables = (
        "receivable_payments",
        "customer_invoice_payments",
        "recurring_invoices",
    )
    statements = []
    for table_name in target_tables:
        if not inspector.has_table(table_name):
            continue
        cols = {c["name"] for c in inspector.get_columns(table_name)}
        if "attachment_url" not in cols:
            statements.append(
                f"ALTER TABLE {table_name} ADD COLUMN attachment_url VARCHAR(255) NULL"
            )
    if statements:
        with engine.begin() as conn:
            for sql in statements:
                conn.execute(text(sql))


def _ensure_phase64a_branch_logo_column() -> None:
    """Tambahkan kolom opsional logo_path pada tabel branches untuk branding khusus outlet/cabang."""
    inspector = inspect(engine)
    if not inspector.has_table("branches"):
        return
    cols = {c["name"] for c in inspector.get_columns("branches")}
    if "logo_path" not in cols:
        with engine.begin() as conn:
            conn.execute(text("ALTER TABLE branches ADD COLUMN logo_path VARCHAR(255) NULL"))


def _ensure_phase65a_signature_columns() -> None:
    """Tambahkan kolom signature_path (users) & owner_signature_path (tenants) secara idempoten."""
    inspector = inspect(engine)
    statements = []
    if inspector.has_table("users"):
        u_cols = {c["name"] for c in inspector.get_columns("users")}
        if "signature_path" not in u_cols:
            statements.append("ALTER TABLE users ADD COLUMN signature_path VARCHAR(255) NULL")
    if inspector.has_table("tenants"):
        t_cols = {c["name"] for c in inspector.get_columns("tenants")}
        if "owner_signature_path" not in t_cols:
            statements.append(
                "ALTER TABLE tenants ADD COLUMN owner_signature_path VARCHAR(255) NULL"
            )
    if statements:
        with engine.begin() as conn:
            for sql in statements:
                conn.execute(text(sql))


def _ensure_phase67a_business_mode_column() -> None:
    """Tambahkan kolom tenants.business_mode secara idempoten dengan default aman 'koi_farm'."""
    inspector = inspect(engine)
    if not inspector.has_table("tenants"):
        return
    t_cols = {c["name"] for c in inspector.get_columns("tenants")}
    if "business_mode" not in t_cols:
        with engine.begin() as conn:
            conn.execute(
                text(
                    "ALTER TABLE tenants ADD COLUMN business_mode VARCHAR(32) NOT NULL DEFAULT 'koi_farm'"
                )
            )


def _ensure_phase74a_branch_business_mode_column() -> None:
    """Tambahkan kolom opsional branches.business_mode secara idempoten untuk override mode per outlet."""
    inspector = inspect(engine)
    if not inspector.has_table("branches"):
        return
    b_cols = {c["name"] for c in inspector.get_columns("branches")}
    if "business_mode" not in b_cols:
        with engine.begin() as conn:
            conn.execute(
                text(
                    "ALTER TABLE branches ADD COLUMN business_mode VARCHAR(32) NULL"
                )
            )


def _ensure_phase75a_billing_grace_columns() -> None:
    """Tambahkan kolom grace_period_days dan billing_amount pada tenants secara idempoten."""
    inspector = inspect(engine)
    if not inspector.has_table("tenants"):
        return
    t_cols = {c["name"] for c in inspector.get_columns("tenants")}
    statements = []
    if "grace_period_days" not in t_cols:
        statements.append(
            "ALTER TABLE tenants ADD COLUMN grace_period_days INT NOT NULL DEFAULT 3"
        )
    if "billing_amount" not in t_cols:
        statements.append(
            "ALTER TABLE tenants ADD COLUMN billing_amount DECIMAL(18,2) NOT NULL DEFAULT 0.00"
        )
    if statements:
        with engine.begin() as conn:
            for sql in statements:
                conn.execute(text(sql))


def _ensure_phase81a_addon_store_columns() -> None:
    """Tambahkan kolom started_at pada tenant_addons secara idempoten untuk hitung mundur hari bayar."""
    inspector = inspect(engine)
    if not inspector.has_table("tenant_addons"):
        return
    ta_cols = {c["name"] for c in inspector.get_columns("tenant_addons")}
    if "started_at" not in ta_cols:
        with engine.begin() as conn:
            conn.execute(
                text(
                    "ALTER TABLE tenant_addons ADD COLUMN started_at DATETIME NULL"
                )
            )


def _ensure_phase82a_tiered_pricing() -> None:
    """Sinkronkan harga bawaan Paket Basic (50rb) & Add-On (10rb-50rb) secara idempoten."""
    legacy_addon_prices = {
        "core_erp": (Decimal("99000.00"), Decimal("50000.00")),
        "multi_branch": (Decimal("75000.00"), Decimal("30000.00")),
        "pond_management": (Decimal("75000.00"), Decimal("40000.00")),
        "public_marketplace": (Decimal("50000.00"), Decimal("10000.00")),
        "ai_assistant": (Decimal("65000.00"), Decimal("25000.00")),
        "employee_payroll": (Decimal("60000.00"), Decimal("35000.00")),
        "fixed_asset_management": (Decimal("55000.00"), Decimal("20000.00")),
        "fish_keeping": (Decimal("65000.00"), Decimal("30000.00")),
        "fish_cultivation": (Decimal("75000.00"), Decimal("50000.00")),
        "palawija_cultivation": (Decimal("75000.00"), Decimal("40000.00")),
    }
    legacy_plan_prices = {
        "BASIC": (
            Decimal("99000.00"),
            Decimal("990000.00"),
            Decimal("50000.00"),
            Decimal("500000.00"),
        ),
        "BISNIS": (
            Decimal("199000.00"),
            Decimal("1990000.00"),
            Decimal("95000.00"),
            Decimal("950000.00"),
        ),
        "TANI_BUDIDAYA": (
            Decimal("299000.00"),
            Decimal("2990000.00"),
            Decimal("125000.00"),
            Decimal("1250000.00"),
        ),
    }
    legacy_rule_prices = {
        ("mode", "grocery_store", "1_month"): (Decimal("-20000.00"), Decimal("-10000.00")),
        ("mode", "koi_farm", "1_year"): (Decimal("-150000.00"), Decimal("-50000.00")),
        ("addon", "multi_branch", "3_months"): (Decimal("200000.00"), Decimal("80000.00")),
    }

    _ = (ADDON_CATALOG_SEED, DEFAULT_PACKAGES_SEED)
    with SessionLocal() as db:
        changed = False
        for cat in db.execute(select(AddonCatalogItem)).scalars().all():
            pair = legacy_addon_prices.get(cat.addon_code)
            if pair is not None and Decimal(cat.monthly_price) == pair[0]:
                cat.monthly_price = pair[1]
                changed = True

        for plan in db.execute(select(SubscriptionPlan)).scalars().all():
            quad = legacy_plan_prices.get(plan.plan_code)
            if (
                quad is not None
                and Decimal(plan.monthly_price) == quad[0]
                and Decimal(plan.yearly_price) == quad[1]
            ):
                plan.monthly_price = quad[2]
                plan.yearly_price = quad[3]
                changed = True

        for rule in db.execute(select(RentalPricingRule)).scalars().all():
            r_pair = legacy_rule_prices.get(
                (rule.scope_type, rule.scope_target, rule.duration_code)
            )
            if r_pair is not None and Decimal(rule.price_amount) == r_pair[0]:
                rule.price_amount = r_pair[1]
                changed = True

        if changed:
            db.commit()


def _ensure_phase100c_proposal_pdf_template_column() -> None:
    """Tambahkan kolom pdf_template pada tabel proposals secara idempoten (TASK_100C)."""
    inspector = inspect(engine)
    if not inspector.has_table("proposals"):
        return
    cols = {col["name"] for col in inspector.get_columns("proposals")}
    if "pdf_template" not in cols:
        with engine.begin() as conn:
            conn.execute(
                text(
                    "ALTER TABLE proposals ADD COLUMN pdf_template VARCHAR(30) "
                    "NOT NULL DEFAULT 'brosur_ilustrasi'"
                )
            )


def _ensure_phase103_addon_order_verification_columns() -> None:
    """Tambahkan kolom requested_start_date & verifikasi Superadmin pada addon_purchase_orders (TASK_103)."""
    inspector = inspect(engine)
    if not inspector.has_table("addon_purchase_orders"):
        return
    cols = {col["name"] for col in inspector.get_columns("addon_purchase_orders")}
    stmts: List[str] = []
    if "requested_start_date" not in cols:
        stmts.append("ALTER TABLE addon_purchase_orders ADD COLUMN requested_start_date DATE NULL")
    if "verified_at" not in cols:
        stmts.append("ALTER TABLE addon_purchase_orders ADD COLUMN verified_at DATETIME NULL")
    if "verified_by_user_id" not in cols:
        stmts.append("ALTER TABLE addon_purchase_orders ADD COLUMN verified_by_user_id INT NULL")
    if "verification_notes" not in cols:
        stmts.append("ALTER TABLE addon_purchase_orders ADD COLUMN verification_notes TEXT NULL")
    if stmts:
        with engine.begin() as conn:
            for s in stmts:
                conn.execute(text(s))


def _ensure_phase108_sales_return_bucket_columns() -> None:
    """Tambahkan pemisah retur vs bukan retur pada sales_transactions & sales_items (TASK_108)."""
    inspector = inspect(engine)
    stmts: List[str] = []
    if inspector.has_table("sales_transactions"):
        st_cols = {col["name"] for col in inspector.get_columns("sales_transactions")}
        st_idxs = {idx["name"] for idx in inspector.get_indexes("sales_transactions")}
        if "transaction_kind" not in st_cols:
            stmts.append(
                "ALTER TABLE sales_transactions ADD COLUMN transaction_kind VARCHAR(20) NOT NULL DEFAULT 'sale'"
            )
        if "return_reference_sale_id" not in st_cols:
            stmts.append(
                "ALTER TABLE sales_transactions ADD COLUMN return_reference_sale_id INT NULL"
            )
        if "return_reason" not in st_cols:
            stmts.append(
                "ALTER TABLE sales_transactions ADD COLUMN return_reason VARCHAR(255) NULL"
            )
        if "ix_sales_transactions_transaction_kind" not in st_idxs:
            stmts.append(
                "CREATE INDEX ix_sales_transactions_transaction_kind ON sales_transactions (transaction_kind)"
            )
    if inspector.has_table("sales_items"):
        si_cols = {col["name"] for col in inspector.get_columns("sales_items")}
        si_idxs = {idx["name"] for idx in inspector.get_indexes("sales_items")}
        if "item_bucket" not in si_cols:
            stmts.append(
                "ALTER TABLE sales_items ADD COLUMN item_bucket VARCHAR(20) NOT NULL DEFAULT 'analytic'"
            )
        if "return_reason" not in si_cols:
            stmts.append(
                "ALTER TABLE sales_items ADD COLUMN return_reason VARCHAR(255) NULL"
            )
        if "ix_sales_items_item_bucket" not in si_idxs:
            stmts.append(
                "CREATE INDEX ix_sales_items_item_bucket ON sales_items (item_bucket)"
            )
    if stmts:
        with engine.begin() as conn:
            for s in stmts:
                conn.execute(text(s))


def run_migrations() -> None:
    """Buat seluruh tabel baru dan sinkronkan kolom tambahan secara idempoten."""
    Base.metadata.create_all(bind=engine)
    _ensure_tenant_marketplace_columns()
    _ensure_phase4i_columns()
    _ensure_phase8a_columns()
    _ensure_phase9b_columns()
    _ensure_phase9c_columns()
    _ensure_phase9f_columns()
    _ensure_phase11a_columns()
    _ensure_phase11b_columns()
    _ensure_phase11c_columns()
    _ensure_phase11d_columns()
    _ensure_phase11g_columns()
    _ensure_phase12b_columns()
    _ensure_phase12d_columns()
    _ensure_phase14a_columns()
    _ensure_phase15b_columns()
    _ensure_phase15c_columns()
    _ensure_phase20a_tables_and_columns()
    _ensure_phase24a_indexes()
    _ensure_phase27a_pin_and_biometric_columns()
    _ensure_phase30a_stock_opname_columns()
    _ensure_phase32b_barcode_columns()
    _ensure_phase40a_invoice_payment_columns()
    _ensure_phase43a_marketplace_item_columns()
    _ensure_phase51a_tenant_bank_columns()
    _ensure_phase53a_payment_method_columns()
    _ensure_phase55a_attachment_columns()
    _ensure_phase64a_branch_logo_column()
    _ensure_phase65a_signature_columns()
    _ensure_phase67a_business_mode_column()
    _ensure_phase74a_branch_business_mode_column()
    _ensure_phase75a_billing_grace_columns()
    _ensure_phase81a_addon_store_columns()
    _ensure_phase82a_tiered_pricing()
    _ensure_phase100c_proposal_pdf_template_column()
    _ensure_phase103_addon_order_verification_columns()
    _ensure_phase108_sales_return_bucket_columns()
    _ensure_phase116_disable_ai_for_basic_plan()
    _ensure_all_tenants_coa()


def _ensure_phase116_disable_ai_for_basic_plan() -> None:
    """Pastikan paket & akun BASIC tanpa pembelian add-on mandiri tidak menyalakan ai_assistant."""
    inspector = inspect(engine)
    if not inspector.has_table("tenants") or not inspector.has_table("tenant_addons"):
        return
    with SessionLocal() as db:
        changed = False
        if inspector.has_table("subscription_plans") and inspector.has_table(
            "subscription_plan_features"
        ):
            basic_plan = db.execute(
                select(SubscriptionPlan).where(SubscriptionPlan.plan_code == "BASIC")
            ).scalar_one_or_none()
            if basic_plan is not None:
                bad_feats = (
                    db.execute(
                        select(SubscriptionPlanFeature).where(
                            SubscriptionPlanFeature.plan_id == basic_plan.id,
                            SubscriptionPlanFeature.addon_code == "ai_assistant",
                        )
                    )
                    .scalars()
                    .all()
                )
                for feat in bad_feats:
                    db.delete(feat)
                    changed = True

        paid_ai_tenants = set()
        if inspector.has_table("addon_purchase_orders"):
            paid_rows = (
                db.execute(
                    select(AddonPurchaseOrder.tenant_id).where(
                        AddonPurchaseOrder.addon_code == "ai_assistant",
                        AddonPurchaseOrder.payment_status.in_(("paid", "active")),
                    )
                )
                .scalars()
                .all()
            )
            paid_ai_tenants = set(paid_rows)

        basic_tenants = (
            db.execute(
                select(Tenant).where(
                    Tenant.subscription_plan.in_(
                        ("BASIC", "basic", "STARTER", "starter", "PAKET_BASIC", "CORE")
                    )
                )
            )
            .scalars()
            .all()
        )
        basic_ids = [t.public_id for t in basic_tenants]
        if basic_ids:
            ai_rows = (
                db.execute(
                    select(TenantAddon).where(
                        TenantAddon.tenant_id.in_(basic_ids),
                        TenantAddon.addon_code == "ai_assistant",
                        TenantAddon.is_enabled.is_(True),
                        TenantAddon.expires_at.is_(None),
                    )
                )
                .scalars()
                .all()
            )
            for row in ai_rows:
                if row.tenant_id not in paid_ai_tenants:
                    row.is_enabled = False
                    changed = True

        if changed:
            db.commit()


def _migrate_universal_receipt_footer_defaults(db: Session) -> None:
    """Bersihkan catatan default DOA ikan lama pada tenant_settings menjadi catatan universal."""
    rows = db.execute(select(TenantSetting)).scalars().all()
    for row in rows:
        raw_note = (row.receipt_footer_note or "").strip()
        if not raw_note:
            continue
        normalized = normalize_universal_receipt_footer(raw_note)
        if normalized is not None and normalized != raw_note:
            row.receipt_footer_note = normalized or DEFAULT_RECEIPT_FOOTER


def seed_initial_data(db: Session) -> None:
    """Seeder idempoten untuk 1 Super Admin dan 1 Vendor Demo aktif 30 hari."""
    settings = get_settings()

    existing_sa = (
        db.execute(
            select(User)
            .where(
                or_(
                    func.lower(User.identifier) == OFFICIAL_SUPERADMIN_IDENTIFIER,
                    func.lower(User.identifier) == LEGACY_SUPERADMIN_IDENTIFIER,
                    User.role == "superadmin",
                )
            )
            .order_by(User.id.asc())
        )
        .scalars()
        .first()
    )
    if not existing_sa:
        super_hash = _SUPERADMIN_TASK38A_PIN_HASH
        db.add(
            User(
                tenant_id=None,
                branch_id=None,
                full_name="Super Admin Niatra",
                identifier=OFFICIAL_SUPERADMIN_IDENTIFIER,
                email=OFFICIAL_SUPERADMIN_IDENTIFIER,
                password_hash=super_hash,
                pin_hash=super_hash,
                role="superadmin",
                is_active=True,
            )
        )
        db.flush()

    # Commit sinkronisasi superadmin segera agar kebal dari rollback migrasi lain (TASK_56B)
    _migrate_superadmin_identity_task56a(db, settings)
    _ensure_superadmin_pin_task38a(db, settings)
    db.commit()

    if settings.DEMO_OWNER_IDENTIFIER and settings.DEMO_OWNER_PASSWORD:
        existing_demo = db.execute(
            select(User).where(User.identifier == settings.DEMO_OWNER_IDENTIFIER)
        ).scalar_one_or_none()
        if not existing_demo:
            now = utcnow()
            demo_tenant = Tenant(
                name="Farm Koi Demo Niatra",
                slug="farm-koi-demo-niatra",
                store_slug="farm-koi-demo-niatra",
                phone_wa="081234567890",
                store_whatsapp="081234567890",
                city="Blitar",
                store_city="Blitar",
                address="Jl. Kolam Koi No. 1, Blitar",
                subscription_plan="BASIC",
                subscription_status="AKTIF",
                subscription_start_at=now,
                subscription_expires_at=now + timedelta(days=30),
                max_branches=2,
                notes="Akun demo bawaan untuk pengujian lokal.",
                is_public_marketplace=False,
                is_active=True,
            )
            db.add(demo_tenant)
            db.flush()

            main_branch = Branch(
                tenant_id=demo_tenant.public_id,
                name="Cabang Utama Blitar",
                address="Jl. Kolam Koi No. 1, Blitar",
                phone="081234567890",
                is_main=True,
                is_active=True,
            )
            db.add(main_branch)
            db.flush()

            demo_pin = _resolve_initial_pin(
                settings.DEMO_OWNER_PIN,
                settings.DEMO_OWNER_PASSWORD,
                settings.DEFAULT_MIGRATION_PIN,
            )
            demo_hash = hash_password(demo_pin)
            db.add(
                User(
                    tenant_id=demo_tenant.public_id,
                    branch_id=main_branch.public_id,
                    full_name="Pemilik Farm Demo",
                    identifier=settings.DEMO_OWNER_IDENTIFIER,
                    password_hash=demo_hash,
                    pin_hash=demo_hash,
                    role="owner",
                    is_active=True,
                )
            )
            db.add(
                PondWarehouse(
                    tenant_id=demo_tenant.public_id,
                    branch_id=main_branch.public_id,
                    name="Kolam Pembesaran A1",
                    type="KOLAM",
                    capacity_info="10.000 Liter / 150 ekor",
                    notes="Kolam koi utama.",
                    status="AKTIF",
                )
            )
            db.add(
                PondWarehouse(
                    tenant_id=demo_tenant.public_id,
                    branch_id=main_branch.public_id,
                    name="Gudang Pakan Utama",
                    type="GUDANG",
                    capacity_info="Kapasitas 2 Ton",
                    notes="Gudang penyimpanan pelet dan obat ikan.",
                    status="AKTIF",
                )
            )

    # Pastikan seluruh tenant existing memiliki entitlement core_erp, 3 role awal, COA SAK, & gudang default
    all_tenants = db.execute(select(Tenant)).scalars().all()
    for tenant in all_tenants:
        ensure_tenant_addons(db, tenant)
        ensure_default_roles(db, tenant.public_id)
        ensure_tenant_coa(db, tenant.public_id)
        main_branch = db.execute(
            select(Branch)
            .where(Branch.tenant_id == tenant.public_id)
            .order_by(Branch.is_main.desc(), Branch.id.asc())
        ).scalars().first()
        if main_branch is not None:
            get_or_create_default_warehouse(db, tenant.public_id, main_branch.public_id)

    _migrate_legacy_users_pin(db, settings)
    _migrate_superadmin_identity_task56a(db, settings)
    _ensure_superadmin_pin_task38a(db, settings)
    _migrate_universal_receipt_footer_defaults(db)
    ensure_default_packages_and_addons(db)
    reconcile_sak_journals_task46a(db)
    reconcile_tax_records_task46b(db)
    db.commit()


def init_db() -> None:
    run_migrations()
    with SessionLocal() as db:
        seed_initial_data(db)


if __name__ == "__main__":
    # Pastikan seluruh model ter-import untuk metadata SQLAlchemy
    _ = (
        ChartOfAccount,
        Customer,
        CustomerInvoice,
        CustomerInvoiceItem,
        InventoryMovement,
        JournalEntry,
        JournalLine,
        KoiItem,
        KoiMedia,
        MasterItem,
        OperationalExpense,
        OperationalIncome,
        PaymentAccount,
        ReceivablePayment,
        RecurringInvoice,
        RecurringSchedule,
        SalesItem,
        SalesTransaction,
        StockOpnameItem,
        StockOpnameSession,
        SubscriptionPlan,
        SubscriptionPlanFeature,
        AddonCatalogItem,
        AddonPurchaseOrder,
        TaxRecord,
        TenantSetting,
        UserBiometricCredential,
    )
    init_db()
    print("Migrasi dan seeder Niatra selesai.")
