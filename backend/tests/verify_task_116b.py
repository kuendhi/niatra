import sys
import tempfile
import uuid
from datetime import timedelta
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
from app.models.tenant_setting import TenantSetting  # noqa: E402
from app.models.user import User  # noqa: E402
from app.services.entitlement_service import cleanup_legacy_basic_ai_flags  # noqa: E402
from app.core.crypto_vault import encrypt_secret  # noqa: E402
from app.services.package_catalog_service import ensure_default_packages_and_addons  # noqa: E402
from app.services.security_utils import hash_password, utcnow  # noqa: E402


def _login_and_csrf(client: TestClient, identifier: str, pin: str) -> Dict[str, str]:
    res = client.post("/api/v1/auth/login", json={"identifier": identifier, "pin": pin})
    assert res.status_code == 200, f"Login gagal ({identifier}): {res.status_code} {res.text}"
    csrf = client.cookies.get("XSRF-TOKEN") or ""
    assert csrf, "Cookie XSRF-TOKEN tidak ditemukan."
    return {"X-CSRF-Token": csrf}


def _cleanup_tenant(db: Session, tid: str) -> None:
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


def _assert_ai_locked(client: TestClient, csrf_headers: Dict[str, str]) -> None:
    assert "ai_assistant" not in client.get("/api/v1/auth/me").json().get("active_addons", [])
    for path in (
        "/api/v1/ai-recaps/status",
        "/api/v1/wizard/voice-sale/status",
        "/api/v1/wizard/voice-income/status",
        "/api/v1/wizard/voice-expense/status",
        "/api/v1/wizard/voice-quick-receipt/status",
    ):
        assert client.get(path).status_code == 403, f"Harus terkunci 403: {path}"
    assert (
        client.post(
            "/api/v1/ai-recaps/generate",
            headers=csrf_headers,
            json={"recap_type": "daily_summary"},
        ).status_code
        == 403
    )
    assert (
        client.post(
            "/api/v1/wizard/voice-sale/turn",
            headers=csrf_headers,
            json={"utterance": "jual pelet"},
        ).status_code
        == 403
    )


