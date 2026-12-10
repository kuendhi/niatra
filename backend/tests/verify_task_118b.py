import sys
import tempfile
import uuid
from decimal import Decimal
from pathlib import Path
from typing import Dict, Generator

from dotenv import load_dotenv
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, delete, select, text
from sqlalchemy.orm import Session, sessionmaker

BACKEND_DIR = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(BACKEND_DIR))
load_dotenv(BACKEND_DIR / ".env")

import app.core.database as db_mod  # noqa: E402
import app.core.init_db as init_db_mod  # noqa: E402
from app.main import app  # noqa: E402
from app.models.accounting import ChartOfAccount, JournalEntry, JournalLine  # noqa: E402
from app.models.audit_log import AuditLog  # noqa: E402
from app.models.branch import Branch  # noqa: E402
from app.models.core_operations import InventoryMovement  # noqa: E402
from app.models.master_item import MasterItem  # noqa: E402
from app.models.pond_warehouse import PondWarehouse  # noqa: E402
from app.models.refresh_token import RefreshToken  # noqa: E402
from app.models.tenant import Tenant  # noqa: E402
from app.models.tenant_entitlement import (  # noqa: E402
    AddonPurchaseOrder,
    TenantAddon,
    TenantRole,
    TenantRolePermission,
)
from app.models.tenant_setting import TenantSetting  # noqa: E402
from app.models.user import User  # noqa: E402
from app.services.entitlement_service import (  # noqa: E402
    get_addon_code_variants,
    get_pending_addon_order_status,
    is_addon_enabled,
    normalize_addon_code,
)
from app.services.package_catalog_service import ensure_default_packages_and_addons  # noqa: E402
from app.services.security_utils import hash_password  # noqa: E402


def _login_and_csrf(client: TestClient, identifier: str, pin: str) -> Dict[str, str]:
    res = client.post("/api/v1/auth/login", json={"identifier": identifier, "pin": pin})
    assert res.status_code == 200, f"Login gagal ({identifier}): {res.status_code} {res.text}"
    csrf = client.cookies.get("XSRF-TOKEN") or ""
    assert csrf, "Cookie XSRF-TOKEN tidak ditemukan."
    return {"X-CSRF-Token": csrf}


def _cleanup_tenant(db: Session, tid: str) -> None:
    jids = db.execute(select(JournalEntry.id).where(JournalEntry.tenant_id == tid)).scalars().all()
    if jids:
        db.execute(delete(JournalLine).where(JournalLine.journal_entry_id.in_(jids)))
    db.execute(delete(JournalEntry).where(JournalEntry.tenant_id == tid))
    db.execute(delete(InventoryMovement).where(InventoryMovement.tenant_id == tid))
    db.execute(delete(MasterItem).where(MasterItem.tenant_id == tid))
    db.execute(delete(AddonPurchaseOrder).where(AddonPurchaseOrder.tenant_id == tid))
    db.execute(delete(PondWarehouse).where(PondWarehouse.tenant_id == tid))
    db.execute(delete(ChartOfAccount).where(ChartOfAccount.tenant_id == tid))
    db.execute(delete(AuditLog).where(AuditLog.tenant_id == tid))
    uids = db.execute(select(User.id).where(User.tenant_id == tid)).scalars().all()
    if uids:
        db.execute(delete(RefreshToken).where(RefreshToken.user_id.in_(uids)))
    db.execute(delete(User).where(User.tenant_id == tid))
    db.execute(delete(TenantRolePermission).where(TenantRolePermission.tenant_id == tid))
    db.execute(delete(TenantRole).where(TenantRole.tenant_id == tid))
    db.execute(delete(TenantAddon).where(TenantAddon.tenant_id == tid))
    db.execute(delete(TenantSetting).where(TenantSetting.tenant_id == tid))
    db.execute(delete(Branch).where(Branch.tenant_id == tid))
    db.execute(delete(Tenant).where(Tenant.public_id == tid))
    db.commit()


def _mysql_available() -> bool:
    try:
        with db_mod.engine.connect() as conn:
            conn.execute(text("SELECT 1"))
        return True
    except Exception:
        return False


