import sys
import uuid
from datetime import timedelta
from decimal import Decimal
from pathlib import Path
from typing import Dict, List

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
    owner_a_id = f"own87a-a-{tag}@test.local"
    owner_b_id = f"own87a-b-{tag}@test.local"
    t_a_pub = f"t87aa-{tag}"
    t_b_pub = f"t87ab-{tag}"
    pin_code = "878799"
    now = utcnow()
    today = now.date()

    try:
        with SessionLocal() as db:
            t_a = Tenant(
                public_id=t_a_pub,
                name=f"Farm 87A {tag}",
                slug=f"farm-87a-a-{tag}",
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
                name=f"Toko 87A {tag}",
                slug=f"toko-87a-b-{tag}",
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

            b_a = Branch(tenant_id=t_a_pub, name="Outlet A", is_main=True, is_active=True)
            b_b = Branch(tenant_id=t_b_pub, name="Outlet B", is_main=True, is_active=True)
            db.add_all([b_a, b_b])
            db.flush()

            pin_hash = hash_password(pin_code)
            db.add_all(
                [
                    User(
                        tenant_id=t_a_pub,
                        branch_id=b_a.public_id,
                        full_name="Owner A 87A",
                        identifier=owner_a_id,
                        password_hash=pin_hash,
                        pin_hash=pin_hash,
                        role="owner",
                        is_active=True,
                    ),
                    User(
                        tenant_id=t_b_pub,
                        branch_id=b_b.public_id,
                        full_name="Owner B 87A",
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

            # Seed 25 pelanggan berpiutang di Tenant A & 2 di Tenant B
            custs_a: List[Customer] = []
            for idx in range(1, 26):
                c = Customer(
                    tenant_id=t_a_pub,
                    branch_id=b_a.public_id,
                    name=f"Debitur-{idx:02d} {tag}",
                    normalized_name=f"debitur-{idx:02d} {tag}",
                    whatsapp=f"08120000{idx:04d}",
                    is_active=True,
                )
                db.add(c)
                custs_a.append(c)

            custs_b: List[Customer] = []
            for idx in range(1, 3):
                c = Customer(
                    tenant_id=t_b_pub,
                    branch_id=b_b.public_id,
                    name=f"DebiturB-{idx:02d} {tag}",
                    normalized_name=f"debiturb-{idx:02d} {tag}",
                    is_active=True,
                )
                db.add(c)
                custs_b.append(c)
            db.flush()

            for idx, c in enumerate(custs_a, start=1):
                debt_amt = Decimal(str(100000 + idx * 1000)).quantize(Decimal("0.01"))
                grand_amt = (debt_amt + Decimal("50000.00")).quantize(Decimal("0.01"))
                db.add(
                    SalesTransaction(
                        tenant_id=t_a_pub,
                        branch_id=b_a.public_id,
                        client_request_id=str(uuid.uuid4()),
                        invoice_number=f"INV87A-{idx:02d}-{tag}",
                        sale_date=now,
                        customer_id=c.id,
                        customer_name=c.name,
                        subtotal_sales=grand_amt,
                        dpp_amount=grand_amt,
                        grand_total=grand_amt,
                        payment_method="tempo",
                        paid_amount=Decimal("50000.00"),
                        remaining_debt=debt_amt,
                        due_date=today - timedelta(days=idx % 12),
                        payment_status="partial",
                    )
                )

            for idx, c in enumerate(custs_b, start=1):
                db.add(
                    SalesTransaction(
                        tenant_id=t_b_pub,
                        branch_id=b_b.public_id,
                        client_request_id=str(uuid.uuid4()),
                        invoice_number=f"INV87B-{idx:02d}-{tag}",
                        sale_date=now,
                        customer_id=c.id,
                        customer_name=c.name,
                        subtotal_sales=Decimal("75000.00"),
                        dpp_amount=Decimal("75000.00"),
                        grand_total=Decimal("75000.00"),
                        payment_method="tempo",
                        paid_amount=Decimal("25000.00"),
                        remaining_debt=Decimal("50000.00"),
                        due_date=today + timedelta(days=5),
                        payment_status="partial",
                    )
                )
            db.commit()

        client_a = TestClient(app)
        hdr_a = _login_and_csrf(client_a, owner_a_id, pin_code)

        # 1. Default page=1 & page_size=20 -> tepat 20 item, total=25, total_pages=2
        p1_res = client_a.get("/api/v1/customers/receivables", headers=hdr_a)
        assert p1_res.status_code == 200, p1_res.text
        p1 = p1_res.json()
        assert len(p1["items"]) == 20, f"Halaman 1 wajib 20 item, dapat {len(p1['items'])}"
        assert p1["total"] == 25
        assert p1["page"] == 1
        assert p1["page_size"] == 20
        assert p1["total_pages"] == 2
        assert p1["summary"]["unpaid_customers_count"] == 25
        assert p1["items"][0]["total_orders"] == 1
        assert Decimal(str(p1["items"][0]["total_spent"])) > Decimal("0.00")

        # 2. Halaman 2 (?page=2&page_size=20) -> 5 item tersisa tanpa duplikasi halaman 1
        p2_res = client_a.get("/api/v1/customers/receivables?page=2&page_size=20", headers=hdr_a)
        assert p2_res.status_code == 200, p2_res.text
        p2 = p2_res.json()
        assert len(p2["items"]) == 5
        assert p2["page"] == 2
        assert p2["total_pages"] == 2
        p1_ids = {r["customer_public_id"] for r in p1["items"]}
        p2_ids = {r["customer_public_id"] for r in p2["items"]}
        assert p1_ids.isdisjoint(p2_ids), "Item halaman 1 dan 2 tidak boleh tumpang tindih!"

        # 3. Halaman melebihi batas (page=99) aman clamp ke page=2
        p99 = client_a.get("/api/v1/customers/receivables?page=99&page_size=20", headers=hdr_a).json()
        assert p99["page"] == 2 and len(p99["items"]) == 5

        # 4. Pencarian mempersempit total & page
        q_res = client_a.get(f"/api/v1/customers/receivables?q=Debitur-05&page=1&page_size=20", headers=hdr_a).json()
        assert q_res["total"] == 1 and len(q_res["items"]) == 1 and q_res["total_pages"] == 1
        print("[PASS] Paginasi 20 item per halaman & ringkasan total akurat 100%")

        # 5. Isolasi tenant_id mutlak
        client_b = TestClient(app)
        hdr_b = _login_and_csrf(client_b, owner_b_id, pin_code)
        b_rec = client_b.get("/api/v1/customers/receivables", headers=hdr_b).json()
        assert b_rec["total"] == 2
        assert len(b_rec["items"]) == 2
        assert b_rec["total_pages"] == 1
        assert all(r["customer_public_id"] not in p1_ids for r in b_rec["items"])
        print("[PASS] Isolasi tenant_id mutlak pada paginasi piutang terjaga 100%")

        print("VERIFY_TASK_87A_OK")
        return 0
    finally:
        with SessionLocal() as db:
            _cleanup_tenant(db, t_a_pub)
            _cleanup_tenant(db, t_b_pub)
            db.commit()


if __name__ == "__main__":
    raise SystemExit(main())