def _run_suite(db_mode: str) -> int:
    if db_mode == "mysql":
        init_db_mod.run_migrations()
    else:
        db_mod.Base.metadata.create_all(bind=db_mod.engine)
        init_db_mod._ensure_phase108_sales_return_bucket_columns()

    tag = uuid.uuid4().hex[:6]
    pin = "246810"
    sa_email = f"sa-116b-{tag}@niatra.local"
    legacy_email = f"legacy-116b-{tag}@niatra.local"
    expired_email = f"expired-116b-{tag}@niatra.local"
    clean_email = f"clean-116b-{tag}@niatra.local"

    t_legacy_id = ""
    t_expired_id = ""
    t_clean_id = ""

    with db_mod.SessionLocal() as db:
        ensure_default_packages_and_addons(db)
        sa_hash = hash_password(pin)
        db.add(
            User(
                public_id=str(uuid.uuid4()),
                tenant_id=None,
                branch_id=None,
                full_name=f"Superadmin 116B {tag}",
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
        c_legacy = TestClient(app)
        c_expired = TestClient(app)
        c_clean = TestClient(app)

        csrf_sa = _login_and_csrf(c_sa, sa_email, pin)

        for target, name, email in (
            ("legacy", f"Basic Legacy {tag}", legacy_email),
            ("expired", f"Basic Expired {tag}", expired_email),
            ("clean", f"Basic Clean {tag}", clean_email),
        ):
            r = c_sa.post(
                "/api/superadmin/tenants",
                headers=csrf_sa,
                json={
                    "farm_name": name,
                    "owner_name": f"Owner {target}",
                    "owner_identifier": email,
                    "owner_pin": pin,
                    "subscription_plan": "BASIC",
                    "business_mode": "koi_farm",
                    "duration_days": 30,
                    "max_branches": 1,
                },
            )
            assert r.status_code == 201, r.text
            if target == "legacy":
                t_legacy_id = r.json()["public_id"]
            elif target == "expired":
                t_expired_id = r.json()["public_id"]
            else:
                t_clean_id = r.json()["public_id"]

        # 1. Suntikkan flag aktif lama pada Paket BASIC tanpa order pembelian sah (baik Tenant.ai_api_enabled maupun TenantAddon)
        with db_mod.SessionLocal() as db:
            ten_leg = db.execute(
                select(Tenant).where(Tenant.public_id == t_legacy_id)
            ).scalar_one()
            ten_leg.ai_api_enabled = True
            ten_leg.ai_provider = "gemini"
            ten_leg.ai_model = "gemini-3.5-flash-lite"
            ten_leg.ai_api_key = encrypt_secret(f"AIzaLegacy116B-{tag}")

            addon_leg = db.execute(
                select(TenantAddon).where(
                    TenantAddon.tenant_id == t_legacy_id,
                    TenantAddon.addon_code == "ai_assistant",
                )
            ).scalar_one()
            addon_leg.is_enabled = True
            addon_leg.expires_at = None

            addon_exp = db.execute(
                select(TenantAddon).where(
                    TenantAddon.tenant_id == t_expired_id,
                    TenantAddon.addon_code == "ai_assistant",
                )
            ).scalar_one()
            addon_exp.is_enabled = True
            addon_exp.expires_at = utcnow() - timedelta(days=2)
            db.commit()

        csrf_legacy = _login_and_csrf(c_legacy, legacy_email, pin)
        csrf_expired = _login_and_csrf(c_expired, expired_email, pin)
        csrf_clean = _login_and_csrf(c_clean, clean_email, pin)

        # 2. SEBELUM skrip cleanup dijalankan: penguncian runtime tetap menolak akses!
        _assert_ai_locked(c_legacy, csrf_legacy)
        _assert_ai_locked(c_expired, csrf_expired)
        _assert_ai_locked(c_clean, csrf_clean)

        store_leg = c_legacy.get("/api/v1/settings/addons/store").json()
        ai_store_leg = next(
            it for it in store_leg["items"] if it["addon_code"] == "ai_assistant"
        )
        assert ai_store_leg["is_effectively_active"] is False
        assert ai_store_leg["is_enabled"] is False
        assert ai_store_leg["purchasable"] is True

        summary_leg = c_legacy.get("/api/v1/settings/addons").json()
        ai_sum_leg = next(
            it for it in summary_leg["addons"] if it["addon_code"] == "ai_assistant"
        )
        assert ai_sum_leg["is_effectively_active"] is False
        assert ai_sum_leg["is_enabled"] is False

        # 3. Uji skrip/mekanisme cleanup idempoten (--dry-run -> apply -> re-run 0 perubahan) + AuditLog
        with db_mod.SessionLocal() as db:
            dry_res = cleanup_legacy_basic_ai_flags(db, dry_run=True)
            assert dry_res["locked_tenants_count"] >= 2
            assert t_legacy_id in dry_res["locked_tenant_ids"]
            assert t_expired_id in dry_res["locked_tenant_ids"]

            apply_res = cleanup_legacy_basic_ai_flags(db, dry_run=False)
            db.commit()
            assert apply_res["locked_tenants_count"] >= 2
            assert t_legacy_id in apply_res["locked_tenant_ids"]

            leg_row_after = db.execute(
                select(TenantAddon).where(
                    TenantAddon.tenant_id == t_legacy_id,
                    TenantAddon.addon_code == "ai_assistant",
                )
            ).scalar_one()
            leg_tenant_after = db.execute(
                select(Tenant).where(Tenant.public_id == t_legacy_id)
            ).scalar_one()
            assert leg_row_after.is_enabled is False
            assert leg_tenant_after.ai_api_enabled is False

            audits = (
                db.execute(
                    select(AuditLog).where(
                        AuditLog.tenant_id == t_legacy_id,
                        AuditLog.action == "BASIC_LEGACY_AI_FLAG_LOCK",
                    )
                )
                .scalars()
                .all()
            )
            assert len(audits) == 1

            rerun_res = cleanup_legacy_basic_ai_flags(db, dry_run=False)
            db.commit()
            assert rerun_res["locked_tenants_count"] == 0

        # 4. Setelah membeli add-on mandiri & di-ACC Super Admin: t_legacy terbuka, tenant lain tetap terkunci (isolasi tenant_id)
        order_res = c_legacy.post(
            "/api/v1/settings/addons/purchase",
            headers=csrf_legacy,
            json={
                "addon_code": "ai_assistant",
                "duration_code": "1_month",
                "duration_days": 30,
                "payment_status": "paid",
                "payment_method": "transfer",
                "paid_amount": "25000.00",
                "billing_channel": "manual_transfer",
                "external_tx_ref": f"TRF-116B-{tag}",
                "client_request_id": f"order-116b-{tag}",
            },
        )
        assert order_res.status_code == 201, order_res.text
        order_pub = order_res.json()["order"]["public_id"]
        assert Decimal(str(order_res.json()["order"]["total_price"])) == Decimal("25000.00")
        _assert_ai_locked(c_legacy, csrf_legacy)

        # Isolasi tenant_id: tenant lain tidak boleh konfirmasi/ACC
        assert (
            c_clean.post(
                f"/api/v1/settings/addons/orders/{order_pub}/confirm",
                headers=csrf_clean,
                json={"payment_status": "paid", "paid_amount": "25000.00"},
            ).status_code
            == 404
        )

        acc_res = c_sa.post(
            f"/api/superadmin/addon-orders/{order_pub}/approve",
            headers=csrf_sa,
            json={"paid_amount": "25000.00", "verification_notes": "ACC add-on AI 116B"},
        )
        assert acc_res.status_code == 200, acc_res.text

        # Cleanup idempoten tidak boleh membatalkan add-on yang sudah dibeli & di-ACC sah
        with db_mod.SessionLocal() as db:
            safe_rerun = cleanup_legacy_basic_ai_flags(db, dry_run=False)
            db.commit()
            assert safe_rerun["locked_tenants_count"] == 0

        assert "ai_assistant" in c_legacy.get("/api/v1/auth/me").json().get("active_addons", [])
        assert c_legacy.get("/api/v1/ai-recaps/status").status_code == 200
        assert c_legacy.get("/api/v1/wizard/voice-sale/status").status_code == 200
        _assert_ai_locked(c_clean, csrf_clean)
        _assert_ai_locked(c_expired, csrf_expired)

        print(f"VERIFY_TASK_116B=ALL_PASS DB_MODE={db_mode}")
        return 0
    finally:
        with db_mod.SessionLocal() as db:
            for tid in (t_legacy_id, t_expired_id, t_clean_id):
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
        sqlite_path = Path(tmpdir) / "niatra_task116b.sqlite"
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
