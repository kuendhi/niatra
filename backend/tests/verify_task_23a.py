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
from app.services.inventory_service import get_or_create_default_warehouse  # noqa: E402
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
                                f"Ditemukan union syntax `|` Python 3.10+ di {path}: line {sub.lineno}"
                            )


def _setup_tenant(db, suffix: str) -> Dict[str, str]:
    slug_tag = f"farm-kuitansi-{suffix.lower()}-{uuid.uuid4().hex[:6]}"
    tenant = Tenant(
        name=f"Farm Kuitansi {suffix}",
        slug=slug_tag,
        store_slug=slug_tag,
        subscription_plan="PRO",
        subscription_status="AKTIF",
        subscription_start_at=utcnow(),
        subscription_expires_at=utcnow() + timedelta(days=30),
        max_branches=2,
        is_active=True,
    )
    db.add(tenant)
    db.flush()
    tenant_pub = tenant.public_id

    branch = Branch(
        tenant_id=tenant_pub,
        name="Cabang Utama",
        is_main=True,
        is_active=True,
    )
    db.add(branch)
    db.flush()
    db.add(TenantSetting(tenant_id=tenant_pub, is_pkp=False, tax_percent=Decimal("0.00")))
    ensure_tenant_coa(db, tenant_pub)
    ensure_tenant_addons(db, tenant)
    ensure_default_roles(db, tenant_pub)
    get_or_create_default_warehouse(db, tenant_pub, branch.public_id)

    identifier = f"owner23a_{suffix.lower()}_{uuid.uuid4().hex[:4]}@niatra.test"
    password = "Niatra23A!StrongPassword"
    user = User(
        tenant_id=tenant_pub,
        branch_id=branch.public_id,
        full_name=f"Owner {suffix}",
        identifier=identifier,
        password_hash=hash_password(password),
        role="owner",
        is_active=True,
    )
    db.add(user)
    db.commit()
    return {
        "tenant_id": tenant_pub,
        "branch_id": branch.public_id,
        "identifier": identifier,
        "password": password,
    }


def _cleanup_tenant(db, tenant_id: str) -> None:
    uids = db.execute(select(User.id).where(User.tenant_id == tenant_id)).scalars().all()
    if uids:
        db.execute(delete(RefreshToken).where(RefreshToken.user_id.in_(uids)))
    db.execute(delete(CustomerInvoiceItem).where(CustomerInvoiceItem.tenant_id == tenant_id))
    db.execute(delete(CustomerInvoice).where(CustomerInvoice.tenant_id == tenant_id))
    db.execute(delete(InventoryMovement).where(InventoryMovement.tenant_id == tenant_id))
    db.execute(delete(JournalLine).where(JournalLine.tenant_id == tenant_id))
    db.execute(delete(JournalEntry).where(JournalEntry.tenant_id == tenant_id))
    db.execute(delete(Customer).where(Customer.tenant_id == tenant_id))
    db.execute(delete(AuditLog).where(AuditLog.tenant_id == tenant_id))
    db.execute(delete(User).where(User.tenant_id == tenant_id))
    db.execute(delete(PondWarehouse).where(PondWarehouse.tenant_id == tenant_id))
    db.execute(delete(Branch).where(Branch.tenant_id == tenant_id))
    db.execute(delete(TenantSetting).where(TenantSetting.tenant_id == tenant_id))
    db.execute(delete(TenantAddon).where(TenantAddon.tenant_id == tenant_id))
    db.execute(delete(TenantRolePermission).where(TenantRolePermission.tenant_id == tenant_id))
    db.execute(delete(TenantRole).where(TenantRole.tenant_id == tenant_id))
    db.execute(delete(ChartOfAccount).where(ChartOfAccount.tenant_id == tenant_id))
    db.execute(delete(Tenant).where(Tenant.public_id == tenant_id))
    db.commit()


