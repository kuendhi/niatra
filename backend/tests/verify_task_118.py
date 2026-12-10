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

    tag = uuid.uuid4().hex[:8]
    pin = "191333"
    sa_email = f"sa-118-{tag}@niatra.local"
    t1_email = f"owner1-118-{tag}@niatra.local"
    t2_email = f"owner2-118-{tag}@niatra.local"
    t1_id = ""
    t2_id = ""

    with db_mod.SessionLocal() as db:
        sa_hash = hash_password(pin)
        db.add(
            User(
                public_id=str(uuid.uuid4()),
                tenant_id=None,
                branch_id=None,
                full_name=f"SuperAdmin 118 {tag}",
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
        anon = TestClient(app)
        csrf_sa = _login_and_csrf(c_sa, sa_email, pin)

        for key_name, name, email in (
            ("t1", f"Farm Satu {tag}", t1_email),
            ("t2", f"Farm Dua {tag}", t2_email),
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

        # Suntikkan flag legacy kotor is_public_marketplace=True + TenantAddon(public_marketplace, expires_at=None) pada BASIC T1
        with db_mod.SessionLocal() as db:
            ten1 = db.execute(select(Tenant).where(Tenant.public_id == t1_id)).scalar_one()
            ten1.is_public_marketplace = True
            addon_mkt = db.execute(
                select(TenantAddon).where(
                    TenantAddon.tenant_id == t1_id,
                    TenantAddon.addon_code == "public_marketplace",
                )
            ).scalar_one()
            addon_mkt.is_enabled = True
            addon_mkt.expires_at = None
            db.commit()

        csrf1 = _login_and_csrf(c1, t1_email, pin)
        csrf2 = _login_and_csrf(c2, t2_email, pin)

        # 1. Status BASIC dengan flag kotor: add-on tidak aktif & marketplace terkunci (tidak bocor ke publik)
        me1 = c1.get("/api/v1/auth/me").json()
        assert "public_marketplace" not in me1.get("active_addons", [])
        assert me1["tenant"]["is_public_marketplace"] is False

        prof1 = c1.get("/api/v1/settings/profile").json()
        assert prof1["is_public_marketplace"] is False

        cards1 = c1.get("/api/v1/inventory/stock-cards").json()
        assert cards1["outlet_is_public_marketplace"] is False

        # Core inventory & master item tetap berfungsi normal (zero-regression)
        wh_item = f"Pelet Gudang 118 {tag}"
        r_stock = c1.post(
            "/api/v1/inventory/stock-in",
            headers=csrf1,
            json={
                "item_name": wh_item,
                "movement_type": "stock_in",
                "qty": 5,
                "unit_cost": "25000.00",
                "credit_account_code": "3101",
            },
        )
        assert r_stock.status_code == 201, r_stock.text
        mov_id = r_stock.json()["public_id"]

        master_item_name = f"Pompa Kolam 118 {tag}"
        r_master = c1.post(
            "/api/v1/master-items",
            headers=csrf1,
            json={
                "name": master_item_name,
                "category": "Peralatan",
                "unit_label": "unit",
                "default_cost_price": "35000.00",
                "default_sell_price": "65000.00",
                "default_stock_qty": 2,
            },
        )
        assert r_master.status_code == 201, r_master.text
        master_id = r_master.json()["public_id"]
        assert r_master.json()["effective_marketplace_visible"] is False

        # Publik tidak boleh melihat item T1 meskipun legacy DB flag is_public_marketplace sempat True
        pub_before = anon.get(f"/api/public/marketplace/items?q={tag}").json()
        assert pub_before["total"] == 0, pub_before
        assert anon.get(f"/api/public/marketplace/items/{master_id}").status_code == 404

        # 2. Tolak aktivasi marketplace di Profil, Tenant Settings, & Gudang/Master Barang sebelum beli add-on
        for method, url, body in (
            ("PUT", "/api/v1/settings/profile", {"is_public_marketplace": True}),
            ("PATCH", "/api/tenant/settings", {"is_public_marketplace": True}),
            ("PATCH", "/api/v1/tenant/marketplace-settings", {"is_public_marketplace": True}),
            ("PATCH", f"/api/v1/inventory/movements/{mov_id}/marketplace", {"is_listed_online": True}),
            ("PATCH", f"/api/v1/master-items/{master_id}/marketplace", {"is_listed_online": True}),
        ):
            resp = c1.request(method, url, headers=csrf1, json=body)
            assert resp.status_code == 403, f"Harus 403 saat add-on belum aktif: {method} {url} -> {resp.status_code} {resp.text}"
            assert "toko add-on" in resp.json()["detail"].lower()

        # Simpan profil umum & sembunyikan item (False) tetap aman 200
        r_prof_safe = c1.put(
            "/api/v1/settings/profile",
            headers=csrf1,
            json={"name": f"Farm Satu Aman {tag}", "is_public_marketplace": False},
        )
        assert r_prof_safe.status_code == 200, r_prof_safe.text
        r_hide_safe = c1.patch(
            f"/api/v1/master-items/{master_id}/marketplace",
            headers=csrf1,
            json={"is_listed_online": False},
        )
        assert r_hide_safe.status_code == 200 and r_hide_safe.json()["is_listed_online"] is False

        # 3. Pesan add-on public_marketplace (menunggu ACC -> masih 403) + presisi Decimal(18,2)
        order_res = c1.post(
            "/api/v1/settings/addons/purchase",
            headers=csrf1,
            json={
                "addon_code": "public_marketplace",
                "duration_code": "1_month",
                "duration_days": 30,
                "payment_status": "paid",
                "payment_method": "transfer",
                "paid_amount": "10000.00",
                "billing_channel": "manual_transfer",
                "external_tx_ref": f"TRF-118-{tag}",
                "client_request_id": f"order-118-{tag}",
            },
        )
        assert order_res.status_code == 201, order_res.text
        order_pub = order_res.json()["order"]["public_id"]
        assert Decimal(str(order_res.json()["order"]["total_price"])) == Decimal("10000.00")

        r_pending = c1.put(
            "/api/v1/settings/profile",
            headers=csrf1,
            json={"is_public_marketplace": True},
        )
        assert r_pending.status_code == 403 and "menunggu" in r_pending.json()["detail"].lower()

        # 4. Super Admin ACC pesanan -> T1 boleh aktifkan marketplace di Profil & Gudang, dan publik tampil tanpa HPP/tenant_id
        acc_res = c_sa.post(
            f"/api/superadmin/addon-orders/{order_pub}/approve",
            headers=csrf_sa,
            json={"paid_amount": "10000.00", "verification_notes": "ACC add-on marketplace 118"},
        )
        assert acc_res.status_code == 200, acc_res.text
        assert "public_marketplace" in c1.get("/api/v1/auth/me").json().get("active_addons", [])

        r_on = c1.put(
            "/api/v1/settings/profile",
            headers=csrf1,
            json={"is_public_marketplace": True},
        )
        assert r_on.status_code == 200 and r_on.json()["is_public_marketplace"] is True

        r_m_on = c1.patch(
            f"/api/v1/master-items/{master_id}/marketplace",
            headers=csrf1,
            json={"is_listed_online": True},
        )
        assert r_m_on.status_code == 200 and r_m_on.json()["effective_marketplace_visible"] is True

        pub_detail = anon.get(f"/api/public/marketplace/items/{master_id}")
        assert pub_detail.status_code == 200, pub_detail.text
        pub_json = pub_detail.json()
        assert Decimal(str(pub_json["sell_price"])) == Decimal("65000.00")
        for forbidden in ("cost_price", "unit_hpp", "tenant_id", "branch_id"):
            assert forbidden not in pub_json

        # 5. Isolasi tenant_id mutlak: T2 (BASIC) tidak boleh mengubah barang T1 maupun mengaktifkan marketplace
        assert (
            c2.patch(
                f"/api/v1/master-items/{master_id}/marketplace",
                headers=csrf2,
                json={"is_listed_online": True},
            ).status_code
            in (403, 404)
        )
        assert (
            c2.put(
                "/api/v1/settings/profile",
                headers=csrf2,
                json={"is_public_marketplace": True},
            ).status_code
            == 403
        )

        print(f"VERIFY_TASK_118=ALL_PASS DB_MODE={db_mode}")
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
        sqlite_path = Path(tmpdir) / "niatra_task118.sqlite"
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
