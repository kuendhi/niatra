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
from app.models.customer_recurring import Customer  # noqa: E402
from app.models.payment_account import PaymentAccount  # noqa: E402
from app.models.pond_warehouse import PondWarehouse  # noqa: E402
from app.models.refresh_token import RefreshToken  # noqa: E402
from app.models.tenant import Tenant  # noqa: E402
from app.models.tenant_entitlement import TenantAddon, TenantRole, TenantRolePermission  # noqa: E402
from app.models.tenant_integration import TenantPaymentGateway  # noqa: E402
from app.models.tenant_setting import TenantSetting  # noqa: E402
from app.models.user import User  # noqa: E402
from app.services.accounting_service import ensure_tenant_coa  # noqa: E402
from app.services.entitlement_service import ensure_default_roles, ensure_tenant_addons  # noqa: E402
from app.services.inventory_service import get_or_create_default_warehouse  # noqa: E402
from app.services.payment_method_service import (  # noqa: E402
    format_payment_method_label,
    normalize_payment_method,
    resolve_sak_cash_bank_code,
)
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
        db.execute(delete(Customer).where(Customer.tenant_id == tenant_pub))
        db.execute(delete(TenantPaymentGateway).where(TenantPaymentGateway.tenant_id == tenant_pub))
        db.execute(delete(PaymentAccount).where(PaymentAccount.tenant_id == tenant_pub))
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
    pin_code = "535353"
    with SessionLocal() as db:
        tenant = Tenant(
            name=f"Farm Audit53A {suffix}",
            slug=f"audit53a-{suffix.lower()}-{uuid.uuid4().hex[:6]}",
            store_slug=f"audit53a-store-{suffix.lower()}-{uuid.uuid4().hex[:6]}",
            phone_wa="081253535353",
            city="Blitar",
            address="Jl. SAK Audit",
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
        owner_ident = f"owner53a_{suffix.lower()}_{uuid.uuid4().hex[:5]}@niatra.test"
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


def _assert_unit_payment_method_rules() -> None:
    assert normalize_payment_method("Tunai") == "cash"
    assert normalize_payment_method("bank_transfer") == "transfer"
    assert normalize_payment_method("QRIS Statis") == "qris"
    assert normalize_payment_method("Midtrans") == "payment_gateway"
    assert normalize_payment_method("gateway") == "payment_gateway"
    assert format_payment_method_label("cash") == "Tunai"
    assert format_payment_method_label("transfer") == "Transfer Bank"
    assert format_payment_method_label("qris") == "QRIS"
    assert format_payment_method_label("payment_gateway") == "Payment Gateway"
    assert resolve_sak_cash_bank_code("cash") == "1101"
    assert resolve_sak_cash_bank_code("transfer") == "1102"
    assert resolve_sak_cash_bank_code("qris") == "1102"
    assert resolve_sak_cash_bank_code("payment_gateway") == "1102"
    assert resolve_sak_cash_bank_code("tempo", dp_payment_channel="payment_gateway") == "1102"
    assert resolve_sak_cash_bank_code("other", custom_label="OVO Wallet") == "1102"
    print("[PASS] Unit checks: canonicalization, Indonesian labels, and 1101/1102 mapping")


def main() -> None:
    _assert_unit_payment_method_rules()
    init_db()
    init_db()
    print("[PASS] init_db() idempotent (2x)")

    t_a: Dict[str, str] = {}
    t_b: Dict[str, str] = {}
    try:
        t_a = _create_tenant("A")
        t_b = _create_tenant("B")

        with TestClient(app) as client_a:
            login_a = client_a.post(
                "/api/auth/login",
                json={"identifier": t_a["owner_ident"], "password": t_a["pin"]},
            )
            assert login_a.status_code == 200, login_a.text
            hdrs = _csrf_headers(client_a)

            # Aktifkan Midtrans -> /pos/bootstrap otomatis memunculkan payment_gateway
            pg_put = client_a.put(
                "/api/v1/settings/integrations/payment/midtrans",
                json={
                    "environment": "production",
                    "merchant_code": "M-53A",
                    "api_key": "SB-53A-KEY",
                    "is_active": True,
                    "is_primary": True,
                },
                headers=hdrs,
            )
            assert pg_put.status_code == 200, pg_put.text
            boot = client_a.get("/api/v1/pos/bootstrap").json()
            assert "payment_gateway" in boot["active_payment_methods"], boot["active_payment_methods"]
            print("[PASS] POS bootstrap auto-exposes 'payment_gateway' when gateway is active")

            # 1. POS tunai via alias "tunai" -> cash -> 1101 (+200000.00)
            s_cash = client_a.post(
                "/api/v1/pos/sales",
                json={
                    "client_request_id": f"53a-cash-{uuid.uuid4().hex[:8]}",
                    "payment_method": "tunai",
                    "items": [
                        {
                            "source_mode": "direct",
                            "item_name": "Koi Showa 30cm",
                            "qty": 1,
                            "unit_hpp": "100000.00",
                            "unit_price": "200000.00",
                        }
                    ],
                },
                headers=hdrs,
            )
            assert s_cash.status_code == 201, s_cash.text
            assert s_cash.json()["payment_method"] == "cash"

            # 2. POS payment gateway via alias "Midtrans" -> payment_gateway -> 1102 (+300000.00)
            s_pg = client_a.post(
                "/api/v1/pos/sales",
                json={
                    "client_request_id": f"53a-pg-{uuid.uuid4().hex[:8]}",
                    "payment_method": "Midtrans",
                    "items": [
                        {
                            "source_mode": "direct",
                            "item_name": "Koi Kohaku 40cm",
                            "qty": 1,
                            "unit_hpp": "150000.00",
                            "unit_price": "300000.00",
                        }
                    ],
                },
                headers=hdrs,
            )
            assert s_pg.status_code == 201, s_pg.text
            assert s_pg.json()["payment_method"] == "payment_gateway"

            # 3. Pemasukan Non-POS via alias "bank_transfer" -> transfer -> 1102 (+100000.00)
            inc_res = client_a.post(
                "/api/v1/finance/incomes",
                json={
                    "client_request_id": f"53a-inc-{uuid.uuid4().hex[:8]}",
                    "category_account_code": "4103",
                    "title": "Jasa Karantina Kolam",
                    "amount": "100000.00",
                    "payment_method": "bank_transfer",
                },
                headers=hdrs,
            )
            assert inc_res.status_code in (200, 201), inc_res.text
            assert inc_res.json()["payment_method"] == "transfer"

            # 4. Pengeluaran via "payment_gateway" -> 1102 (-50000.00)
            exp_res = client_a.post(
                "/api/v1/finance/expenses",
                json={
                    "client_request_id": f"53a-exp-{uuid.uuid4().hex[:8]}",
                    "category_account_code": "6102",
                    "title": "Beli Pakan Spirulina",
                    "amount": "50000.00",
                    "payment_method": "payment_gateway",
                },
                headers=hdrs,
            )
            assert exp_res.status_code in (200, 201), exp_res.text
            assert exp_res.json()["payment_method"] == "payment_gateway"

            # 5. Kuitansi awal via alias "pg" (DP 50.000 -> 1102) + bayar lebih "other" OVO (200.000 -> 1102, 50.000 titipan 2104)
            inv_res = client_a.post(
                "/api/v1/invoices",
                json={
                    "customer_name": "Pak Rendra",
                    "billing_mode": "one_time",
                    "initial_paid_amount": "50000.00",
                    "payment_method": "pg",
                    "items": [
                        {
                            "item_type": "service",
                            "item_name": "Rawat Kolam Bulanan",
                            "qty": 1,
                            "unit": "paket",
                            "unit_price": "200000.00",
                            "deduct_warehouse": False,
                        }
                    ],
                },
                headers=hdrs,
            )
            assert inv_res.status_code in (200, 201), inv_res.text
            inv_d = inv_res.json()
            assert inv_d["last_payment_method"] == "payment_gateway"

            pay_res = client_a.patch(
                f"/api/v1/invoices/{inv_d['public_id']}/pay",
                json={
                    "amount": "200000.00",
                    "payment_method": "other",
                    "payment_method_label": "OVO Wallet",
                },
                headers=hdrs,
            )
            assert pay_res.status_code == 200, pay_res.text
            pay_d = pay_res.json()
            assert pay_d["status"] == "paid"
            assert pay_d["overpaid_amount"] == "50000.00"

            # 6. Reconcile SAK harus sukses nol error meskipun ada payment_gateway & other
            rec_res = client_a.post(
                "/api/v1/accounting/reconcile",
                json={"dry_run": False},
                headers=hdrs,
            )
            assert rec_res.status_code == 200, rec_res.text

            # 7. Cek Arus Kas 1101 vs 1102 (1101 = +200.000; 1102 = 300k + 100k - 50k + 50k + 200k = +600.000)
            cf = client_a.get("/api/v1/reports/cash-flow?all_time=true")
            assert cf.status_code == 200, cf.text
            acc_map = {a["account_code"]: a for a in cf.json()["accounts"]}
            assert Decimal(acc_map["1101"]["closing_balance"]) == Decimal("200000.00"), acc_map["1101"]
            assert Decimal(acc_map["1102"]["closing_balance"]) == Decimal("600000.00"), acc_map["1102"]

            # 8. Cek semua jurnal seimbang Debit == Kredit
            with SessionLocal() as db:
                sums = db.execute(
                    select(
                        func.coalesce(func.sum(JournalLine.debit), 0),
                        func.coalesce(func.sum(JournalLine.credit), 0),
                    ).where(JournalLine.tenant_id == t_a["tenant_id"])
                ).one()
                assert Decimal(str(sums[0])) == Decimal(str(sums[1])), sums

            # 9. Cek CSV & PDF ekspor menampilkan label seragam Indonesia (bukan raw enum)
            csv_inc = client_a.get("/api/v1/reports/export/incomes").text
            assert "Transfer Bank" in csv_inc, csv_inc
            csv_exp = client_a.get("/api/v1/reports/export/expenses").text
            assert "Payment Gateway" in csv_exp, csv_exp
            pdf_inc = client_a.get("/api/v1/reports/export-pdf/incomes")
            assert pdf_inc.status_code == 200 and pdf_inc.content.startswith(b"%PDF-")
            pdf_exp = client_a.get("/api/v1/reports/export-pdf/expenses")
            assert pdf_exp.status_code == 200 and pdf_exp.content.startswith(b"%PDF-")
            print("[PASS] End-to-end POS, Incomes, Expenses, Invoices, CashFlow 1101/1102, Reconcile, & Exports")

        # 10. Isolasi antar-tenant
        with TestClient(app) as client_b:
            login_b = client_b.post(
                "/api/auth/login",
                json={"identifier": t_b["owner_ident"], "password": t_b["pin"]},
            )
            assert login_b.status_code == 200, login_b.text
            cf_b = client_b.get("/api/v1/reports/cash-flow?all_time=true").json()
            assert Decimal(cf_b["total_cash_in"]) == Decimal("0.00")
            assert Decimal(cf_b["total_cash_out"]) == Decimal("0.00")
            print("[PASS] Tenant isolation verified")
    finally:
        _cleanup_tenant(t_a.get("tenant_id", ""))
        _cleanup_tenant(t_b.get("tenant_id", ""))
        with SessionLocal() as db:
            strays = (
                db.execute(select(Tenant.public_id).where(Tenant.slug.like("audit53a-%")))
                .scalars()
                .all()
            )
        for sid in strays:
            _cleanup_tenant(sid)

    print("ALL TASK_53A BACKEND VERIFICATIONS PASSED.")


if __name__ == "__main__":
    main()
