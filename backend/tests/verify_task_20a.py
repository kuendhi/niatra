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
from app.services.inventory_service import (  # noqa: E402
    compute_warehouse_item_available_qty,
    get_or_create_default_warehouse,
)
from app.services.invoice_service import advance_recurring_date  # noqa: E402
from app.services.security_utils import hash_password, utcnow  # noqa: E402


def _csrf_headers(client: TestClient) -> Dict[str, str]:
    csrf = client.cookies.get("XSRF-TOKEN")
    return {"X-CSRF-Token": csrf} if csrf else {}


def _check_python39_strict_syntax() -> None:
    targets: List[Path] = [
        BACKEND_DIR / "app" / "models" / "customer_invoice.py",
        BACKEND_DIR / "app" / "schemas" / "invoice_schema.py",
        BACKEND_DIR / "app" / "services" / "invoice_service.py",
        BACKEND_DIR / "app" / "controllers" / "invoice_controller.py",
        BACKEND_DIR / "app" / "core" / "init_db.py",
        BACKEND_DIR / "app" / "main.py",
    ]
    for path in targets:
        src = path.read_text(encoding="utf-8")
        tree = ast.parse(src, filename=str(path))
        for node in ast.walk(tree):
            if isinstance(node, ast.BinOp) and isinstance(node.op, ast.BitOr):
                # Allow set/int bitwise OR only outside function/class/annassign annotations
                pass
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
                                f"Ditemukan PEP 604 '|' annotation di {path}:{node.lineno}"
                            )
            if isinstance(node, ast.AnnAssign) and node.annotation is not None:
                for sub in ast.walk(node.annotation):
                    if isinstance(sub, ast.BinOp) and isinstance(sub.op, ast.BitOr):
                        raise AssertionError(
                            f"Ditemukan PEP 604 '|' annotation di {path}:{node.lineno}"
                        )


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
        db.execute(delete(CustomerInvoiceItem).where(CustomerInvoiceItem.tenant_id == tenant_public_id))
        db.execute(delete(CustomerInvoice).where(CustomerInvoice.tenant_id == tenant_public_id))
        db.execute(delete(JournalLine).where(JournalLine.tenant_id == tenant_public_id))
        db.execute(delete(JournalEntry).where(JournalEntry.tenant_id == tenant_public_id))
        db.execute(delete(InventoryMovement).where(InventoryMovement.tenant_id == tenant_public_id))
        db.execute(delete(Customer).where(Customer.tenant_id == tenant_public_id))
        db.execute(delete(PondWarehouse).where(PondWarehouse.tenant_id == tenant_public_id))
        db.execute(delete(TenantSetting).where(TenantSetting.tenant_id == tenant_public_id))
        db.execute(delete(TenantAddon).where(TenantAddon.tenant_id == tenant_public_id))
        db.execute(delete(TenantRolePermission).where(TenantRolePermission.tenant_id == tenant_public_id))
        db.execute(delete(TenantRole).where(TenantRole.tenant_id == tenant_public_id))
        db.execute(delete(ChartOfAccount).where(ChartOfAccount.tenant_id == tenant_public_id))
        db.execute(delete(User).where(User.tenant_id == tenant_public_id))
        db.execute(delete(Branch).where(Branch.tenant_id == tenant_public_id))
        db.execute(delete(Tenant).where(Tenant.public_id == tenant_public_id))
        db.commit()


