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
    InventoryMovement,
    OperationalIncome,
    ReceivablePayment,
    SalesItem,
    SalesTransaction,
)
from app.models.customer_invoice import (  # noqa: E402
    CustomerInvoice,
    CustomerInvoiceItem,
    CustomerInvoicePayment,
)
from app.models.customer_recurring import Customer, RecurringInvoice, RecurringSchedule  # noqa: E402
from app.models.koi_item import KoiItem  # noqa: E402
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
from app.services.accounting_service import ensure_tenant_coa, post_pos_sale_journal  # noqa: E402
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
    db.execute(delete(ReceivablePayment).where(ReceivablePayment.tenant_id == tid))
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
    db.execute(text("DELETE FROM inventory_movements WHERE tenant_id = :tid"), {"tid": tid})
    db.execute(delete(KoiItem).where(KoiItem.tenant_id == tid))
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
    db.execute(delete(PondWarehouse).where(PondWarehouse.tenant_id == tid))
    db.execute(delete(User).where(User.tenant_id == tid))
    db.execute(delete(Branch).where(Branch.tenant_id == tid))
    db.execute(delete(Tenant).where(Tenant.public_id == tid))


def main() -> int:
    init_db()
    tag = uuid.uuid4().hex[:8]
    owner_a_id = f"own86a-a-{tag}@test.local"
    owner_b_id = f"own86a-b-{tag}@test.local"
    t_a_pub = f"t86aa-{tag}"
    t_b_pub = f"t86ab-{tag}"
    pin_code = "868699"
    now = utcnow()
    today = now.date()

    try:
        with SessionLocal() as db:
            t_a = Tenant(
                public_id=t_a_pub,
                name=f"Farm 86A {tag}",
                slug=f"farm-86a-a-{tag}",
                subscription_plan="BISNIS",
                subscription_status="AKTIF",
                subscription_start_at=now,
                subscription_expires_at=now + timedelta(days=30),
                grace_period_days=3,
                billing_amount=Decimal("95000.00"),
                max_branches=3,
                business_mode="koi_farm",
                is_active=True,
            )
            t_b = Tenant(
                public_id=t_b_pub,
                name=f"Toko 86A {tag}",
                slug=f"toko-86a-b-{tag}",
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

            b_a1 = Branch(tenant_id=t_a_pub, name="Outlet Utama A1", is_main=True, is_active=True)
            b_a2 = Branch(tenant_id=t_a_pub, name="Outlet Cabang A2", is_main=False, is_active=True)
            b_b = Branch(tenant_id=t_b_pub, name="Outlet B", is_main=True, is_active=True)
            db.add_all([b_a1, b_a2, b_b])
            db.flush()
            b_a1_pub = b_a1.public_id
            b_a2_pub = b_a2.public_id
            b_b_pub = b_b.public_id

            pin_hash = hash_password(pin_code)
            u_a = User(
                tenant_id=t_a_pub,
                branch_id=b_a1_pub,
                full_name="Owner A 86A",
                identifier=owner_a_id,
                password_hash=pin_hash,
                pin_hash=pin_hash,
                role="owner",
                is_active=True,
            )
            u_b = User(
                tenant_id=t_b_pub,
                branch_id=b_b_pub,
                full_name="Owner B 86A",
                identifier=owner_b_id,
                password_hash=pin_hash,
                pin_hash=pin_hash,
                role="owner",
                is_active=True,
            )
            db.add_all([u_a, u_b])
            db.flush()

            for tobj, bobj in ((t_a, b_a1), (t_b, b_b)):
                ensure_tenant_addons(db, tobj)
                ensure_default_roles(db, tobj.public_id)
                ensure_tenant_coa(db, tobj.public_id)
                get_or_create_default_warehouse(db, tobj.public_id, bobj.public_id)
            get_or_create_default_warehouse(db, t_a_pub, b_a2_pub)

            cust_hadi = Customer(
                tenant_id=t_a_pub,
                branch_id=b_a1_pub,
                name="Pak Hadi Kolam",
                normalized_name="pak hadi kolam",
                whatsapp="081233330001",
                is_active=True,
            )
            cust_sari = Customer(
                tenant_id=t_a_pub,
                branch_id=b_a1_pub,
                name="Ibu Sari Koi",
                normalized_name="ibu sari koi",
                whatsapp="081233330002",
                is_active=True,
            )
            db.add_all([cust_hadi, cust_sari])
            db.flush()
            hadi_pub = cust_hadi.public_id
            sari_pub = cust_sari.public_id

            # Nota POS tanpa customer_id untuk Ibu Sari: total 220.000,00, DP 100.000,00 -> sisa 120.000,00 (+ jurnal SAK)
            unlinked_sale = SalesTransaction(
                tenant_id=t_a_pub,
                branch_id=b_a1_pub,
                client_request_id=str(uuid.uuid4()),
                invoice_number=f"INV86A-U-{tag}",
                sale_date=now - timedelta(days=2),
                customer_id=None,
                customer_name="  ibu sari koi  ",
                customer_whatsapp="6281233330002",
                subtotal_sales=Decimal("220000.00"),
                dpp_amount=Decimal("220000.00"),
                grand_total=Decimal("220000.00"),
                payment_method="tempo",
                paid_amount=Decimal("100000.00"),
                remaining_debt=Decimal("120000.00"),
                due_date=today + timedelta(days=5),
                payment_status="partial",
                created_by=u_a.id,
            )
            db.add(unlinked_sale)
            db.flush()
            unlinked_item = SalesItem(
                tenant_id=t_a_pub,
                sale_id=unlinked_sale.id,
                source_mode="direct",
                item_name="Pelet Koi 10kg",
                qty=2,
                unit_hpp=Decimal("80000.00"),
                unit_price=Decimal("110000.00"),
                subtotal_hpp=Decimal("160000.00"),
                subtotal_price=Decimal("220000.00"),
            )
            db.add(unlinked_item)
            db.flush()
            post_pos_sale_journal(
                db, sale=unlinked_sale, items=[unlinked_item], created_by=u_a.id
            )
            db.commit()

        client_a = TestClient(app)
        hdr_a = _login_and_csrf(client_a, owner_a_id, pin_code)

        # 1. Nota POS Tempo untuk Pak Hadi di Outlet A1: 600.000,00, DP 200.000,00 -> sisa 400.000,00 (lewat 10 hari)
        sale_res = client_a.post(
            "/api/v1/pos/sales",
            headers=hdr_a,
            json={
                "client_request_id": str(uuid.uuid4()),
                "branch_id": b_a1_pub,
                "customer_id": hadi_pub,
                "customer_name": "Pak Hadi Kolam",
                "has_shipping": False,
                "discount_amount": "0.00",
                "payment_method": "tempo",
                "dp_payment_channel": "cash",
                "paid_amount": "200000.00",
                "due_date": (today - timedelta(days=10)).isoformat(),
                "items": [
                    {
                        "source_mode": "direct",
                        "item_name": "Kohaku 40cm",
                        "qty": 2,
                        "unit_hpp": "150000.00",
                        "unit_price": "300000.00",
                    }
                ],
            },
        )
        assert sale_res.status_code == 201, sale_res.text

        # 2. Tagihan Pelanggan (CustomerInvoice) untuk Pak Hadi di Outlet A2: 350.000,50, DP 100.000,50 -> sisa 250.000,00
        inv_res = client_a.post(
            "/api/v1/invoices",
            headers=hdr_a,
            json={
                "client_request_id": str(uuid.uuid4()),
                "branch_id": b_a2_pub,
                "customer_id": hadi_pub,
                "customer_name": "Pak Hadi Kolam",
                "invoice_date": today.isoformat(),
                "due_date": (today + timedelta(days=7)).isoformat(),
                "billing_mode": "one_time",
                "initial_paid_amount": "100000.50",
                "payment_method": "qris",
                "items": [
                    {
                        "item_name": "Pemasangan Filter Kolam",
                        "item_type": "service",
                        "qty": "1.00",
                        "unit": "paket",
                        "unit_price": "350000.50",
                    }
                ],
            },
        )
        assert inv_res.status_code == 201, inv_res.text

        # 3. Verifikasi GET /api/v1/customers/receivables (Semua Outlet)
        rec_res = client_a.get("/api/v1/customers/receivables", headers=hdr_a)
        assert rec_res.status_code == 200, rec_res.text
        rec = rec_res.json()

        assert rec["total"] == 2, f"Harusnya 2 debitur (Pak Hadi & Ibu Sari), dapat {rec['total']}"
        row_hadi = next(x for x in rec["items"] if x["customer_public_id"] == hadi_pub)
        row_sari = next(x for x in rec["items"] if x["customer_public_id"] == sari_pub)

        assert Decimal(str(row_hadi["total_debt"])) == Decimal("650000.00"), row_hadi
        assert len(row_hadi["unpaid_invoices"]) == 2
        src_types = {inv["source_type"] for inv in row_hadi["unpaid_invoices"]}
        assert src_types == {"pos_sale", "customer_invoice"}
        assert Decimal(str(row_sari["total_debt"])) == Decimal("120000.00"), row_sari

        gf = rec["summary"]["global_financials"]
        assert gf is not None
        assert Decimal(str(rec["summary"]["unpaid_total_value"])) == Decimal("770000.00")
        assert Decimal(str(gf["pos_unpaid_total"])) == Decimal("520000.00")
        assert Decimal(str(gf["customer_invoice_unpaid_total"])) == Decimal("250000.00")
        assert Decimal(str(gf["global_total_receivables"])) == Decimal("770000.00")
        assert Decimal(str(gf["global_total_collected"])) == Decimal("400000.50")

        # Sinkron 100% dengan Neraca SAK (Akun 1103 Piutang Usaha & 1101+1102 Kas/Bank)
        bs_res = client_a.get("/api/v1/reports/balance-sheet", headers=hdr_a)
        assert bs_res.status_code == 200, bs_res.text
        bs_assets = {a["account_code"]: Decimal(str(a["amount"])) for a in bs_res.json()["assets"]}
        assert Decimal(str(gf["global_sak_receivables_balance"])) == bs_assets.get(
            "1103", Decimal("0.00")
        )
        assert Decimal(str(gf["global_sak_cash_bank_balance"])) == (
            bs_assets.get("1101", Decimal("0.00")) + bs_assets.get("1102", Decimal("0.00"))
        )
        assert len(rec["summary"]["available_branches"]) == 2
        print("[PASS] Detail piutang sinkron lintas POS+Tagihan+unlinked & selaras Neraca SAK (1101/1102/1103)")

        # 4. Filter per Outlet A2: hanya tagihan A2 Rp250.000,00 + Keuangan global A2
        rec_a2 = client_a.get(f"/api/v1/customers/receivables?branch_id={b_a2_pub}", headers=hdr_a)
        assert rec_a2.status_code == 200, rec_a2.text
        rec_a2_data = rec_a2.json()
        assert rec_a2_data["total"] == 1
        assert Decimal(str(rec_a2_data["summary"]["unpaid_total_value"])) == Decimal("250000.00")
        assert Decimal(
            str(rec_a2_data["summary"]["global_financials"]["global_total_collected"])
        ) == Decimal("100000.50")
        # Cross-tenant branch_id harus ditolak 404
        assert (
            client_a.get(
                f"/api/v1/customers/receivables?branch_id={b_b_pub}", headers=hdr_a
            ).status_code
            == 404
        )
        print("[PASS] Filter outlet/cabang akurat & cross-tenant branch_id ditolak 404")

        # 5. Isolasi tenant_id mutlak untuk Tenant B
        client_b = TestClient(app)
        hdr_b = _login_and_csrf(client_b, owner_b_id, pin_code)
        rec_b = client_b.get("/api/v1/customers/receivables", headers=hdr_b)
        assert rec_b.status_code == 200
        assert rec_b.json()["total"] == 0
        assert Decimal(str(rec_b.json()["summary"]["unpaid_total_value"])) == Decimal("0.00")
        assert Decimal(
            str(rec_b.json()["summary"]["global_financials"]["global_sak_receivables_balance"])
        ) == Decimal("0.00")
        print("[PASS] Isolasi tenant_id mutlak terjaga 100%")

        print("VERIFY_TASK_86A_OK")
        return 0
    finally:
        with SessionLocal() as db:
            _cleanup_tenant(db, t_a_pub)
            _cleanup_tenant(db, t_b_pub)
            db.commit()


if __name__ == "__main__":
    raise SystemExit(main())
