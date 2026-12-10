import sys
import tempfile
import uuid
from datetime import timedelta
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
from app.models.accounting import ChartOfAccount  # noqa: E402
from app.models.audit_log import AuditLog  # noqa: E402
from app.models.branch import Branch  # noqa: E402
from app.models.core_operations import InventoryMovement, SalesItem, SalesTransaction  # noqa: E402
from app.models.koi_item import KoiItem  # noqa: E402
from app.models.master_item import MasterItem  # noqa: E402
from app.models.pond_warehouse import PondWarehouse  # noqa: E402
from app.models.refresh_token import RefreshToken  # noqa: E402
from app.models.tenant import Tenant  # noqa: E402
from app.models.tenant_entitlement import TenantAddon, TenantRole, TenantRolePermission  # noqa: E402
from app.models.tenant_setting import TenantSetting  # noqa: E402
from app.models.user import User  # noqa: E402
from app.services.security_utils import hash_password, utcnow  # noqa: E402


def _login_and_csrf(client: TestClient, identifier: str, pin: str) -> Dict[str, str]:
    res = client.post("/api/v1/auth/login", json={"identifier": identifier, "pin": pin})
    assert res.status_code == 200, f"Login gagal ({identifier}): {res.status_code} {res.text}"
    csrf = client.cookies.get("XSRF-TOKEN") or ""
    assert csrf, "Cookie XSRF-TOKEN tidak ditemukan."
    return {"X-CSRF-Token": csrf}


