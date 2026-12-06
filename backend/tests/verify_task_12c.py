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
from app.models.ai_recap import AiDailyRecap  # noqa: E402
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
from app.models.koi_item import KoiItem  # noqa: E402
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
        db.execute(delete(AiDailyRecap).where(AiDailyRecap.tenant_id == tenant_public_id))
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
        db.execute(delete(KoiItem).where(KoiItem.tenant_id == tenant_public_id))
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
    owner_a_email = f"owner-12c-a-{tag}@niatra.local"
    owner_b_email = f"owner-12c-b-{tag}@niatra.local"
    staff_email = f"staff-12c-{tag}@niatra.local"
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
                "farm_name": f"Niatra Farm 12C {tag}",
                "phone_wa": "081234592111",
                "city": "Blitar",
                "owner_name": "Owner Alpha 12C",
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
                "farm_name": f"Niatra Farm 12C Beta {tag}",
                "phone_wa": "081234592222",
                "city": "Kediri",
                "owner_name": "Owner Beta 12C",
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

        # 1. Buat 22 item direct batch + 3 item khusus (total 25 item unik untuk uji paginasi 20)
        bulk_items = [
            {
                "source_mode": "direct",
                "item_name": f"Ikan Reguler {i:02d}",
                "qty": 1,
                "unit_hpp": "10000.00",
                "unit_price": "15000.00",
            }
            for i in range(1, 23)
        ]
        # 25 - 22 = 3 item khusus: Showa Favorit (terlaris qty 12), Kohaku Champion (paling untung 4jt), Jasa Tanpa HPP
        sale_loyal_1 = client_a.post(
            "/api/v1/pos/sales",
            headers=_csrf_headers(client_a),
            json={
                "client_request_id": str(uuid.uuid4()),
                "customer_name": "Bos Loyal Jaya",
                "customer_whatsapp": "0812223331",
                "has_shipping": False,
                "discount_amount": "0.00",
                "payment_method": "cash",
                "paid_amount": "150000.00",
                "items": [
                    {
                        "source_mode": "direct",
                        "item_name": "Jasa Tanpa HPP",
                        "qty": 1,
                        "unit_hpp": "0.00",
                        "unit_price": "150000.00",
                    }
                ],
            },
        )
        assert sale_loyal_1.status_code in (200, 201), sale_loyal_1.text

        sale_loyal_2 = client_a.post(
            "/api/v1/pos/sales",
            headers=_csrf_headers(client_a),
            json={
                "client_request_id": str(uuid.uuid4()),
                "customer_name": "Bos Loyal Jaya",
                "customer_whatsapp": "0812223331",
                "has_shipping": False,
                "discount_amount": "0.00",
                "payment_method": "transfer",
                "paid_amount": "6000000.00",
                "items": [
                    {
                        "source_mode": "direct",
                        "item_name": "Kohaku Champion",
                        "qty": 2,
                        "unit_hpp": "1000000.00",
                        "unit_price": "3000000.00",
                    }
                ],
            },
        )
        assert sale_loyal_2.status_code in (200, 201), sale_loyal_2.text

        sale_bulk = client_a.post(
            "/api/v1/pos/sales",
            headers=_csrf_headers(client_a),
            json={
                "client_request_id": str(uuid.uuid4()),
                "customer_name": "Pembeli Massal",
                "has_shipping": False,
                "discount_amount": "0.00",
                "payment_method": "cash",
                "paid_amount": "570000.00",
                "items": bulk_items
                + [
                    {
                        "source_mode": "direct",
                        "item_name": "Showa Favorit",
                        "qty": 12,
                        "unit_hpp": "15000.00",
                        "unit_price": "20000.00",
                    }
                ],
            },
        )
        assert sale_bulk.status_code in (200, 201), sale_bulk.text

        # Pelanggan terburuk: Toko Macet Tempo 42 hari (KOL 5), sisa hutang 1.500.000
        sale_bad = client_a.post(
            "/api/v1/pos/sales",
            headers=_csrf_headers(client_a),
            json={
                "client_request_id": str(uuid.uuid4()),
                "customer_name": "Toko Macet Keuangan",
                "customer_whatsapp": "0819998887",
                "has_shipping": False,
                "discount_amount": "0.00",
                "payment_method": "tempo",
                "paid_amount": "500000.00",
                "due_date": (wib_today - timedelta(days=42)).isoformat(),
                "items": [
                    {
                        "source_mode": "direct",
                        "item_name": "Showa Favorit",
                        "qty": 2,
                        "unit_hpp": "900000.00",
                        "unit_price": "1000000.00",
                    }
                ],
            },
        )
        assert sale_bad.status_code in (200, 201), sale_bad.text

        # 2. Uji paginasi 20 item per halaman & tolak page_size > 20
        assert client_a.get("/api/v1/finance/analytics-report?page_size=25").status_code == 422

        p1 = client_a.get("/api/v1/finance/analytics-report?page=1&page_size=20")
        assert p1.status_code == 200, p1.text
        d1 = p1.json()
        assert d1["can_view_cost"] is True
        pag1 = d1["all_items_paginated"]
        assert pag1["page"] == 1
        assert pag1["page_size"] == 20
        assert pag1["total_items"] == 25
        assert pag1["total_pages"] == 2
        assert len(pag1["items"]) == 20

        p2 = client_a.get("/api/v1/finance/analytics-report?page=2&page_size=20").json()
        assert len(p2["all_items_paginated"]["items"]) == 5
        keys_p1 = {x["item_key"] for x in pag1["items"]}
        keys_p2 = {x["item_key"] for x in p2["all_items_paginated"]["items"]}
        assert not (keys_p1 & keys_p2)
        print("[PASS] 1. Paginasi 20 item/halaman (25 item -> 20 + 5) & batas 422 terverifikasi")

        # 3. Verifikasi Terlaris, Paling Menguntungkan, Fallback Tanpa HPP, Pelanggan Loyal & Terburuk
        assert d1["top_selling_items"][0]["item_name"] == "Showa Favorit"
        assert d1["top_selling_items"][0]["total_qty"] == 14

        assert d1["most_profitable_items"][0]["item_name"] == "Kohaku Champion"
        assert Decimal(d1["most_profitable_items"][0]["total_profit"]) == Decimal("4000000.00")
        assert d1["most_profitable_items"][0]["cost_unavailable"] is False

        no_hpp = next(
            x for x in d1["most_profitable_items"] if x["item_name"] == "Jasa Tanpa HPP"
        )
        assert no_hpp["cost_unavailable"] is True
        assert Decimal(no_hpp["total_profit"]) == Decimal("150000.00")

        assert d1["top_loyal_profitable_customers"][0]["customer_name"] == "Bos Loyal Jaya"
        assert d1["top_loyal_profitable_customers"][0]["orders_count"] == 2
        assert Decimal(d1["top_loyal_profitable_customers"][0]["total_spent"]) == Decimal("6150000.00")
        assert Decimal(d1["top_loyal_profitable_customers"][0]["total_profit"]) == Decimal("4150000.00")

        worst0 = d1["worst_financial_customers"][0]
        assert worst0["customer_name"] == "Toko Macet Keuangan"
        assert worst0["credit_status"] == "KOL_5"
        assert worst0["max_overdue_days"] >= 42
        assert Decimal(worst0["total_debt"]) == Decimal("1500000.00")
        assert "KOL 5" in (worst0["reason_summary"] or "")

        # Filter pencarian q
        q_res = client_a.get("/api/v1/finance/analytics-report?q=Kohaku%20Champion").json()
        assert q_res["all_items_paginated"]["total_items"] == 1
        assert q_res["all_items_paginated"]["items"][0]["item_name"] == "Kohaku Champion"
        print("[PASS] 2. Analitik item, fallback tanpa HPP, pelanggan loyal & terburuk akurat")

        # 4. RBAC !can_view_cost wajib menyembunyikan profit/HPP
        role_res = client_a.post(
            "/api/v1/settings/rbac/roles",
            headers=_csrf_headers(client_a),
            json={"name": f"Analis Tanpa HPP {tag}", "preset": "seller"},
        )
        assert role_res.status_code in (200, 201), role_res.text
        role_id = role_res.json()["id"]
        role_pub_id = role_res.json()["public_id"]
        # Aktifkan finance_sak can_view saja tanpa can_view_cost
        perm_res = client_a.patch(
            f"/api/v1/settings/rbac/roles/{role_pub_id}",
            headers=_csrf_headers(client_a),
            json={
                "permissions": [
                    {
                        "module_code": "finance_sak",
                        "can_view": True,
                        "can_create_edit": False,
                        "can_delete": False,
                        "can_view_cost": False,
                    }
                ]
            },
        )
        assert perm_res.status_code == 200, perm_res.text

        team_res = client_a.post(
            "/api/v1/settings/team",
            headers=_csrf_headers(client_a),
            json={
                "full_name": "Staf Analis Non-HPP",
                "identifier": staff_email,
                "password": password,
                "role": "staff",
                "custom_role_id": role_id,
            },
        )
        assert team_res.status_code in (200, 201), team_res.text

        client_staff = TestClient(app)
        assert (
            client_staff.post(
                "/api/auth/login",
                json={"identifier": staff_email, "password": password},
            ).status_code
            == 200
        )
        staff_analytics = client_staff.get("/api/v1/finance/analytics-report").json()
        assert staff_analytics["can_view_cost"] is False
        assert staff_analytics["top_selling_items"][0]["total_profit"] is None
        assert staff_analytics["top_loyal_profitable_customers"][0]["total_profit"] is None

        # Isolasi Tenant B
        b_res = client_b.get("/api/v1/finance/analytics-report").json()
        assert b_res["all_items_paginated"]["total_items"] == 0
        assert len(b_res["worst_financial_customers"]) == 0
        with SessionLocal() as db:
            branch_a = db.execute(
                select(Branch).where(Branch.tenant_id == tenant_a_id)
            ).scalar_one()
            branch_a_id = branch_a.public_id
        assert (
            client_b.get(f"/api/v1/finance/analytics-report?branch_public_id={branch_a_id}").status_code
            == 404
        )
        print("[PASS] 3. Masking HPP/profit !can_view_cost & isolasi tenant terkunci 100%")
        print("=== SEMUA VERIFIKASI BACKEND TASK_12C LULUS 100% ===")
    finally:
        _cleanup_tenant(tenant_a_id)
        _cleanup_tenant(tenant_b_id)


if __name__ == "__main__":
    main()
