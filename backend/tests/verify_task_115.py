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
    RentalPricingRule,
    TenantAddon,
    TenantRole,
    TenantRolePermission,
)
from app.models.tenant_setting import TenantSetting  # noqa: E402
from app.models.user import User  # noqa: E402
from app.services.security_utils import hash_password  # noqa: E402


def _login_and_csrf(client: TestClient, identifier: str, pin: str) -> Dict[str, str]:
    res = client.post("/api/v1/auth/login", json={"identifier": identifier, "pin": pin})
    assert res.status_code == 200, f"Login gagal ({identifier}): {res.status_code} {res.text}"
    csrf = client.cookies.get("XSRF-TOKEN") or ""
    assert csrf, "Cookie XSRF-TOKEN tidak ditemukan."
    return {"X-CSRF-Token": csrf}


def _cleanup_tenant(db: Session, tid: str) -> None:
    db.execute(delete(AddonPurchaseOrder).where(AddonPurchaseOrder.tenant_id == tid))
    db.execute(delete(RentalPricingRule).where(RentalPricingRule.tenant_id == tid))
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
    sa_email = f"sa-115-{tag}@niatra.local"
    owner_a_email = f"own-a-115-{tag}@niatra.local"
    owner_b_email = f"own-b-115-{tag}@niatra.local"

    t_a_id = ""
    t_b_id = ""
    created_rule_ids = []

    with db_mod.SessionLocal() as db:
        sa_hash = hash_password(pin)
        db.add(
            User(
                public_id=str(uuid.uuid4()),
                tenant_id=None,
                branch_id=None,
                full_name=f"Superadmin 115 {tag}",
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
        c_a = TestClient(app)
        c_b = TestClient(app)

        csrf_sa = _login_and_csrf(c_sa, sa_email, pin)

        res_a = c_sa.post(
            "/api/superadmin/tenants",
            headers=csrf_sa,
            json={
                "farm_name": f"Farm Marketplace A {tag}",
                "owner_name": "Owner A 115",
                "owner_identifier": owner_a_email,
                "owner_pin": pin,
                "subscription_plan": "BASIC",
                "business_mode": "koi_farm",
                "duration_days": 30,
                "max_branches": 1,
            },
        )
        assert res_a.status_code == 201, res_a.text
        t_a_id = res_a.json()["public_id"]

        res_b = c_sa.post(
            "/api/superadmin/tenants",
            headers=csrf_sa,
            json={
                "farm_name": f"Farm Marketplace B {tag}",
                "owner_name": "Owner B 115",
                "owner_identifier": owner_b_email,
                "owner_pin": pin,
                "subscription_plan": "BASIC",
                "business_mode": "koi_farm",
                "duration_days": 30,
                "max_branches": 1,
            },
        )
        assert res_b.status_code == 201, res_b.text
        t_b_id = res_b.json()["public_id"]

        csrf_a = _login_and_csrf(c_a, owner_a_email, pin)
        csrf_b = _login_and_csrf(c_b, owner_b_email, pin)

        # 1a. Katalog awal otomatis memuat aturan bundel default Super Admin (multi_branch 3 bln = Rp 80.000 -> Rp 26.666.67 / bln)
        init_store = c_a.get("/api/v1/settings/addons/store")
        assert init_store.status_code == 200, init_store.text
        init_mb = next(
            it for it in init_store.json()["items"] if it["addon_code"] == "multi_branch"
        )
        assert Decimal(str(init_mb["lowest_monthly_price"])) == Decimal("26666.67"), init_mb

        # 1b. Super Admin mengatur skema diskon 1 tahun & durasi kustom 45 hari untuk pond_management
        r_year = c_sa.post(
            "/api/superadmin/rental-pricing",
            headers=csrf_sa,
            json={
                "scope_type": "addon",
                "scope_target": "pond_management",
                "tenant_id": t_a_id,
                "rule_name": f"Promo 1 Tahun Kolam {tag}",
                "duration_code": "1_year",
                "duration_days": 365,
                "price_amount": "360000.00",
                "terms_note": "Diskon tahunan resmi dari Super Admin.",
                "is_active": True,
            },
        )
        assert r_year.status_code in (200, 201), r_year.text
        created_rule_ids.append(r_year.json()["public_id"])

        r_custom = c_sa.post(
            "/api/superadmin/rental-pricing",
            headers=csrf_sa,
            json={
                "scope_type": "addon",
                "scope_target": "pond_management",
                "tenant_id": t_a_id,
                "rule_name": "Uji Coba 45 Hari",
                "duration_code": "custom",
                "duration_days": 45,
                "price_amount": "48000.00",
                "terms_note": "Paket fleksibel 45 hari khusus Super Admin.",
                "is_active": True,
            },
        )
        assert r_custom.status_code in (200, 201), r_custom.text
        created_rule_ids.append(r_custom.json()["public_id"])

        # 2. Owner A membaca katalog add-on marketplace (/api/v1/settings/addons/store)
        store_a = c_a.get("/api/v1/settings/addons/store")
        assert store_a.status_code == 200, store_a.text
        items_a = store_a.json()["items"]
        pond_item = next(it for it in items_a if it["addon_code"] == "pond_management")
        assert pond_item["purchasable"] is True
        assert Decimal(str(pond_item["lowest_monthly_price"])) == Decimal("30000.00"), pond_item
        assert pond_item["lowest_monthly_duration_label"] == "1 Tahun"
        assert Decimal(str(pond_item["max_discount_amount"])) == Decimal("120000.00")

        dur_opts = pond_item["duration_options"]
        year_opt = next(o for o in dur_opts if o["duration_code"] == "1_year")
        assert Decimal(str(year_opt["final_price"])) == Decimal("360000.00")
        assert Decimal(str(year_opt["effective_monthly_price"])) == Decimal("30000.00")
        assert Decimal(str(year_opt["discount_amount"])) == Decimal("120000.00")

        custom_opt = next(
            o for o in dur_opts if o["duration_code"] == "custom" and o["duration_days"] == 45
        )
        assert custom_opt["label"] == "Uji Coba 45 Hari"
        assert Decimal(str(custom_opt["final_price"])) == Decimal("48000.00")
        assert Decimal(str(custom_opt["effective_monthly_price"])) == Decimal("32000.00")

        # Multi-branch pakai bundel 3 bulan default Rp 80.000 -> Rp 26.666.67 / bln (Decimal ROUND_HALF_UP)
        mb_item = next(it for it in items_a if it["addon_code"] == "multi_branch")
        assert Decimal(str(mb_item["lowest_monthly_price"])) == Decimal("26666.67"), mb_item

        # 3. Owner A checkout transfer untuk paket 1 Tahun -> harus waiting_verification (belum aktif sebelum ACC Superadmin)
        assert c_a.get("/api/v1/koi").status_code == 403
        order_res = c_a.post(
            "/api/v1/settings/addons/purchase",
            headers=csrf_a,
            json={
                "addon_code": "pond_management",
                "duration_code": "1_year",
                "duration_days": 365,
                "payment_status": "paid",
                "payment_method": "transfer",
                "paid_amount": "360000.00",
                "billing_channel": "manual_transfer",
                "external_tx_ref": f"TRF-115-{tag}",
                "payment_notes": "Transfer dari pop-up marketplace add-on",
                "client_request_id": f"req-115-{tag}",
            },
        )
        assert order_res.status_code == 201, order_res.text
        ord_data = order_res.json()["order"]
        order_pub = ord_data["public_id"]
        assert ord_data["payment_status"] == "waiting_verification"
        assert Decimal(str(ord_data["total_price"])) == Decimal("360000.00")
        assert c_a.get("/api/v1/koi").status_code == 403

        # 4. Isolasi tenant_id & RBAC ketat
        b_orders = c_b.get("/api/v1/settings/addons/orders")
        assert b_orders.status_code == 200
        assert all(o["public_id"] != order_pub for o in b_orders.json())
        assert (
            c_b.post(
                f"/api/v1/settings/addons/orders/{order_pub}/confirm",
                headers=csrf_b,
                json={"payment_status": "paid", "paid_amount": "360000.00"},
            ).status_code
            == 404
        )
        assert (
            c_b.post(
                f"/api/superadmin/addon-orders/{order_pub}/approve",
                headers=csrf_b,
                json={},
            ).status_code
            == 403
        )

        # 5. Super Admin cek antrean -> verifikasi -> ACC & aktifkan
        sa_queue = c_sa.get("/api/superadmin/addon-orders?status=waiting_verification")
        assert sa_queue.status_code == 200, sa_queue.text
        assert any(o["public_id"] == order_pub for o in sa_queue.json()["items"])

        ver_res = c_sa.post(
            f"/api/superadmin/addon-orders/{order_pub}/verify",
            headers=csrf_sa,
            json={"verified_amount": "360000.00", "verification_notes": "Mutasi cocok"},
        )
        assert ver_res.status_code == 200, ver_res.text
        assert ver_res.json()["order"]["payment_status"] == "verified"

        app_res = c_sa.post(
            f"/api/superadmin/addon-orders/{order_pub}/approve",
            headers=csrf_sa,
            json={"paid_amount": "360000.00", "verification_notes": "ACC aktif"},
        )
        assert app_res.status_code == 200, app_res.text
        assert app_res.json()["order"]["payment_status"] == "paid"

        # Setelah di-ACC Superadmin, Owner A langsung aktif & bisa akses /api/v1/koi
        store_after = c_a.get("/api/v1/settings/addons/store").json()
        pond_after = next(
            it for it in store_after["items"] if it["addon_code"] == "pond_management"
        )
        assert pond_after["is_effectively_active"] is True
        assert int(pond_after["days_remaining"] or 0) >= 364
        assert c_a.get("/api/v1/koi").status_code == 200

        print(f"VERIFY_TASK_115=ALL_PASS DB_MODE={db_mode}")
        return 0
    finally:
        with db_mod.SessionLocal() as db:
            for rid in created_rule_ids:
                db.execute(delete(RentalPricingRule).where(RentalPricingRule.public_id == rid))
            for tid in (t_a_id, t_b_id):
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
        sqlite_path = Path(tmpdir) / "niatra_task115.sqlite"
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
