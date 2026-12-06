import ast
import sys
import uuid
from datetime import date, timedelta
from decimal import Decimal
from pathlib import Path
from typing import Dict, List

from dotenv import load_dotenv
from fastapi.testclient import TestClient
from sqlalchemy import delete, inspect, select

BACKEND_DIR = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(BACKEND_DIR))
load_dotenv(BACKEND_DIR / ".env")

from app.core.database import SessionLocal, engine  # noqa: E402
from app.core.init_db import run_migrations  # noqa: E402
from app.main import app  # noqa: E402
from app.models.accounting import ChartOfAccount, JournalEntry, JournalLine  # noqa: E402
from app.models.audit_log import AuditLog  # noqa: E402
from app.models.branch import Branch  # noqa: E402
from app.models.core_operations import InventoryMovement  # noqa: E402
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


def _check_python39_strict() -> None:
    targets: List[Path] = [
        BACKEND_DIR / "app" / "services" / "accounting_service.py",
        BACKEND_DIR / "app" / "models" / "customer_invoice.py",
        BACKEND_DIR / "app" / "models" / "customer_recurring.py",
        BACKEND_DIR / "app" / "models" / "__init__.py",
        BACKEND_DIR / "app" / "core" / "init_db.py",
        BACKEND_DIR / "app" / "schemas" / "invoice_schema.py",
        BACKEND_DIR / "app" / "services" / "invoice_service.py",
        BACKEND_DIR / "app" / "controllers" / "invoice_controller.py",
        Path(__file__).resolve(),
    ]
    for path in targets:
        src = path.read_text(encoding="utf-8")
        tree = ast.parse(src, filename=str(path))
        for node in ast.walk(tree):
            if isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef)):
                ann_nodes: List[ast.AST] = []
                if node.returns is not None:
                    ann_nodes.append(node.returns)
                for arg in (
                    list(node.args.posonlyargs)
                    + list(node.args.args)
                    + list(node.args.kwonlyargs)
                ):
                    if arg.annotation is not None:
                        ann_nodes.append(arg.annotation)
                for ann in ann_nodes:
                    for sub in ast.walk(ann):
                        if isinstance(sub, ast.BinOp) and isinstance(sub.op, ast.BitOr):
                            raise AssertionError(
                                f"PEP 604 '|' ditemukan di {path}:{node.lineno}"
                            )
            if isinstance(node, ast.AnnAssign) and node.annotation is not None:
                for sub in ast.walk(node.annotation):
                    if isinstance(sub, ast.BinOp) and isinstance(sub.op, ast.BitOr):
                        raise AssertionError(
                            f"PEP 604 '|' ditemukan di {path}:{node.lineno}"
                        )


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
        db.execute(delete(JournalLine).where(JournalLine.tenant_id == tenant_pub))
        db.execute(delete(JournalEntry).where(JournalEntry.tenant_id == tenant_pub))
        db.execute(delete(InventoryMovement).where(InventoryMovement.tenant_id == tenant_pub))
        db.execute(delete(Customer).where(Customer.tenant_id == tenant_pub))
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
    pin_code = "357951"
    with SessionLocal() as db:
        tenant = Tenant(
            name=f"Uji Task40A {suffix}",
            slug=f"t40a-{suffix.lower()}-{uuid.uuid4().hex[:6]}",
            store_slug=f"t40a-store-{suffix.lower()}-{uuid.uuid4().hex[:6]}",
            phone_wa="081234564040",
            city="Blitar",
            address="Jl. Koi 40A",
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

        pay_acc = PaymentAccount(
            tenant_id=tenant.public_id,
            bank_name="BCA",
            account_number="1234567890",
            account_holder=f"Farm {suffix}",
            is_active=True,
        )
        db.add(pay_acc)

        ensure_default_roles(db, tenant.public_id)
        owner_ident = f"owner40a_{suffix.lower()}_{uuid.uuid4().hex[:5]}@niatra.test"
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
            "pay_account_pub": pay_acc.public_id,
        }


