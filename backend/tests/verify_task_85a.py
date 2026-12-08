import sys
import uuid
from datetime import timedelta
from decimal import Decimal
from pathlib import Path
from typing import Dict

from dotenv import load_dotenv
from fastapi.testclient import TestClient
from sqlalchemy import delete, select, text

BACKEND_DIR = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(BACKEND_DIR))
load_dotenv(BACKEND_DIR / ".env")

from app.core.database import SessionLocal  # noqa: E402
from app.core.init_db import init_db  # noqa: E402
from app.main import app  # noqa: E402
from app.models.accounting import ChartOfAccount, JournalEntry, JournalLine  # noqa: E402
from app.models.audit_log import AuditLog  # noqa: E402
from app.models.branch import Branch  # noqa: E402
from app.models.core_operations import (  # noqa: E402
    OperationalIncome,
    SalesItem,
    SalesTransaction,
)
from app.models.customer_invoice import (  # noqa: E402
    CustomerInvoice,
    CustomerInvoiceItem,
    CustomerInvoicePayment,
)
from app.models.customer_recurring import Customer, RecurringInvoice, RecurringSchedule  # noqa: E402
from app.models.pond_warehouse import PondWarehouse  # noqa: E402
from app.models.refresh_token import RefreshToken  # noqa: E402
from app.models.tenant import Tenant  # noqa: E402
from app.models.tenant_entitlement import (  # noqa: E402
    AddonPurchaseOrder,
    TenantAddon,
    TenantRole,
    TenantRolePermission,
)
from app.models.tenant_setting import TenantSetting  # noqa: E402
from app.models.user import User  # noqa: E402
from app.services.accounting_service import ensure_tenant_coa  # noqa: E402
from app.services.entitlement_service import ensure_default_roles, ensure_tenant_addons  # noqa: E402
from app.services.inventory_service import get_or_create_default_warehouse  # noqa: E402
from app.services.security_utils import hash_password, utcnow  # noqa: E402


def _login_and_csrf(client: TestClient, identifier: str, pin: str) -> Dict[str, str]:
    res = client.post("/api/v1/auth/login", json={"identifier": identifier, "pin": pin})
    assert res.status_code == 200, f"Login gagal ({identifier}): {res.status_code} {res.text}"
    csrf = client.cookies.get("XSRF-TOKEN") or ""
    assert csrf, "Cookie XSRF-TOKEN tidak ditemukan."
    return {"X-CSRF-Token": csrf}


def _cleanup_tenant(db, tid: str) -> None:
    db.execute(delete(CustomerInvoicePayment).where(CustomerInvoicePayment.tenant_id == tid))
    db.execute(delete(CustomerInvoiceItem).where(CustomerInvoiceItem.tenant_id == tid))
    db.execute(delete(CustomerInvoice).where(CustomerInvoice.tenant_id == tid))
    db.execute(delete(RecurringInvoice).where(RecurringInvoice.tenant_id == tid))
    db.execute(delete(RecurringSchedule).where(RecurringSchedule.tenant_id == tid))
    db.execute(delete(SalesItem).where(SalesItem.tenant_id == tid))
    db.execute(delete(SalesTransaction).where(SalesTransaction.tenant_id == tid))
    db.execute(delete(OperationalIncome).where(OperationalIncome.tenant_id == tid))
    db.execute(delete(JournalLine).where(JournalLine.tenant_id == tid))
    db.execute(delete(JournalEntry).where(JournalEntry.tenant_id == tid))
    db.execute(delete(Customer).where(Customer.tenant_id == tid))
    db.execute(delete(AddonPurchaseOrder).where(AddonPurchaseOrder.tenant_id == tid))
    db.execute(delete(ChartOfAccount).where(ChartOfAccount.tenant_id == tid))
    db.execute(delete(AuditLog).where(AuditLog.tenant_id == tid))
    uids = db.execute(select(User.id).where(User.tenant_id == tid)).scalars().all()
    if uids:
        db.execute(delete(RefreshToken).where(RefreshToken.user_id.in_(uids)))
    db.execute(delete(TenantSetting).where(TenantSetting.tenant_id == tid))
    db.execute(delete(TenantRolePermission).where(TenantRolePermission.tenant_id == tid))
    db.execute(delete(TenantRole).where(TenantRole.tenant_id == tid))
    db.execute(delete(TenantAddon).where(TenantAddon.tenant_id == tid))
    db.execute(text("DELETE FROM inventory_movements WHERE tenant_id = :tid"), {"tid": tid})
    db.execute(delete(PondWarehouse).where(PondWarehouse.tenant_id == tid))
    db.execute(delete(User).where(User.tenant_id == tid))
    db.execute(delete(Branch).where(Branch.tenant_id == tid))
    db.execute(delete(Tenant).where(Tenant.public_id == tid))