def _run_suite(db_mode: str) -> int:
    if db_mode == "mysql":
        init_db_mod.run_migrations()
    else:
        db_mod.Base.metadata.create_all(bind=db_mod.engine)
        init_db_mod._ensure_phase108_sales_return_bucket_columns()

    with db_mod.SessionLocal() as db:
        ensure_default_packages_and_addons(db)
        db.commit()

    # 1. Uji helper normalisasi kunci add-on marketplace / toko online
    for alias in (
        "public_marketplace",
        "Public-Marketplace",
        "marketplace",
        "marketplace_publik",
        "marketplace-public",
        "toko_online",
        "Toko Online Publik",
        "etalase_online",
        "etalase-toko-online",
        "online_store",
        "storefront",
    ):
        assert normalize_addon_code(alias) == "public_marketplace", f"Alias gagal: {alias}"

    variants = get_addon_code_variants("toko_online")
    assert "public_marketplace" in variants and "marketplace" in variants and "toko_online" in variants

    tag = uuid.uuid4().hex[:8]
    pin = "191333"
    sa_email = f"sa-118b-{tag}@niatra.local"
    t1_email = f"owner1-118b-{tag}@niatra.local"
    t2_email = f"owner2-118b-{tag}@niatra.local"
    t1_id = ""
    t2_id = ""

    with db_mod.SessionLocal() as db:
        sa_hash = hash_password(pin)
        db.add(
            User(
                public_id=str(uuid.uuid4()),
                tenant_id=None,
                branch_id=None,
                full_name=f"SuperAdmin 118B {tag}",
                identifier=sa_email,
                email=sa_email,
                password_hash=sa_hash,
                pin_hash=sa_hash,
                role="superadmin",
                is_active=True,
            )
        )
        db.commit()

    try:
        c_sa = TestClient(app)
        c1 = TestClient(app)
        c2 = TestClient(app)
        csrf_sa = _login_and_csrf(c_sa, sa_email, pin)

        for key_name, name, email in (
            ("t1", f"Farm Alias Satu {tag}", t1_email),
            ("t2", f"Farm Alias Dua {tag}", t2_email),
        ):
            r = c_sa.post(
                "/api/superadmin/tenants",
                headers=csrf_sa,
                json={
                    "farm_name": name,
                    "owner_name": f"Owner {key_name}",
                    "owner_identifier": email,
                    "owner_pin": pin,
                    "subscription_plan": "BASIC",
                    "business_mode": "koi_farm",
                    "duration_days": 30,
                    "max_branches": 1,
                },
            )
            assert r.status_code == 201, r.text
            if key_name == "t1":
                t1_id = r.json()["public_id"]
            else:
                t2_id = r.json()["public_id"]

        # Simulasikan baris lama ber-alias 'toko_online' yang belum dibeli sah di Paket BASIC
        with db_mod.SessionLocal() as db:
            db.add(
                TenantAddon(
                    tenant_id=t1_id,
                    addon_code="toko_online",
                    is_enabled=True,
                    max_branches=1,
                    expires_at=None,
                )
            )
            db.commit()
            for check_key in ("public_marketplace", "marketplace", "toko_online", "etalase_online"):
                ok, _ = is_addon_enabled(db, t1_id, check_key)
                assert ok is False, f"BASIC tanpa order sah harus terkunci untuk key {check_key}"

        csrf1 = _login_and_csrf(c1, t1_email, pin)
        csrf2 = _login_and_csrf(c2, t2_email, pin)

        r_stock = c1.post(
            "/api/v1/inventory/stock-in",
            headers=csrf1,
            json={
                "item_name": f"Pakan Koi 118B {tag}",
                "movement_type": "stock_in",
                "qty": 4,
                "unit_cost": "22000.00",
                "credit_account_code": "3101",
            },
        )
        assert r_stock.status_code == 201, r_stock.text
        mov_id = r_stock.json()["public_id"]

        # 2. Pembelian add-on memakai alias 'toko_online' berhasil memetakan ke 'public_marketplace' (Decimal 18,2)
        order_res = c1.post(
            "/api/v1/settings/addons/purchase",
            headers=csrf1,
            json={
                "addon_code": "toko_online",
                "duration_code": "1_month",
                "duration_days": 30,
                "payment_status": "paid",
                "payment_method": "transfer",
                "paid_amount": "10000.00",
                "billing_channel": "manual_transfer",
                "external_tx_ref": f"TRF-118B-{tag}",
                "client_request_id": f"order-118b-{tag}",
            },
        )
        assert order_res.status_code == 201, order_res.text
        order_pub = order_res.json()["order"]["public_id"]
        assert Decimal(str(order_res.json()["order"]["total_price"])) == Decimal("10000.00")

        with db_mod.SessionLocal() as db:
            for check_key in ("public_marketplace", "marketplace", "toko_online", "etalase_online"):
                assert get_pending_addon_order_status(db, t1_id, check_key) == "waiting_verification"

        # Saat menunggu ACC, tetap terblokir 403 di Profil & Gudang
        assert (
            c1.put(
                "/api/v1/settings/profile",
                headers=csrf1,
                json={"is_public_marketplace": True},
            ).status_code
            == 403
        )
        assert (
            c1.patch(
                f"/api/v1/inventory/movements/{mov_id}/marketplace",
                headers=csrf1,
                json={"is_listed_online": True},
            ).status_code
            == 403
        )

        # 3. ACC Super Admin -> seluruh alias kunci aktif konsisten & me pada frontend menerima kunci kanonik
        acc_res = c_sa.post(
            f"/api/superadmin/addon-orders/{order_pub}/approve",
            headers=csrf_sa,
            json={"paid_amount": "10000.00", "verification_notes": "ACC 118B"},
        )
        assert acc_res.status_code == 200, acc_res.text

        me1 = c1.get("/api/v1/auth/me").json()
        assert "public_marketplace" in me1.get("active_addons", [])

        with db_mod.SessionLocal() as db:
            for check_key in ("public_marketplace", "marketplace", "toko_online", "etalase_online"):
                ok, _ = is_addon_enabled(db, t1_id, check_key)
                assert ok is True, f"Harus aktif setelah ACC untuk key {check_key}"
                ok2, _ = is_addon_enabled(db, t2_id, check_key)
                assert ok2 is False, f"Isolasi tenant gagal pada key {check_key}"

        assert (
            c1.put(
                "/api/v1/settings/profile",
                headers=csrf1,
                json={"is_public_marketplace": True},
            ).status_code
            == 200
        )
        assert c1.get("/api/v1/inventory/stock-cards").json()["outlet_is_public_marketplace"] is True
        assert (
            c1.patch(
                f"/api/v1/inventory/movements/{mov_id}/marketplace",
                headers=csrf1,
                json={"is_listed_online": True},
            ).status_code
            == 200
        )

        # Isolasi tenant_id T2 tetap terkunci
        assert (
            c2.put(
                "/api/v1/settings/profile",
                headers=csrf2,
                json={"is_public_marketplace": True},
            ).status_code
            == 403
        )

        print(f"VERIFY_TASK_118B=ALL_PASS DB_MODE={db_mode}")
        return 0
    finally:
        with db_mod.SessionLocal() as db:
            for tid in (t1_id, t2_id):
                if tid:
                    _cleanup_tenant(db, tid)
            uids = db.execute(select(User.id).where(User.identifier == sa_email)).scalars().all()
            if uids:
                db.execute(delete(RefreshToken).where(RefreshToken.user_id.in_(uids)))
            db.execute(delete(User).where(User.identifier == sa_email))
            db.commit()