def run() -> None:
    print("== Verify TASK_40A: Metode Bayar (QRIS/Tunai/Transfer/Lainnya), Kurang Bayar & Titipan SAK ==")
    _check_python39_strict()
    run_migrations()
    run_migrations()

    inspector = inspect(engine)
    assert inspector.has_table("customer_invoice_payments"), "Tabel customer_invoice_payments wajib ada"
    cust_cols = {c["name"] for c in inspector.get_columns("customers")}
    assert "deposit_balance" in cust_cols, "Kolom customers.deposit_balance wajib ada"
    inv_cols = {c["name"] for c in inspector.get_columns("customer_invoices")}
    assert "overpaid_amount" in inv_cols
    assert "last_payment_method" in inv_cols
    assert "last_payment_method_label" in inv_cols

    tag = uuid.uuid4().hex[:6]
    ta = _create_tenant(f"A{tag}")
    tb = _create_tenant(f"B{tag}")
    today = date.today()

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

            # 1. Buat tagihan Rp 100.000 untuk Pak Budi
            r1 = client_a.post(
                "/api/v1/invoices",
                json={
                    "customer_name": "Pak Budi 40A",
                    "customer_whatsapp": "081234500001",
                    "invoice_date": today.isoformat(),
                    "billing_mode": "recurring",
                    "recurring_frequency": "monthly",
                    "initial_paid_amount": "0.00",
                    "items": [
                        {
                            "item_name": "Wifi 5Mb",
                            "item_type": "service",
                            "qty": "1.00",
                            "unit": "paket",
                            "unit_price": "100000.00",
                        }
                    ],
                },
                headers=ha,
            )
            assert r1.status_code == 201, r1.text
            inv1_pub = r1.json()["public_id"]

            # 2. Bayar sebagian via QRIS: Rp 30.000 (< Rp 100.000) -> status partial, sisa Rp 70.000
            p1 = client_a.patch(
                f"/api/v1/invoices/{inv1_pub}/pay",
                json={
                    "amount": "30000.00",
                    "payment_method": "qris",
                    "notes": "Cicil pertama via QRIS",
                },
                headers=ha,
            )
            assert p1.status_code == 200, p1.text
            d1 = p1.json()
            assert d1["status"] == "partial"
            assert Decimal(d1["paid_amount"]) == Decimal("30000.00")
            assert Decimal(d1["remaining_amount"]) == Decimal("70000.00")
            assert Decimal(d1["overpaid_amount"]) == Decimal("0.00")
            assert d1["last_payment_method"] == "qris"
            assert len(d1["payments"]) == 1
            assert d1["payments"][0]["payment_method"] == "qris"

            # 3. Bayar sebagian via Tunai: Rp 20.000 (< Rp 70.000) -> status partial, sisa Rp 50.000
            p2 = client_a.patch(
                f"/api/v1/invoices/{inv1_pub}/pay",
                json={
                    "amount": "20000.00",
                    "payment_method": "cash",
                    "notes": "Cicil kedua tunai",
                },
                headers=ha,
            )
            assert p2.status_code == 200, p2.text
            d2 = p2.json()
            assert d2["status"] == "partial"
            assert Decimal(d2["paid_amount"]) == Decimal("50000.00")
            assert Decimal(d2["remaining_amount"]) == Decimal("50000.00")
            assert d2["last_payment_method"] == "cash"
            assert len(d2["payments"]) == 2

            # 4. Kelebihan bayar via Lainnya (OVO): Rp 85.000 (> sisa Rp 50.000)
            # -> lunas, remaining = 0, overpaid_amount = Rp 35.000, deposit_balance = Rp 35.000
            p3 = client_a.patch(
                f"/api/v1/invoices/{inv1_pub}/pay",
                json={
                    "amount": "85000.00",
                    "payment_method": "other",
                    "payment_method_label": "OVO / E-Wallet",
                    "notes": "Titip sekalian bulan depan",
                },
                headers=ha,
            )
            assert p3.status_code == 200, p3.text
            d3 = p3.json()
            assert d3["status"] == "paid"
            assert Decimal(d3["paid_amount"]) == Decimal("100000.00")
            assert Decimal(d3["remaining_amount"]) == Decimal("0.00")
            assert Decimal(d3["overpaid_amount"]) == Decimal("35000.00")
            assert Decimal(d3["customer_deposit_balance"]) == Decimal("35000.00")
            assert d3["last_payment_method"] == "other"
            assert d3["last_payment_method_label"] == "OVO / E-Wallet"
            assert len(d3["payments"]) == 3
            assert Decimal(d3["payments"][2]["amount_received"]) == Decimal("85000.00")
            assert Decimal(d3["payments"][2]["applied_amount"]) == Decimal("50000.00")
            assert Decimal(d3["payments"][2]["overpaid_amount"]) == Decimal("35000.00")

            # 5. Tagihan kedua via Transfer + kelebihan bayar awal langsung saat pembuatan
            r2 = client_a.post(
                "/api/v1/invoices",
                json={
                    "customer_name": "Bu Sari 40A",
                    "invoice_date": today.isoformat(),
                    "billing_mode": "one_time",
                    "initial_paid_amount": "165000.00",
                    "payment_method": "transfer",
                    "payment_account_id": ta["pay_account_pub"],
                    "items": [
                        {
                            "item_name": "Karantina Koi",
                            "item_type": "service",
                            "qty": "1.00",
                            "unit": "paket",
                            "unit_price": "150000.00",
                        }
                    ],
                },
                headers=ha,
            )
            assert r2.status_code == 201, r2.text
            d_r2 = r2.json()
            assert d_r2["status"] == "paid"
            assert Decimal(d_r2["paid_amount"]) == Decimal("150000.00")
            assert Decimal(d_r2["remaining_amount"]) == Decimal("0.00")
            assert Decimal(d_r2["overpaid_amount"]) == Decimal("15000.00")
            assert Decimal(d_r2["customer_deposit_balance"]) == Decimal("15000.00")
            assert d_r2["last_payment_method"] == "transfer"
            assert len(d_r2["payments"]) == 1
            assert d_r2["payments"][0]["payment_account_id"] == ta["pay_account_pub"]

            # 6. Verifikasi keseimbangan Jurnal SAK & Neraca (2104 = Rp 50.000, Laba Rugi hanya Rp 250.000)
            with SessionLocal() as db:
                entries = db.execute(
                    select(JournalEntry).where(JournalEntry.tenant_id == ta["tenant_id"])
                ).scalars().all()
                assert len(entries) >= 5
                for ent in entries:
                    assert Decimal(ent.total_debit) == Decimal(ent.total_credit), (
                        f"Jurnal {ent.entry_number} tidak seimbang!"
                    )

            bs_res = client_a.get(
                f"/api/v1/reports/balance-sheet?as_of_date={today.isoformat()}"
            )
            assert bs_res.status_code == 200, bs_res.text
            bs = bs_res.json()
            assert bs["is_balanced"] is True, f"Neraca tidak seimbang: {bs}"
            liab_2104 = [row for row in bs["liabilities"] if row["account_code"] == "2104"]
            assert len(liab_2104) == 1
            assert Decimal(liab_2104[0]["amount"]) == Decimal("50000.00")

            pl_res = client_a.get(
                f"/api/v1/reports/profit-loss?start_date={today.isoformat()}&end_date={today.isoformat()}"
            )
            assert pl_res.status_code == 200, pl_res.text
            assert Decimal(pl_res.json()["total_revenue"]) == Decimal("250000.00")

            sum_res = client_a.get("/api/v1/invoices/summary")
            assert sum_res.status_code == 200, sum_res.text
            assert Decimal(sum_res.json()["total_customer_deposit_balance"]) == Decimal("50000.00")

            # 7. Isolasi Tenant B tidak bisa bayar tagihan Tenant A
            idor_pay = client_b.patch(
                f"/api/v1/invoices/{inv1_pub}/pay",
                json={"amount": "10000.00", "payment_method": "cash"},
                headers=hb,
            )
            assert idor_pay.status_code == 404, idor_pay.text

        print("SEMUA UJI TASK_40A LULUS 100%!")
    finally:
        _cleanup_tenant(ta["tenant_id"])
        _cleanup_tenant(tb["tenant_id"])


if __name__ == "__main__":
    run()
