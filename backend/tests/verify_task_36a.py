import sys
import uuid
from datetime import datetime, timedelta, timezone
from decimal import Decimal
from pathlib import Path
from typing import Dict

from dotenv import load_dotenv
from fastapi.testclient import TestClient
from sqlalchemy import delete, func, select

BACKEND_DIR = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(BACKEND_DIR))
load_dotenv(BACKEND_DIR / ".env")

from app.core.database import SessionLocal  # noqa: E402
from app.core.init_db import init_db  # noqa: E402
from app.main import app  # noqa: E402
from app.models.accounting import ChartOfAccount, JournalEntry, JournalLine  # noqa: E402
from app.models.audit_log import AuditLog  # noqa: E402
from app.models.branch import Branch  # noqa: E402
from app.models.core_operations import InventoryMovement  # noqa: E402
from app.models.customer_invoice import CustomerInvoice, CustomerInvoiceItem  # noqa: E402
from app.models.customer_recurring import Customer  # noqa: E402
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
from app.services.accounting_service import ensure_tenant_coa  # noqa: E402
from app.services.entitlement_service import ensure_default_roles, ensure_tenant_addons  # noqa: E402
from app.services.inventory_service import get_or_create_default_warehouse  # noqa: E402
from app.services.security_utils import hash_password, utcnow  # noqa: E402

_WIB_TZ = timezone(timedelta(hours=7))


def _csrf_headers(client: TestClient) -> Dict[str, str]:
    csrf = client.cookies.get("XSRF-TOKEN")
    return {"X-CSRF-Token": csrf} if csrf else {}


def _cleanup_tenant(tenant_pub: str) -> None:
    if not tenant_pub:
        return
    with SessionLocal() as db:
        uids = db.execute(select(User.id).where(User.tenant_id == tenant_pub)).scalars().all()
        if uids:
            db.execute(delete(RefreshToken).where(RefreshToken.user_id.in_(uids)))
        db.execute(delete(AuditLog).where(AuditLog.tenant_id == tenant_pub))
        db.execute(delete(CustomerInvoiceItem).where(CustomerInvoiceItem.tenant_id == tenant_pub))
        db.execute(delete(CustomerInvoice).where(CustomerInvoice.tenant_id == tenant_pub))
        db.execute(delete(JournalLine).where(JournalLine.tenant_id == tenant_pub))
        db.execute(delete(JournalEntry).where(JournalEntry.tenant_id == tenant_pub))
        db.execute(delete(InventoryMovement).where(InventoryMovement.tenant_id == tenant_pub))
        db.execute(delete(Customer).where(Customer.tenant_id == tenant_pub))
        db.execute(delete(PondWarehouse).where(PondWarehouse.tenant_id == tenant_pub))
        db.execute(delete(TenantSetting).where(TenantSetting.tenant_id == tenant_pub))
        db.execute(delete(TenantRolePermission).where(TenantRolePermission.tenant_id == tenant_pub))
        db.execute(delete(TenantRole).where(TenantRole.tenant_id == tenant_pub))
        db.execute(delete(TenantAddon).where(TenantAddon.tenant_id == tenant_pub))
        db.execute(delete(ChartOfAccount).where(ChartOfAccount.tenant_id == tenant_pub))
        db.execute(delete(User).where(User.tenant_id == tenant_pub))
        db.execute(delete(Branch).where(Branch.tenant_id == tenant_pub))
        db.execute(delete(Tenant).where(Tenant.public_id == tenant_pub))
        db.commit()


