import sys
import uuid
from datetime import timedelta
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
from app.main import app  # noqa: E402
from app.models.accounting import ChartOfAccount, JournalEntry, JournalLine  # noqa: E402
from app.models.audit_log import AuditLog  # noqa: E402
from app.models.branch import Branch  # noqa: E402
from app.models.core_operations import InventoryMovement, TaxRecord  # noqa: E402
from app.models.customer_invoice import (  # noqa: E402
    CustomerInvoice,
    CustomerInvoiceItem,
    CustomerInvoicePayment,
)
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


def _csrf_headers(client: TestClient) -> Dict[str, str]:
    csrf = client.cookies.get("XSRF-TOKEN")
    return {"X-CSRF-Token": csrf} if csrf else {}


def main() -> None:
    tag = uuid.uuid4().hex[:8]
    email_a = f"audit44a_{tag}@niatra.local"
    email_b = f"audit44b_{tag}@niatra.local"
    pin_plain = "654321"
    created_tenant_ids: List[str] = []

    try:
        with SessionLocal() as db:
            for suffix, email, farm in (
                ("A", email_a, f"Farm Audit A {tag}"),
                ("B", email_b, f"Farm Audit B {tag}"),
            ):
                t = Tenant(
                    name=farm,
                    slug=f"audit-44{suffix.lower()}-{tag}",
                    city="Blitar",
                    phone_wa="081234567890",
                    subscription_plan="PRO",
                    subscription_status="AKTIF",
                    subscription_start_at=utcnow(),
                    subscription_expires_at=utcnow() + timedelta(days=30),
                    max_branches=2,
                    is_active=True,
                )
                db.add(t)
                db.flush()
                created_tenant_ids.append(t.public_id)

                br = Branch(
                    tenant_id=t.public_id,
                    name=f"Cabang Utama {suffix}",
                    is_main=True,
                    is_active=True,
                )
                db.add(br)
                db.flush()

                pin_hash = hash_password(pin_plain)
                usr = User(
                    tenant_id=t.public_id,
                    branch_id=br.public_id,
                    full_name=f"Owner {suffix}",
                    identifier=email,
                    password_hash=pin_hash,
                    pin_hash=pin_hash,
                    role="owner",
                    is_active=True,
                )
                db.add(usr)
                db.add(
                    TenantSetting(
                        tenant_id=t.public_id,
                        is_pkp=False,
                        tax_enabled=False,
                        umkm_final_tax_enabled=True,
                        umkm_final_tax_percent=Decimal("0.50"),
                    )
                )
                ensure_tenant_addons(db, t)
                ensure_default_roles(db, t.public_id)
                ensure_tenant_coa(db, t.public_id)
                get_or_create_default_warehouse(db, t.public_id, br.public_id)
            db.commit()

        cl_a = TestClient(app)
        cl_b = TestClient(app)
        assert cl_a.post("/api/auth/login", json={"identifier": email_a, "password": pin_plain}).status_code == 200
        assert cl_b.post("/api/auth/login", json={"identifier": email_b, "password": pin_plain}).status_code == 200

        today_str = utcnow().date().isoformat()

        # 1. Buat kuitansi Sekali Bayar (Jasa Rp 100.000, belum bayar)
        r_one = cl_a.post(
            "/api/v1/invoices",
            json={
                "customer_name": "Budi Sekali",
                "billing_mode": "one_time",
                "invoice_date": today_str,
                "initial_paid_amount": "0.00",
                "items": [
                    {
                        "item_name": "Jasa Karantina Koi",
                        "item_type": "service",
                        "qty": "1",
                        "unit": "paket",
                        "unit_price": "100000.00",
                    }
                ],
            },
            headers=_csrf_headers(cl_a),
        )
        assert r_one.status_code == 201, r_one.text
        inv_one_id = r_one.json()["public_id"]

        # 2. Buat kuitansi Rutin Bulanan (Barang Rp 200.000 + Jasa Rp 50.000, belum bayar)
        r_rec = cl_a.post(
            "/api/v1/invoices",
            json={
                "customer_name": "Sari Rutin",
                "billing_mode": "recurring",
                "recurring_frequency": "monthly",
                "invoice_date": today_str,
                "initial_paid_amount": "0.00",
                "items": [
                    {
                        "item_name": "Pelet Koi Bulanan",
                        "item_type": "goods",
                        "qty": "2",
                        "unit": "sak",
                        "unit_price": "100000.00",
                        "unit_cost": "0.00",
                    },
                    {
                        "item_name": "Maintenance Filter",
                        "item_type": "service",
                        "qty": "1",
                        "unit": "bulan",
                        "unit_price": "50000.00",
                    },
                ],
            },
            headers=_csrf_headers(cl_a),
        )
        assert r_rec.status_code == 201, r_rec.text
        inv_rec_id = r_rec.json()["public_id"]

        # 3. Bayar sebagian Rp 50.000 (QRIS -> 1102) pada kuitansi sekali bayar
        r_pay_one = cl_a.patch(
            f"/api/v1/invoices/{inv_one_id}/pay",
            json={"amount": "50000.00", "payment_method": "qris", "payment_date": today_str},
            headers=_csrf_headers(cl_a),
        )
        assert r_pay_one.status_code == 200, r_pay_one.text
        assert r_pay_one.json()["status"] == "partial"
        assert Decimal(r_pay_one.json()["remaining_amount"]) == Decimal("50000.00")

        # 4. Bayar lebih Rp 300.000 (Tunai -> 1101) pada tagihan Rp 250.000 -> Rp 50.000 titipan (2104)
        r_pay_rec = cl_a.patch(
            f"/api/v1/invoices/{inv_rec_id}/pay",
            json={"amount": "300000.00", "payment_method": "cash", "payment_date": today_str},
            headers=_csrf_headers(cl_a),
        )
        assert r_pay_rec.status_code == 200, r_pay_rec.text
        assert r_pay_rec.json()["status"] == "paid"
        assert Decimal(r_pay_rec.json()["overpaid_amount"]) == Decimal("50000.00")
        assert Decimal(r_pay_rec.json()["customer_deposit_balance"]) == Decimal("50000.00")

        # 5. Uji silang seluruh 5 laporan
        gl = cl_a.get(f"/api/v1/reports/general-ledger?start_date={today_str}&end_date={today_str}").json()
        pl = cl_a.get(f"/api/v1/reports/profit-loss?start_date={today_str}&end_date={today_str}").json()
        bs = cl_a.get(f"/api/v1/reports/balance-sheet?as_of_date={today_str}").json()
        cf = cl_a.get(f"/api/v1/reports/cash-flow?start_date={today_str}&end_date={today_str}").json()
        tx = cl_a.get(f"/api/v1/reports/tax-summary?start_date={today_str}&end_date={today_str}").json()

        assert gl["total"] == 4, gl
        for e in gl["items"]:
            assert Decimal(e["total_debit"]) == Decimal(e["total_credit"]), e

        # Laba Rugi: pendapatan 4101=200.000 + 4103=150.000 = 350.000 (tidak ganda, tidak termasuk titipan 50.000)
        assert Decimal(pl["total_revenue"]) == Decimal("350000.00"), pl
        assert Decimal(pl["net_profit"]) == Decimal("350000.00"), pl

        # Neraca: Kas 300k + Bank/QRIS 50k + Piutang 50k = 400k; Kewajiban Titipan 2104 = 50k + Laba 350k = 400k
        assert bs["is_balanced"] is True, bs
        assert Decimal(bs["total_assets"]) == Decimal("400000.00"), bs
        assert Decimal(bs["total_liabilities"]) == Decimal("50000.00"), bs
        assert Decimal(bs["total_liabilities_and_equity"]) == Decimal("400000.00"), bs

        # Arus Kas: Kas 1101 +300k, Bank/QRIS 1102 +50k -> total masuk 350k
        assert Decimal(cf["total_cash_in"]) == Decimal("350000.00"), cf
        assert Decimal(cf["closing_balance"]) == Decimal("350000.00"), cf

        # Pajak (temuan faktual): 4103 (150k) masuk other_revenue_amount, 4101 (200k) belum dihitung di tax_summary!
        print("AUDIT_GL_ENTRIES:", gl["total"])
        print("AUDIT_PL_TOTAL_REVENUE:", pl["total_revenue"])
        print("AUDIT_BS_BALANCED:", bs["is_balanced"], "ASSETS:", bs["total_assets"], "LIAB:", bs["total_liabilities"], "EARNINGS:", bs["current_earnings"])
        print("AUDIT_CF_TOTAL_IN:", cf["total_cash_in"], "CLOSING:", cf["closing_balance"])
        print("AUDIT_TAX_POS_TURNOVER:", tx["pos_taxable_turnover"], "OTHER_REV_4103_4109:", tx["other_revenue_amount"], "TAXABLE_TURNOVER:", tx["total_taxable_turnover"], "UMKM_TAX:", tx["estimated_umkm_final_tax"])

        # Isolasi Tenant B: seluruh laporan Tenant B harus nol
        pl_b = cl_b.get(f"/api/v1/reports/profit-loss?start_date={today_str}&end_date={today_str}").json()
        bs_b = cl_b.get(f"/api/v1/reports/balance-sheet?as_of_date={today_str}").json()
        cf_b = cl_b.get(f"/api/v1/reports/cash-flow?start_date={today_str}&end_date={today_str}").json()
        assert Decimal(pl_b["total_revenue"]) == Decimal("0.00")
        assert Decimal(bs_b["total_assets"]) == Decimal("0.00")
        assert Decimal(cf_b["total_cash_in"]) == Decimal("0.00")
        print("[PASS] Uji silang SAK & isolasi tenant selesai.")

    finally:
        with SessionLocal() as db:
            if created_tenant_ids:
                db.execute(delete(JournalLine).where(JournalLine.tenant_id.in_(created_tenant_ids)))
                db.execute(delete(JournalEntry).where(JournalEntry.tenant_id.in_(created_tenant_ids)))
                db.execute(delete(CustomerInvoicePayment).where(CustomerInvoicePayment.tenant_id.in_(created_tenant_ids)))
                db.execute(delete(CustomerInvoiceItem).where(CustomerInvoiceItem.tenant_id.in_(created_tenant_ids)))
                db.execute(delete(CustomerInvoice).where(CustomerInvoice.tenant_id.in_(created_tenant_ids)))
                db.execute(delete(InventoryMovement).where(InventoryMovement.tenant_id.in_(created_tenant_ids)))
                db.execute(delete(TaxRecord).where(TaxRecord.tenant_id.in_(created_tenant_ids)))
                db.execute(delete(Customer).where(Customer.tenant_id.in_(created_tenant_ids)))
                db.execute(delete(PondWarehouse).where(PondWarehouse.tenant_id.in_(created_tenant_ids)))
                db.execute(delete(AuditLog).where(AuditLog.tenant_id.in_(created_tenant_ids)))
                db.execute(delete(ChartOfAccount).where(ChartOfAccount.tenant_id.in_(created_tenant_ids)))
                db.execute(delete(TenantSetting).where(TenantSetting.tenant_id.in_(created_tenant_ids)))
                db.execute(delete(TenantRolePermission).where(TenantRolePermission.tenant_id.in_(created_tenant_ids)))
                db.execute(delete(TenantRole).where(TenantRole.tenant_id.in_(created_tenant_ids)))
                db.execute(delete(TenantAddon).where(TenantAddon.tenant_id.in_(created_tenant_ids)))
                user_ids = (
                    db.execute(select(User.id).where(User.tenant_id.in_(created_tenant_ids)))
                    .scalars()
                    .all()
                )
                if user_ids:
                    db.execute(delete(RefreshToken).where(RefreshToken.user_id.in_(user_ids)))
                db.execute(delete(User).where(User.tenant_id.in_(created_tenant_ids)))
                db.execute(delete(Branch).where(Branch.tenant_id.in_(created_tenant_ids)))
                db.execute(delete(Tenant).where(Tenant.public_id.in_(created_tenant_ids)))
                db.commit()


if __name__ == "__main__":
    main()