def main() -> int:
    init_db()
    tag = uuid.uuid4().hex[:8]
    owner_a_id = f"own85a-a-{tag}@test.local"
    owner_b_id = f"own85a-b-{tag}@test.local"
    t_a_pub = f"t85aa-{tag}"
    t_b_pub = f"t85ab-{tag}"
    pin_code = "858599"
    now = utcnow()
    today = now.date()

    with SessionLocal() as db:
        t_a = Tenant(
            public_id=t_a_pub,
            name=f"Farm 85A {tag}",
            slug=f"farm-85a-a-{tag}",
            subscription_plan="BASIC",
            subscription_status="AKTIF",
            subscription_start_at=now,
            subscription_expires_at=now + timedelta(days=30),
            grace_period_days=3,
            billing_amount=Decimal("50000.00"),
            max_branches=1,
            business_mode="koi_farm",
            is_active=True,
        )
        t_b = Tenant(
            public_id=t_b_pub,
            name=f"Toko 85A {tag}",
            slug=f"toko-85a-b-{tag}",
            subscription_plan="BASIC",
            subscription_status="AKTIF",
            subscription_start_at=now,
            subscription_expires_at=now + timedelta(days=30),
            grace_period_days=3,
            billing_amount=Decimal("50000.00"),
            max_branches=1,
            business_mode="grocery_store",
            is_active=True,
        )
        db.add_all([t_a, t_b])
        db.flush()

        b_a = Branch(tenant_id=t_a_pub, name="Kolam Utama A", is_main=True, is_active=True)
        b_b = Branch(tenant_id=t_b_pub, name="Toko Utama B", is_main=True, is_active=True)
        db.add_all([b_a, b_b])
        db.flush()

        pin_hash = hash_password(pin_code)
        db.add_all(
            [
                User(
                    tenant_id=t_a_pub,
                    branch_id=b_a.public_id,
                    full_name="Owner A 85A",
                    identifier=owner_a_id,
                    password_hash=pin_hash,
                    pin_hash=pin_hash,
                    role="owner",
                    is_active=True,
                ),
                User(
                    tenant_id=t_b_pub,
                    branch_id=b_b.public_id,
                    full_name="Owner B 85A",
                    identifier=owner_b_id,
                    password_hash=pin_hash,
                    pin_hash=pin_hash,
                    role="owner",
                    is_active=True,
                ),
            ]
        )
        db.flush()

        for tobj, bobj in ((t_a, b_a), (t_b, b_b)):
            ensure_tenant_addons(db, tobj)
            ensure_default_roles(db, tobj.public_id)
            ensure_tenant_coa(db, tobj.public_id)
            get_or_create_default_warehouse(db, tobj.public_id, bobj.public_id)

        # Buat pelanggan bernama sama di Tenant A dan Tenant B
        cust_a = Customer(
            tenant_id=t_a_pub,
            branch_id=b_a.public_id,
            name="Pak Budi Koi",
            normalized_name="pak budi koi",
            whatsapp="081211110001",
            city="Blitar",
            is_active=True,
        )
        cust_b = Customer(
            tenant_id=t_b_pub,
            branch_id=b_b.public_id,
            name="Pak Budi Koi",
            normalized_name="pak budi koi",
            whatsapp="081211110001",
            city="Malang",
            is_active=True,
        )
        db.add_all([cust_a, cust_b])
        db.flush()
        cust_a_id = cust_a.id
        cust_a_pub = cust_a.public_id
        cust_b_pub = cust_b.public_id

        # 1a. POS Sale terhubung langsung via customer_id: 250.000,00 lunas
        sale_linked = SalesTransaction(
            tenant_id=t_a_pub,
            branch_id=b_a.public_id,
            client_request_id=str(uuid.uuid4()),
            invoice_number=f"INV85A-1-{tag}",
            sale_date=now,
            customer_id=cust_a_id,
            customer_name="Pak Budi Koi",
            customer_whatsapp="081211110001",
            subtotal_sales=Decimal("250000.00"),
            dpp_amount=Decimal("250000.00"),
            grand_total=Decimal("250000.00"),
            payment_method="cash",
            paid_amount=Decimal("250000.00"),
            remaining_debt=Decimal("0.00"),
            payment_status="paid",
        )
        # 1b. POS Sale lama tanpa customer_id, cocok via WA +6281211110001: 150.000,50 (DP 100.000,50 -> sisa 50.000,00 lewat 10 hari)
        sale_unlinked = SalesTransaction(
            tenant_id=t_a_pub,
            branch_id=b_a.public_id,
            client_request_id=str(uuid.uuid4()),
            invoice_number=f"INV85A-2-{tag}",
            sale_date=now - timedelta(days=15),
            customer_id=None,
            customer_name="  pak budi koi  ",
            customer_whatsapp="6281211110001",
            subtotal_sales=Decimal("150000.50"),
            dpp_amount=Decimal("150000.50"),
            grand_total=Decimal("150000.50"),
            payment_method="tempo",
            paid_amount=Decimal("100000.50"),
            remaining_debt=Decimal("50000.00"),
            due_date=today - timedelta(days=10),
            payment_status="partial",
        )
        # 1c. Walk-in POS Sale (Pelanggan Umum) -> TIDAK boleh masuk ke hitungan Pak Budi Koi!
        sale_walkin = SalesTransaction(
            tenant_id=t_a_pub,
            branch_id=b_a.public_id,
            client_request_id=str(uuid.uuid4()),
            invoice_number=f"INV85A-WK-{tag}",
            sale_date=now,
            customer_id=None,
            customer_name="Pelanggan Umum",
            subtotal_sales=Decimal("999000.00"),
            dpp_amount=Decimal("999000.00"),
            grand_total=Decimal("999000.00"),
            payment_method="cash",
            paid_amount=Decimal("999000.00"),
            remaining_debt=Decimal("0.00"),
            payment_status="paid",
        )
        db.add_all([sale_linked, sale_unlinked, sale_walkin])
        db.flush()

        # 2. Recurring Schedule & Recurring Invoice (status='paid'): 400.000,00
        sched = RecurringSchedule(
            tenant_id=t_a_pub,
            branch_id=b_a.public_id,
            schedule_type="income",
            customer_id=cust_a_id,
            title="Rawat Kolam Bulanan",
            category_account_code="4103",
            amount=Decimal("400000.00"),
            billing_cycle="monthly",
            billing_day=1,
            due_days=7,
            start_date=today,
            next_run_date=today + timedelta(days=30),
            is_active=True,
        )
        db.add(sched)
        db.flush()
        rec_inv = RecurringInvoice(
            tenant_id=t_a_pub,
            branch_id=b_a.public_id,
            schedule_id=sched.id,
            customer_id=cust_a_id,
            invoice_type="income",
            invoice_number=f"INV-R-85A-{tag}",
            period_key=today.strftime("%Y-%m"),
            period_label=today.strftime("%B %Y"),
            counterparty_name="Pak Budi Koi",
            title="Rawat Kolam Bulanan",
            category_account_code="4103",
            issue_date=today,
            due_date=today + timedelta(days=7),
            subtotal_amount=Decimal("400000.00"),
            grand_total=Decimal("400000.00"),
            status="paid",
            paid_at=now,
            payment_method="transfer",
        )
        db.add(rec_inv)
        db.commit()

    try:
        client_a = TestClient(app)
        hdr_a = _login_and_csrf(client_a, owner_a_id, pin_code)

        # 3. Buat Tagihan Pelanggan (CustomerInvoice) Rp300.000,25 dengan DP Rp100.000,25 -> sisa Rp200.000,00
        inv_res = client_a.post(
            "/api/v1/invoices",
            headers=hdr_a,
            json={
                "client_request_id": str(uuid.uuid4()),
                "customer_id": cust_a_pub,
                "customer_name": "Pak Budi Koi",
                "invoice_date": today.isoformat(),
                "due_date": (today + timedelta(days=5)).isoformat(),
                "billing_mode": "one_time",
                "initial_paid_amount": "100000.25",
                "payment_method": "qris",
                "notes": "Tagihan jasa karantina",
                "items": [
                    {
                        "item_name": "Jasa Karantina Koi 14 Hari",
                        "item_type": "service",
                        "qty": "1.00",
                        "unit": "paket",
                        "unit_price": "300000.25",
                    }
                ],
            },
        )
        assert inv_res.status_code == 201, f"Create CustomerInvoice gagal: {inv_res.status_code} {inv_res.text}"

        # 4. Catat Pemasukan Operasional (4103 Jasa) Rp100.000,00 & Tambah Modal (3101) Rp5.000.000,00
        inc_jasa = client_a.post(
            "/api/v1/finance/incomes",
            headers=hdr_a,
            json={
                "client_request_id": str(uuid.uuid4()),
                "category_account_code": "4103",
                "title": "Konsultasi Kualitas Air",
                "payer_name": "Pak Budi Koi",
                "amount": "100000.00",
                "payment_method": "transfer",
            },
        )
        assert inc_jasa.status_code == 201, inc_jasa.text

        inc_modal = client_a.post(
            "/api/v1/finance/incomes",
            headers=hdr_a,
            json={
                "client_request_id": str(uuid.uuid4()),
                "category_account_code": "3101",
                "title": "Tambahan Modal Pemilik",
                "payer_name": "Pak Budi Koi",
                "amount": "5000000.00",
                "payment_method": "cash",
            },
        )
        assert inc_modal.status_code == 201, inc_modal.text

        expected_orders = 5
        expected_spent = Decimal("1200000.75")
        expected_paid = Decimal("950000.75")
        expected_debt = Decimal("250000.00")

        # 5. Verifikasi List Pelanggan (/api/v1/customers)
        list_res = client_a.get("/api/v1/customers", headers=hdr_a)
        assert list_res.status_code == 200, list_res.text
        c_row = next(x for x in list_res.json()["items"] if x["public_id"] == cust_a_pub)
        assert c_row["total_orders"] == expected_orders, c_row
        assert Decimal(str(c_row["total_spent"])) == expected_spent, c_row
        assert Decimal(str(c_row["total_paid"])) == expected_paid, c_row
        assert Decimal(str(c_row["total_debt"])) == expected_debt, c_row
        assert c_row["unpaid_orders_count"] == 2, c_row
        assert c_row["credit_status"] == "KOL_1", c_row
        print("[PASS] List pelanggan sinkron 5 transaksi & belanja Rp1.200.000,75 lintas POS+Tagihan+Rutin+Pemasukan")

        # 6. Verifikasi Profil Lengkap Pelanggan (/api/v1/customers/{public_id})
        det_res = client_a.get(f"/api/v1/customers/{cust_a_pub}", headers=hdr_a)
        assert det_res.status_code == 200, det_res.text
        det = det_res.json()
        s = det["summary"]
        assert s["pos_transaction_count"] == expected_orders, s
        assert Decimal(str(s["total_pos_spent"])) == expected_spent, s
        assert Decimal(str(s["total_pos_paid"])) == expected_paid, s
        assert Decimal(str(s["total_pos_debt"])) == expected_debt, s
        assert s["customer_invoice_count"] == 1, s
        assert s["unpaid_customer_invoice_count"] == 1, s
        assert Decimal(str(s["unpaid_customer_invoice_total"])) == Decimal("200000.00"), s
        assert s["operational_income_count"] == 1, s
        assert Decimal(str(s["operational_income_total"])) == Decimal("100000.00"), s
        assert len(det["pos_sales"]) == 2
        assert len(det["recurring_invoices"]) == 1
        assert len(det["customer_invoices"]) == 1
        assert len(det["customer_invoices"][0]["payments"]) == 1
        assert len(det["operational_incomes"]) == 1
        assert det["operational_incomes"][0]["category_account_code"] == "4103"
        print("[PASS] Profil lengkap pelanggan tersambung ke seluruh data transaksi & keuangan (presisi Decimal(18,2))")

        # 7. Verifikasi Suggestions endpoint konsisten
        sug_res = client_a.get("/api/v1/customers/suggestions", headers=hdr_a)
        assert sug_res.status_code == 200
        sug_row = next(x for x in sug_res.json()["items"] if x["public_id"] == cust_a_pub)
        assert sug_row["total_orders"] == expected_orders
        assert Decimal(str(sug_row["total_debt"])) == expected_debt

        # 8. Verifikasi Isolasi tenant_id mutlak
        client_b = TestClient(app)
        hdr_b = _login_and_csrf(client_b, owner_b_id, pin_code)
        b_list = client_b.get("/api/v1/customers", headers=hdr_b)
        assert b_list.status_code == 200
        b_row = next(x for x in b_list.json()["items"] if x["public_id"] == cust_b_pub)
        assert b_row["total_orders"] == 0, "Pelanggan tenant B tidak boleh menarik transaksi tenant A!"
        assert Decimal(str(b_row["total_spent"])) == Decimal("0.00")
        assert client_b.get(f"/api/v1/customers/{cust_a_pub}", headers=hdr_b).status_code == 404
        print("[PASS] Isolasi tenant_id mutlak terjaga 100%")

        print("VERIFY_TASK_85A_OK")
        return 0
    finally:
        with SessionLocal() as db:
            _cleanup_tenant(db, t_a_pub)
            _cleanup_tenant(db, t_b_pub)
            db.commit()


if __name__ == "__main__":
    raise SystemExit(main())