def _create_tenant(suffix: str) -> Dict[str, str]:
    now = utcnow()
    pin_code = "246824"
    with SessionLocal() as db:
        tenant = Tenant(
            name=f"Widget Kuitansi 36A {suffix}",
            slug=f"kw36a-{suffix.lower()}-{uuid.uuid4().hex[:6]}",
            store_slug=f"kw36a-store-{suffix.lower()}-{uuid.uuid4().hex[:6]}",
            phone_wa="081234563636",
            city="Blitar",
            address="Jl. Koi 36A",
            subscription_plan="BASIC",
            subscription_status="AKTIF",
            subscription_start_at=now,
            subscription_expires_at=now + timedelta(days=30),
            max_branches=1,
            is_active=True,
        )
        db.add(tenant)
        db.flush()

        branch = Branch(
            tenant_id=tenant.public_id,
            name="Cabang Utama",
            address="Blitar",
            is_main=True,
            is_active=True,
        )
        db.add(branch)
        db.flush()

        ensure_default_roles(db, tenant.public_id)
        owner_ident = f"owner36a_{suffix.lower()}_{uuid.uuid4().hex[:5]}@niatra.test"
        db.add(
            User(
                tenant_id=tenant.public_id,
                branch_id=branch.public_id,
                full_name=f"Owner {suffix}",
                identifier=owner_ident,
                password_hash=hash_password(pin_code),
                pin_hash=hash_password(pin_code),
                role="owner",
                is_active=True,
            )
        )
        ensure_tenant_coa(db, tenant.public_id)
        ensure_tenant_addons(db, tenant)
        get_or_create_default_warehouse(db, tenant.public_id, branch.public_id)
        db.commit()
        return {
            "tenant_id": tenant.public_id,
            "branch_id": branch.public_id,
            "owner_ident": owner_ident,
            "pin": pin_code,
        }


