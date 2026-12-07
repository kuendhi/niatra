import sys
import uuid
from decimal import Decimal
from pathlib import Path
from typing import Dict, List

from dotenv import load_dotenv
from fastapi.testclient import TestClient
from sqlalchemy import delete, select

BACKEND_DIR = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(BACKEND_DIR))
load_dotenv(BACKEND_DIR / ".env")

from app.core.database import SessionLocal  # noqa: E402
from app.core.init_db import init_db  # noqa: E402
from app.main import app  # noqa: E402
from app.models.accounting import ChartOfAccount, JournalEntry, JournalLine  # noqa: E402
from app.models.core_operations import InventoryMovement  # noqa: E402
from app.models.customer_invoice import (  # noqa: E402
    CustomerInvoice,
    CustomerInvoicePayment,
)
from app.models.customer_recurring import Customer  # noqa: E402
from app.models.tenant import Tenant  # noqa: E402
from app.schemas.customer_recurring_schema import RecurringInvoicePayPayload  # noqa: E402
from app.schemas.finance_schema import (  # noqa: E402
    OperationalExpenseCreate,
    OperationalIncomeCreate,
    ReceivablePaymentCreate,
    TaxPaymentConfirmPayload,
)
from app.schemas.invoice_schema import (  # noqa: E402
    CustomerInvoiceCreate,
    CustomerInvoicePayPayload,
)
from app.schemas.pos_schema import PosSaleCreate  # noqa: E402


def _csrf_headers(client: TestClient) -> Dict[str, str]:
    token = client.cookies.get("XSRF-TOKEN") or ""
    return {"X-CSRF-Token": token}


