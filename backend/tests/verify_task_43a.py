import ast
import sys
import uuid
from datetime import timedelta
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
from app.models.core_operations import InventoryMovement, SalesItem, SalesTransaction  # noqa: E402
from app.models.customer_recurring import Customer  # noqa: E402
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


def _check_python39_strict() -> None:
    targets: List[Path] = [
        BACKEND_DIR / "app" / "models" / "core_operations.py",
        BACKEND_DIR / "app" / "models" / "master_item.py",
        BACKEND_DIR / "app" / "core" / "init_db.py",
        BACKEND_DIR / "app" / "schemas" / "pos_schema.py",
        BACKEND_DIR / "app" / "schemas" / "master_item_schema.py",
        BACKEND_DIR / "app" / "schemas" / "marketplace_schema.py",
        BACKEND_DIR / "app" / "services" / "accounting_service.py",
        BACKEND_DIR / "app" / "controllers" / "pos_controller.py",
        BACKEND_DIR / "app" / "controllers" / "master_item_controller.py",
        BACKEND_DIR / "app" / "controllers" / "marketplace_public_controller.py",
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


def main() -> None:
    _check_python39_strict()
    print("[PASS] 1. Strict Python 3.9 syntax & typing check lulus")

    # Uji idempotensi migrasi 2x beruntun
    run_migrations()
    run_migrations()
    insp = inspect(engine)
    im_cols = {c["name"] for c in insp.get_columns("inventory_movements")}
    mi_cols = {c["name"] for c in insp.get_columns("master_items")}
    assert "is_listed_online" in im_cols, "Kolom is_listed_online hilang di inventory_movements"
    assert "is_listed_online" in mi_cols, "Kolom is_listed_online hilang di master_items"
    print("[PASS] 2. Migrasi idempoten & kolom is_listed_online aktif")

    tag = uuid.uuid4().hex[:8]
    email_a = f"mkt43a_{tag}@niatra.local"
    email_b = f"mkt43b_{tag}@niatra.local"
    pin_plain = "654321"
    created_tenant_ids: List[str] = []

    try:
        with SessionLocal() as db:
            for suffix, email, farm in (
                ("A", email_a, f"Farm 43A {tag}"),
                ("B", email_b, f"Farm 43B {tag}"),
            ):
                t = Tenant(
                    name=farm,
                    slug=f"farm-43{suffix.lower()}-{tag}",
                    store_slug=f"store-43{suffix.lower()}-{tag}",
                    city="Blitar" if suffix == "A" else "Kediri",
                    store_city="Blitar" if suffix == "A" else "Kediri",
                    phone_wa="081234567890",
                    store_whatsapp="081234567890",
                    is_public_marketplace=False,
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
                ensure_tenant_addons(db, t)
                ensure_default_roles(db, t.public_id)
                ensure_tenant_coa(db, t.public_id)
                get_or_create_default_warehouse(db, t.public_id, br.public_id)
            db.commit()

        client_a = TestClient(app)
        client_b = TestClient(app)
        anon = TestClient(app)

        for cl, ident in ((client_a, email_a), (client_b, email_b)):
            res = cl.post("/api/auth/login", json={"identifier": ident, "password": pin_plain})
            assert res.status_code == 200, f"Login gagal: {res.status_code} {res.text}"

        # 3. Tambah item Gudang (default tampil=True), POS direct sale (default=True & explicit False), Master Barang (default=True)
        wh_item_name = f"Pelet Koi Prima {tag}"
        r_stock = client_a.post(
            "/api/v1/inventory/stock-in",
            json={
                "item_name": wh_item_name,
                "movement_type": "stock_in",
                "qty": 5,
                "unit_cost": "20000.00",
                "credit_account_code": "3102",
            },
            headers=_csrf_headers(client_a),
        )
        assert r_stock.status_code == 201, r_stock.text
        stock_data = r_stock.json()
        assert stock_data["is_listed_online"] is True, stock_data
        assert stock_data["effective_marketplace_visible"] is False, stock_data
        wh_mov_id = stock_data["public_id"]

        direct_on_name = f"Koi Kohaku Direct {tag}"
        direct_off_name = f"Koi Showa Hidden {tag}"
        r_pos = client_a.post(
            "/api/v1/pos/sales",
            json={
                "client_request_id": str(uuid.uuid4()),
                "customer_name": "Pembeli Direct",
                "payment_method": "cash",
                "discount_amount": "0.00",
                "shipping_fee": "0.00",
                "packing_fee": "0.00",
                "items": [
                    {
                        "source_mode": "direct",
                        "item_name": direct_on_name,
                        "qty": 1,
                        "unit_hpp": "100000.00",
                        "unit_price": "250000.00",
                    },
                    {
                        "source_mode": "direct",
                        "item_name": direct_off_name,
                        "qty": 1,
                        "unit_hpp": "100000.00",
                        "unit_price": "280000.00",
                        "is_listed_online": False,
                    },
                ],
            },
            headers=_csrf_headers(client_a),
        )
        assert r_pos.status_code == 201, r_pos.text

        master_name = f"Filter Kolam Pro {tag}"
        r_master = client_a.post(
            "/api/v1/master-items",
            json={
                "name": master_name,
                "category": "Peralatan",
                "unit_label": "unit",
                "default_cost_price": "80000.00",
                "default_sell_price": "150000.00",
                "default_stock_qty": 3,
            },
            headers=_csrf_headers(client_a),
        )
        assert r_master.status_code == 201, r_master.text
        master_data = r_master.json()
        assert master_data["is_listed_online"] is True, master_data
        assert master_data["effective_marketplace_visible"] is False, master_data
        master_id = master_data["public_id"]

        r_mov_list = client_a.get("/api/v1/inventory/movements")
        assert r_mov_list.status_code == 200, r_mov_list.text
        mov_payload = r_mov_list.json()
        assert mov_payload["outlet_is_public_marketplace"] is False
        mov_by_name = {m["item_name"]: m for m in mov_payload["items"] if m["movement_type"] == "auto_in"}
        assert mov_by_name[direct_on_name]["is_listed_online"] is True
        assert mov_by_name[direct_on_name]["effective_marketplace_visible"] is False
        assert mov_by_name[direct_off_name]["is_listed_online"] is False
        assert mov_by_name[direct_off_name]["effective_marketplace_visible"] is False
        print("[PASS] 3. Default tampil=True pada input gudang, POS/Wizard direct, & Master Barang")

        # 4. Hierarki Lapis 1 OFF -> 0 item muncul di publik meskipun flag item=True
        pub_off = anon.get(f"/api/public/marketplace/items?q={tag}")
        assert pub_off.status_code == 200 and pub_off.json()["total"] == 0, pub_off.json()
        assert anon.get(f"/api/public/marketplace/items/{wh_mov_id}").status_code == 404
        assert anon.get(f"/api/public/marketplace/items/{master_id}").status_code == 404
        print("[PASS] 4. Outlet/Vendor OFF menahan semua item (0 item tampil di marketplace publik)")

        # 5. Nyalakan Outlet/Vendor Marketplace -> hanya item flag=True yang muncul + nol kebocoran HPP
        r_on = client_a.put(
            "/api/v1/settings/profile",
            json={"is_public_marketplace": True},
            headers=_csrf_headers(client_a),
        )
        assert r_on.status_code == 200 and r_on.json()["is_public_marketplace"] is True

        pub_on = anon.get(f"/api/public/marketplace/items?q={tag}&page_size=48")
        assert pub_on.status_code == 200, pub_on.text
        pub_items = pub_on.json()["items"]
        pub_names = {it["name"] for it in pub_items}
        assert wh_item_name in pub_names, pub_names
        assert direct_on_name in pub_names, pub_names
        assert master_name in pub_names, pub_names
        assert direct_off_name not in pub_names, f"Item flag=False bocor ke publik: {pub_names}"

        # Cek harga jual POS & tidak ada HPP/cost_price/tenant_id
        direct_pub = next(it for it in pub_items if it["name"] == direct_on_name)
        assert Decimal(str(direct_pub["sell_price"])) == Decimal("250000.00"), direct_pub
        for it in pub_items:
            for forbidden in ("cost_price", "unit_cost", "unit_hpp", "default_cost_price", "tenant_id", "branch_id", "id"):
                assert forbidden not in it, f"Field privat '{forbidden}' bocor ke marketplace publik!"
        print("[PASS] 5. Outlet ON menayangkan item flag=True tanpa kebocoran HPP/tenant_id")

        # 6. Toggle sembunyikan & tampilkan ulang per item + cek Cross-Tenant IDOR
        r_hide_wh = client_a.patch(
            f"/api/v1/inventory/movements/{wh_mov_id}/marketplace",
            json={"is_listed_online": False},
            headers=_csrf_headers(client_a),
        )
        assert r_hide_wh.status_code == 200
        assert r_hide_wh.json()["is_listed_online"] is False
        assert r_hide_wh.json()["effective_marketplace_visible"] is False
        assert anon.get(f"/api/public/marketplace/items/{wh_mov_id}").status_code == 404

        r_hide_master = client_a.patch(
            f"/api/v1/master-items/{master_id}/marketplace",
            json={"is_listed_online": False},
            headers=_csrf_headers(client_a),
        )
        assert r_hide_master.status_code == 200
        assert r_hide_master.json()["is_listed_online"] is False
        assert anon.get(f"/api/public/marketplace/items/{master_id}").status_code == 404

        # Cross-tenant IDOR Tenant B harus 404
        assert (
            client_b.patch(
                f"/api/v1/inventory/movements/{wh_mov_id}/marketplace",
                json={"is_listed_online": True},
                headers=_csrf_headers(client_b),
            ).status_code
            == 404
        )
        assert (
            client_b.patch(
                f"/api/v1/master-items/{master_id}/marketplace",
                json={"is_listed_online": True},
                headers=_csrf_headers(client_b),
            ).status_code
            == 404
        )

        # Nyalakan kembali wh_mov_id -> muncul lagi
        r_show_wh = client_a.patch(
            f"/api/v1/inventory/movements/{wh_mov_id}/marketplace",
            json={"is_listed_online": True},
            headers=_csrf_headers(client_a),
        )
        assert r_show_wh.status_code == 200 and r_show_wh.json()["effective_marketplace_visible"] is True
        assert anon.get(f"/api/public/marketplace/items/{wh_mov_id}").status_code == 200

        # Matikan kembali Outlet A -> semua hilang otomatis
        r_off_again = client_a.patch(
            "/api/v1/tenant/marketplace-settings",
            json={"is_public_marketplace": False},
            headers=_csrf_headers(client_a),
        )
        assert r_off_again.status_code == 200 and r_off_again.json()["is_public_marketplace"] is False
        pub_off_2 = anon.get(f"/api/public/marketplace/items?q={tag}")
        assert pub_off_2.status_code == 200 and pub_off_2.json()["total"] == 0, pub_off_2.json()
        print("[PASS] 6. Toggle item, isolasi tenant_id (404 IDOR), & hierarki outlet OFF lulus 100%")

    finally:
        with SessionLocal() as db:
            if created_tenant_ids:
                db.execute(delete(JournalLine).where(JournalLine.tenant_id.in_(created_tenant_ids)))
                db.execute(delete(JournalEntry).where(JournalEntry.tenant_id.in_(created_tenant_ids)))
                db.execute(delete(SalesItem).where(SalesItem.tenant_id.in_(created_tenant_ids)))
                db.execute(delete(SalesTransaction).where(SalesTransaction.tenant_id.in_(created_tenant_ids)))
                db.execute(delete(InventoryMovement).where(InventoryMovement.tenant_id.in_(created_tenant_ids)))
                db.execute(delete(MasterItem).where(MasterItem.tenant_id.in_(created_tenant_ids)))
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
