import sys
import tempfile
import uuid
from decimal import Decimal
from pathlib import Path
from typing import Dict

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
    sa_email = f"sa-121-{tag}@niatra.local"
    t1_email = f"owner1-121-{tag}@niatra.local"
    t2_email = f"owner2-121-{tag}@niatra.local"
    t1_id = ""
    t2_id = ""
    key_sa_t1 = f"AIzaSaSyncedT1Key-{tag}99"
    key_owner_t1_openai = f"sk-owner-t1-sync-{tag}77"
    key_sa_t2 = f"AIzaSaPreseedT2-{tag}44"

    with db_mod.SessionLocal() as db:
        sa_hash = hash_password(pin)
        db.add(
            User(
                public_id=str(uuid.uuid4()),
                tenant_id=None,
                branch_id=None,
                full_name=f"SuperAdmin 121 {tag}",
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
            ("t1", f"Outlet AI Aktif {tag}", t1_email),
            ("t2", f"Outlet AI Terkunci {tag}", t2_email),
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

        # 1. Aktifkan add-on ai_assistant di T1 melalui order & ACC Super Admin (verifikasi Decimal)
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
                "external_tx_ref": f"TRF-121-{tag}",
                "client_request_id": f"order-121-{tag}",
            },
        )
        assert order_res.status_code == 201, order_res.text
        order_pub = order_res.json()["order"]["public_id"]
        assert Decimal(str(order_res.json()["order"]["total_price"])) == Decimal("25000.00")

        acc_res = c_sa.post(
            f"/api/superadmin/addon-orders/{order_pub}/approve",
            headers=csrf_sa,
            json={"paid_amount": "25000.00", "verification_notes": "ACC 121"},
        )
        assert acc_res.status_code == 200, acc_res.text

        # 2. RBAC & CSRF Check pada endpoint Super Admin
        assert c1.get(f"/api/superadmin/tenants/{t1_id}/ai-config").status_code == 403
        assert (
            c1.put(
                f"/api/superadmin/tenants/{t1_id}/ai-config",
                headers=csrf1,
                json={"provider_code": "gemini", "model_name": "gemini-3.5-flash-lite"},
            ).status_code
            == 403
        )
        assert (
            c_sa.put(
                f"/api/superadmin/tenants/{t1_id}/ai-config",
                json={"provider_code": "gemini", "model_name": "gemini-3.5-flash-lite"},
            ).status_code
            == 403
        )
        assert c_sa.get(f"/api/superadmin/tenants/{uuid.uuid4()}/ai-config").status_code == 404

        # 3. Super Admin input API AI untuk T1 -> sinkron langsung ke Form Profil & Multi-LLM T1
        r_sa_t1 = c_sa.put(
            f"/api/superadmin/tenants/{t1_id}/ai-config",
            headers=csrf_sa,
            json={
                "provider_code": "gemini",
                "model_name": "gemini-2.5-flash",
                "api_key": key_sa_t1,
                "is_active": True,
                "is_primary": True,
                "clear_api_key": False,
            },
        )
        assert r_sa_t1.status_code == 200, r_sa_t1.text
        body_sa_t1 = r_sa_t1.json()
        assert body_sa_t1["ai_addon_active"] is True
        assert body_sa_t1["ai_addon_status_label"] == "Aktif"
        assert body_sa_t1["ai_config"]["is_connected"] is True
        assert body_sa_t1["ai_config"]["ai_provider"] == "gemini"
        assert body_sa_t1["ai_config"]["ai_model"] == "gemini-3.5-flash-lite"
        assert body_sa_t1["ai_config"]["has_api_key"] is True
        assert key_sa_t1 not in r_sa_t1.text

        t1_profile_ai = c1.get("/api/v1/settings/ai-config")
        assert t1_profile_ai.status_code == 200, t1_profile_ai.text
        p_ai = t1_profile_ai.json()
        assert p_ai["ai_api_enabled"] is True
        assert p_ai["is_connected"] is True
        assert p_ai["ai_provider"] == "gemini"
        assert p_ai["ai_model"] == "gemini-3.5-flash-lite"
        assert p_ai["has_api_key"] is True
        assert key_sa_t1[-4:] in p_ai["api_key_masked"]
        assert key_sa_t1 not in t1_profile_ai.text

        t1_multi = c1.get("/api/v1/settings/integrations/ai")
        assert t1_multi.status_code == 200, t1_multi.text
        gemini_item = next(x for x in t1_multi.json() if x["provider_code"] == "gemini")
        assert gemini_item["has_api_key"] is True
        assert gemini_item["is_active"] is True
        assert gemini_item["is_primary"] is True
        assert gemini_item["model_name"] == "gemini-3.5-flash-lite"
        assert key_sa_t1[-4:] in gemini_item["api_key_masked"]
        assert key_sa_t1 not in t1_multi.text

        # 4. Sinkron balik: Owner T1 ubah via /ai-config -> terbaca di Super Admin & Multi-LLM
        r_t1_put = c1.put(
            "/api/v1/settings/ai-config",
            headers=csrf1,
            json={
                "ai_api_enabled": True,
                "ai_provider": "openai",
                "ai_model": "gpt-4o-mini",
                "ai_api_key": key_owner_t1_openai,
            },
        )
        assert r_t1_put.status_code == 200, r_t1_put.text
        assert r_t1_put.json()["ai_provider"] == "openai"

        sa_recheck = c_sa.get(f"/api/superadmin/tenants/{t1_id}/ai-config")
        assert sa_recheck.status_code == 200, sa_recheck.text
        assert sa_recheck.json()["ai_config"]["ai_provider"] == "openai"
        assert sa_recheck.json()["ai_config"]["ai_model"] == "gpt-4o-mini"
        assert key_owner_t1_openai[-4:] in sa_recheck.json()["raw_api_key_masked"]
        assert key_owner_t1_openai not in sa_recheck.text

        openai_row = next(
            x for x in sa_recheck.json()["providers"] if x["provider_code"] == "openai"
        )
        assert openai_row["is_active"] is True
        assert openai_row["is_primary"] is True
        assert openai_row["has_api_key"] is True

        # 5. Tenant T2 (BASIC tanpa add-on AI): gate add-on tetap mengunci walaupun Super Admin mengisi key
        sa_t2_before = c_sa.get(f"/api/superadmin/tenants/{t2_id}/ai-config")
        assert sa_t2_before.status_code == 200, sa_t2_before.text
        assert sa_t2_before.json()["ai_addon_active"] is False
        assert "belum aktif" in sa_t2_before.json()["ai_addon_status_label"].lower()

        r_sa_t2 = c_sa.put(
            f"/api/superadmin/tenants/{t2_id}/ai-config",
            headers=csrf_sa,
            json={
                "provider_code": "gemini",
                "model_name": "gemini-3.5-flash-lite",
                "api_key": key_sa_t2,
                "is_active": True,
                "is_primary": True,
            },
        )
        assert r_sa_t2.status_code == 200, r_sa_t2.text
        assert r_sa_t2.json()["raw_has_api_key"] is True
        assert r_sa_t2.json()["ai_config"]["is_connected"] is False

        t2_cfg = c2.get("/api/v1/settings/ai-config")
        assert t2_cfg.status_code == 200, t2_cfg.text
        assert t2_cfg.json()["is_connected"] is False
        assert t2_cfg.json()["ai_api_enabled"] is False
        assert "add-on" in t2_cfg.json()["connection_label"].lower()
        assert key_sa_t2 not in t2_cfg.text
        assert key_owner_t1_openai[-4:] not in t2_cfg.json()["api_key_masked"]

        # T2 tetap diblokir 403 saat mencoba edit AI sebelum add-on aktif
        assert (
            c2.put(
                "/api/v1/settings/ai-config",
                headers=csrf2,
                json={
                    "ai_api_enabled": True,
                    "ai_provider": "gemini",
                    "ai_model": "gemini-3.5-flash-lite",
                    "ai_api_key": "AIzaUnauthorizedT2",
                },
            ).status_code
            == 403
        )

        # Isolasi antar-tenant: T2 tidak bisa melihat data T1 walau mengirim ?tenant_id=t1_id
        t2_cross = c2.get(f"/api/v1/settings/integrations/ai?tenant_id={t1_id}")
        assert t2_cross.status_code == 200
        t2_openai = next(x for x in t2_cross.json() if x["provider_code"] == "openai")
        assert t2_openai["has_api_key"] is False

        # Audit log tercatat aman tanpa key mentah
        with db_mod.SessionLocal() as db:
            logs = (
                db.execute(
                    select(AuditLog).where(
                        AuditLog.tenant_id == t1_id,
                        AuditLog.action == "SUPERADMIN_TENANT_AI_CONFIG_UPDATE",
                    )
                )
                .scalars()
                .all()
            )
            assert len(logs) >= 1
            for log in logs:
                assert key_sa_t1 not in str(log.after_data or "")

        print(f"VERIFY_TASK_121=ALL_PASS DB_MODE={db_mode}")
        return 0
    finally:
        with db_mod.SessionLocal() as db:
            if t1_id:
                _cleanup_tenant(db, t1_id)
            if t2_id:
                _cleanup_tenant(db, t2_id)
            sa_row = db.execute(
                select(User).where(User.identifier == sa_email)
            ).scalar_one_or_none()
            if sa_row is not None:
                db.execute(delete(RefreshToken).where(RefreshToken.user_id == sa_row.id))
                db.delete(sa_row)
                db.commit()


def main() -> int:
    if _mysql_available():
        return _run_suite("mysql")
    with tempfile.TemporaryDirectory() as tmpdir:
        db_file = Path(tmpdir) / "test_task_121.sqlite3"
        test_engine = create_engine(
            f"sqlite+pysqlite:///{db_file.as_posix()}",
            connect_args={"check_same_thread": False},
        )
        db_mod.engine = test_engine
        db_mod.SessionLocal = sessionmaker(
            autocommit=False, autoflush=False, bind=test_engine
        )
        init_db_mod.engine = test_engine
        try:
            return _run_suite("sqlite_fallback")
        finally:
            test_engine.dispose()


if __name__ == "__main__":
    raise SystemExit(main())
