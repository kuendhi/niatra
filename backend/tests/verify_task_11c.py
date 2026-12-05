import os
import sys
import uuid
from pathlib import Path

from dotenv import load_dotenv
from fastapi.testclient import TestClient
from sqlalchemy import delete, inspect, select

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
    required_cols = {
        "shipping_recipient_name",
        "shipping_recipient_phone",
        "shipping_address",
    }
    missing = required_cols - sales_cols
    assert not missing, f"Kolom snapshot TASK_11C belum lengkap: {missing}"
    print("[PASS] 1. Kolom snapshot tujuan pengiriman terverifikasi di sales_transactions")

    sa_identifier = os.environ["SUPERADMIN_IDENTIFIER"]
    sa_password = os.environ["SUPERADMIN_PASSWORD"]
    tag = uuid.uuid4().hex[:8]
    owner_a_email = f"owner-11c-a-{tag}@niatra.local"
    owner_b_email = f"owner-11c-b-{tag}@niatra.local"
    password = "KoiNiatra#2026"
    tenant_a_id = ""
    tenant_b_id = ""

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
                "farm_name": f"Niatra Koi Blitar {tag}",
                "phone_wa": "081234500111",
                "city": "Blitar",
                "owner_name": "Owner Alpha 11C",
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
                "farm_name": f"Niatra Koi Kediri {tag}",
                "phone_wa": "081234500222",
                "city": "Kediri",
                "owner_name": "Owner Beta 11C",
                "owner_identifier": owner_b_email,
                "owner_password": password,
                "duration_days": 30,
                "max_branches": 1,
            },
        )
        assert res_b.status_code == 201, f"Create tenant B gagal: {res_b.text}"
        tenant_b_id = res_b.json()["public_id"]

        client_a = TestClient(app)
        assert (
            client_a.post(
                "/api/auth/login",
                json={"identifier": owner_a_email, "password": password},
            ).status_code
            == 200
        )

        # Lengkapi profil farm address agar vendor_info penuh
        prof_res = client_a.put(
            "/api/v1/settings/profile",
            headers=_csrf_headers(client_a),
            json={
                "farm_name": f"Niatra Koi Blitar {tag}",
                "farm_address": "Jl. Kolam Raya No. 88, Sanankulon, Blitar",
                "store_whatsapp": "081234500111",
            },
        )
        assert prof_res.status_code == 200, f"Update profile gagal: {prof_res.text}"

        # 2. Buat member dulu tanpa address & phone, lalu jual dengan pengiriman -> auto-lengkapi member
        cust_res = client_a.post(
            "/api/v1/customers",
            headers=_csrf_headers(client_a),
            json={
                "name": "Hendra Pengiriman",
                "company_name": "Koi Corner Jakarta",
            },
        )
        assert cust_res.status_code in (200, 201), f"Create customer gagal: {cust_res.text}"
        cust_pub_id = cust_res.json()["public_id"]

        ship_sale_res = client_a.post(
            "/api/v1/pos/sales",
            headers=_csrf_headers(client_a),
            json={
                "client_request_id": str(uuid.uuid4()),
                "customer_public_id": cust_pub_id,
                "customer_name": "Hendra Pengiriman",
                "has_shipping": True,
                "shipping_provider": "KIB Cepat",
                "shipping_fee": "85000.00",
                "shipping_payer": "buyer",
                "packing_name": "Sterofoam + Oksigen",
                "packing_fee": "25000.00",
                "packing_payer": "buyer",
                "estimated_shipping_days": 2,
                "shipping_recipient_phone": "081999888777",
                "shipping_address": "Jl. Kemang Timur No. 12, Jakarta Selatan",
                "discount_amount": "0.00",
                "payment_method": "transfer",
                "paid_amount": "610000.00",
                "items": [
                    {
                        "source_mode": "direct",
                        "item_name": "Kohaku Maruten 48cm",
                        "qty": 1,
                        "unit_hpp": "250000.00",
                        "unit_price": "500000.00",
                    }
                ],
            },
        )
        assert ship_sale_res.status_code == 201, f"Simpan jual pengiriman gagal: {ship_sale_res.text}"
        sale_json = ship_sale_res.json()
        assert sale_json["has_shipping"] is True
        assert sale_json["invoice_no"] == sale_json["invoice_number"]
        assert sale_json["transaction_code"] == sale_json["invoice_number"]
        assert sale_json["shipping_recipient_name"] == "Hendra Pengiriman"
        assert sale_json["shipping_recipient_phone"] == "081999888777"
        assert sale_json["shipping_address"] == "Jl. Kemang Timur No. 12, Jakarta Selatan"
        assert sale_json["customer_company_name"] == "Koi Corner Jakarta"
        assert sale_json["vendor_info"]["name"].startswith(f"Niatra Koi Blitar {tag}")
        assert sale_json["vendor_info"]["address"] == "Jl. Kolam Raya No. 88, Sanankulon, Blitar"
        assert sale_json["vendor_info"]["phone"] == "081234500111"

        # Cek GET detail & suggestions
        detail_res = client_a.get(f"/api/v1/pos/sales/{sale_json['public_id']}")
        assert detail_res.status_code == 200, f"GET detail nota gagal: {detail_res.text}"
        detail_json = detail_res.json()
        assert detail_json["invoice_no"] == sale_json["invoice_number"]
        assert detail_json["shipping_address"] == "Jl. Kemang Timur No. 12, Jakarta Selatan"
        assert detail_json["vendor_info"]["address"] == "Jl. Kolam Raya No. 88, Sanankulon, Blitar"

        # Cek member customers ter-update otomatis
        cust_detail_res = client_a.get(f"/api/v1/customers/{cust_pub_id}")
        assert cust_detail_res.status_code == 200
        cust_obj = cust_detail_res.json()["customer"]
        assert cust_obj["address"] == "Jl. Kemang Timur No. 12, Jakarta Selatan"
        assert cust_obj["whatsapp"] == "081999888777"

        sugg_res = client_a.get("/api/v1/customers/suggestions")
        assert sugg_res.status_code == 200
        sugg_item = next(
            (it for it in sugg_res.json()["items"] if it["public_id"] == cust_pub_id),
            None,
        )
        assert sugg_item is not None and sugg_item["address"] == "Jl. Kemang Timur No. 12, Jakarta Selatan"
        print("[PASS] 2. POST/GET nota + vendor_info + auto-lengkapi alamat/WA ke member lulus")

        # 3. Fallback dari customers.address ke transaksi pengiriman baru saat form dikosongkan
        fallback_sale_res = client_a.post(
            "/api/v1/pos/sales",
            headers=_csrf_headers(client_a),
            json={
                "client_request_id": str(uuid.uuid4()),
                "customer_public_id": cust_pub_id,
                "customer_name": "Hendra Pengiriman",
                "has_shipping": True,
                "shipping_provider": "KIB Cepat",
                "shipping_fee": "50000.00",
                "discount_amount": "0.00",
                "payment_method": "cash",
                "paid_amount": "350000.00",
                "items": [
                    {
                        "source_mode": "direct",
                        "item_name": "Showa 35cm",
                        "qty": 1,
                        "unit_hpp": "150000.00",
                        "unit_price": "300000.00",
                    }
                ],
            },
        )
        assert fallback_sale_res.status_code == 201
        fb_json = fallback_sale_res.json()
        assert fb_json["shipping_address"] == "Jl. Kemang Timur No. 12, Jakarta Selatan"
        assert fb_json["shipping_recipient_phone"] == "081999888777"
        print("[PASS] 3. Fallback alamat & telepon otomatis dari profil member customers lulus")

        # 4. has_shipping=False memaksa shipping_recipient_name/phone/address menjadi None
        pickup_res = client_a.post(
            "/api/v1/pos/sales",
            headers=_csrf_headers(client_a),
            json={
                "client_request_id": str(uuid.uuid4()),
                "customer_public_id": cust_pub_id,
                "customer_name": "Hendra Pengiriman",
                "has_shipping": False,
                "shipping_recipient_name": "Seharusnya Dihapus",
                "shipping_recipient_phone": "0899999",
                "shipping_address": "Seharusnya Null",
                "discount_amount": "0.00",
                "payment_method": "cash",
                "paid_amount": "200000.00",
                "items": [
                    {
                        "source_mode": "direct",
                        "item_name": "Pelet Koi 5kg",
                        "qty": 1,
                        "unit_hpp": "100000.00",
                        "unit_price": "200000.00",
                    }
                ],
            },
        )
        assert pickup_res.status_code == 201
        pu_json = pickup_res.json()
        assert pu_json["has_shipping"] is False
        assert pu_json["shipping_recipient_name"] is None
        assert pu_json["shipping_recipient_phone"] is None
        assert pu_json["shipping_address"] is None
        assert pu_json["vendor_info"] is not None
        print("[PASS] 4. Mode has_shipping=False memaksa seluruh field alamat tujuan kirim = None")

        # 5. Isolasi tenant: Tenant B tidak boleh bisa cetak ulang nota Tenant A
        client_b = TestClient(app)
        assert (
            client_b.post(
                "/api/auth/login",
                json={"identifier": owner_b_email, "password": password},
            ).status_code
            == 200
        )
        assert client_b.get(f"/api/v1/pos/sales/{sale_json['public_id']}").status_code == 404
        print("[PASS] 5. Isolasi tenant detail nota & resi lintas vendor terkunci 404")

        print("=== SEMUA VERIFIKASI BACKEND TASK_11C LULUS 100% ===")
    finally:
        _cleanup_tenant(tenant_a_id)
        _cleanup_tenant(tenant_b_id)


if __name__ == "__main__":
    main()
