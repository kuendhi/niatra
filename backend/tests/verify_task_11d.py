import os
import sys
import uuid
from datetime import datetime, timedelta, timezone
from decimal import Decimal
from pathlib import Path

from dotenv import load_dotenv
from fastapi.testclient import TestClient
from sqlalchemy import delete, inspect, select, update

BACKEND_DIR = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(BACKEND_DIR))
load_dotenv(BACKEND_DIR / ".env")

from app.core.database import SessionLocal, engine  # noqa: E402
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
    inspector = inspect(engine)
    sales_cols = {c["name"] for c in inspector.get_columns("sales_transactions")}
    required_cols = {"paid_amount", "remaining_debt", "due_date", "payment_status"}
    missing = required_cols - sales_cols
    assert not missing, f"Kolom piutang TASK_11D belum ada: {missing}"
    print("[PASS] 1. Kolom paid_amount, remaining_debt, due_date, & payment_status terverifikasi")

    sa_identifier = os.environ["SUPERADMIN_IDENTIFIER"]
    sa_password = os.environ["SUPERADMIN_PASSWORD"]
    tag = uuid.uuid4().hex[:8]
    owner_a_email = f"owner-11d-a-{tag}@niatra.local"
    owner_b_email = f"owner-11d-b-{tag}@niatra.local"
    password = "KoiNiatra#2026"
    tenant_a_id = ""
    tenant_b_id = ""
    wib_today = datetime.now(timezone(timedelta(hours=7))).date()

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
                "farm_name": f"Kolam 11D Alpha {tag}",
                "phone_wa": "081234560111",
                "city": "Blitar",
                "owner_name": "Owner Alpha 11D",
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
                "farm_name": f"Kolam 11D Beta {tag}",
                "phone_wa": "081234560222",
                "city": "Kediri",
                "owner_name": "Owner Beta 11D",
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

        # 2. Transaksi DP: grand_total=1.000.000, paid=300.000, due=today+7 -> debt=700.000, ACTIVE_DEBT
        dp_due = wib_today + timedelta(days=7)
        dp_res = client_a.post(
            "/api/v1/pos/sales",
            headers=_csrf_headers(client_a),
            json={
                "client_request_id": str(uuid.uuid4()),
                "customer_name": "Pak Danu Tempo",
                "customer_whatsapp": "08127770001",
                "has_shipping": False,
                "discount_amount": "0.00",
                "payment_method": "tempo",
                "dp_payment_channel": "cash",
                "paid_amount": "300000.00",
                "due_date": dp_due.isoformat(),
                "items": [
                    {
                        "source_mode": "direct",
                        "item_name": "Kohaku Jumbo 55cm",
                        "qty": 1,
                        "unit_hpp": "600000.00",
                        "unit_price": "1000000.00",
                    }
                ],
            },
        )
        assert dp_res.status_code == 201, f"DP sale gagal: {dp_res.text}"
        dp_data = dp_res.json()
        assert Decimal(dp_data["grand_total"]) == Decimal("1000000.00")
        assert Decimal(dp_data["paid_amount"]) == Decimal("300000.00")
        assert Decimal(dp_data["remaining_debt"]) == Decimal("700000.00")
        assert dp_data["payment_status"] == "partial"
        cust_dp_pub_id = dp_data["customer_public_id"]
        assert cust_dp_pub_id

        detail_dp = client_a.get(f"/api/v1/customers/{cust_dp_pub_id}").json()
        assert Decimal(detail_dp["summary"]["total_pos_debt"]) == Decimal("700000.00")
        assert detail_dp["summary"]["credit_status"] == "ACTIVE_DEBT"
        assert detail_dp["summary"]["nearest_due_date"] == dp_due.isoformat()
        assert detail_dp["summary"]["max_overdue_days"] == 0
        assert len(detail_dp["unpaid_pos_sales"]) == 1
        print("[PASS] 2. Transaksi DP 300rb / 1jt -> remaining_debt=700rb & status ACTIVE_DEBT akurat")

        # 3. Simulasi lewat jatuh tempo 10 hari (KOL_1), 18 hari (KOL_2), 25 hari (KOL_3), 32 hari (KOL_4), 40 hari (KOL_5)
        expected_tiers = [
            (10, "KOL_1", "warning"),
            (18, "KOL_2", "warning"),
            (25, "KOL_3", "danger"),
            (32, "KOL_4", "danger"),
            (40, "KOL_5", "critical"),
        ]
        for days_past, exp_status, exp_level in expected_tiers:
            with SessionLocal() as db:
                db.execute(
                    update(SalesTransaction)
                    .where(SalesTransaction.public_id == dp_data["public_id"])
                    .values(due_date=wib_today - timedelta(days=days_past))
                )
                db.commit()

            cust_detail = client_a.get(f"/api/v1/customers/{cust_dp_pub_id}").json()
            assert cust_detail["summary"]["credit_status"] == exp_status, (
                f"Lewat {days_past} hr harusnya {exp_status}, dapat {cust_detail['summary']['credit_status']}"
            )
            assert cust_detail["summary"]["credit_level"] == exp_level
            assert cust_detail["summary"]["max_overdue_days"] == days_past

            sugg_list = client_a.get("/api/v1/customers/suggestions").json()["items"]
            sugg_row = next(s for s in sugg_list if s["public_id"] == cust_dp_pub_id)
            assert sugg_row["credit_status"] == exp_status
            assert sugg_row["credit_level"] == exp_level
            assert Decimal(sugg_row["total_debt"]) == Decimal("700000.00")

        # Cek filter overdue_only & has_debt di GET /api/v1/customers saat KOL_5
        overdue_list = client_a.get("/api/v1/customers?overdue_only=true").json()["items"]
        assert any(c["public_id"] == cust_dp_pub_id and c["credit_status"] == "KOL_5" for c in overdue_list)
        debt_list = client_a.get("/api/v1/customers?has_debt=true").json()["items"]
        assert any(c["public_id"] == cust_dp_pub_id for c in debt_list)
        print("[PASS] 3. Simulasi keterlambatan 10/18/25/32/40 hari -> KOL_1..KOL_5 & filter akurat")

        # 4. Pelanggan bayar lunas / cash -> status RECOMMENDED
        cash_res = client_a.post(
            "/api/v1/pos/sales",
            headers=_csrf_headers(client_a),
            json={
                "client_request_id": str(uuid.uuid4()),
                "customer_name": "Bu Sari Lancar",
                "customer_whatsapp": "08128880002",
                "has_shipping": False,
                "discount_amount": "0.00",
                "payment_method": "cash",
                "paid_amount": "500000.00",
                "items": [
                    {
                        "source_mode": "direct",
                        "item_name": "Showa Super 45cm",
                        "qty": 1,
                        "unit_hpp": "250000.00",
                        "unit_price": "500000.00",
                    }
                ],
            },
        )
        assert cash_res.status_code == 201
        cash_data = cash_res.json()
        assert Decimal(cash_data["remaining_debt"]) == Decimal("0.00")
        assert cash_data["payment_status"] == "paid"
        cust_rec_id = cash_data["customer_public_id"]

        rec_detail = client_a.get(f"/api/v1/customers/{cust_rec_id}").json()
        assert rec_detail["summary"]["credit_status"] == "RECOMMENDED"
        assert rec_detail["summary"]["credit_level"] == "recommended"
        assert Decimal(rec_detail["summary"]["total_pos_debt"]) == Decimal("0.00")

        rec_filter = client_a.get("/api/v1/customers?recommended_only=true").json()["items"]
        assert any(c["public_id"] == cust_rec_id for c in rec_filter)
        assert all(c["public_id"] != cust_dp_pub_id for c in rec_filter)
        print("[PASS] 4. Pelanggan transaksi lunas/cash mendapat status RECOMMENDED")

        # 5. Isolasi tenant: Tenant B tidak boleh bisa melihat piutang / KOL pelanggan Tenant A
        client_b = TestClient(app)
        assert (
            client_b.post(
                "/api/auth/login",
                json={"identifier": owner_b_email, "password": password},
            ).status_code
            == 200
        )
        assert client_b.get(f"/api/v1/customers/{cust_dp_pub_id}").status_code == 404
        b_suggs = client_b.get("/api/v1/customers/suggestions").json()["items"]
        assert all(s["public_id"] != cust_dp_pub_id for s in b_suggs)
        print("[PASS] 5. Isolasi tenant piutang & kolektibilitas KOL terkunci 404")

        print("=== SEMUA VERIFIKASI BACKEND TASK_11D LULUS 100% ===")
    finally:
        _cleanup_tenant(tenant_a_id)
        _cleanup_tenant(tenant_b_id)


if __name__ == "__main__":
    main()
