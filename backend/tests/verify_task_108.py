import sys
import tempfile
import uuid
from decimal import Decimal
from pathlib import Path
from typing import Dict, Generator

from dotenv import load_dotenv
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, delete, func, select, text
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


def _create_tenant(tag: str, suffix: str) -> Dict[str, str]:
    t_pub = str(uuid.uuid4())
    pin = "246810"
    email = f"owner-108-{suffix}-{tag}@niatra.local"
    with db_mod.SessionLocal() as db:
        now = utcnow()
        tenant = Tenant(
            public_id=t_pub,
            name=f"Farm Analytic Retur {suffix} {tag}",
            slug=f"farm-108-{suffix}-{tag}",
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
    t1 = _create_tenant(tag, "a")
    t2 = _create_tenant(tag, "b")

    try:
        c1 = TestClient(app)
        c2 = TestClient(app)
        csrf1 = _login_and_csrf(c1, t1["email"], t1["pin"])
        csrf2 = _login_and_csrf(c2, t2["email"], t2["pin"])

        # 1. Penjualan Biasa (Bukan Retur) pada Tenant A
        sale_res = c1.post(
            "/api/v1/pos/sales",
            headers=csrf1,
            json={
                "customer_name": "Pak Surya Analisa",
                "customer_whatsapp": "081234000108",
                "payment_method": "cash",
                "items": [
                    {
                        "source_mode": "direct",
                        "item_name": "Pelet Premium 10kg",
                        "qty": 3,
                        "unit_hpp": "100000.00",
                        "unit_price": "150000.00",
                    }
                ],
                "client_request_id": f"sale-108-{tag}",
            },
        )
        assert sale_res.status_code == 201, sale_res.text
        sale_json = sale_res.json()
        assert sale_json["transaction_kind"] == "sale"
        assert sale_json["items"][0]["item_bucket"] == "analytic"
        sale_pub = sale_json["public_id"]

        # 2. Catat Retur Terpisah (POST /api/v1/pos/returns)
        ret_res = c1.post(
            "/api/v1/pos/returns",
            headers=csrf1,
            json={
                "reference_sale_public_id": sale_pub,
                "customer_name": "Bu Rina Retur",
                "customer_whatsapp": "081999111108",
                "payment_method": "cash",
                "return_reason": "Kemasan bocor saat tiba",
                "items": [
                    {
                        "source_mode": "direct",
                        "item_name": "Barang Rusak Paket",
                        "qty": 1,
                        "unit_hpp": "40000.00",
                        "unit_price": "75000.00",
                        "return_reason": "Kemasan bocor saat tiba",
                    }
                ],
                "client_request_id": f"ret-108-{tag}",
            },
        )
        assert ret_res.status_code == 201, ret_res.text
        ret_json = ret_res.json()
        assert ret_json["transaction_kind"] == "return"
        assert ret_json["items"][0]["item_bucket"] == "return"
        assert ret_json["return_reason"] == "Kemasan bocor saat tiba"

        # 3. Verifikasi Laporan Analitik memisahkan Wadah Barang Analisa vs Wadah Barang Retur
        ana_res = c1.get("/api/v1/finance/analytics-report?transaction_filter=all")
        assert ana_res.status_code == 200, ana_res.text
        ana = ana_res.json()

        assert ana["transaction_filter"] == "all"
        bs = ana["bucket_summary"]
        assert bs["non_return_transactions_count"] == 1
        assert bs["return_transactions_count"] == 1
        assert bs["analytic_items_count"] == 1
        assert bs["return_items_count"] == 1
        assert Decimal(str(bs["analytic_revenue_total"])) == Decimal("450000.00")
        assert Decimal(str(bs["return_amount_total"])) == Decimal("75000.00")
        assert Decimal(str(bs["net_after_return_total"])) == Decimal("375000.00")

        ab = ana["analytic_items_bucket"]
        rb = ana["return_items_bucket"]
        assert ab["bucket_code"] == "analytic"
        assert ab["transaction_kind"] == "non_return"
        assert [it["item_name"] for it in ab["items"]] == ["Pelet Premium 10kg"]
        assert rb["bucket_code"] == "return"
        assert rb["transaction_kind"] == "return"
        assert [it["item_name"] for it in rb["items"]] == ["Barang Rusak Paket"]
        assert Decimal(str(rb["total_amount"])) == Decimal("75000.00")
        assert rb["customers"][0]["customer_name"] == "Bu Rina Retur"
        assert "Kemasan bocor saat tiba" in rb["items"][0]["return_reasons"]

        # 4. Pastikan Top Selling / Pelanggan Analisa & Dashboard tidak tercampur Barang Retur
        assert [it["item_name"] for it in ana["top_selling_items"]] == ["Pelet Premium 10kg"]
        dash_res = c1.get("/api/v1/dashboard/owner-summary")
        assert dash_res.status_code == 200, dash_res.text
        dash = dash_res.json()
        assert dash["today_transactions_count"] == 1
        assert Decimal(str(dash["today_transactions_total"])) == Decimal("450000.00")

        # 5. Keterpakaian Pelanggan & Barang dari Analisa ke POS / Pemasukan
        cust_sug = c1.get("/api/v1/customers/suggestions")
        assert cust_sug.status_code == 200, cust_sug.text
        cust_names = [c["name"] for c in cust_sug.json()["items"]]
        assert "Pak Surya Analisa" in cust_names

        item_lookup = c1.get("/api/v1/master-items/lookup?q=Pelet")
        assert item_lookup.status_code == 200, item_lookup.text
        assert any("Pelet Premium 10kg" in it["name"] for it in item_lookup.json()["items"])

        # Filter POS Sales: sale vs return
        pos_sale_only = c1.get("/api/v1/pos/sales?transaction_kind=sale")
        assert pos_sale_only.status_code == 200 and pos_sale_only.json()["total"] == 1
        pos_ret_only = c1.get("/api/v1/pos/sales?transaction_kind=return")
        assert pos_ret_only.status_code == 200 and pos_ret_only.json()["total"] == 1

        # 6. Jurnal SAK Retur wajib seimbang (Debit == Kredit)
        with db_mod.SessionLocal() as db:
            jrn = db.execute(
                select(JournalEntry).where(
                    JournalEntry.tenant_id == t1["tenant_id"],
                    JournalEntry.reference_type == "pos_return",
                    JournalEntry.reference_id == ret_json["public_id"],
                )
            ).scalar_one_or_none()
            assert jrn is not None, "Jurnal retur SAK belum terbuat"
            d_sum, c_sum = db.execute(
                select(
                    func.coalesce(func.sum(JournalLine.debit), 0),
                    func.coalesce(func.sum(JournalLine.credit), 0),
                ).where(JournalLine.journal_entry_id == jrn.id)
            ).one()
            assert Decimal(str(d_sum)) == Decimal(str(c_sum)) and Decimal(str(d_sum)) > Decimal("0.00")

        # 7. Isolasi Tenant Mutlak (Tenant B tidak bisa lihat maupun meretur nota Tenant A)
        ana2 = c2.get("/api/v1/finance/analytics-report")
        assert ana2.status_code == 200
        assert ana2.json()["bucket_summary"]["non_return_transactions_count"] == 0
        assert ana2.json()["bucket_summary"]["return_transactions_count"] == 0

        cross_ret = c2.post(
            "/api/v1/pos/returns",
            headers=csrf2,
            json={
                "reference_sale_public_id": sale_pub,
                "customer_name": "Penyusup",
                "payment_method": "cash",
                "items": [{"source_mode": "direct", "item_name": "X", "qty": 1, "unit_price": "1000.00"}],
            },
        )
        assert cross_ret.status_code == 404, f"Seharusnya 404 anti-IDOR, dapat {cross_ret.status_code}"

        print(f"VERIFY_TASK_108=ALL_PASS DB_MODE={db_mode}")
        return 0
    finally:
        with db_mod.SessionLocal() as db:
            _cleanup_tenant(db, t1["tenant_id"])
            _cleanup_tenant(db, t2["tenant_id"])


def main() -> int:
    if _mysql_available():
        return _run_suite("mysql")

    with tempfile.TemporaryDirectory() as tmpdir:
        sqlite_path = Path(tmpdir) / "niatra_task108.sqlite"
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
