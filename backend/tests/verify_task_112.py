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
from app.models.core_operations import InventoryMovement, SalesItem, SalesTransaction  # noqa: E402
from app.models.customer_recurring import Customer  # noqa: E402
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


def _create_tenant(tag: str, suffix: str) -> Dict[str, str]:
    t_pub = str(uuid.uuid4())
    pin = "246810"
    email = f"owner-112-{suffix}-{tag}@niatra.local"
    with db_mod.SessionLocal() as db:
        now = utcnow()
        tenant = Tenant(
            public_id=t_pub,
            name=f"Farm Practical PDF {suffix} {tag}",
            slug=f"farm-112-{suffix}-{tag}",
            subscription_plan="BASIC",
            subscription_status="AKTIF",
            subscription_start_at=now,
            subscription_expires_at=now.replace(year=2030),
            max_branches=1,
            ai_api_enabled=False,
        )
        db.add(tenant)
        db.flush()
        branch = Branch(tenant_id=t_pub, name="Cabang Utama", is_main=True, is_active=True)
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
        return {"tenant_id": t_pub, "branch_id": branch.public_id, "email": email, "pin": pin}


def _cleanup_tenant(db: Session, tid: str) -> None:
    je_ids = db.execute(select(JournalEntry.id).where(JournalEntry.tenant_id == tid)).scalars().all()
    if je_ids:
        db.execute(delete(JournalLine).where(JournalLine.journal_entry_id.in_(je_ids)))
    db.execute(delete(JournalEntry).where(JournalEntry.tenant_id == tid))
    db.execute(delete(InventoryMovement).where(InventoryMovement.tenant_id == tid))
    db.execute(delete(SalesItem).where(SalesItem.tenant_id == tid))
    db.execute(delete(SalesTransaction).where(SalesTransaction.tenant_id == tid))
    db.execute(delete(MasterItem).where(MasterItem.tenant_id == tid))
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
    t1 = _create_tenant(tag, "a")
    t2 = _create_tenant(tag, "b")

    try:
        c_unauth = TestClient(app)
        assert c_unauth.get("/api/v1/reports/practical/export-pdf").status_code == 401

        c1 = TestClient(app)
        c2 = TestClient(app)
        csrf1 = _login_and_csrf(c1, t1["email"], t1["pin"])
        _login_and_csrf(c2, t2["email"], t2["pin"])

        sale_res = c1.post(
            "/api/v1/pos/sales",
            headers=csrf1,
            json={
                "customer_name": "Pembeli Praktis",
                "payment_method": "cash",
                "items": [
                    {
                        "source_mode": "direct",
                        "item_name": "Pakan Koi Praktis",
                        "qty": 2,
                        "unit_hpp": "60000.00",
                        "unit_price": "100000.00",
                    }
                ],
                "client_request_id": f"sale-112-{tag}",
            },
        )
        assert sale_res.status_code == 201, sale_res.text

        for period in ("today", "month"):
            rep = c1.get(f"/api/v1/reports/practical?period={period}")
            assert rep.status_code == 200, rep.text
            rep_json = rep.json()
            assert Decimal(str(rep_json["revenue_total"])) >= Decimal("0.00")
            assert Decimal(str(rep_json["cash_ready_balance"])) >= Decimal("0.00")
            assert len(rep_json["cards"]) >= 1

            pdf_res = c1.get(f"/api/v1/reports/practical/export-pdf?period={period}")
            assert pdf_res.status_code == 200, pdf_res.text
            assert pdf_res.headers.get("content-type", "").startswith("application/pdf")
            cd = pdf_res.headers.get("content-disposition", "")
            assert f"niatra-laporan-praktis-{period}-a4-" in cd and ".pdf" in cd
            assert pdf_res.content.startswith(b"%PDF-"), "Isi PDF tidak valid"
            assert len(pdf_res.content) > 1000

        # Isolasi Tenant B tidak boleh membaca data Tenant A ataupun branch Tenant A
        cross_rep = c2.get(f"/api/v1/reports/practical/export-pdf?branch_public_id={t1['branch_id']}")
        assert cross_rep.status_code in (403, 404), f"Seharusnya ditolak, dapat {cross_rep.status_code}"

        rep2 = c2.get("/api/v1/reports/practical?period=today")
        assert rep2.status_code == 200
        assert Decimal(str(rep2.json()["revenue_total"])) == Decimal("0.00")
        assert Decimal(str(rep2.json()["cash_ready_balance"])) == Decimal("0.00")

        print(f"VERIFY_TASK_112=ALL_PASS DB_MODE={db_mode}")
        return 0
    finally:
        with db_mod.SessionLocal() as db:
            _cleanup_tenant(db, t1["tenant_id"])
            _cleanup_tenant(db, t2["tenant_id"])


def main() -> int:
    if _mysql_available():
        return _run_suite("mysql")

    with tempfile.TemporaryDirectory() as tmpdir:
        sqlite_path = Path(tmpdir) / "niatra_task112.sqlite"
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