def run() -> None:
    print("== Verify TASK_36A: Dashboard Receipt Payment Summary (Recurring vs One-Time), SAK & Tenant Isolation ==")
    init_db()
    tag = uuid.uuid4().hex[:6]
    ta = _create_tenant(f"A{tag}")
    tb = _create_tenant(f"B{tag}")
    today_wib = datetime.now(_WIB_TZ).date()

    try:
        with TestClient(app) as client_a, TestClient(app) as client_b:
            la = client_a.post("/api/v1/auth/login", json={"identifier": ta["owner_ident"], "pin": ta["pin"]})
            assert la.status_code == 200, la.text
            ha = _csrf_headers(client_a)

            lb = client_b.post("/api/v1/auth/login", json={"identifier": tb["owner_ident"], "pin": tb["pin"]})
            assert lb.status_code == 200, lb.text

            # 1. Kuitansi Rutin #1: Rp 150.000 belum lunas
            r_rec_1 = client_a.post(
                "/api/v1/invoices",
                json={
                    "customer_name": "Pak Muharom",
                    "customer_whatsapp": "08120000101",
                    "invoice_date": today_wib.isoformat(),
                    "due_date": (today_wib + timedelta(days=7)).isoformat(),
                    "billing_mode": "recurring",
                    "recurring_frequency": "monthly",
                    "initial_paid_amount": "0.00",
                    "items": [
                        {
                            "item_name": "Iuran Bulanan Air",
                            "item_type": "service",
                            "qty": "1",
                            "unit": "bulan",
                            "unit_price": "150000.00",
                        }
                    ],
                },
                headers=ha,
            )
            assert r_rec_1.status_code == 201, r_rec_1.text

            # 2. Kuitansi Rutin #2: Rp 100.000 lalu dilunasi penuh via /pay (cash)
            r_rec_2 = client_a.post(
                "/api/v1/invoices",
                json={
                    "customer_name": "Aan Semut",
                    "customer_whatsapp": "08120000102",
                    "invoice_date": today_wib.isoformat(),
                    "due_date": (today_wib + timedelta(days=7)).isoformat(),
                    "billing_mode": "recurring",
                    "recurring_frequency": "monthly",
                    "initial_paid_amount": "0.00",
                    "items": [
                        {
                            "item_name": "Wifi 5Mb Bulanan",
                            "item_type": "service",
                            "qty": "1",
                            "unit": "bulan",
                            "unit_price": "100000.00",
                        }
                    ],
                },
                headers=ha,
            )
            assert r_rec_2.status_code == 201, r_rec_2.text
            rec2_pub = r_rec_2.json()["public_id"]

            r_pay_rec2 = client_a.patch(
                f"/api/v1/invoices/{rec2_pub}/pay",
                json={"amount": "100000.00", "payment_method": "cash", "notes": "Bayar lunas wifi"},
                headers=ha,
            )
            assert r_pay_rec2.status_code == 200, r_pay_rec2.text
            assert r_pay_rec2.json()["status"] == "paid"

            # 3. Kuitansi Sekali Bayar #1: Rp 200.000 dengan DP Rp 50.000 (transfer) + cicil Rp 50.000 (cash) -> sisa Rp 100.000
            r_one_1 = client_a.post(
                "/api/v1/invoices",
                json={
                    "customer_name": "Wareng Koi",
                    "customer_whatsapp": "08120000103",
                    "invoice_date": today_wib.isoformat(),
                    "due_date": (today_wib + timedelta(days=10)).isoformat(),
                    "billing_mode": "one_time",
                    "initial_paid_amount": "50000.00",
                    "payment_method": "transfer",
                    "items": [
                        {
                            "item_name": "Servis Pompa Kolam",
                            "item_type": "service",
                            "qty": "1",
                            "unit": "paket",
                            "unit_price": "200000.00",
                        }
                    ],
                },
                headers=ha,
            )
            assert r_one_1.status_code == 201, r_one_1.text
            one1_pub = r_one_1.json()["public_id"]

            r_pay_one1 = client_a.patch(
                f"/api/v1/invoices/{one1_pub}/pay",
                json={"amount": "50000.00", "payment_method": "cash", "notes": "Cicilan kedua"},
                headers=ha,
            )
            assert r_pay_one1.status_code == 200, r_pay_one1.text
            assert r_pay_one1.json()["status"] == "partial"

            # 4. Kuitansi Sekali Bayar #2: Rp 80.000 langsung lunas saat dibuat
            r_one_2 = client_a.post(
                "/api/v1/invoices",
                json={
                    "customer_name": "Sita Koi",
                    "customer_whatsapp": "08120000104",
                    "invoice_date": today_wib.isoformat(),
                    "due_date": today_wib.isoformat(),
                    "billing_mode": "one_time",
                    "initial_paid_amount": "80000.00",
                    "payment_method": "transfer",
                    "items": [
                        {
                            "item_name": "Obat Karantina Koi",
                            "item_type": "service",
                            "qty": "1",
                            "unit": "paket",
                            "unit_price": "80000.00",
                        }
                    ],
                },
                headers=ha,
            )
            assert r_one_2.status_code == 201, r_one_2.text
            assert r_one_2.json()["status"] == "paid"

            # 5. Cek GET /api/v1/invoices/summary
            res_inv_sum = client_a.get("/api/v1/invoices/summary")
            assert res_inv_sum.status_code == 200, res_inv_sum.text
            inv_sum = res_inv_sum.json()

            assert inv_sum["total_invoices_count"] == 4
            assert Decimal(str(inv_sum["total_invoices_amount"])) == Decimal("530000.00"), inv_sum
            assert Decimal(str(inv_sum["collected_amount"])) == Decimal("280000.00"), inv_sum
            assert Decimal(str(inv_sum["outstanding_amount"])) == Decimal("250000.00"), inv_sum
            assert Decimal(str(inv_sum["paid_amount_this_month"])) == Decimal("280000.00"), inv_sum
            assert Decimal(str(inv_sum["paid_amount_today"])) == Decimal("280000.00"), inv_sum

            # Rutin: 100.000 masuk (1 lunas), 150.000 belum (1 belum lunas)
            assert Decimal(str(inv_sum["recurring_collected_amount"])) == Decimal("100000.00"), inv_sum
            assert Decimal(str(inv_sum["recurring_outstanding_amount"])) == Decimal("150000.00"), inv_sum
            assert Decimal(str(inv_sum["recurring_paid_this_month"])) == Decimal("100000.00"), inv_sum
            assert Decimal(str(inv_sum["recurring_paid_today"])) == Decimal("100000.00"), inv_sum
            assert inv_sum["recurring_paid_count"] == 1
            assert inv_sum["recurring_unpaid_count"] == 1

            # Sekali Bayar: 180.000 masuk (1 lunas), 100.000 belum (1 masih partial)
            assert Decimal(str(inv_sum["one_time_collected_amount"])) == Decimal("180000.00"), inv_sum
            assert Decimal(str(inv_sum["one_time_outstanding_amount"])) == Decimal("100000.00"), inv_sum
            assert Decimal(str(inv_sum["one_time_paid_this_month"])) == Decimal("180000.00"), inv_sum
            assert Decimal(str(inv_sum["one_time_paid_today"])) == Decimal("180000.00"), inv_sum
            assert inv_sum["one_time_paid_count"] == 1
            assert inv_sum["one_time_unpaid_count"] == 1

            # 6. Cek GET /api/v1/dashboard/owner-summary membawa receipt_payments yang identik
            res_dash = client_a.get("/api/v1/dashboard/owner-summary")
            assert res_dash.status_code == 200, res_dash.text
            dash = res_dash.json()
            rp = dash.get("receipt_payments")
            assert rp is not None, "Field receipt_payments wajib ada di owner-summary"
            for key in (
                "collected_amount",
                "outstanding_amount",
                "paid_amount_this_month",
                "paid_amount_today",
                "recurring_collected_amount",
                "recurring_outstanding_amount",
                "recurring_paid_this_month",
                "recurring_paid_today",
                "recurring_paid_count",
                "recurring_unpaid_count",
                "one_time_collected_amount",
                "one_time_outstanding_amount",
                "one_time_paid_this_month",
                "one_time_paid_today",
                "one_time_paid_count",
                "one_time_unpaid_count",
            ):
                if isinstance(inv_sum[key], int):
                    assert rp[key] == inv_sum[key], f"Mismatch {key}: {rp[key]} != {inv_sum[key]}"
                else:
                    assert Decimal(str(rp[key])) == Decimal(str(inv_sum[key])), f"Mismatch {key}"

            # 7. Verifikasi Ledger SAK seimbang & tidak ganda di akun Kas/Bank (1101/1102)
            with SessionLocal() as db:
                deb_sum, cred_sum = db.execute(
                    select(func.sum(JournalLine.debit), func.sum(JournalLine.credit)).where(
                        JournalLine.tenant_id == ta["tenant_id"]
                    )
                ).one()
                assert Decimal(str(deb_sum)) == Decimal(str(cred_sum)), "Jurnal SAK harus balance"

                cash_bank_in = db.execute(
                    select(func.sum(JournalLine.debit))
                    .join(ChartOfAccount, JournalLine.account_id == ChartOfAccount.id)
                    .where(
                        JournalLine.tenant_id == ta["tenant_id"],
                        ChartOfAccount.code.in_(["1101", "1102"]),
                    )
                ).scalar_one()
                assert Decimal(str(cash_bank_in)) == Decimal("280000.00"), (
                    f"Kas/Bank masuk tidak boleh ganda: dapat {cash_bank_in}"
                )

            # 8. Isolasi Tenant B: seluruh angka receipt_payments wajib 0
            res_b_inv = client_b.get("/api/v1/invoices/summary")
            assert res_b_inv.status_code == 200, res_b_inv.text
            b_sum = res_b_inv.json()
            assert Decimal(str(b_sum["collected_amount"])) == Decimal("0.00")
            assert Decimal(str(b_sum["outstanding_amount"])) == Decimal("0.00")
            assert b_sum["recurring_paid_count"] == 0
            assert b_sum["one_time_paid_count"] == 0

            res_b_dash = client_b.get("/api/v1/dashboard/owner-summary")
            assert res_b_dash.status_code == 200, res_b_dash.text
            b_rp = res_b_dash.json().get("receipt_payments")
            assert b_rp is not None
            assert Decimal(str(b_rp["collected_amount"])) == Decimal("0.00")
            assert Decimal(str(b_rp["outstanding_amount"])) == Decimal("0.00")

        print("SEMUA UJI TASK_36A (SUMMARY RUTIN & SEKALI BAYAR, OWNER-SUMMARY, SAK & ISOLASI TENANT) LULUS!")
    finally:
        _cleanup_tenant(ta["tenant_id"])
        _cleanup_tenant(tb["tenant_id"])


if __name__ == "__main__":
    run()
