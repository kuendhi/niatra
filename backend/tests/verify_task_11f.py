import os
import sys
import uuid
from datetime import datetime, timedelta, timezone
from decimal import Decimal
from pathlib import Path

from dotenv import load_dotenv
from fastapi.testclient import TestClient
from sqlalchemy import delete, select, update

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
    sa_identifier = os.environ["SUPERADMIN_IDENTIFIER"]
    sa_password = os.environ["SUPERADMIN_PASSWORD"]
    tag = uuid.uuid4().hex[:8]
    owner_a_email = f"owner-11f-a-{tag}@niatra.local"
    owner_b_email = f"owner-11f-b-{tag}@niatra.local"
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
                "farm_name": f"Niatra Farm 11F {tag}",
                "phone_wa": "081234580111",
                "city": "Blitar",
                "owner_name": "Owner Alpha 11F",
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
                "farm_name": f"Niatra Farm 11F Beta {tag}",
                "phone_wa": "081234580222",
                "city": "Kediri",
                "owner_name": "Owner Beta 11F",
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

        # 1. Pelanggan A: Lunas Cash Rp 500.000
        assert (
            client_a.post(
                "/api/v1/pos/sales",
                headers=_csrf_headers(client_a),
                json={
                    "client_request_id": str(uuid.uuid4()),
                    "customer_name": "Bu Rina Lunas",
                    "customer_whatsapp": "0811100011",
                    "has_shipping": False,
                    "discount_amount": "0.00",
                    "payment_method": "cash",
                    "paid_amount": "500000.00",
                    "items": [
                        {
                            "source_mode": "direct",
                            "item_name": "Kohaku Cash 40cm",
                            "qty": 1,
                            "unit_hpp": "250000.00",
                            "unit_price": "500000.00",
                        }
                    ],
                },
            ).status_code
            == 201
        )

        # 2. Pelanggan B: Piutang Belum Jatuh Tempo (DP 400k / 1jt -> sisa 600k)
        assert (
            client_a.post(
                "/api/v1/pos/sales",
                headers=_csrf_headers(client_a),
                json={
                    "client_request_id": str(uuid.uuid4()),
                    "customer_name": "Pak Anton Berjalan",
                    "customer_whatsapp": "0811100022",
                    "has_shipping": False,
                    "discount_amount": "0.00",
                    "payment_method": "tempo",
                    "dp_payment_channel": "cash",
                    "paid_amount": "400000.00",
                    "due_date": (wib_today + timedelta(days=5)).isoformat(),
                    "items": [
                        {
                            "source_mode": "direct",
                            "item_name": "Sanke 50cm",
                            "qty": 2,
                            "unit_hpp": "250000.00",
                            "unit_price": "500000.00",
                        }
                    ],
                },
            ).status_code
            == 201
        )

        # 3. Pelanggan C: Piutang KOL_5 (DP 200k / 900k -> sisa 700k, lewat 40 hari)
        kol5_res = client_a.post(
            "/api/v1/pos/sales",
            headers=_csrf_headers(client_a),
            json={
                "client_request_id": str(uuid.uuid4()),
                "customer_name": "Toko Macet Abadi",
                "customer_whatsapp": "0811100033",
                "has_shipping": False,
                "discount_amount": "0.00",
                "payment_method": "tempo",
                "dp_payment_channel": "cash",
                "paid_amount": "200000.00",
                "due_date": (wib_today - timedelta(days=40)).isoformat(),
                "items": [
                    {
                        "source_mode": "direct",
                        "item_name": "Showa Jumbo 60cm",
                        "qty": 1,
                        "unit_hpp": "450000.00",
                        "unit_price": "700000.00",
                    },
                    {
                        "source_mode": "direct",
                        "item_name": "Pakan Koi Premium 10kg",
                        "qty": 1,
                        "unit_hpp": "100000.00",
                        "unit_price": "200000.00",
                    },
                ],
            },
        )
        assert kol5_res.status_code == 201
        kol5_sale = kol5_res.json()

        # Pastikan kolom due_date benar-benar ter-update 40 hari lalu
        with SessionLocal() as db:
            db.execute(
                update(SalesTransaction)
                .where(SalesTransaction.public_id == kol5_sale["public_id"])
                .values(due_date=wib_today - timedelta(days=40))
            )
            db.commit()

        rec_res = client_a.get("/api/v1/customers/receivables")
        assert rec_res.status_code == 200, f"GET /customers/receivables gagal: {rec_res.text}"
        rec = rec_res.json()
        s = rec["summary"]
        assert s["paid_customers_count"] == 1
        assert Decimal(s["paid_total_value"]) == Decimal("500000.00")
        assert s["unpaid_customers_count"] == 2
        assert Decimal(s["unpaid_total_value"]) == Decimal("1300000.00")
        assert s["overdue_customers_count"] == 1
        assert Decimal(s["overdue_total_value"]) == Decimal("700000.00")
        assert rec["vendor_info"]["name"].startswith("Niatra Farm 11F")

        items = rec["items"]
        assert len(items) == 2
        # Urutan teratas wajib KOL_5 (keterlambatan terlama)
        top = items[0]
        assert top["name"] == "Toko Macet Abadi"
        assert top["collectibility_code"] == "KOL_5"
        assert top["max_overdue_days"] == 40
        assert Decimal(top["total_debt"]) == Decimal("700000.00")
        assert len(top["unpaid_invoices"]) == 1
        inv_items = top["unpaid_invoices"][0]["items_summary"]
        assert len(inv_items) == 2
        assert inv_items[0]["item_name"] == "Showa Jumbo 60cm"
        assert "unit_hpp" not in inv_items[0]
        print("[PASS] 1. Ringkasan lunas/belum lunas/lewat jatuh tempo & item transaksi akurat")

        # Filter & Search check
        kol35_res = client_a.get("/api/v1/customers/receivables?status=kol_3_5").json()
        assert len(kol35_res["items"]) == 1
        assert kol35_res["items"][0]["collectibility_code"] == "KOL_5"
        # Summary tetap konstan seluruh tenant
        assert Decimal(kol35_res["summary"]["unpaid_total_value"]) == Decimal("1300000.00")

        q_res = client_a.get(
            f"/api/v1/customers/receivables?q={kol5_sale['invoice_number']}"
        ).json()
        assert len(q_res["items"]) == 1
        assert q_res["items"][0]["name"] == "Toko Macet Abadi"
        print("[PASS] 2. Filter status KOL 3-5 & pencarian nomor kuitansi lulus")

        # Isolasi tenant
        client_b = TestClient(app)
        assert (
            client_b.post(
                "/api/auth/login",
                json={"identifier": owner_b_email, "password": password},
            ).status_code
            == 200
        )
        b_rec = client_b.get("/api/v1/customers/receivables").json()
        assert b_rec["total"] == 0
        assert Decimal(b_rec["summary"]["unpaid_total_value"]) == Decimal("0.00")
        print("[PASS] 3. Isolasi tenant pada endpoint rekap piutang terkunci 100%")

        print("=== SEMUA VERIFIKASI BACKEND TASK_11F LULUS 100% ===")
    finally:
        _cleanup_tenant(tenant_a_id)
        _cleanup_tenant(tenant_b_id)


if __name__ == "__main__":
    main()
