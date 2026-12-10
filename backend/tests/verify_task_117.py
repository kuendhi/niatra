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
from app.models.accounting import ChartOfAccount  # noqa: E402
from app.models.audit_log import AuditLog  # noqa: E402
from app.models.branch import Branch  # noqa: E402
from app.models.pond_warehouse import PondWarehouse  # noqa: E402
from app.models.refresh_token import RefreshToken  # noqa: E402
from app.models.tenant import Tenant  # noqa: E402
from app.models.tenant_entitlement import (  # noqa: E402
    AddonPurchaseOrder,
    TenantAddon,
    TenantRole,
    TenantRolePermission,
)
from app.models.tenant_integration import TenantAiProvider  # noqa: E402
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
    db.execute(delete(TenantAiProvider).where(TenantAiProvider.tenant_id == tid))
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
    sa_email = f"sa-117-{tag}@niatra.local"
    t1_email = f"owner1-117-{tag}@niatra.local"
    t2_email = f"owner2-117-{tag}@niatra.local"
    t1_id = ""
    t2_id = ""
    secret_t1 = f"AIzaT1Key117-{tag}"
    secret_sa_t2 = f"AIzaSaT2Key117-{tag}"

    with db_mod.SessionLocal() as db:
        sa_hash = hash_password(pin)
        db.add(
            User(
                public_id=str(uuid.uuid4()),
                tenant_id=None,
                branch_id=None,
                full_name=f"SuperAdmin 117 {tag}",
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
            ("t1", f"Outlet Satu {tag}", t1_email),
            ("t2", f"Outlet Dua {tag}", t2_email),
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

        csrf1 = _login_and_csrf(c1, t1_email, pin)
        csrf2 = _login_and_csrf(c2, t2_email, pin)

        # 1. Saat add-on ai_assistant belum dipesan/aktif pada Paket BASIC:
        # GET read-only tetap aman untuk menampilkan halaman, sedangkan PUT & TEST wajib 403
        g_list = c1.get("/api/v1/settings/integrations/ai")
        assert g_list.status_code == 200, g_list.text
        g_cfg = c1.get("/api/v1/settings/ai-config")
        assert g_cfg.status_code == 200, g_cfg.text
        assert g_cfg.json()["is_connected"] is False

        r_put_locked = c1.put(
            "/api/v1/settings/integrations/ai/gemini",
            headers=csrf1,
            json={
                "display_name": "Google Gemini",
                "model_name": "gemini-3.5-flash-lite",
                "api_key": secret_t1,
                "is_active": True,
                "is_primary": True,
                "priority_order": 1,
            },
        )
        assert r_put_locked.status_code == 403, r_put_locked.text
        assert "belum dipesan atau aktif" in r_put_locked.json()["detail"].lower()

        r_test_locked = c1.post("/api/v1/settings/integrations/ai/gemini/test", headers=csrf1)
        assert r_test_locked.status_code == 403, r_test_locked.text

        r_cfg_locked = c1.put(
            "/api/v1/settings/ai-config",
            headers=csrf1,
            json={
                "ai_api_enabled": True,
                "ai_provider": "gemini",
                "ai_model": "gemini-3.5-flash-lite",
                "ai_api_key": secret_t1,
            },
        )
        assert r_cfg_locked.status_code == 403, r_cfg_locked.text
        assert "belum dipesan atau aktif" in r_cfg_locked.json()["detail"].lower()

        with db_mod.SessionLocal() as db:
            row_check = db.execute(
                select(TenantAiProvider).where(TenantAiProvider.tenant_id == t1_id)
            ).scalar_one_or_none()
            ten_check = db.execute(select(Tenant).where(Tenant.public_id == t1_id)).scalar_one()
            assert row_check is None
            assert ten_check.ai_api_key is None
            assert ten_check.ai_api_enabled is False

        # 2. Pesan add-on ai_assistant oleh T1 (menunggu ACC Super Admin -> masih terkunci 403)
        order_res = c1.post(
            "/api/v1/settings/addons/purchase",
            headers=csrf1,
            json={
                "addon_code": "ai_assistant",
                "duration_code": "1_month",
                "duration_days": 30,
                "payment_status": "paid",
                "payment_method": "transfer",
                "paid_amount": "25000.00",
                "billing_channel": "manual_transfer",
                "external_tx_ref": f"TRF-117-{tag}",
                "client_request_id": f"order-117-{tag}",
            },
        )
        assert order_res.status_code == 201, order_res.text
        order_pub = order_res.json()["order"]["public_id"]
        assert Decimal(str(order_res.json()["order"]["total_price"])) == Decimal("25000.00")

        r_put_pending = c1.put(
            "/api/v1/settings/integrations/ai/gemini",
            headers=csrf1,
            json={
                "display_name": "Google Gemini",
                "model_name": "gemini-3.5-flash-lite",
                "api_key": secret_t1,
                "is_active": True,
                "is_primary": True,
                "priority_order": 1,
            },
        )
        assert r_put_pending.status_code == 403, r_put_pending.text
        assert "menunggu" in r_put_pending.json()["detail"].lower()

        r_cfg_pending = c1.put(
            "/api/v1/settings/ai-config",
            headers=csrf1,
            json={
                "ai_api_enabled": True,
                "ai_provider": "gemini",
                "ai_model": "gemini-3.5-flash-lite",
                "ai_api_key": secret_t1,
            },
        )
        assert r_cfg_pending.status_code == 403, r_cfg_pending.text

        # 3. Super Admin tidak terblokir gate saat mengelola tenant
        r_sa_put = c_sa.put(
            f"/api/v1/settings/integrations/ai/gemini?tenant_id={t2_id}",
            headers=csrf_sa,
            json={
                "display_name": "Google Gemini",
                "model_name": "gemini-3.5-flash-lite",
                "api_key": secret_sa_t2,
                "is_active": False,
                "is_primary": False,
                "priority_order": 1,
            },
        )
        assert r_sa_put.status_code == 200, r_sa_put.text
        assert r_sa_put.json()["has_api_key"] is True
        assert secret_sa_t2 not in r_sa_put.text

        # 4. Super Admin ACC pesanan T1 -> T1 kini boleh simpan API di integrasi AI & pengaturan profil
        acc_res = c_sa.post(
            f"/api/superadmin/addon-orders/{order_pub}/approve",
            headers=csrf_sa,
            json={"paid_amount": "25000.00", "verification_notes": "ACC add-on AI 117"},
        )
        assert acc_res.status_code == 200, acc_res.text
        assert "ai_assistant" in c1.get("/api/v1/auth/me").json().get("active_addons", [])

        r_put_ok = c1.put(
            "/api/v1/settings/integrations/ai/gemini",
            headers=csrf1,
            json={
                "display_name": "Google Gemini",
                "model_name": "gemini-3.5-flash-lite",
                "api_key": secret_t1,
                "is_active": True,
                "is_primary": True,
                "priority_order": 1,
            },
        )
        assert r_put_ok.status_code == 200, r_put_ok.text
        assert r_put_ok.json()["has_api_key"] is True
        assert secret_t1 not in r_put_ok.text

        r_cfg_ok = c1.put(
            "/api/v1/settings/ai-config",
            headers=csrf1,
            json={
                "ai_api_enabled": True,
                "ai_provider": "gemini",
                "ai_model": "gemini-3.5-flash-lite",
                "ai_api_key": secret_t1,
            },
        )
        assert r_cfg_ok.status_code == 200, r_cfg_ok.text
        assert r_cfg_ok.json()["is_connected"] is True
        assert secret_t1 not in r_cfg_ok.text

        # 5. Isolasi tenant_id & zero-regression profil inti
        r_cross_put = c2.put(
            f"/api/v1/settings/integrations/ai/gemini?tenant_id={t1_id}",
            headers=csrf2,
            json={
                "display_name": "Google Gemini",
                "model_name": "gemini-3.5-flash-lite",
                "api_key": "AIzaUnauthorizedCrossTenant",
                "is_active": True,
                "is_primary": True,
                "priority_order": 1,
            },
        )
        assert r_cross_put.status_code == 403, r_cross_put.text

        r_cross_get = c2.get(f"/api/v1/settings/integrations/ai?tenant_id={t1_id}")
        assert r_cross_get.status_code == 200, r_cross_get.text
        assert secret_t1 not in r_cross_get.text

        r_profile_ok = c2.put(
            "/api/v1/settings/profile",
            headers=csrf2,
            json={"name": f"Outlet Dua Updated {tag}"},
        )
        assert r_profile_ok.status_code == 200, r_profile_ok.text

        print(f"VERIFY_TASK_117=ALL_PASS DB_MODE={db_mode}")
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
        sqlite_path = Path(tmpdir) / "niatra_task117.sqlite"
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
