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
    owner_a_email = f"owner-11e-a-{tag}@niatra.local"
    owner_b_email = f"owner-11e-b-{tag}@niatra.local"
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
                "farm_name": f"Niatra Farm 11E {tag}",
                "phone_wa": "081234570111",
                "city": "Blitar",
                "owner_name": "Owner Alpha 11E",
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
                "farm_name": f"Niatra Farm 11E Beta {tag}",
                "phone_wa": "081234570222",
                "city": "Malang",
                "owner_name": "Owner Beta 11E",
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

        # Lengkapi profil farm untuk vendor_info
        assert (
            client_a.put(
                "/api/v1/settings/profile",
                headers=_csrf_headers(client_a),
                json={
                    "farm_name": f"Niatra Farm 11E {tag}",
                    "farm_address": "Jl. Kolam Utama No. 7, Blitar",
                    "store_whatsapp": "081234570111",
                },
            ).status_code
            == 200
        )

        due_dt = wib_today + timedelta(days=5)
        sale_res = client_a.post(
            "/api/v1/pos/sales",
            headers=_csrf_headers(client_a),
            json={
                "client_request_id": str(uuid.uuid4()),
                "customer_name": "Pak Hendro Kuitansi",
                "customer_whatsapp": "08135550001",
                "has_shipping": True,
                "shipping_provider": "KIB Kereta",
                "shipping_fee": "60000.00",
                "shipping_payer": "buyer",
                "packing_name": "Box Sterofoam",
                "packing_fee": "20000.00",
                "packing_payer": "buyer",
                "shipping_address": "Jl. Dago No. 22, Bandung",
                "discount_amount": "10000.00",
                "payment_method": "tempo",
                "dp_payment_channel": "transfer",
                "paid_amount": "400000.00",
                "due_date": due_dt.isoformat(),
                "notes": "Ikan sehat karantina 3 hari sebelum kirim.",
                "items": [
                    {
                        "source_mode": "direct",
                        "item_name": "Kohaku 42cm",
                        "qty": 2,
                        "unit_hpp": "150000.00",
                        "unit_price": "300000.00",
                    },
                    {
                        "source_mode": "direct",
                        "item_name": "Pelet Koi 5kg",
                        "qty": 1,
                        "unit_hpp": "90000.00",
                        "unit_price": "150000.00",
                    },
                ],
            },
        )
        assert sale_res.status_code == 201, f"Buat nota DP gagal: {sale_res.text}"
        sale_json = sale_res.json()
        cust_pub_id = sale_json["customer_public_id"]
        assert cust_pub_id

        # Cek GET /api/v1/customers/{public_id}
        detail_res = client_a.get(f"/api/v1/customers/{cust_pub_id}")
        assert detail_res.status_code == 200, f"Detail pelanggan gagal: {detail_res.text}"
        detail = detail_res.json()
        assert len(detail["pos_sales"]) == 1
        tx = detail["pos_sales"][0]

        assert tx["invoice_no"] == sale_json["invoice_number"]
        assert tx["transaction_date"]
        assert tx["payment_method"] == "tempo"
        assert tx["payment_status"] == "partial"
        assert Decimal(tx["subtotal_amount"]) == Decimal("750000.00")
        assert Decimal(tx["discount_amount"]) == Decimal("10000.00")
        assert Decimal(tx["shipping_cost"]) == Decimal("60000.00")
        assert Decimal(tx["packing_cost"]) == Decimal("20000.00")
        assert Decimal(tx["grand_total"]) == Decimal("820000.00")
        assert Decimal(tx["paid_amount"]) == Decimal("400000.00")
        assert Decimal(tx["remaining_debt"]) == Decimal("420000.00")
        assert tx["due_date"] == due_dt.isoformat()
        assert tx["notes"] == "Ikan sehat karantina 3 hari sebelum kirim."
        assert tx["vendor_info"]["address"] == "Jl. Kolam Utama No. 7, Blitar"
        assert tx["vendor_info"]["phone"] == "081234570111"

        assert len(tx["items"]) == 2
        assert tx["items"][0]["item_name"] == "Kohaku 42cm"
        assert tx["items"][0]["qty"] == 2
        assert tx["items"][0]["unit"] == "pcs"
        assert Decimal(tx["items"][0]["unit_price"]) == Decimal("300000.00")
        assert Decimal(tx["items"][0]["subtotal"]) == Decimal("600000.00")
        # Pastikan HPP tidak pernah bocor ke data cetak kuitansi pelanggan
        assert "unit_hpp" not in tx["items"][0]
        assert "subtotal_hpp" not in tx["items"][0]
        print("[PASS] 1. GET /customers/{id} mengembalikan rincian item, biaya, piutang, & vendor_info lengkap tanpa HPP")

        # Cek isolasi tenant
        client_b = TestClient(app)
        assert (
            client_b.post(
                "/api/auth/login",
                json={"identifier": owner_b_email, "password": password},
            ).status_code
            == 200
        )
        assert client_b.get(f"/api/v1/customers/{cust_pub_id}").status_code == 404
        print("[PASS] 2. Isolasi tenant detail kuitansi pelanggan terkunci 404")

        print("=== SEMUA VERIFIKASI BACKEND TASK_11E LULUS 100% ===")
    finally:
        _cleanup_tenant(tenant_a_id)
        _cleanup_tenant(tenant_b_id)


if __name__ == "__main__":
    main()
