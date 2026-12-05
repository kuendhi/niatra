import sys
from datetime import timedelta
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent.parent.parent
if str(BASE_DIR) not in sys.path:
    sys.path.insert(0, str(BASE_DIR))

from sqlalchemy import inspect, select, text
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.database import Base, SessionLocal, engine
from app.models import (
    Branch,
    KoiItem,
    KoiMedia,
    PaymentAccount,
    PondWarehouse,
    Tenant,
    TenantAiProvider,
    TenantEmailSetting,
    TenantMessageTemplate,
    TenantPackingFee,
    TenantPaymentGateway,
    TenantSetting,
    TenantShippingRate,
    TenantWhatsappGateway,
    User,
)
from app.services.security_utils import hash_password, utcnow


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


def run_migrations() -> None:
    """Buat seluruh tabel baru dan sinkronkan kolom tambahan secara idempoten."""
    Base.metadata.create_all(bind=engine)
    _ensure_tenant_marketplace_columns()


def seed_initial_data(db: Session) -> None:
    """Seeder idempoten untuk 1 Super Admin dan 1 Vendor Demo aktif 30 hari."""
    settings = get_settings()

    if settings.SUPERADMIN_IDENTIFIER and settings.SUPERADMIN_PASSWORD:
        existing_sa = db.execute(
            select(User).where(User.identifier == settings.SUPERADMIN_IDENTIFIER)
        ).scalar_one_or_none()
        if not existing_sa:
            db.add(
                User(
                    tenant_id=None,
                    branch_id=None,
                    full_name="Super Admin Niatra",
                    identifier=settings.SUPERADMIN_IDENTIFIER,
                    password_hash=hash_password(settings.SUPERADMIN_PASSWORD),
                    role="superadmin",
                    is_active=True,
                )
            )
            db.flush()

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

            db.add(
                User(
                    tenant_id=demo_tenant.public_id,
                    branch_id=main_branch.public_id,
                    full_name="Pemilik Farm Demo",
                    identifier=settings.DEMO_OWNER_IDENTIFIER,
                    password_hash=hash_password(settings.DEMO_OWNER_PASSWORD),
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

    db.commit()


def init_db() -> None:
    run_migrations()
    with SessionLocal() as db:
        seed_initial_data(db)


if __name__ == "__main__":
    # Pastikan seluruh model ter-import untuk metadata SQLAlchemy
    _ = (KoiItem, KoiMedia, PaymentAccount, TenantSetting)
    init_db()
    print("Migrasi dan seeder Niatra selesai.")