def main() -> int:
    if _mysql_available():
        return _run_suite("mysql")

    with tempfile.TemporaryDirectory() as tmpdir:
        sqlite_path = Path(tmpdir) / "niatra_task118b.sqlite"
        sqlite_engine = create_engine(
            f"sqlite:///{sqlite_path}",
            connect_args={"check_same_thread": False},
            future=True,
        )
        sqlite_session_local = sessionmaker(
            autocommit=False,
            autoflush=False,
            bind=sqlite_engine,
            class_=Session,
        )
        orig_engine = db_mod.engine
        orig_session_local = db_mod.SessionLocal
        orig_init_engine = init_db_mod.engine
        orig_init_session_local = init_db_mod.SessionLocal
        db_mod.engine = sqlite_engine
        db_mod.SessionLocal = sqlite_session_local
        init_db_mod.engine = sqlite_engine
        init_db_mod.SessionLocal = sqlite_session_local

        def _override_get_db() -> Generator[Session, None, None]:
            sess = sqlite_session_local()
            try:
                yield sess
            finally:
                sess.close()

        app.dependency_overrides[db_mod.get_db] = _override_get_db
        try:
            return _run_suite("sqlite_fallback")
        finally:
            app.dependency_overrides.pop(db_mod.get_db, None)
            db_mod.engine = orig_engine
            db_mod.SessionLocal = orig_session_local
            init_db_mod.engine = orig_init_engine
            init_db_mod.SessionLocal = orig_init_session_local
            sqlite_engine.dispose()


if __name__ == "__main__":
    raise SystemExit(main())