def _cleanup_tenant(db: Session, tid: str) -> None:
    db.execute(delete(InventoryMovement).where(InventoryMovement.tenant_id == tid))
    db.execute(delete(SalesItem).where(SalesItem.tenant_id == tid))
    db.execute(delete(SalesTransaction).where(SalesTransaction.tenant_id == tid))
    db.execute(delete(MasterItem).where(MasterItem.tenant_id == tid))
    db.execute(delete(KoiItem).where(KoiItem.tenant_id == tid))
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

    tag = uuid.uuid4().hex[:6]
    pin = "246810"
    sa_email = f"sa-114-{tag}@niatra.local"
    basic_email = f"basic-114-{tag}@niatra.local"
    pro_email = f"pro-114-{tag}@niatra.local"
    pro2_email = f"pro2-114-{tag}@niatra.local"

    t_basic_id = ""
    t_pro_id = ""
    t_pro2_id = ""

    with db_mod.SessionLocal() as db:
        sa_hash = hash_password(pin)
        db.add(
            User(
                public_id=str(uuid.uuid4()),
                tenant_id=None,
                branch_id=None,
                full_name=f"Superadmin 114 {tag}",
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
        c_basic = TestClient(app)
        c_pro = TestClient(app)
        c_pro2 = TestClient(app)
        c_anon = TestClient(app)

        csrf_sa = _login_and_csrf(c_sa, sa_email, pin)

        # 1. Buat vendor Paket BASIC dengan business_mode="koi_farm" lewat endpoint Superadmin:
        # pond_management TIDAK BOLEH aktif diam-diam untuk Paket BASIC!
        res_basic = c_sa.post(
            "/api/superadmin/tenants",
            headers=csrf_sa,
            json={
                "farm_name": f"Toko Basic Guard {tag}",
                "owner_name": "Owner Basic 114",
                "owner_identifier": basic_email,
                "owner_pin": pin,
                "subscription_plan": "BASIC",
                "business_mode": "koi_farm",
                "duration_days": 30,
                "max_branches": 1,
            },
        )
        assert res_basic.status_code == 201, res_basic.text
        t_basic_id = res_basic.json()["public_id"]

        res_pro = c_sa.post(
            "/api/superadmin/tenants",
            headers=csrf_sa,
            json={
                "farm_name": f"Farm Pro Guard {tag}",
                "owner_name": "Owner Pro 114",
                "owner_identifier": pro_email,
                "owner_pin": pin,
                "subscription_plan": "TANI_BUDIDAYA",
                "business_mode": "koi_farm",
                "duration_days": 30,
                "max_branches": 5,
            },
        )
        assert res_pro.status_code == 201, res_pro.text
        t_pro_id = res_pro.json()["public_id"]

        res_pro2 = c_sa.post(
            "/api/superadmin/tenants",
            headers=csrf_sa,
            json={
                "farm_name": f"Farm Pro Lain {tag}",
                "owner_name": "Owner Pro2 114",
                "owner_identifier": pro2_email,
                "owner_pin": pin,
                "subscription_plan": "TANI_BUDIDAYA",
                "business_mode": "koi_farm",
                "duration_days": 30,
                "max_branches": 5,
            },
        )
        assert res_pro2.status_code == 201, res_pro2.text
        t_pro2_id = res_pro2.json()["public_id"]

        csrf_basic = _login_and_csrf(c_basic, basic_email, pin)
        csrf_pro = _login_and_csrf(c_pro, pro_email, pin)
        _login_and_csrf(c_pro2, pro2_email, pin)

        # 2. Cek proteksi /api/superadmin/packages (RBAC Superadmin ketat)
        assert c_anon.get("/api/superadmin/packages").status_code == 401
        assert c_basic.get("/api/superadmin/packages").status_code == 403
        assert (
            c_basic.patch(
                "/api/superadmin/packages/BASIC",
                headers=csrf_basic,
                json={"name": "Bypass Paket Basic"},
            ).status_code
            == 403
        )
        assert c_sa.get("/api/superadmin/packages").status_code == 200

        # 3. Cek Paket BASIC (walau business_mode="koi_farm"): pond_management NONAKTIF & /api/v1/koi 403
        me_basic = c_basic.get("/api/v1/auth/me")
        assert me_basic.status_code == 200
        basic_addons = me_basic.json().get("active_addons", [])
        assert "pond_management" not in basic_addons, f"BASIC bocor pond_management: {basic_addons}"
        assert c_basic.get("/api/v1/koi").status_code == 403

        # Switch grocery_store -> koi_farm pada Paket BASIC tetap tidak boleh menyalakan pond_management gratis
        sw1 = c_sa.put(
            f"/api/superadmin/tenants/{t_basic_id}/business-mode",
            headers=csrf_sa,
            json={"business_mode": "grocery_store"},
        )
        assert sw1.status_code == 200
        sw2 = c_sa.put(
            f"/api/superadmin/tenants/{t_basic_id}/business-mode",
            headers=csrf_sa,
            json={"business_mode": "koi_farm"},
        )
        assert sw2.status_code == 200
        me_basic_after = c_basic.get("/api/v1/auth/me").json()
        assert "pond_management" not in me_basic_after.get("active_addons", [])
        assert c_basic.get("/api/v1/koi").status_code == 403

        # Fitur core_erp Paket BASIC tetap normal (Master Barang & POS Decimal)
        assert c_basic.get("/api/v1/master-items").status_code == 200
        pos_basic = c_basic.post(
            "/api/v1/pos/sales",
            headers=csrf_basic,
            json={
                "customer_name": "Pelanggan Basic 114",
                "payment_method": "cash",
                "items": [
                    {
                        "source_mode": "direct",
                        "item_name": "Pakan Paket Basic",
                        "qty": 1,
                        "unit_hpp": "35000.00",
                        "unit_price": "55000.00",
                    }
                ],
                "client_request_id": f"basic-114-pos-{tag}",
            },
        )
        assert pos_basic.status_code == 201, pos_basic.text

        # 4. Paket TANI_BUDIDAYA tetap dapat mengakses /api/v1/koi + terisolasi tenant_id
        me_pro = c_pro.get("/api/v1/auth/me").json()
        assert "pond_management" in me_pro.get("active_addons", [])
        pro_branches = c_pro.get("/api/branches").json()
        pro_branch_id = pro_branches[0]["public_id"]

        koi_pro = c_pro.post(
            "/api/v1/koi",
            headers=csrf_pro,
            json={
                "branch_id": pro_branch_id,
                "sku": f"KOI-114-{tag}",
                "name": "Kohaku Guard 114",
                "variety": "Kohaku",
                "size_cm": "42.00",
                "sell_price": "1250000.00",
                "cost_price": "750000.00",
                "stock_qty": 1,
                "status": "available",
            },
        )
        assert koi_pro.status_code == 201, koi_pro.text
        koi_pub = koi_pro.json()["public_id"]
        assert c_pro.get("/api/v1/koi").status_code == 200
        # Isolasi tenant mutlak
        assert c_pro2.get(f"/api/v1/koi/{koi_pub}").status_code == 404

        # 5. Jika vendor BASIC membeli add-on pond_management resmi (expires_at masa depan), switch mode tetap menjaga hak aktif
        with db_mod.SessionLocal() as db:
            basic_pond = db.execute(
                select(TenantAddon).where(
                    TenantAddon.tenant_id == t_basic_id,
                    TenantAddon.addon_code == "pond_management",
                )
            ).scalar_one()
            basic_pond.is_enabled = True
            basic_pond.expires_at = utcnow() + timedelta(days=30)
            db.commit()

        assert "pond_management" in c_basic.get("/api/v1/auth/me").json().get("active_addons", [])
        assert c_basic.get("/api/v1/koi").status_code == 200

        # 6. Anti-Bot & Security Headers (termasuk subpath /niatra/api & /superadmin)
        assert c_anon.get("/niatra/api/v1/health", headers={"User-Agent": "sqlmap/1.7"}).status_code == 403
        assert c_sa.get("/superadmin/packages", headers={"User-Agent": "Nikto/2.1.6"}).status_code == 403
        assert c_sa.get("/niatra/superadmin/packages", headers={"User-Agent": "nuclei/3.0"}).status_code == 403

        ok_android = c_pro.get(
            "/api/v1/koi",
            headers={"User-Agent": "Mozilla/5.0 (Linux; Android 13) NiatraAndroidHybrid"},
        )
        assert ok_android.status_code == 200
        assert "noindex" in (ok_android.headers.get("X-Robots-Tag") or "").lower()

        print(f"VERIFY_TASK_114=ALL_PASS DB_MODE={db_mode}")
        return 0
    finally:
        with db_mod.SessionLocal() as db:
            for tid in (t_basic_id, t_pro_id, t_pro2_id):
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
        sqlite_path = Path(tmpdir) / "niatra_task114.sqlite"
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
