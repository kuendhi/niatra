import sys
import tempfile
import uuid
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
from app.services.accounting_service import ensure_tenant_coa  # noqa: E402
from app.services.entitlement_service import ensure_default_roles, ensure_tenant_addons  # noqa: E402
from app.services.security_utils import hash_password, utcnow  # noqa: E402


def _login_and_csrf(client: TestClient, identifier: str, pin: str) -> Dict[str, str]:
    res = client.post("/api/v1/auth/login", json={"identifier": identifier, "pin": pin})
    assert res.status_code == 200, f"Login gagal ({identifier}): {res.status_code} {res.text}"
    csrf = client.cookies.get("XSRF-TOKEN") or ""
    assert csrf, "Cookie XSRF-TOKEN tidak ditemukan."
    return {"X-CSRF-Token": csrf}


def _create_tenant(tag: str, suffix: str, *, plan: str, enable_pond_addon: bool) -> Dict[str, str]:
    t_pub = str(uuid.uuid4())
    pin = "246810"
    email = f"owner-110-{suffix}-{tag}@niatra.local"
    with db_mod.SessionLocal() as db:
        now = utcnow()
        tenant = Tenant(
            public_id=t_pub,
            name=f"Farm Koi Guard {suffix} {tag}",
            slug=f"farm-110-{suffix}-{tag}",
            subscription_plan=plan,
            subscription_status="AKTIF",
            subscription_start_at=now,
            subscription_expires_at=now.replace(year=2030),
            max_branches=1,
            business_mode="koi_farm",
            ai_api_enabled=False,
        )
        db.add(tenant)
        db.flush()
        branch = Branch(
            tenant_id=t_pub,
            name="Cabang Utama",
            is_main=True,
            is_active=True,
        )
        db.add(branch)
        db.flush()
        wh = PondWarehouse(
            tenant_id=t_pub,
            branch_id=branch.public_id,
            name="Gudang Utama",
            type="GUDANG",
            status="AKTIF",
            is_default_warehouse=True,
        )
        db.add(wh)
        addons = ensure_tenant_addons(db, tenant)
        for row in addons:
            if row.addon_code == "pond_management":
                row.is_enabled = enable_pond_addon
        ensure_default_roles(db, t_pub)
        ensure_tenant_coa(db, t_pub)
        db.add(TenantSetting(tenant_id=t_pub, is_pkp=False, tax_enabled=False))
        pin_h = hash_password(pin)
        owner = User(
            public_id=str(uuid.uuid4()),
            tenant_id=t_pub,
            branch_id=branch.public_id,
            full_name=f"Owner {suffix} {tag}",
            identifier=email,
            email=email,
            password_hash=pin_h,
            pin_hash=pin_h,
            role="owner",
            is_active=True,
        )
        db.add(owner)
        db.commit()
        return {
            "tenant_id": t_pub,
            "branch_id": branch.public_id,
            "email": email,
            "pin": pin,
        }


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
    # Tenant 1: Paket BASIC tanpa pond_management
    t_basic = _create_tenant(tag, "basic", plan="BASIC", enable_pond_addon=False)
    # Tenant 2: Paket TANI_BUDIDAYA dengan pond_management aktif
    t_pro = _create_tenant(tag, "pro", plan="TANI_BUDIDAYA", enable_pond_addon=True)
    # Tenant 3: Tenant lain dengan pond_management aktif untuk uji isolasi tenant_id
    t_pro_other = _create_tenant(tag, "pro2", plan="TANI_BUDIDAYA", enable_pond_addon=True)

    try:
        c_basic = TestClient(app)
        c_pro = TestClient(app)
        c_other = TestClient(app)
        csrf_basic = _login_and_csrf(c_basic, t_basic["email"], t_basic["pin"])
        csrf_pro = _login_and_csrf(c_pro, t_pro["email"], t_pro["pin"])
        _login_and_csrf(c_other, t_pro_other["email"], t_pro_other["pin"])

        # 1. Paket BASIC: active_addons tidak boleh berisi pond_management & /api/v1/koi wajib 403
        me_basic = c_basic.get("/api/v1/auth/me")
        assert me_basic.status_code == 200
        assert "pond_management" not in me_basic.json().get("active_addons", [])

        koi_list_basic = c_basic.get("/api/v1/koi")
        assert koi_list_basic.status_code == 403, (
            f"Paket BASIC harus ditolak 403 saat mengakses /api/v1/koi, dapat {koi_list_basic.status_code}"
        )

        koi_create_basic = c_basic.post(
            "/api/v1/koi",
            headers=csrf_basic,
            json={
                "branch_id": t_basic["branch_id"],
                "sku": f"KOI-BASIC-{tag}",
                "name": "Kohaku Dilarang Basic",
                "variety": "Kohaku",
                "size_cm": "35.00",
                "sell_price": "500000.00",
                "cost_price": "250000.00",
                "stock_qty": 1,
                "status": "available",
            },
        )
        assert koi_create_basic.status_code == 403

        # Namun fitur Core Paket BASIC (Master Barang & POS) wajib tetap 200/201 normal
        master_basic = c_basic.get("/api/v1/master-items")
        assert master_basic.status_code == 200
        pos_basic = c_basic.post(
            "/api/v1/pos/sales",
            headers=csrf_basic,
            json={
                "customer_name": "Pembeli Paket Basic",
                "payment_method": "cash",
                "items": [
                    {
                        "source_mode": "direct",
                        "item_name": "Pelet Paket Basic",
                        "qty": 1,
                        "unit_hpp": "40000.00",
                        "unit_price": "65000.00",
                    }
                ],
                "client_request_id": f"basic-pos-{tag}",
            },
        )
        assert pos_basic.status_code == 201, pos_basic.text

        # 2. Paket TANI_BUDIDAYA (pond_management aktif): /api/v1/koi boleh 200/201 & terisolasi tenant_id
        me_pro = c_pro.get("/api/v1/auth/me")
        assert me_pro.status_code == 200
        assert "pond_management" in me_pro.json().get("active_addons", [])

        koi_create_pro = c_pro.post(
            "/api/v1/koi",
            headers=csrf_pro,
            json={
                "branch_id": t_pro["branch_id"],
                "sku": f"KOI-PRO-{tag}",
                "name": "Showa Pro Guard",
                "variety": "Showa",
                "size_cm": "40.00",
                "sell_price": "1500000.00",
                "cost_price": "900000.00",
                "stock_qty": 2,
                "status": "available",
            },
        )
        assert koi_create_pro.status_code == 201, koi_create_pro.text
        koi_pub = koi_create_pro.json()["public_id"]

        koi_list_pro = c_pro.get("/api/v1/koi")
        assert koi_list_pro.status_code == 200
        assert len(koi_list_pro.json()) == 1

        # Isolasi Tenant Mutlak: tenant Pro lain tidak bisa akses koi milik tenant Pro A
        assert c_other.get(f"/api/v1/koi/{koi_pub}").status_code == 404

        # 3. Anti-Bot & Security Headers: tolak UA scanner & probing sensitif, pasang X-Robots-Tag, lolosan Android hybrid
        assert c_basic.get("/.env").status_code == 403
        assert c_basic.get("/wp-login.php").status_code == 403
        bot_req = c_basic.get("/api/v1/health", headers={"User-Agent": "sqlmap/1.7.2"})
        assert bot_req.status_code == 403

        legit_android = c_pro.get(
            "/api/v1/koi",
            headers={"User-Agent": "Mozilla/5.0 (Linux; Android 13) NiatraAndroidHybrid"},
        )
        assert legit_android.status_code == 200
        assert "noindex" in (legit_android.headers.get("X-Robots-Tag") or "").lower()

        # Bot scanner yang coba tembak API tetap ditolak 403 walau memakai cookie akun sah
        assert (
            c_pro.get("/api/v1/koi", headers={"User-Agent": "Nikto/2.1.6"}).status_code == 403
        )

        print(f"VERIFY_TASK_110=ALL_PASS DB_MODE={db_mode}")
        return 0
    finally:
        with db_mod.SessionLocal() as db:
            _cleanup_tenant(db, t_basic["tenant_id"])
            _cleanup_tenant(db, t_pro["tenant_id"])
            _cleanup_tenant(db, t_pro_other["tenant_id"])


def main() -> int:
    if _mysql_available():
        return _run_suite("mysql")

    with tempfile.TemporaryDirectory() as tmpdir:
        sqlite_path = Path(tmpdir) / "niatra_task110.sqlite"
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
