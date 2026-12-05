import os
import sys
import uuid
from decimal import Decimal
from pathlib import Path
from typing import Optional

from dotenv import load_dotenv
from fastapi.testclient import TestClient
from sqlalchemy import delete, select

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
from sqlalchemy import inspect  # noqa: E402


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
    assert inspector.has_table("customers"), "Tabel customers belum terbentuk."
    cust_cols = {c["name"] for c in inspector.get_columns("customers")}
    assert "normalized_name" in cust_cols, "Kolom customers.normalized_name belum terbentuk."
    sales_cols = {c["name"] for c in inspector.get_columns("sales_transactions")}
    assert "customer_id" in sales_cols, "Kolom sales_transactions.customer_id belum terbentuk."
    print("[PASS] 1. Skema customers.normalized_name & sales_transactions.customer_id terverifikasi")

    sa_identifier = os.environ["SUPERADMIN_IDENTIFIER"]
    sa_password = os.environ["SUPERADMIN_PASSWORD"]
    tag = uuid.uuid4().hex[:8]
    owner_a_email = f"owner-11a-a-{tag}@niatra.local"
    owner_b_email = f"owner-11a-b-{tag}@niatra.local"
    password = "KoiNiatra#2026"
    tenant_a_id = ""
    tenant_b_id = ""

    try:
        sa = TestClient(app)
        res = sa.post("/api/auth/login", json={"identifier": sa_identifier, "password": sa_password})
        assert res.status_code == 200, f"Login SA gagal: {res.text}"

        res_a = sa.post(
            "/api/superadmin/tenants",
            headers=_csrf_headers(sa),
            json={
                "farm_name": f"Kolam 11A Alpha {tag}",
                "phone_wa": "081211001101",
                "city": "Blitar",
                "owner_name": "Owner Alpha 11A",
                "owner_identifier": owner_a_email,
                "owner_password": password,
                "duration_days": 30,
                "max_branches": 1,
            },
        )
        assert res_a.status_code == 201, f"Create tenant A gagal: {res_a.text}"
        tenant_a_id = res_a.json()["public_id"]

        res_b = sa.post(
            "/api/superadmin/tenants",
            headers=_csrf_headers(sa),
            json={
                "farm_name": f"Kolam 11A Beta {tag}",
                "phone_wa": "081211001102",
                "city": "Malang",
                "owner_name": "Owner Beta 11A",
                "owner_identifier": owner_b_email,
                "owner_password": password,
                "duration_days": 30,
                "max_branches": 1,
            },
        )
        assert res_b.status_code == 201, f"Create tenant B gagal: {res_b.text}"
        tenant_b_id = res_b.json()["public_id"]

        owner_a = TestClient(app)
        assert (
            owner_a.post(
                "/api/auth/login",
                json={"identifier": owner_a_email, "password": password},
            ).status_code
            == 200
        )

        # 2. Penjualan #1 hanya dengan customer_name "Pak Slamet" -> otomatis daftar member
        sale_1 = owner_a.post(
            "/api/v1/pos/sales",
            headers=_csrf_headers(owner_a),
            json={
                "client_request_id": str(uuid.uuid4()),
                "customer_name": "Pak Slamet",
                "payment_method": "cash",
                "items": [
                    {
                        "source_mode": "direct",
                        "item_name": "Kohaku 38cm",
                        "qty": 1,
                        "unit_hpp": "100000.00",
                        "unit_price": "150000.00",
                    }
                ],
            },
        )
        assert sale_1.status_code == 201, f"Sale 1 gagal: {sale_1.text}"
        cust_pub_id: Optional[str] = sale_1.json().get("customer_public_id")
        assert cust_pub_id, f"Auto-member tidak mengembalikan customer_public_id: {sale_1.json()}"

        # Penjualan nama generik "Pelanggan Umum" -> tidak membuat member sampah
        sale_gen = owner_a.post(
            "/api/v1/pos/sales",
            headers=_csrf_headers(owner_a),
            json={
                "client_request_id": str(uuid.uuid4()),
                "customer_name": "Pelanggan Umum",
                "payment_method": "cash",
                "items": [
                    {
                        "source_mode": "direct",
                        "item_name": "Pelet 1kg",
                        "qty": 1,
                        "unit_hpp": "10000.00",
                        "unit_price": "20000.00",
                    }
                ],
            },
        )
        assert sale_gen.status_code == 201
        assert sale_gen.json().get("customer_public_id") is None

        # 3. Penjualan #2 dengan "  pak   slamet  " -> reuse member yang sama, zero duplicate
        sale_2 = owner_a.post(
            "/api/v1/pos/sales",
            headers=_csrf_headers(owner_a),
            json={
                "client_request_id": str(uuid.uuid4()),
                "customer_name": "  pak   slamet  ",
                "payment_method": "cash",
                "items": [
                    {
                        "source_mode": "direct",
                        "item_name": "Showa 40cm",
                        "qty": 1,
                        "unit_hpp": "200000.00",
                        "unit_price": "250000.00",
                    }
                ],
            },
        )
        assert sale_2.status_code == 201, f"Sale 2 gagal: {sale_2.text}"
        assert sale_2.json().get("customer_public_id") == cust_pub_id

        # Cek incomplete_only=true & suggestions
        inc_list = owner_a.get("/api/v1/customers", params={"incomplete_only": "true"})
        assert inc_list.status_code == 200, inc_list.text
        inc_body = inc_list.json()
        assert inc_body["total"] == 1
        assert inc_body["items"][0]["public_id"] == cust_pub_id
        assert inc_body["items"][0]["total_orders"] == 2
        assert Decimal(str(inc_body["items"][0]["total_spent"])) == Decimal("400000.00")
        assert inc_body["items"][0]["is_incomplete"] is True

        sugg = owner_a.get("/api/v1/customers/suggestions", params={"q": "slamet"})
        assert sugg.status_code == 200 and len(sugg.json()["items"]) == 1
        assert sugg.json()["items"][0]["public_id"] == cust_pub_id
        print("[PASS] 2. Auto-member & anti-duplikat (case-insensitive) + filter belum lengkap lulus")

        # 4. Isolasi tenant: Tenant B tidak boleh melihat member Tenant A
        owner_b = TestClient(app)
        assert (
            owner_b.post(
                "/api/auth/login",
                json={"identifier": owner_b_email, "password": password},
            ).status_code
            == 200
        )
        b_list = owner_b.get("/api/v1/customers")
        assert b_list.status_code == 200 and b_list.json()["total"] == 0
        b_sugg = owner_b.get("/api/v1/customers/suggestions", params={"q": "slamet"})
        assert b_sugg.status_code == 200 and len(b_sugg.json()["items"]) == 0
        b_detail = owner_b.get(f"/api/v1/customers/{cust_pub_id}")
        assert b_detail.status_code == 404
        print("[PASS] 3. Isolasi tenant mutlak & anti-IDOR lintas vendor terverifikasi")

        # 5. Lengkapi profil Pak Slamet via PUT /api/v1/customers/{public_id}
        upd = owner_a.put(
            f"/api/v1/customers/{cust_pub_id}",
            headers=_csrf_headers(owner_a),
            json={
                "name": "Pak Slamet",
                "company_name": "Toko Koi Jaya",
                "phone": "081234567899",
                "email": "slamet@koijaya.id",
                "address": "Jl. Kolam Makmur No. 88, Blitar",
            },
        )
        assert upd.status_code == 200, f"Update customer gagal: {upd.text}"
        upd_body = upd.json()
        assert upd_body["company_name"] == "Toko Koi Jaya"
        assert upd_body["whatsapp"] == "081234567899"
        assert upd_body["phone"] == "081234567899"
        assert upd_body["email"] == "slamet@koijaya.id"
        assert upd_body["is_incomplete"] is False

        # Setelah dilengkapi, tidak muncul di incomplete_only=true
        inc_after = owner_a.get("/api/v1/customers", params={"incomplete_only": "true"})
        assert inc_after.status_code == 200 and inc_after.json()["total"] == 0

        # Detail lengkap menampilkan 2 transaksi POS + total Rp 400.000
        det = owner_a.get(f"/api/v1/customers/{cust_pub_id}")
        assert det.status_code == 200
        assert det.json()["summary"]["pos_transaction_count"] == 2
        assert Decimal(str(det.json()["summary"]["total_pos_spent"])) == Decimal("400000.00")
        print("[PASS] 4. Lengkapi profil perusahaan/WA/email/alamat & ringkasan belanja lulus")

        print("SEMUA VERIFIKASI TASK_11A LULUS 100%.")
    finally:
        _cleanup_tenant(tenant_a_id)
        _cleanup_tenant(tenant_b_id)


if __name__ == "__main__":
    main()
