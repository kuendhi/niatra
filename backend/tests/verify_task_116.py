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
from app.models.core_operations import InventoryMovement, SalesItem, SalesTransaction  # noqa: E402
from app.models.pond_warehouse import PondWarehouse  # noqa: E402
from app.models.refresh_token import RefreshToken  # noqa: E402
from app.models.tenant import Tenant  # noqa: E402
from app.models.tenant_entitlement import (  # noqa: E402
    AddonPurchaseOrder,
    SubscriptionPlan,
    SubscriptionPlanFeature,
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
    db.execute(delete(AddonPurchaseOrder).where(AddonPurchaseOrder.tenant_id == tid))
    db.execute(delete(InventoryMovement).where(InventoryMovement.tenant_id == tid))
    db.execute(delete(SalesItem).where(SalesItem.tenant_id == tid))
    db.execute(delete(SalesTransaction).where(SalesTransaction.tenant_id == tid))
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


def _assert_ai_endpoints_status(
    client: TestClient, csrf_headers: Dict[str, str], *, expected_status: int
) -> None:
    get_paths = (
        "/api/v1/ai-recaps/status",
        "/api/v1/ai-recaps",
        "/api/v1/wizard/voice-sale/status",
        "/api/v1/wizard/voice-income/status",
        "/api/v1/wizard/voice-expense/status",
        "/api/v1/wizard/voice-quick-receipt/status",
    )
    for path in get_paths:
        res = client.get(path)
        assert res.status_code == expected_status, (
            f"GET {path} harus {expected_status}, dapat {res.status_code}: {res.text}"
        )

    if expected_status == 403:
        post_paths = (
            ("/api/v1/ai-recaps/generate", {"recap_type": "daily_summary"}),
            ("/api/v1/wizard/voice-sale/turn", {"utterance": "jual pelet 1"}),
            ("/api/v1/wizard/voice-income/turn", {"utterance": "terima jasa 50rb"}),
            ("/api/v1/wizard/voice-expense/turn", {"utterance": "beli pakan 50rb"}),
            ("/api/v1/wizard/voice-quick-receipt/turn", {"utterance": "kuitansi budi 50rb"}),
        )
        for path, body in post_paths:
            res = client.post(path, headers=csrf_headers, json=body)
            assert res.status_code == 403, (
                f"POST {path} harus 403 untuk Paket BASIC, dapat {res.status_code}: {res.text}"
            )


def _run_suite(db_mode: str) -> int:
    if db_mode == "mysql":
        init_db_mod.run_migrations()
    else:
        db_mod.Base.metadata.create_all(bind=db_mod.engine)
        init_db_mod._ensure_phase108_sales_return_bucket_columns()
        init_db_mod._ensure_phase116_disable_ai_for_basic_plan()

    tag = uuid.uuid4().hex[:6]
    pin = "246810"
    sa_email = f"sa-116-{tag}@niatra.local"
    basic_email = f"basic-116-{tag}@niatra.local"
    legacy_email = f"legacy-116-{tag}@niatra.local"
    bisnis_email = f"bisnis-116-{tag}@niatra.local"

    t_basic_id = ""
    t_legacy_id = ""
    t_bisnis_id = ""

    with db_mod.SessionLocal() as db:
        ensure_default_packages_and_addons(db)
        sa_hash = hash_password(pin)
        db.add(
            User(
                public_id=str(uuid.uuid4()),
                tenant_id=None,
                branch_id=None,
                full_name=f"Superadmin 116 {tag}",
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
        c_legacy = TestClient(app)
        c_bisnis = TestClient(app)

        csrf_sa = _login_and_csrf(c_sa, sa_email, pin)

        # 1. Buat Paket BASIC baru, Paket BASIC legacy (simulasi bawaan lama), dan Paket BISNIS
        r_basic = c_sa.post(
            "/api/superadmin/tenants",
            headers=csrf_sa,
            json={
                "farm_name": f"Toko Basic 116 {tag}",
                "owner_name": "Owner Basic 116",
                "owner_identifier": basic_email,
                "owner_pin": pin,
                "subscription_plan": "BASIC",
                "business_mode": "koi_farm",
                "duration_days": 30,
                "max_branches": 1,
            },
        )
        assert r_basic.status_code == 201, r_basic.text
        t_basic_id = r_basic.json()["public_id"]

        r_legacy = c_sa.post(
            "/api/superadmin/tenants",
            headers=csrf_sa,
            json={
                "farm_name": f"Toko Legacy Basic 116 {tag}",
                "owner_name": "Owner Legacy 116",
                "owner_identifier": legacy_email,
                "owner_pin": pin,
                "subscription_plan": "BASIC",
                "business_mode": "general",
                "duration_days": 30,
                "max_branches": 1,
            },
        )
        assert r_legacy.status_code == 201, r_legacy.text
        t_legacy_id = r_legacy.json()["public_id"]

        r_bisnis = c_sa.post(
            "/api/superadmin/tenants",
            headers=csrf_sa,
            json={
                "farm_name": f"Usaha Bisnis 116 {tag}",
                "owner_name": "Owner Bisnis 116",
                "owner_identifier": bisnis_email,
                "owner_pin": pin,
                "subscription_plan": "BISNIS",
                "business_mode": "koi_farm",
                "duration_days": 30,
                "max_branches": 3,
            },
        )
        assert r_bisnis.status_code == 201, r_bisnis.text
        t_bisnis_id = r_bisnis.json()["public_id"]

        # Simulasi akun BASIC lama yang sempat memiliki ai_assistant aktif gratis (expires_at=None)
        # dan fitur ai_assistant terselip di paket BASIC -> wajib dibersihkan oleh migrasi _ensure_phase116_disable_ai_for_basic_plan
        with db_mod.SessionLocal() as db:
            basic_plan = db.execute(
                select(SubscriptionPlan).where(SubscriptionPlan.plan_code == "BASIC")
            ).scalar_one()
            db.add(
                SubscriptionPlanFeature(
                    plan_id=basic_plan.id,
                    addon_code="ai_assistant",
                    feature_name="Asisten AI Petani & Catat Suara",
                    availability_status="tersedia",
                    is_inherited_core=False,
                    sort_order=99,
                )
            )
            legacy_ai = db.execute(
                select(TenantAddon).where(
                    TenantAddon.tenant_id == t_legacy_id,
                    TenantAddon.addon_code == "ai_assistant",
                )
            ).scalar_one()
            legacy_ai.is_enabled = True
            legacy_ai.expires_at = None
            db.commit()

        init_db_mod._ensure_phase116_disable_ai_for_basic_plan()

        csrf_basic = _login_and_csrf(c_basic, basic_email, pin)
        csrf_legacy = _login_and_csrf(c_legacy, legacy_email, pin)
        csrf_bisnis = _login_and_csrf(c_bisnis, bisnis_email, pin)

        # 2. Verifikasi paket BASIC di Super Admin katalog & akun BASIC / legacy tidak membawa ai_assistant
        pkgs_sa = c_sa.get("/api/superadmin/packages").json()["plans"]
        basic_pkg = next(p for p in pkgs_sa if p["plan_code"] == "BASIC")
        assert all(f["addon_code"] != "ai_assistant" for f in basic_pkg["features"])

        assert "ai_assistant" not in c_basic.get("/api/v1/auth/me").json().get("active_addons", [])
        assert "ai_assistant" not in c_legacy.get("/api/v1/auth/me").json().get("active_addons", [])
        _assert_ai_endpoints_status(c_basic, csrf_basic, expected_status=403)
        _assert_ai_endpoints_status(c_legacy, csrf_legacy, expected_status=403)

        # Fitur Core ERP pada Paket BASIC tetap berfungsi 100%
        assert c_basic.get("/api/v1/master-items").status_code == 200
        pos_basic = c_basic.post(
            "/api/v1/pos/sales",
            headers=csrf_basic,
            json={
                "customer_name": "Pelanggan Core Basic 116",
                "payment_method": "cash",
                "items": [
                    {
                        "source_mode": "direct",
                        "item_name": "Pakan Koi Basic",
                        "qty": 1,
                        "unit_hpp": "40000.00",
                        "unit_price": "60000.00",
                    }
                ],
                "client_request_id": f"basic-116-{tag}",
            },
        )
        assert pos_basic.status_code == 201, pos_basic.text

        # 3. Paket BISNIS tetap memiliki ai_assistant aktif & endpoint AI 200
        assert "ai_assistant" in c_bisnis.get("/api/v1/auth/me").json().get("active_addons", [])
        _assert_ai_endpoints_status(c_bisnis, csrf_bisnis, expected_status=200)

        # 4. Pembelian mandiri add-on ai_assistant oleh akun BASIC + ACC Super Admin + isolasi tenant_id
        store_basic = c_basic.get("/api/v1/settings/addons/store").json()
        ai_item = next(it for it in store_basic["items"] if it["addon_code"] == "ai_assistant")
        assert ai_item["purchasable"] is True
        assert Decimal(str(ai_item["monthly_price"])) == Decimal("25000.00")

        order_res = c_basic.post(
            "/api/v1/settings/addons/purchase",
            headers=csrf_basic,
            json={
                "addon_code": "ai_assistant",
                "duration_code": "1_month",
                "duration_days": 30,
                "payment_status": "paid",
                "payment_method": "transfer",
                "paid_amount": "25000.00",
                "billing_channel": "manual_transfer",
                "external_tx_ref": f"TRF-AI-{tag}",
                "payment_notes": "Beli add-on AI mandiri untuk Paket Basic",
                "client_request_id": f"order-ai-116-{tag}",
            },
        )
        assert order_res.status_code == 201, order_res.text
        order_pub = order_res.json()["order"]["public_id"]
        assert order_res.json()["order"]["payment_status"] == "waiting_verification"
        assert Decimal(str(order_res.json()["order"]["total_price"])) == Decimal("25000.00")

        # Sebelum ACC Super Admin: tetap 403 & tenant lain tidak boleh akses/ACC order ini
        _assert_ai_endpoints_status(c_basic, csrf_basic, expected_status=403)
        assert (
            c_legacy.post(
                f"/api/v1/settings/addons/orders/{order_pub}/confirm",
                headers=csrf_legacy,
                json={"payment_status": "paid", "paid_amount": "25000.00"},
            ).status_code
            == 404
        )
        assert (
            c_legacy.post(
                f"/api/superadmin/addon-orders/{order_pub}/approve",
                headers=csrf_legacy,
                json={},
            ).status_code
            == 403
        )

        # Super Admin ACC order -> ai_assistant langsung aktif khusus untuk t_basic_id
        app_res = c_sa.post(
            f"/api/superadmin/addon-orders/{order_pub}/approve",
            headers=csrf_sa,
            json={"paid_amount": "25000.00", "verification_notes": "ACC add-on AI"},
        )
        assert app_res.status_code == 200, app_res.text
        assert app_res.json()["order"]["payment_status"] == "paid"

        # Jalankan ulang migrasi fase 116: add-on berbayar t_basic_id TIDAK BOLEH dimatikan
        init_db_mod._ensure_phase116_disable_ai_for_basic_plan()

        assert "ai_assistant" in c_basic.get("/api/v1/auth/me").json().get("active_addons", [])
        _assert_ai_endpoints_status(c_basic, csrf_basic, expected_status=200)
        # Tenant BASIC lain (t_legacy_id) tetap terisolasi & tetap 403
        assert "ai_assistant" not in c_legacy.get("/api/v1/auth/me").json().get("active_addons", [])
        _assert_ai_endpoints_status(c_legacy, csrf_legacy, expected_status=403)

        print(f"VERIFY_TASK_116=ALL_PASS DB_MODE={db_mode}")
        return 0
    finally:
        with db_mod.SessionLocal() as db:
            for tid in (t_basic_id, t_legacy_id, t_bisnis_id):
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
        sqlite_path = Path(tmpdir) / "niatra_task116.sqlite"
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
