import os
import sys
import uuid
from datetime import datetime, timedelta, timezone
from decimal import Decimal
from pathlib import Path

from dotenv import load_dotenv
from fastapi.testclient import TestClient
from sqlalchemy import delete, select

BACKEND_DIR = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(BACKEND_DIR))
load_dotenv(BACKEND_DIR / ".env")

from app.core.database import SessionLocal  # noqa: E402
from app.main import app  # noqa: E402
from app.models.accounting import ChartOfAccount, JournalEntry, JournalLine  # noqa: E402
from app.models.audit_log import AuditLog  # noqa: E402
from app.models.branch import Branch  # noqa: E402
from app.models.core_operations import (  # noqa: E402
    InventoryMovement,
    OperationalExpense,
    OperationalIncome,
    ReceivablePayment,
    SalesItem,
    SalesTransaction,
    TaxRecord,
)
from app.models.customer_recurring import (  # noqa: E402
    Customer,
    RecurringInvoice,
    RecurringSchedule,
)
from app.models.payment_account import PaymentAccount  # noqa: E402
from app.models.pond_warehouse import PondWarehouse  # noqa: E402
from app.models.refresh_token import RefreshToken  # noqa: E402
from app.models.tenant import Tenant  # noqa: E402
from app.models.tenant_entitlement import (  # noqa: E402
    TenantAddon,
    TenantRole,
    TenantRolePermission,
)
from app.models.tenant_setting import TenantSetting  # noqa: E402
from app.models.user import User  # noqa: E402


def _csrf_headers(client: TestClient) -> dict:
    csrf = client.cookies.get("XSRF-TOKEN")
    return {"X-CSRF-Token": csrf} if csrf else {}


def _cleanup_tenant(tenant_public_id: str) -> None:
    if not tenant_public_id:
        return
    with SessionLocal() as db:
        uids = (
            db.execute(select(User.id).where(User.tenant_id == tenant_public_id))
            .scalars()
            .all()
        )
        if uids:
            db.execute(delete(RefreshToken).where(RefreshToken.user_id.in_(uids)))
        db.execute(delete(AuditLog).where(AuditLog.tenant_id == tenant_public_id))
        db.execute(delete(TaxRecord).where(TaxRecord.tenant_id == tenant_public_id))
        db.execute(
            delete(InventoryMovement).where(InventoryMovement.tenant_id == tenant_public_id)
        )
        db.execute(
            delete(ReceivablePayment).where(ReceivablePayment.tenant_id == tenant_public_id)
        )
        db.execute(
            delete(RecurringInvoice).where(RecurringInvoice.tenant_id == tenant_public_id)
        )
        db.execute(
            delete(RecurringSchedule).where(RecurringSchedule.tenant_id == tenant_public_id)
        )
        db.execute(
            delete(OperationalExpense).where(OperationalExpense.tenant_id == tenant_public_id)
        )
        db.execute(
            delete(OperationalIncome).where(OperationalIncome.tenant_id == tenant_public_id)
        )
        db.execute(delete(SalesItem).where(SalesItem.tenant_id == tenant_public_id))
        db.execute(
            delete(SalesTransaction).where(SalesTransaction.tenant_id == tenant_public_id)
        )
        db.execute(delete(Customer).where(Customer.tenant_id == tenant_public_id))
        db.execute(delete(JournalLine).where(JournalLine.tenant_id == tenant_public_id))
        db.execute(delete(JournalEntry).where(JournalEntry.tenant_id == tenant_public_id))
        db.execute(delete(PaymentAccount).where(PaymentAccount.tenant_id == tenant_public_id))
        db.execute(delete(ChartOfAccount).where(ChartOfAccount.tenant_id == tenant_public_id))
        db.execute(delete(TenantSetting).where(TenantSetting.tenant_id == tenant_public_id))
        db.execute(delete(PondWarehouse).where(PondWarehouse.tenant_id == tenant_public_id))
        db.execute(
            delete(TenantRolePermission).where(
                TenantRolePermission.tenant_id == tenant_public_id
            )
        )
        db.execute(delete(TenantRole).where(TenantRole.tenant_id == tenant_public_id))
        db.execute(delete(TenantAddon).where(TenantAddon.tenant_id == tenant_public_id))
        db.execute(delete(User).where(User.tenant_id == tenant_public_id))
        db.execute(delete(Branch).where(Branch.tenant_id == tenant_public_id))
        db.execute(delete(Tenant).where(Tenant.public_id == tenant_public_id))
        db.commit()


