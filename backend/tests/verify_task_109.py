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
from app.models.core_operations import (  # noqa: E402
    InventoryMovement,
    OperationalIncome,
    ReceivablePayment,
    SalesItem,
    SalesTransaction,
)
from app.models.customer_recurring import Customer  # noqa: E402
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


def _create_tenant_with_staff(tag: str, suffix: str) -> Dict[str, str]:
    t_pub = str(uuid.uuid4())
    pin = "246810"
    email = f"owner-109-{suffix}-{tag}@niatra.local"
    staff_email = f"staff-109-{suffix}-{tag}@niatra.local"
    with db_mod.SessionLocal() as db:
        now = utcnow()
        tenant = Tenant(
            public_id=t_pub,
            name=f"Farm Dashboard Buckets {suffix} {tag}",
            slug=f"farm-109-{suffix}-{tag}",
            subscription_plan="BASIC",
            subscription_status="AKTIF",
            subscription_start_at=now,
            subscription_expires_at=now.replace(year=2030),
            max_branches=1,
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
        ensure_tenant_addons(db, tenant)
        ensure_default_roles(db, t_pub)
        ensure_tenant_coa(db, t_pub)
        db.add(TenantSetting(tenant_id=t_pub, is_pkp=False, tax_enabled=False))

        # Custom role yang boleh lihat finance_sak tapi TIDAK boleh lihat HPP (can_view_cost=False)
        no_cost_role = TenantRole(
            tenant_id=t_pub,
            name="Admin Dashboard Tanpa HPP",
            slug=f"admin-no-hpp-{tag}-{suffix}",
            is_system_owner=False,
            is_active=True,
        )
        db.add(no_cost_role)
        db.flush()
        db.add(
            TenantRolePermission(
                tenant_id=t_pub,
                role_id=no_cost_role.id,
                module_code="finance_sak",
                can_view=True,
                can_create_edit=False,
                can_delete=False,
                can_view_cost=False,
            )
        )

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
        staff = User(
            public_id=str(uuid.uuid4()),
            tenant_id=t_pub,
            branch_id=branch.public_id,
            full_name=f"Staff {suffix} {tag}",
            identifier=staff_email,
            email=staff_email,
            password_hash=pin_h,
            pin_hash=pin_h,
            role="staff",
            custom_role_id=no_cost_role.id,
            is_active=True,
        )
        db.add(owner)
        db.add(staff)
        db.commit()
        return {
            "tenant_id": t_pub,
            "branch_id": branch.public_id,
            "email": email,
            "staff_email": staff_email,
            "pin": pin,
        }


def _cleanup_tenant(db: Session, tid: str) -> None:
    je_ids = db.execute(select(JournalEntry.id).where(JournalEntry.tenant_id == tid)).scalars().all()
    if je_ids:
        db.execute(delete(JournalLine).where(JournalLine.journal_entry_id.in_(je_ids)))
    db.execute(delete(JournalEntry).where(JournalEntry.tenant_id == tid))
    db.execute(delete(InventoryMovement).where(InventoryMovement.tenant_id == tid))
    db.execute(delete(ReceivablePayment).where(ReceivablePayment.tenant_id == tid))
    db.execute(delete(SalesItem).where(SalesItem.tenant_id == tid))
    db.execute(delete(SalesTransaction).where(SalesTransaction.tenant_id == tid))
    db.execute(delete(OperationalIncome).where(OperationalIncome.tenant_id == tid))
    db.execute(delete(MasterItem).where(MasterItem.tenant_id == tid))
    db.execute(delete(KoiItem).where(KoiItem.tenant_id == tid))
    db.execute(delete(Customer).where(Customer.tenant_id == tid))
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
    t1 = _create_tenant_with_staff(tag, "a")
    t2 = _create_tenant_with_staff(tag, "b")

    try:
        c_owner = TestClient(app)
        c_staff = TestClient(app)
        c2 = TestClient(app)
        csrf1 = _login_and_csrf(c_owner, t1["email"], t1["pin"])
        _login_and_csrf(c_staff, t1["staff_email"], t1["pin"])
        _login_and_csrf(c2, t2["email"], t2["pin"])

        # 1. Transaksi Penjualan Biasa (Bukan Retur)
        s_res = c_owner.post(
            "/api/v1/pos/sales",
            headers=csrf1,
            json={
                "customer_name": "Pak Danu Pembeli",
                "customer_whatsapp": "081211223109",
                "payment_method": "cash",
                "items": [
                    {
                        "source_mode": "direct",
                        "item_name": "Koi Showa 35cm",
                        "qty": 2,
                        "unit_hpp": "120000.00",
                        "unit_price": "200000.00",
                    }
                ],
                "client_request_id": f"sale-109-{tag}",
            },
        )
        assert s_res.status_code == 201, s_res.text

        # 2. Transaksi Barang Retur terpisah
        r_res = c_owner.post(
            "/api/v1/pos/returns",
            headers=csrf1,
            json={
                "reference_sale_public_id": s_res.json()["public_id"],
                "customer_name": "Ibu Dewi Retur",
                "payment_method": "cash",
                "return_reason": "Salah ukuran ikan",
                "items": [
                    {
                        "source_mode": "direct",
                        "item_name": "Barang Retur Filter",
                        "qty": 1,
                        "unit_hpp": "30000.00",
                        "unit_price": "50000.00",
                        "return_reason": "Salah ukuran ikan",
                    }
                ],
                "client_request_id": f"ret-109-{tag}",
            },
        )
        assert r_res.status_code == 201, r_res.text

        # 3. Verifikasi GET /api/v1/dashboard/owner-summary mengolah dua wadah terpisah
        dash_owner = c_owner.get("/api/v1/dashboard/owner-summary")
        assert dash_owner.status_code == 200, dash_owner.text
        d1 = dash_owner.json()
        assert d1["can_view_cost"] is True
        assert d1["today_transactions_count"] == 1
        assert Decimal(str(d1["today_transactions_total"])) == Decimal("400000.00")

        bs = d1["bucket_summary"]
        ab = d1["analytic_items_bucket"]
        rb = d1["return_items_bucket"]
        assert bs is not None and ab is not None and rb is not None
        assert ab["bucket_code"] == "analytic"
        assert rb["bucket_code"] == "return"
        assert [it["item_name"] for it in ab["items"]] == ["Koi Showa 35cm"]
        assert [it["item_name"] for it in rb["items"]] == ["Barang Retur Filter"]
        assert Decimal(str(bs["analytic_revenue_total"])) == Decimal("400000.00")
        assert Decimal(str(bs["return_amount_total"])) == Decimal("50000.00")
        assert Decimal(str(bs["net_after_return_total"])) == Decimal("350000.00")
        assert ab["items"][0]["total_profit"] is not None
        assert Decimal(str(ab["items"][0]["total_profit"])) == Decimal("160000.00")

        # 4. RBAC: Staff dengan can_view_cost=False tidak boleh melihat total_profit HPP
        dash_staff = c_staff.get("/api/v1/dashboard/owner-summary")
        assert dash_staff.status_code == 200, dash_staff.text
        d_staff = dash_staff.json()
        assert d_staff["can_view_cost"] is False
        assert d_staff["analytic_items_bucket"]["items"][0]["total_profit"] is None

        # 5. Isolasi Tenant: Tenant B tidak boleh melihat wadah Tenant A
        dash_t2 = c2.get("/api/v1/dashboard/owner-summary")
        assert dash_t2.status_code == 200
        d2 = dash_t2.json()
        assert d2["analytic_items_bucket"]["total_unique_items"] == 0
        assert d2["return_items_bucket"]["total_unique_items"] == 0
        assert Decimal(str(d2["bucket_summary"]["analytic_revenue_total"])) == Decimal("0.00")

        print(f"VERIFY_TASK_109=ALL_PASS DB_MODE={db_mode}")
        return 0
    finally:
        with db_mod.SessionLocal() as db:
            _cleanup_tenant(db, t1["tenant_id"])
            _cleanup_tenant(db, t2["tenant_id"])


def main() -> int:
    if _mysql_available():
        return _run_suite("mysql")

    with tempfile.TemporaryDirectory() as tmpdir:
        sqlite_path = Path(tmpdir) / "niatra_task109.sqlite"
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
