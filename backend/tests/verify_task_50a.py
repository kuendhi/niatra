import sys
import uuid
from datetime import timedelta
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
from app.models import PriceEstimate, PriceEstimateItem, TaxRecord  # noqa: E402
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
from app.models.customer_invoice import (  # noqa: E402
    CustomerInvoice,
    CustomerInvoiceItem,
    CustomerInvoicePayment,
)
from app.models.customer_recurring import Customer, RecurringInvoice, RecurringSchedule  # noqa: E402
from app.models.koi_item import KoiItem  # noqa: E402
from app.models.master_item import MasterItem  # noqa: E402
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
        db.execute(delete(TaxRecord).where(TaxRecord.tenant_id == tenant_pub))
        db.execute(delete(RecurringInvoice).where(RecurringInvoice.tenant_id == tenant_pub))
        db.execute(delete(RecurringSchedule).where(RecurringSchedule.tenant_id == tenant_pub))
        db.execute(delete(PriceEstimateItem).where(PriceEstimateItem.tenant_id == tenant_pub))
        db.execute(delete(PriceEstimate).where(PriceEstimate.tenant_id == tenant_pub))
        db.execute(delete(CustomerInvoicePayment).where(CustomerInvoicePayment.tenant_id == tenant_pub))
        db.execute(delete(CustomerInvoiceItem).where(CustomerInvoiceItem.tenant_id == tenant_pub))
        db.execute(delete(CustomerInvoice).where(CustomerInvoice.tenant_id == tenant_pub))
        db.execute(delete(ReceivablePayment).where(ReceivablePayment.tenant_id == tenant_pub))
        db.execute(delete(SalesItem).where(SalesItem.tenant_id == tenant_pub))
        db.execute(delete(SalesTransaction).where(SalesTransaction.tenant_id == tenant_pub))
        db.execute(delete(OperationalExpense).where(OperationalExpense.tenant_id == tenant_pub))
        db.execute(delete(OperationalIncome).where(OperationalIncome.tenant_id == tenant_pub))
        db.execute(delete(JournalLine).where(JournalLine.tenant_id == tenant_pub))
        db.execute(delete(JournalEntry).where(JournalEntry.tenant_id == tenant_pub))
        db.execute(delete(InventoryMovement).where(InventoryMovement.tenant_id == tenant_pub))
        db.execute(delete(MasterItem).where(MasterItem.tenant_id == tenant_pub))
        db.execute(delete(KoiItem).where(KoiItem.tenant_id == tenant_pub))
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
    pin_code = "501250"
    farm_name = f"Farm Perkiraan50A {suffix}"
    with SessionLocal() as db:
        tenant = Tenant(
            name=farm_name,
            slug=f"est50a-{suffix.lower()}-{uuid.uuid4().hex[:6]}",
            store_slug=f"est50a-store-{suffix.lower()}-{uuid.uuid4().hex[:6]}",
            phone_wa="081250505050",
            city="Blitar",
            address="Jl. Koi Penawaran",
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
        owner_ident = f"owner50a_{suffix.lower()}_{uuid.uuid4().hex[:5]}@niatra.test"
        owner = User(
            tenant_id=tenant.public_id,
            branch_id=branch.public_id,
            full_name=f"Owner {suffix}",
            identifier=owner_ident,
            password_hash=hash_password(pin_code),
            pin_hash=hash_password(pin_code),
            role="owner",
            is_active=True,
        )
        db.add(owner)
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
    print("== Verify TASK_50A: Dokumen Perkiraan Harga (Non-Jurnal SAK & Non-Potong Stok) ==")
    # 1. Idempoten init_db 2x
    init_db()
    init_db()

    tag = uuid.uuid4().hex[:6]
    ta = _create_tenant(f"A{tag}")
    tb = _create_tenant(f"B{tag}")
    today = utcnow().date()
    start_str = today.replace(day=1).isoformat()
    end_str = today.isoformat()

    try:
        with TestClient(app) as client_a, TestClient(app) as client_b:
            la = client_a.post(
                "/api/v1/auth/login",
                json={"identifier": ta["owner_ident"], "pin": ta["pin"]},
            )
            assert la.status_code == 200, la.text
            ha = _csrf_headers(client_a)

            lb = client_b.post(
                "/api/v1/auth/login",
                json={"identifier": tb["owner_ident"], "pin": tb["pin"]},
            )
            assert lb.status_code == 200, lb.text
            hb = _csrf_headers(client_b)

            # 2. Tolak float & nominal 0
            r_float = client_a.post(
                "/api/v1/invoices/estimates",
                json={
                    "items": [
                        {"item_name": "Koi Uji", "qty": 1, "unit": "ekor", "unit_price": 12500.5}
                    ]
                },
                headers=ha,
            )
            assert r_float.status_code == 422, r_float.text

            r_zero = client_a.post(
                "/api/v1/invoices/estimates",
                json={
                    "items": [
                        {"item_name": "Koi Nol", "qty": "1", "unit": "ekor", "unit_price": "0"}
                    ]
                },
                headers=ha,
            )
            assert r_zero.status_code == 400, r_zero.text

            # 3. Buat Perkiraan Harga TANPA nama penerima (opsional!) + multi item Decimal
            r_est = client_a.post(
                "/api/v1/invoices/estimates",
                json={
                    "estimate_date": today.isoformat(),
                    "valid_until": (today + timedelta(days=7)).isoformat(),
                    "notes": "Penawaran berlaku 7 hari",
                    "items": [
                        {
                            "item_name": "Koi Kohaku 42cm",
                            "item_type": "goods",
                            "qty": "2",
                            "unit": "ekor",
                            "unit_price": "350000.00",
                        },
                        {
                            "item_name": "Pakan Koi Hi-Growth 5kg",
                            "item_type": "goods",
                            "qty": "1.50",
                            "unit": "karung",
                            "unit_price": "200000.00",
                        },
                    ],
                },
                headers=ha,
            )
            assert r_est.status_code == 201, r_est.text
            est = r_est.json()
            assert est["estimate_no"].startswith("EST-"), est
            assert est["recipient_name"] is None
            assert est["status"] == "draft"
            assert Decimal(est["total_amount"]) == Decimal("1000000.00"), est

            # 4. Pastikan NOL efek ke SAK, Stok, Pelanggan, Tagihan & Pajak!
            with SessionLocal() as db:
                t_pub = ta["tenant_id"]
                assert db.execute(select(func.count(JournalEntry.id)).where(JournalEntry.tenant_id == t_pub)).scalar_one() == 0
                assert db.execute(select(func.count(JournalLine.id)).where(JournalLine.tenant_id == t_pub)).scalar_one() == 0
                assert db.execute(select(func.count(InventoryMovement.id)).where(InventoryMovement.tenant_id == t_pub)).scalar_one() == 0
                assert db.execute(select(func.count(CustomerInvoice.id)).where(CustomerInvoice.tenant_id == t_pub)).scalar_one() == 0
                assert db.execute(select(func.count(Customer.id)).where(Customer.tenant_id == t_pub)).scalar_one() == 0

            r_pl = client_a.get(f"/api/v1/reports/profit-loss?start_date={start_str}&end_date={end_str}")
            assert r_pl.status_code == 200
            assert Decimal(r_pl.json()["total_revenue"]) == Decimal("0.00")

            r_bs = client_a.get(f"/api/v1/reports/balance-sheet?as_of_date={end_str}")
            assert r_bs.status_code == 200
            assert Decimal(r_bs.json()["total_assets"]) == Decimal("0.00")

            r_cf = client_a.get(f"/api/v1/reports/cash-flow?start_date={start_str}&end_date={end_str}")
            assert r_cf.status_code == 200
            assert len(r_cf.json()["movements"]) == 0

            r_gl = client_a.get(f"/api/v1/reports/general-ledger?start_date={start_str}&end_date={end_str}")
            assert r_gl.status_code == 200
            assert len(r_gl.json()["items"]) == 0

            r_sum = client_a.get("/api/v1/invoices/summary")
            assert r_sum.status_code == 200
            assert r_sum.json()["total_invoices_count"] == 0

            # 5. Isolasi Ketat tenant_id (Tenant B tidak bisa lihat / ubah / hapus milik Tenant A)
            rb_list = client_b.get("/api/v1/invoices/estimates")
            assert rb_list.status_code == 200
            assert rb_list.json()["total_count"] == 0

            rb_get = client_b.get(f"/api/v1/invoices/estimates/{est['public_id']}")
            assert rb_get.status_code == 404, rb_get.text

            rb_del = client_b.delete(f"/api/v1/invoices/estimates/{est['public_id']}", headers=hb)
            assert rb_del.status_code == 404, rb_del.text

            # 6. Lanjutkan Perkiraan Harga menjadi Kuitansi Resmi -> BARU tercipta jurnal SAK
            r_inv = client_a.post(
                "/api/v1/invoices",
                json={
                    "customer_name": f"Pak Rahmat {tag}",
                    "billing_mode": "one_time",
                    "items": [
                        {
                            "item_name": "Koi Kohaku 42cm",
                            "item_type": "goods",
                            "qty": "2",
                            "unit": "ekor",
                            "unit_price": "350000.00",
                            "unit_cost": "200000.00",
                        },
                        {
                            "item_name": "Pakan Koi Hi-Growth 5kg",
                            "item_type": "goods",
                            "qty": "1.50",
                            "unit": "karung",
                            "unit_price": "200000.00",
                            "unit_cost": "150000.00",
                        },
                    ],
                },
                headers=ha,
            )
            assert r_inv.status_code == 201, r_inv.text
            inv = r_inv.json()

            r_conv = client_a.patch(
                f"/api/v1/invoices/estimates/{est['public_id']}/mark-converted",
                json={"invoice_public_id": inv["public_id"], "invoice_no": inv["invoice_no"]},
                headers=ha,
            )
            assert r_conv.status_code == 200, r_conv.text
            conv = r_conv.json()
            assert conv["status"] == "converted"
            assert conv["converted_invoice_no"] == inv["invoice_no"]

            # 7. Buat & Hapus draft kedua
            r_est2 = client_a.post(
                "/api/v1/invoices/estimates",
                json={
                    "recipient_name": "Pak Darso",
                    "items": [
                        {
                            "item_name": "Filter Kolam",
                            "item_type": "service",
                            "qty": "1",
                            "unit": "paket",
                            "unit_price": "500000.00",
                        }
                    ],
                },
                headers=ha,
            )
            assert r_est2.status_code == 201
            est2_id = r_est2.json()["public_id"]

            r_del2 = client_a.delete(f"/api/v1/invoices/estimates/{est2_id}", headers=ha)
            assert r_del2.status_code == 204, r_del2.text

        print("PASSED: verify_task_50a.py (100% pass)")
    finally:
        _cleanup_tenant(ta["tenant_id"])
        _cleanup_tenant(tb["tenant_id"])


if __name__ == "__main__":
    run()