def main() -> None:
    sa_identifier = os.environ["SUPERADMIN_IDENTIFIER"]
    sa_password = os.environ["SUPERADMIN_PASSWORD"]
    tag = uuid.uuid4().hex[:8]
    owner_a_email = f"owner-12a-a-{tag}@niatra.local"
    owner_b_email = f"owner-12a-b-{tag}@niatra.local"
    password = "KoiNiatra#2026"
    tenant_a_id = ""
    tenant_b_id = ""
    wib_now = datetime.now(timezone(timedelta(hours=7)))
    wib_today = wib_now.date()
    three_days_ago = wib_today - timedelta(days=3)

    try:
        sa = TestClient(app)
        assert (
            sa.post(
                "/api/auth/login",
                json={"identifier": sa_identifier, "password": sa_password},
            ).status_code
            == 200
        )

        res_a = sa.post(
            "/api/superadmin/tenants",
            headers=_csrf_headers(sa),
            json={
                "farm_name": f"Niatra Farm 12A {tag}",
                "phone_wa": "081234590111",
                "city": "Blitar",
                "owner_name": "Owner Alpha 12A",
                "owner_identifier": owner_a_email,
                "owner_password": password,
                "duration_days": 30,
                "max_branches": 1,
            },
        )
        assert res_a.status_code == 201
        tenant_a_id = res_a.json()["public_id"]

        res_b = sa.post(
            "/api/superadmin/tenants",
            headers=_csrf_headers(sa),
            json={
                "farm_name": f"Niatra Farm 12A Beta {tag}",
                "phone_wa": "081234590222",
                "city": "Kediri",
                "owner_name": "Owner Beta 12A",
                "owner_identifier": owner_b_email,
                "owner_password": password,
                "duration_days": 30,
                "max_branches": 1,
            },
        )
        assert res_b.status_code == 201
        tenant_b_id = res_b.json()["public_id"]

        client_a = TestClient(app)
        assert (
            client_a.post(
                "/api/auth/login",
                json={"identifier": owner_a_email, "password": password},
            ).status_code
            == 200
        )
        client_b = TestClient(app)
        assert (
            client_b.post(
                "/api/auth/login",
                json={"identifier": owner_b_email, "password": password},
            ).status_code
            == 200
        )

        # 1. Kondisi awal kosong harus aman mengembalikan 0.00
        empty_res = client_a.get("/api/v1/dashboard/owner-summary")
        assert empty_res.status_code == 200, empty_res.text
        empty_json = empty_res.json()
        assert empty_json["today_transactions_count"] == 0
        assert Decimal(empty_json["today_cash_inflow"]) == Decimal("0.00")
        assert Decimal(empty_json["monthly_fixed_obligations_total"]) == Decimal("0.00")
        assert empty_json["today_net_status"] == "breakeven"
        assert len(empty_json["last_7_days_series"]) == 7
        print("[PASS] 1. Ringkasan awal kosong aman & tanggungan default 0.00")

        # 2. Catat 2 POS sales hari ini (1 Lunas Cash 1.000.000, 1 Tempo 800.000 DP 300.000 overdue)
        s1 = client_a.post(
            "/api/v1/pos/sales",
            headers=_csrf_headers(client_a),
            json={
                "client_request_id": str(uuid.uuid4()),
                "customer_name": "Pak Budi Tunai",
                "has_shipping": False,
                "discount_amount": "0.00",
                "payment_method": "cash",
                "paid_amount": "1000000.00",
                "items": [
                    {
                        "source_mode": "direct",
                        "item_name": "Kohaku Tunai 12A",
                        "qty": 1,
                        "unit_hpp": "600000.00",
                        "unit_price": "1000000.00",
                    }
                ],
            },
        )
        assert s1.status_code in (200, 201), s1.text

        s2 = client_a.post(
            "/api/v1/pos/sales",
            headers=_csrf_headers(client_a),
            json={
                "client_request_id": str(uuid.uuid4()),
                "customer_name": "Bu Sari Tempo",
                "has_shipping": False,
                "discount_amount": "0.00",
                "payment_method": "tempo",
                "paid_amount": "300000.00",
                "due_date": (wib_today - timedelta(days=2)).isoformat(),
                "items": [
                    {
                        "source_mode": "direct",
                        "item_name": "Sanke Tempo 12A",
                        "qty": 1,
                        "unit_hpp": "500000.00",
                        "unit_price": "800000.00",
                    }
                ],
            },
        )
        assert s2.status_code in (200, 201), s2.text

        # 3. Pemasukan Non-POS (4103 Rp 200.000 + 3101 modal Rp 5.000.000 yang tidak masuk profit)
        inc1 = client_a.post(
            "/api/v1/finance/incomes",
            headers=_csrf_headers(client_a),
            json={
                "client_request_id": str(uuid.uuid4()),
                "income_date": wib_today.isoformat(),
                "category_account_code": "4103",
                "title": "Jasa Perawatan Kolam",
                "amount": "200000.00",
                "payment_method": "transfer",
            },
        )
        assert inc1.status_code in (200, 201), inc1.text

        inc_cap = client_a.post(
            "/api/v1/finance/incomes",
            headers=_csrf_headers(client_a),
            json={
                "client_request_id": str(uuid.uuid4()),
                "income_date": wib_today.isoformat(),
                "category_account_code": "3101",
                "title": "Tambahan Modal Pribadi",
                "amount": "5000000.00",
                "payment_method": "transfer",
            },
        )
        assert inc_cap.status_code in (200, 201), inc_cap.text

        # 4. Pengeluaran hari ini (450.000) & 3 hari lalu (100.000)
        exp1 = client_a.post(
            "/api/v1/finance/expenses",
            headers=_csrf_headers(client_a),
            json={
                "client_request_id": str(uuid.uuid4()),
                "expense_date": wib_today.isoformat(),
                "category_account_code": "6101",
                "title": "Beli Pakan Koi Harian",
                "amount": "450000.00",
                "payment_method": "cash",
            },
        )
        assert exp1.status_code in (200, 201), exp1.text

        exp_old = client_a.post(
            "/api/v1/finance/expenses",
            headers=_csrf_headers(client_a),
            json={
                "client_request_id": str(uuid.uuid4()),
                "expense_date": three_days_ago.isoformat(),
                "category_account_code": "6102",
                "title": "Token Listrik 3 Hari Lalu",
                "amount": "100000.00",
                "payment_method": "cash",
            },
        )
        assert exp_old.status_code in (200, 201), exp_old.text

        # 5. Jadwal Pengeluaran Tetap (1.200.000 bulanan + 900.000 kuartalan = 1.500.000/bulan)
        r1 = client_a.post(
            "/api/v1/finance/recurring",
            headers=_csrf_headers(client_a),
            json={
                "schedule_type": "expense",
                "counterparty_name": "Mas Joko",
                "title": "Gaji Penjaga Kolam",
                "category_account_code": "6103",
                "amount": "1200000.00",
                "billing_cycle": "monthly",
                "billing_day": 5,
                "due_days": 5,
                "start_date": wib_today.isoformat(),
            },
        )
        assert r1.status_code == 201, r1.text

        r2 = client_a.post(
            "/api/v1/finance/recurring",
            headers=_csrf_headers(client_a),
            json={
                "schedule_type": "expense",
                "counterparty_name": "CV Teknik Kolam",
                "title": "Perawatan Filter Triwulan",
                "category_account_code": "6106",
                "amount": "900000.00",
                "billing_cycle": "quarterly",
                "billing_day": 10,
                "due_days": 7,
                "start_date": wib_today.isoformat(),
            },
        )
        assert r2.status_code == 201, r2.text

        # Cek hasil kalkulasi penuh Tenant A
        sum_res = client_a.get("/api/v1/dashboard/owner-summary")
        assert sum_res.status_code == 200, sum_res.text
        data = sum_res.json()

        assert data["today_transactions_count"] == 2
        assert Decimal(data["today_transactions_total"]) == Decimal("1800000.00")
        assert Decimal(data["today_cash_inflow"]) == Decimal("1500000.00")
        assert Decimal(data["today_sales_paid_total"]) == Decimal("1300000.00")
        assert Decimal(data["today_sales_debt_total"]) == Decimal("500000.00")
        assert Decimal(data["today_income_total"]) == Decimal("2000000.00")
        assert Decimal(data["today_expense_total"]) == Decimal("450000.00")
        assert Decimal(data["today_net_result"]) == Decimal("1550000.00")
        assert data["today_net_status"] == "profit"
        assert Decimal(data["total_receivables_debt"]) == Decimal("500000.00")
        assert data["receivable_customers_count"] == 1
        assert data["overdue_customers_count"] == 1
        assert Decimal(data["monthly_fixed_obligations_total"]) == Decimal("1500000.00")
        assert data["active_fixed_expense_count"] == 2

        by_date = {pt["date"]: pt for pt in data["last_7_days_series"]}
        assert Decimal(by_date[wib_today.isoformat()]["net"]) == Decimal("1550000.00")
        assert Decimal(by_date[three_days_ago.isoformat()]["expense"]) == Decimal("100000.00")
        assert Decimal(by_date[three_days_ago.isoformat()]["net"]) == Decimal("-100000.00")
        print("[PASS] 2. Kalkulasi Decimal metrik harian, piutang, tanggungan & deret 7 hari akurat")

        # 6. Isolasi Tenant & Cabang lintas tenant
        b_res = client_b.get("/api/v1/dashboard/owner-summary").json()
        assert b_res["today_transactions_count"] == 0
        assert Decimal(b_res["today_cash_inflow"]) == Decimal("0.00")
        assert Decimal(b_res["total_receivables_debt"]) == Decimal("0.00")
        assert Decimal(b_res["monthly_fixed_obligations_total"]) == Decimal("0.00")

        with SessionLocal() as db:
            branch_a = db.execute(
                select(Branch).where(Branch.tenant_id == tenant_a_id)
            ).scalar_one()
            branch_a_id = branch_a.public_id

        assert (
            client_b.get(f"/api/v1/dashboard/owner-summary?branch_public_id={branch_a_id}").status_code
            == 404
        )
        print("[PASS] 3. Isolasi tenant_id & anti-IDOR branch_public_id terkunci 100%")
        print("=== SEMUA VERIFIKASI BACKEND TASK_12A LULUS 100% ===")
    finally:
        _cleanup_tenant(tenant_a_id)
        _cleanup_tenant(tenant_b_id)


if __name__ == "__main__":
    main()