def main() -> None:
    print("== Verify TASK_61A: Default Tunai (cash) & Terima Pembayaran Invoice ==")
    init_db()

    # 1. Uji default schema seluruh alur pembayaran == 'cash'
    inv_create_schema = CustomerInvoiceCreate(
        customer_name="Pak Budi Kolam",
        items=[{"item_name": "Pakan Koi", "qty": "2", "unit_price": "50000.00"}],
    )
    assert inv_create_schema.payment_method == "cash", inv_create_schema.payment_method

    inv_pay_schema = CustomerInvoicePayPayload(amount=Decimal("25000.00"))
    assert inv_pay_schema.payment_method == "cash", inv_pay_schema.payment_method

    tax_pay_schema = TaxPaymentConfirmPayload(paid_amount=Decimal("10000.00"))
    assert tax_pay_schema.payment_method == "cash", tax_pay_schema.payment_method

    rec_pay_schema = RecurringInvoicePayPayload()
    assert rec_pay_schema.payment_method == "cash", rec_pay_schema.payment_method

    pos_schema = PosSaleCreate(
        items=[{"item_name": "Pakan Koi", "qty": "1", "unit_cost": Decimal("10000.00"), "unit_price": Decimal("20000.00")}],
    )
    assert pos_schema.payment_method == "cash", pos_schema.payment_method

    exp_schema = OperationalExpenseCreate(
        category_account_code="6101",
        title="Beli Pakan Uji",
        amount=Decimal("15000.00"),
    )
    assert exp_schema.payment_method == "cash", exp_schema.payment_method

    inc_schema = OperationalIncomeCreate(
        category_account_code="4103",
        title="Pemasukan Uji",
        amount=Decimal("30000.00"),
    )
    assert inc_schema.payment_method == "cash", inc_schema.payment_method

    rcv_schema = ReceivablePaymentCreate(amount=Decimal("10000.00"))
    assert rcv_schema.payment_method == "cash", rcv_schema.payment_method
    print("[PASS] Semua schema pembayaran default ke 'cash' (Tunai)")

    created_tenant_ids: List[str] = []
    suffix = uuid.uuid4().hex[:6]
    owner_a_id = f"owner61a_{suffix}@farm.local"
    owner_b_id = f"owner61b_{suffix}@farm.local"

    try:
        with (
            TestClient(app) as sa_client,
            TestClient(app) as tenant_a_client,
            TestClient(app) as tenant_b_client,
        ):
            r_sa = sa_client.post(
                "/api/v1/auth/login",
                json={"identifier": "superadmin@nuha.go.id", "pin": "191333"},
            )
            assert r_sa.status_code == 200, r_sa.text

            for label, oid in (("A", owner_a_id), ("B", owner_b_id)):
                r_t = sa_client.post(
                    "/api/superadmin/tenants",
                    headers=_csrf_headers(sa_client),
                    json={
                        "farm_name": f"Farm 61{label} {suffix}",
                        "main_branch_name": "Kolam Utama",
                        "owner_name": f"Owner {label}",
                        "owner_identifier": oid,
                        "owner_pin": "123456",
                        "subscription_plan": "BASIC",
                        "duration_days": 30,
                    },
                )
                assert r_t.status_code == 201, r_t.text
                created_tenant_ids.append(r_t.json()["public_id"])

            tenant_a_public_id = created_tenant_ids[0]

            r_la = tenant_a_client.post(
                "/api/v1/auth/login",
                json={"identifier": owner_a_id, "pin": "123456"},
            )
            assert r_la.status_code == 200, r_la.text

            r_lb = tenant_b_client.post(
                "/api/v1/auth/login",
                json={"identifier": owner_b_id, "pin": "123456"},
            )
            assert r_lb.status_code == 200, r_lb.text

            # 2. Buat invoice tanpa payment_method & tanpa DP (alur "Simpan & Terima Bayar")
            r_inv = tenant_a_client.post(
                "/api/v1/invoices",
                headers=_csrf_headers(tenant_a_client),
                json={
                    "customer_name": "Bu Sari Kolam",
                    "customer_whatsapp": "081234567890",
                    "billing_mode": "one_time",
                    "initial_paid_amount": "0",
                    "items": [
                        {
                            "item_name": "Koi Kohaku 35cm",
                            "item_type": "goods",
                            "qty": "1",
                            "unit": "ekor",
                            "unit_price": "150000.00",
                            "unit_cost": "100000.00",
                        }
                    ],
                },
            )
            assert r_inv.status_code == 201, r_inv.text
            inv_data = r_inv.json()
            inv_public_id = inv_data["public_id"]
            assert inv_data["status"] == "unpaid"
            assert Decimal(str(inv_data["total_amount"])) == Decimal("150000.00")
            assert Decimal(str(inv_data["remaining_amount"])) == Decimal("150000.00")

            # 3. Terima Pembayaran sebagian (tanpa payment_method -> default 'cash')
            r_pay_1 = tenant_a_client.patch(
                f"/api/v1/invoices/{inv_public_id}/pay",
                headers=_csrf_headers(tenant_a_client),
                json={
                    "amount": "50000.50",
                    "notes": "Cicilan tunai pertama",
                },
            )
            assert r_pay_1.status_code == 200, r_pay_1.text
            pay_1_data = r_pay_1.json()
            assert pay_1_data["status"] == "partial"
            assert pay_1_data["last_payment_method"] == "cash"
            assert Decimal(str(pay_1_data["paid_amount"])) == Decimal("50000.50")
            assert Decimal(str(pay_1_data["remaining_amount"])) == Decimal("99999.50")

            # 4. Terima Pembayaran ke-2 lebih (sisa 99999.50, bayar 120000.00 via cash -> kelebihan 20000.50 jadi titipan 2104)
            r_pay_2 = tenant_a_client.patch(
                f"/api/v1/invoices/{inv_public_id}/pay",
                headers=_csrf_headers(tenant_a_client),
                json={
                    "amount": "120000.00",
                    "notes": "Pelunasan tunai dengan kembalian titipan",
                },
            )
            assert r_pay_2.status_code == 200, r_pay_2.text
            pay_2_data = r_pay_2.json()
            assert pay_2_data["status"] == "paid"
            assert pay_2_data["last_payment_method"] == "cash"
            assert Decimal(str(pay_2_data["remaining_amount"])) == Decimal("0.00")
            assert Decimal(str(pay_2_data["overpaid_amount"])) == Decimal("20000.50")

            # 5. Pastikan pembayaran masuk ke Kas Tunai (COA 1101) & jurnal seimbang Decimal(18,2)
            with SessionLocal() as db:
                payments = db.scalars(
                    select(CustomerInvoicePayment).where(
                        CustomerInvoicePayment.tenant_id == tenant_a_public_id
                    )
                ).all()
                assert len(payments) == 2
                assert all(p.payment_method == "cash" for p in payments)

                coa_1101 = db.scalar(
                    select(ChartOfAccount).where(
                        ChartOfAccount.tenant_id == tenant_a_public_id,
                        ChartOfAccount.code == "1101",
                    )
                )
                assert coa_1101 is not None
                cash_debit_total = sum(
                    (
                        line.debit
                        for line in db.scalars(
                            select(JournalLine).where(
                                JournalLine.tenant_id == tenant_a_public_id,
                                JournalLine.account_id == coa_1101.id,
                            )
                        ).all()
                    ),
                    Decimal("0.00"),
                )
                assert cash_debit_total == Decimal("170000.50"), f"Kas Tunai 1101 salah: {cash_debit_total}"

                journals = db.scalars(
                    select(JournalEntry).where(JournalEntry.tenant_id == tenant_a_public_id)
                ).all()
                for jrn in journals:
                    assert jrn.total_debit == jrn.total_credit, f"Jurnal tidak seimbang: {jrn.entry_number}"
            print("[PASS] Terima Pembayaran Tunai default + sebagian + titipan + Jurnal SAK 1101 seimbang")

            # 6. Uji isolasi tenant_id: Tenant B ditolak membayar invoice Tenant A
            r_idor = tenant_b_client.patch(
                f"/api/v1/invoices/{inv_public_id}/pay",
                headers=_csrf_headers(tenant_b_client),
                json={"amount": "10000.00", "payment_method": "cash"},
            )
            assert r_idor.status_code in (403, 404), f"Anti-IDOR gagal: {r_idor.status_code}"
            print("[PASS] Isolasi mutlak tenant_id terjaga")

    finally:
        with SessionLocal() as db:
            if created_tenant_ids:
                db.execute(
                    delete(CustomerInvoicePayment).where(
                        CustomerInvoicePayment.tenant_id.in_(created_tenant_ids)
                    )
                )
                db.execute(
                    delete(CustomerInvoice).where(
                        CustomerInvoice.tenant_id.in_(created_tenant_ids)
                    )
                )
                db.execute(
                    delete(InventoryMovement).where(
                        InventoryMovement.tenant_id.in_(created_tenant_ids)
                    )
                )
                db.execute(
                    delete(JournalLine).where(
                        JournalLine.tenant_id.in_(created_tenant_ids)
                    )
                )
                db.execute(
                    delete(JournalEntry).where(
                        JournalEntry.tenant_id.in_(created_tenant_ids)
                    )
                )
                db.execute(
                    delete(Customer).where(Customer.tenant_id.in_(created_tenant_ids))
                )
                db.execute(delete(Tenant).where(Tenant.public_id.in_(created_tenant_ids)))
            db.commit()

    print("== SEMUA UJI TASK_61A LULUS 100% ==")


if __name__ == "__main__":
    main()