def main() -> None:
    print("0. Cek sintaks strict Python 3.9 (tanpa '|')...")
    _check_python39_strict_syntax()

    print("1. Menjalankan run_migrations() 2x untuk cek idempotensi tabel customer_invoices...")
    run_migrations()
    run_migrations()

    inspector = inspect(engine)
    assert inspector.has_table("customer_invoices"), "Tabel customer_invoices wajib ada"
    assert inspector.has_table("customer_invoice_items"), "Tabel customer_invoice_items wajib ada"

    # Cek kalkulasi tanggal siklus recurring
    assert advance_recurring_date(date(2026, 1, 10), "weekly") == date(2026, 1, 17)
    assert advance_recurring_date(date(2026, 1, 31), "monthly") == date(2026, 2, 28)
    assert advance_recurring_date(date(2026, 1, 15), "quarterly") == date(2026, 4, 15)
    assert advance_recurring_date(date(2026, 1, 15), "semi_annual") == date(2026, 7, 15)
    assert advance_recurring_date(date(2026, 1, 15), "annual") == date(2027, 1, 15)
    assert advance_recurring_date(date(2026, 1, 15), "custom", 10) == date(2026, 1, 25)

    tag = uuid.uuid4().hex[:8]
    tenant_a_pub = ""
    tenant_b_pub = ""

    try:
        with SessionLocal() as db:
            now = utcnow()
            t_a = Tenant(
                name=f"Farm Tagihan A {tag}",
                slug=f"tag-a-{tag}",
                store_slug=f"tag-a-{tag}",
                subscription_plan="PRO",
                subscription_status="AKTIF",
                subscription_start_at=now,
                subscription_expires_at=now + timedelta(days=30),
                max_branches=3,
                is_active=True,
            )
            t_b = Tenant(
                name=f"Farm Tagihan B {tag}",
                slug=f"tag-b-{tag}",
                store_slug=f"tag-b-{tag}",
                subscription_plan="PRO",
                subscription_status="AKTIF",
                subscription_start_at=now,
                subscription_expires_at=now + timedelta(days=30),
                max_branches=3,
                is_active=True,
            )
            db.add_all([t_a, t_b])
            db.flush()
            tenant_a_pub = t_a.public_id
            tenant_b_pub = t_b.public_id

            br_a = Branch(tenant_id=t_a.public_id, name="Pusat A", is_main=True, is_active=True)
            br_b = Branch(tenant_id=t_b.public_id, name="Pusat B", is_main=True, is_active=True)
            db.add_all([br_a, br_b])
            db.flush()

            ensure_tenant_addons(db, t_a)
            ensure_default_roles(db, t_a.public_id)
            ensure_tenant_coa(db, t_a.public_id)
            ensure_tenant_addons(db, t_b)
            ensure_default_roles(db, t_b.public_id)
            ensure_tenant_coa(db, t_b.public_id)

            wh_a = get_or_create_default_warehouse(db, t_a.public_id, br_a.public_id)
            # Isi stok awal gudang A: Pelet Premium Koi = 10 zak (HPP 85.000)
            db.add(
                InventoryMovement(
                    tenant_id=t_a.public_id,
                    branch_id=br_a.public_id,
                    warehouse_id=wh_a.id,
                    koi_item_id=None,
                    item_name="Pelet Premium Koi",
                    movement_type="stock_in",
                    qty=10,
                    unit_cost=Decimal("85000.00"),
                    total_cost=Decimal("850000.00"),
                    reference_type="stock_in_manual",
                    source_module="warehouse",
                    notes="Stok awal uji tagihan",
                )
            )

            ident_a = f"owner-a-{tag}@niatra.local"
            ident_b = f"owner-b-{tag}@niatra.local"
            pw = "Secret123!"
            db.add_all(
                [
                    User(
                        tenant_id=t_a.public_id,
                        branch_id=br_a.public_id,
                        full_name="Owner A",
                        identifier=ident_a,
                        password_hash=hash_password(pw),
                        role="owner",
                        is_active=True,
                    ),
                    User(
                        tenant_id=t_b.public_id,
                        branch_id=br_b.public_id,
                        full_name="Owner B",
                        identifier=ident_b,
                        password_hash=hash_password(pw),
                        role="owner",
                        is_active=True,
                    ),
                ]
            )
            db.commit()

        with TestClient(app) as client_a, TestClient(app) as client_b:
            r_login_a = client_a.post(
                "/api/auth/login",
                json={"identifier": ident_a, "password": pw},
            )
            assert r_login_a.status_code == 200, r_login_a.text
            headers_a = _csrf_headers(client_a)

            r_login_b = client_b.post(
                "/api/auth/login",
                json={"identifier": ident_b, "password": pw},
            )
            assert r_login_b.status_code == 200, r_login_b.text
            headers_b = _csrf_headers(client_b)

            print("2. Uji CSRF guard wajib aktif pada POST /api/v1/invoices...")
            r_no_csrf = client_a.post(
                "/api/v1/invoices",
                json={
                    "customer_name": "Pak Budi",
                    "items": [
                        {"item_name": "Jasa Kuras", "item_type": "service", "qty": "1", "unit_price": "100000"}
                    ],
                },
            )
            assert r_no_csrf.status_code == 403, r_no_csrf.text

            print("3. Uji tagihan 1x + auto-member + potong stok gudang + buat aset gudang + DP sebagian...")
            today = utcnow().date()
            req_id_1 = f"inv1-{tag}"
            payload_1 = {
                "customer_name": "Pak Slamet Blitar",
                "customer_whatsapp": "081399988877",
                "invoice_date": today.isoformat(),
                "due_date": (today + timedelta(days=7)).isoformat(),
                "billing_mode": "one_time",
                "initial_paid_amount": "150000.00",
                "payment_method": "transfer",
                "client_request_id": req_id_1,
                "notes": "Tagihan pengiriman pakan & pompa baru",
                "items": [
                    {
                        "item_name": "Pelet Premium Koi",
                        "item_type": "goods",
                        "qty": "3",
                        "unit": "zak",
                        "unit_price": "120000.00",
                    },
                    {
                        "item_name": "Pompa Kolam Inverter Baru",
                        "item_type": "goods",
                        "qty": "1",
                        "unit": "unit",
                        "unit_price": "450000.00",
                        "unit_cost": "350000.00",
                    },
                    {
                        "item_name": "Jasa Pasang Filter",
                        "item_type": "service",
                        "qty": "1",
                        "unit": "paket",
                        "unit_price": "100000.00",
                    },
                ],
            }
            r_inv1 = client_a.post("/api/v1/invoices", json=payload_1, headers=headers_a)
            assert r_inv1.status_code == 201, r_inv1.text
            d1 = r_inv1.json()
            assert d1["auto_created_customer"] is True
            assert Decimal(str(d1["total_amount"])) == Decimal("910000.00")
            assert Decimal(str(d1["paid_amount"])) == Decimal("150000.00")
            assert Decimal(str(d1["remaining_amount"])) == Decimal("760000.00")
            assert d1["status"] == "partial"

            actions = {it["item_name"]: it["stock_action"] for it in d1["items"]}
            assert actions["Pelet Premium Koi"] == "deduct_warehouse", actions
            assert actions["Pompa Kolam Inverter Baru"] == "created_warehouse_asset", actions
            assert actions["Jasa Pasang Filter"] == "service_only", actions

            # Cek idempotensi client_request_id
            r_inv1_dup = client_a.post("/api/v1/invoices", json=payload_1, headers=headers_a)
            assert r_inv1_dup.status_code == 201
            assert r_inv1_dup.json()["public_id"] == d1["public_id"]

            # Verifikasi sisa stok Pelet Premium Koi berkurang dari 10 -> 7
            with SessionLocal() as db:
                rem_pelet, _, _, _, _ = compute_warehouse_item_available_qty(
                    db, tenant_a_pub, item_name="Pelet Premium Koi"
                )
                assert rem_pelet == 7, f"Sisa stok pelet harus 7, dapat {rem_pelet}"

            print("4. Uji tagihan ke-2 untuk member sama lewat No. WA tidak menduplikasi member...")
            r_inv2 = client_a.post(
                "/api/v1/invoices",
                json={
                    "customer_name": "Slamet",
                    "customer_whatsapp": "081399988877",
                    "billing_mode": "one_time",
                    "items": [
                        {
                            "item_name": "Jasa Karantina Koi",
                            "item_type": "service",
                            "qty": "1",
                            "unit": "kali",
                            "unit_price": "200000.00",
                        }
                    ],
                },
                headers=headers_a,
            )
            assert r_inv2.status_code == 201, r_inv2.text
            d2 = r_inv2.json()
            assert d2["auto_created_customer"] is False
            assert d2["customer_public_id"] == d1["customer_public_id"]

            print("5. Uji pelunasan bertahap -> otomatis status 'paid' (selesai)...")
            r_pay1 = client_a.patch(
                f"/api/v1/invoices/{d1['public_id']}/pay",
                json={"amount": "760000.00", "payment_method": "cash", "notes": "Pelunasan tunai"},
                headers=headers_a,
            )
            assert r_pay1.status_code == 200, r_pay1.text
            p1 = r_pay1.json()
            assert p1["status"] == "paid"
            assert Decimal(str(p1["remaining_amount"])) == Decimal("0.00")
            assert Decimal(str(p1["paid_amount"])) == Decimal("910000.00")

            # Tidak boleh bayar lagi jika sudah lunas
            r_pay_over = client_a.patch(
                f"/api/v1/invoices/{d1['public_id']}/pay",
                json={"amount": "1000.00", "payment_method": "cash"},
                headers=headers_a,
            )
            assert r_pay_over.status_code == 400

            print("6. Uji tagihan recurring tanpa cron job + anti-duplikat saat dipicu ulang...")
            past_start = today - timedelta(days=35)
            r_rec = client_a.post(
                "/api/v1/invoices",
                json={
                    "customer_id": d1["customer_public_id"],
                    "invoice_date": past_start.isoformat(),
                    "due_date": (past_start + timedelta(days=5)).isoformat(),
                    "billing_mode": "recurring",
                    "recurring_frequency": "monthly",
                    "next_run_date": (today - timedelta(days=5)).isoformat(),
                    "items": [
                        {
                            "item_name": "Keeping Kolam Bulanan",
                            "item_type": "service",
                            "qty": "1",
                            "unit": "bulan",
                            "unit_price": "300000.00",
                        }
                    ],
                },
                headers=headers_a,
            )
            assert r_rec.status_code == 201, r_rec.text

            r_proc1 = client_a.post(
                "/api/v1/invoices/process-recurring",
                json={"as_of_date": today.isoformat()},
                headers=headers_a,
            )
            assert r_proc1.status_code == 200, r_proc1.text
            assert r_proc1.json()["generated_count"] == 1

            # Trigger ulang hari yang sama -> wajib 0 duplikat
            r_proc2 = client_a.post(
                "/api/v1/invoices/process-recurring",
                json={"as_of_date": today.isoformat()},
                headers=headers_a,
            )
            assert r_proc2.status_code == 200
            assert r_proc2.json()["generated_count"] == 0

            print("7. Uji summary indikator + koneksi Laporan Keuangan SAK (P&L, CashFlow, BalanceSheet)...")
            r_sum = client_a.get("/api/v1/invoices/summary")
            assert r_sum.status_code == 200, r_sum.text
            summary = r_sum.json()
            assert summary["active_recurring_count"] == 1
            assert summary["total_invoices_count"] == 4  # inv1 + inv2 + rec template + 1 generated child
            assert Decimal(str(summary["total_invoices_amount"])) == Decimal("1710000.00")
            assert summary["paid_invoices_count"] == 1
            assert Decimal(str(summary["paid_invoices_amount"])) == Decimal("910000.00")
            assert summary["unpaid_invoices_count"] == 3
            assert Decimal(str(summary["unpaid_invoices_amount"])) == Decimal("800000.00")

            r_pl = client_a.get(
                f"/api/v1/reports/profit-loss?start_date={(today - timedelta(days=60)).isoformat()}&end_date={today.isoformat()}"
            )
            assert r_pl.status_code == 200, r_pl.text
            pl = r_pl.json()
            assert Decimal(str(pl["total_revenue"])) == Decimal("1710000.00"), pl

            r_cf = client_a.get("/api/v1/reports/cash-flow")
            assert r_cf.status_code == 200, r_cf.text
            cf = r_cf.json()
            assert Decimal(str(cf["closing_balance"])) == Decimal("910000.00"), cf

            print("8. Uji isolasi mutlak tenant_id (Tenant B tidak bisa akses/bayar tagihan Tenant A)...")
            r_b_list = client_b.get("/api/v1/invoices")
            assert r_b_list.status_code == 200
            assert r_b_list.json()["total_count"] == 0

            r_b_get = client_b.get(f"/api/v1/invoices/{d1['public_id']}")
            assert r_b_get.status_code == 404

            r_b_pay = client_b.patch(
                f"/api/v1/invoices/{d2['public_id']}/pay",
                json={"amount": "100000.00", "payment_method": "cash"},
                headers=headers_b,
            )
            assert r_b_pay.status_code == 404

        print("SEMUA PENGUJIAN TASK_20A LULUS 100%!")
    finally:
        _cleanup_tenant(tenant_a_pub)
        _cleanup_tenant(tenant_b_pub)


if __name__ == "__main__":
    main()