def run() -> None:
    _check_python39_strict_syntax()
    run_migrations()
    run_migrations()

    inspector = inspect(engine)
    item_cols = {c["name"] for c in inspector.get_columns("customer_invoice_items")}
    assert "item_notes" in item_cols, f"Kolom item_notes hilang: {item_cols}"

    db = SessionLocal()
    t_a: Dict[str, str] = {}
    t_b: Dict[str, str] = {}
    try:
        t_a = _setup_tenant(db, "A")
        t_b = _setup_tenant(db, "B")

        # Seed existing warehouse stock for Pakan Koi Premium (qty 10)
        wh_a = get_or_create_default_warehouse(db, t_a["tenant_id"], t_a["branch_id"])
        db.add(
            InventoryMovement(
                tenant_id=t_a["tenant_id"],
                branch_id=t_a["branch_id"],
                warehouse_id=wh_a.id,
                item_name="Pakan Koi Premium",
                movement_type="stock_in",
                qty=10,
                unit_cost=Decimal("60000.00"),
                total_cost=Decimal("600000.00"),
                reference_type="stock_in_manual",
                source_module="warehouse",
            )
        )
        db.commit()

        with TestClient(app) as client_a, TestClient(app) as client_b:
            r_a = client_a.post(
                "/api/auth/login",
                json={"identifier": t_a["identifier"], "password": t_a["password"]},
            )
            assert r_a.status_code == 200, r_a.text
            r_b = client_b.post(
                "/api/auth/login",
                json={"identifier": t_b["identifier"], "password": t_b["password"]},
            )
            assert r_b.status_code == 200, r_b.text

            today = utcnow().date()

            # 1. Buat Kuitansi dengan 4 multiple items (2 barang + 1 jasa + 1 lainnya + item_notes opsional)
            # Total = (2*100000) + (1*350000) + (1*250000) + (2*40000) = 200k + 350k + 250k + 80k = 880,000.00
            # DP = 280,000.00 -> Sisa = 600,000.00
            inv1_res = client_a.post(
                "/api/v1/invoices",
                headers=_csrf_headers(client_a),
                json={
                    "customer_name": "Pak Budi Santoso",
                    "customer_whatsapp": "081234567801",
                    "billing_mode": "one_time",
                    "due_date": str(today + timedelta(days=7)),
                    "initial_paid_amount": "280000.00",
                    "payment_method": "transfer",
                    "notes": "Order paket lengkap kolam A",
                    "items": [
                        {
                            "item_name": "Pakan Koi Premium",
                            "item_notes": "Ukuran pellet M 5mm apung",
                            "item_type": "goods",
                            "qty": "2",
                            "unit": "sak",
                            "unit_price": "100000.00",
                        },
                        {
                            "item_name": "Pompa Kolam Inverter",
                            "item_notes": "Garansi 1 tahun toko",
                            "item_type": "goods",
                            "qty": "1",
                            "unit": "unit",
                            "unit_price": "350000.00",
                            "unit_cost": "220000.00",
                        },
                        {
                            "item_name": "Jasa Karantina 14 Hari",
                            "item_notes": "Termasuk probiotik & cek parasit",
                            "item_type": "service",
                            "qty": "1",
                            "unit": "paket",
                            "unit_price": "250000.00",
                        },
                        {
                            "item_name": "Biaya Packing Box Oksigen",
                            "item_notes": "Double plastik aman kirim jauh",
                            "item_type": "other",
                            "qty": "2",
                            "unit": "box",
                            "unit_price": "40000.00",
                        },
                    ],
                },
            )
            assert inv1_res.status_code == 201, inv1_res.text
            inv1 = inv1_res.json()
            assert len(inv1["items"]) == 4
            assert inv1["items"][0]["item_notes"] == "Ukuran pellet M 5mm apung"
            assert inv1["items"][0]["stock_action"] == "deduct_warehouse"
            assert inv1["items"][1]["item_notes"] == "Garansi 1 tahun toko"
            assert inv1["items"][1]["stock_action"] == "created_warehouse_asset"
            assert inv1["items"][2]["item_notes"] == "Termasuk probiotik & cek parasit"
            assert inv1["items"][2]["item_type"] == "service"
            assert inv1["items"][3]["item_notes"] == "Double plastik aman kirim jauh"
            assert inv1["items"][3]["item_type"] == "other"
            assert Decimal(inv1["total_amount"]) == Decimal("880000.00")
            assert Decimal(inv1["paid_amount"]) == Decimal("280000.00")
            assert Decimal(inv1["remaining_amount"]) == Decimal("600000.00")

            # Verify detail endpoint preserves all 4 item_notes
            det_res = client_a.get(f"/api/v1/invoices/{inv1['public_id']}")
            assert det_res.status_code == 200, det_res.text
            assert [it["item_notes"] for it in det_res.json()["items"]] == [
                "Ukuran pellet M 5mm apung",
                "Garansi 1 tahun toko",
                "Termasuk probiotik & cek parasit",
                "Double plastik aman kirim jauh",
            ]

            # 2. Buat Tagihan Rutin yang akan jatuh pada bulan ini (belum tertagih bulan ini)
            in_month_due = date(today.year, today.month, min(28, max(1, today.day)))
            rec_res = client_a.post(
                "/api/v1/invoices",
                headers=_csrf_headers(client_a),
                json={
                    "customer_name": "Bu Sari Koi",
                    "customer_whatsapp": "081234567802",
                    "billing_mode": "recurring",
                    "recurring_frequency": "monthly",
                    "next_run_date": str(in_month_due),
                    "initial_paid_amount": "0.00",
                    "items": [
                        {
                            "item_name": "Jasa Perawatan Kolam Rutin",
                            "item_notes": "Ganti filter & kuras ringan",
                            "item_type": "service",
                            "qty": "1",
                            "unit": "bulan",
                            "unit_price": "400000.00",
                        },
                        {
                            "item_name": "Garam Ikan Grosir",
                            "item_notes": "2 karung 25kg",
                            "item_type": "goods",
                            "qty": "2",
                            "unit": "karung",
                            "unit_price": "50000.00",
                        },
                    ],
                },
            )
            assert rec_res.status_code == 201, rec_res.text

            # Cek Indikator Bulanan sebelum recurring diproses:
            # Belum Tertagih Bulan Ini = 1 jadwal, nominal = 500,000.00
            # Sudah Membayar Bulan Ini = 1 orang (Pak Budi Santoso), Total Dibayar = 280,000.00
            # Total Belum Membayar = 600,000.00 + 500,000.00 = 1,100,000.00
            sum1 = client_a.get("/api/v1/invoices/summary").json()
            assert sum1["unbilled_month_count"] == 1, sum1
            assert Decimal(sum1["unbilled_month_amount"]) == Decimal("500000.00"), sum1
            assert sum1["paid_customers_this_month_count"] == 1, sum1
            assert Decimal(sum1["paid_amount_this_month"]) == Decimal("280000.00"), sum1
            assert Decimal(sum1["unpaid_invoices_amount"]) == Decimal("1100000.00"), sum1

            # 3. Proses tagihan rutin jatuh tempo -> mewarisi item_notes & mengurangi unbilled_month_count -> 0
            proc_res = client_a.post(
                "/api/v1/invoices/process-recurring",
                headers=_csrf_headers(client_a),
                json={"as_of_date": str(in_month_due)},
            )
            assert proc_res.status_code == 200, proc_res.text
            proc_data = proc_res.json()
            assert proc_data["generated_count"] == 1
            child_inv = proc_data["generated_invoices"][0]
            assert child_inv["items"][0]["item_notes"] == "Ganti filter & kuras ringan"
            assert child_inv["items"][1]["item_notes"] == "2 karung 25kg"

            # Bayar tagihan anak milik Bu Sari Koi sebesar Rp 500.000 -> jadi 2 orang sudah bayar bulan ini!
            pay_res = client_a.patch(
                f"/api/v1/invoices/{child_inv['public_id']}/pay",
                headers=_csrf_headers(client_a),
                json={"amount": "500000.00", "payment_method": "cash"},
            )
            assert pay_res.status_code == 200, pay_res.text
            assert pay_res.json()["status"] == "paid"

            sum2 = client_a.get("/api/v1/invoices/summary").json()
            assert sum2["unbilled_month_count"] == 0, sum2
            assert Decimal(sum2["unbilled_month_amount"]) == Decimal("0.00"), sum2
            assert sum2["paid_customers_this_month_count"] == 2, sum2
            assert Decimal(sum2["paid_amount_this_month"]) == Decimal("780000.00"), sum2
            assert Decimal(sum2["unpaid_invoices_amount"]) == Decimal("1100000.00"), sum2

            # 4. Isolasi Tenant B mutlak
            sum_b = client_b.get("/api/v1/invoices/summary").json()
            assert sum_b["total_invoices_count"] == 0
            assert sum_b["unbilled_month_count"] == 0
            assert sum_b["paid_customers_this_month_count"] == 0
            assert client_b.get(f"/api/v1/invoices/{inv1['public_id']}").status_code == 404

        print("VERIFY_TASK_23A_OK")
    finally:
        if t_a.get("tenant_id"):
            _cleanup_tenant(db, t_a["tenant_id"])
        if t_b.get("tenant_id"):
            _cleanup_tenant(db, t_b["tenant_id"])
        db.close()


if __name__ == "__main__":
    run()
