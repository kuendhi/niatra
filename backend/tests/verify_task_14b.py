import sys
import uuid
from datetime import timedelta
from decimal import Decimal
from pathlib import Path
from typing import Dict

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
from app.models.koi_item import KoiItem  # noqa: E402
from app.models.pond_warehouse import PondWarehouse  # noqa: E402
from app.models.refresh_token import RefreshToken  # noqa: E402
from app.models.stock_opname import StockOpnameItem, StockOpnameSession  # noqa: E402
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
        db.execute(delete(StockOpnameItem).where(StockOpnameItem.tenant_id == tenant_public_id))
        db.execute(delete(StockOpnameSession).where(StockOpnameSession.tenant_id == tenant_public_id))
        db.execute(delete(JournalLine).where(JournalLine.tenant_id == tenant_public_id))
        db.execute(delete(JournalEntry).where(JournalEntry.tenant_id == tenant_public_id))
        db.execute(delete(InventoryMovement).where(InventoryMovement.tenant_id == tenant_public_id))
        db.execute(delete(KoiItem).where(KoiItem.tenant_id == tenant_public_id))
        db.execute(delete(PondWarehouse).where(PondWarehouse.tenant_id == tenant_public_id))
        db.execute(delete(TenantSetting).where(TenantSetting.tenant_id == tenant_public_id))
        db.execute(delete(TenantRolePermission).where(TenantRolePermission.tenant_id == tenant_public_id))
        db.execute(delete(TenantRole).where(TenantRole.tenant_id == tenant_public_id))
        db.execute(delete(TenantAddon).where(TenantAddon.tenant_id == tenant_public_id))
        db.execute(delete(ChartOfAccount).where(ChartOfAccount.tenant_id == tenant_public_id))
        db.execute(delete(User).where(User.tenant_id == tenant_public_id))
        db.execute(delete(Branch).where(Branch.tenant_id == tenant_public_id))
        db.execute(delete(Tenant).where(Tenant.public_id == tenant_public_id))
        db.commit()


def _create_tenant(suffix: str, enable_pond: bool) -> Dict[str, str]:
    now = utcnow()
    with SessionLocal() as db:
        tenant = Tenant(
            name=f"Opname Farm {suffix}",
            slug=f"opname-farm-{suffix.lower()}-{uuid.uuid4().hex[:6]}",
            store_slug=f"opname-store-{suffix.lower()}-{uuid.uuid4().hex[:6]}",
            phone_wa="081200001450",
            city="Blitar",
            address="Jl. Opname No. 14B",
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

        roles = ensure_default_roles(db, tenant.public_id)
        seller_role = next(r for r in roles if r.name == "Seller")
        owner_ident = f"owner14b_{suffix.lower()}_{uuid.uuid4().hex[:5]}"
        seller_ident = f"seller14b_{suffix.lower()}_{uuid.uuid4().hex[:5]}"
        pwd = "Password123!"

        db.add(
            User(
                tenant_id=tenant.public_id,
                branch_id=branch.public_id,
                full_name=f"Owner {suffix}",
                identifier=owner_ident,
                password_hash=hash_password(pwd),
                role="owner",
                is_active=True,
            )
        )
        db.add(
            User(
                tenant_id=tenant.public_id,
                branch_id=branch.public_id,
                full_name=f"Seller {suffix}",
                identifier=seller_ident,
                password_hash=hash_password(pwd),
                role="staff",
                custom_role_id=seller_role.id,
                is_active=True,
            )
        )
        ensure_tenant_addons(db, tenant)
        if enable_pond:
            pond_addon = db.execute(
                select(TenantAddon).where(
                    TenantAddon.tenant_id == tenant.public_id,
                    TenantAddon.addon_code == "pond_management",
                )
            ).scalar_one()
            pond_addon.is_enabled = True
        ensure_tenant_coa(db, tenant.public_id)
        default_wh = get_or_create_default_warehouse(db, tenant.public_id, branch.public_id)
        pond = PondWarehouse(
            tenant_id=tenant.public_id,
            branch_id=branch.public_id,
            name="Kolam Opname K1",
            type="KOLAM",
            status="AKTIF",
        )
        db.add(pond)
        db.flush()
        db.commit()
        return {
            "tenant_id": tenant.public_id,
            "branch_id": branch.public_id,
            "owner_ident": owner_ident,
            "seller_ident": seller_ident,
            "password": pwd,
            "default_wh_pub": default_wh.public_id,
            "pond_pub": pond.public_id,
        }


def run() -> None:
    print("== Verify TASK_14B: Halaman Stock Opname Multi-Add-On & Sinkronisasi Keuangan ==")

    # 1. Uji idempoten tabel stock_opname_sessions & stock_opname_items
    run_migrations()
    run_migrations()
    inspector = inspect(engine)
    assert inspector.has_table("stock_opname_sessions"), "Tabel stock_opname_sessions belum ada!"
    assert inspector.has_table("stock_opname_items"), "Tabel stock_opname_items belum ada!"
    print("[PASS] 1. Tabel stock_opname_sessions & stock_opname_items terbentuk idempoten.")

    t_a = _create_tenant("Alpha", enable_pond=True)
    t_b = _create_tenant("Beta", enable_pond=False)

    try:
        with SessionLocal() as db:
            koi_a = KoiItem(
                tenant_id=t_a["tenant_id"],
                branch_id=t_a["branch_id"],
                pond_id=t_a["pond_pub"],
                sku="KOI-14B-01",
                name="Showa Panen K1",
                variety="Showa",
                size_cm=Decimal("40.00"),
                gender="female",
                cost_price=Decimal("200000.00"),
                sell_price=Decimal("450000.00"),
                stock_qty=10,
                status="available",
            )
            db.add(koi_a)
            db.commit()
            koi_a_pub = koi_a.public_id

        with TestClient(app) as client_a, TestClient(app) as client_b, TestClient(app) as client_seller_a:
            for cl, ident, pwd in (
                (client_a, t_a["owner_ident"], t_a["password"]),
                (client_b, t_b["owner_ident"], t_b["password"]),
                (client_seller_a, t_a["seller_ident"], t_a["password"]),
            ):
                r_login = cl.post("/api/auth/login", json={"identifier": ident, "password": pwd})
                assert r_login.status_code == 200, r_login.text

            # Tambahkan stok awal gudang Pelet (5 unit @ 100.000)
            in_res = client_a.post(
                "/api/v1/inventory/stock-in",
                json={
                    "warehouse_public_id": t_a["default_wh_pub"],
                    "item_name": "Pelet Opname 10kg",
                    "movement_type": "stock_in",
                    "qty": 5,
                    "unit_cost": "100000.00",
                    "credit_account_code": "1101",
                    "source_module": "warehouse",
                    "source_ref_id": "wh-pelet-opname",
                },
                headers=_csrf_headers(client_a),
            )
            assert in_res.status_code == 201, in_res.text

            # 2. Cek endpoint /sources
            src_a = client_a.get("/api/v1/stock-opname/sources")
            assert src_a.status_code == 200, src_a.text
            src_json = src_a.json()
            mod_codes = {s["code"] for s in src_json["sources"]}
            assert "warehouse" in mod_codes
            assert "pond_cultivation" in mod_codes
            pelet_src = next(i for i in src_json["items"] if i["item_name"] == "Pelet Opname 10kg")
            showa_src = next(i for i in src_json["items"] if i["item_name"] == "Showa Panen K1")
            assert Decimal(pelet_src["system_qty"]) == Decimal("5.00")
            assert Decimal(showa_src["system_qty"]) == Decimal("10.00")
            assert showa_src["source_module"] == "pond_cultivation"

            # Masking HPP untuk Seller
            src_seller = client_seller_a.get("/api/v1/stock-opname/sources").json()
            assert src_seller["can_view_cost"] is False
            assert all(i["unit_cost"] is None for i in src_seller["items"])
            print("[PASS] 2. Endpoint /sources menampilkan gudang + add-on aktif & masking HPP Seller.")

            # 3. Simpan Stock Opname Gudang: selisih kurang (5 -> 3, susut 2 @ 100rb = -200rb)
            op_wh = client_a.post(
                "/api/v1/stock-opname",
                json={
                    "source_module": "warehouse",
                    "notes": "Cek fisik pelet gudang",
                    "items": [
                        {
                            "item_name": "Pelet Opname 10kg",
                            "source_ref_id": "wh-pelet-opname",
                            "warehouse_public_id": t_a["default_wh_pub"],
                            "physical_qty": "3.00",
                            "reason": "susut",
                        }
                    ],
                },
                headers=_csrf_headers(client_a),
            )
            assert op_wh.status_code == 201, op_wh.text
            op_wh_json = op_wh.json()
            assert Decimal(op_wh_json["items"][0]["system_qty"]) == Decimal("5.00")
            assert Decimal(op_wh_json["items"][0]["diff_qty"]) == Decimal("-2.00")
            assert Decimal(op_wh_json["total_discrepancy_value"]) == Decimal("-200000.00")
            assert op_wh_json["journal_entry_id"] is not None

            # 4. Simpan Stock Opname Add-On Kolam: selisih lebih (10 -> 12, lebih 2 @ 200rb = +400rb)
            op_pond = client_a.post(
                "/api/v1/stock-opname",
                json={
                    "source_module": "pond_cultivation",
                    "notes": "Cek panen kolam K1",
                    "items": [
                        {
                            "item_name": "Showa Panen K1",
                            "koi_item_public_id": koi_a_pub,
                            "warehouse_public_id": t_a["pond_pub"],
                            "physical_qty": "12.00",
                            "reason": "lebih_hitung",
                        }
                    ],
                },
                headers=_csrf_headers(client_a),
            )
            assert op_pond.status_code == 201, op_pond.text
            op_pond_json = op_pond.json()
            assert Decimal(op_pond_json["items"][0]["system_qty"]) == Decimal("10.00")
            assert Decimal(op_pond_json["items"][0]["diff_qty"]) == Decimal("2.00")
            assert Decimal(op_pond_json["total_discrepancy_value"]) == Decimal("400000.00")
            assert op_pond_json["journal_entry_id"] is not None
            print("[PASS] 3. Stock Opname gudang (kurang) & kolam (lebih) tersimpan presisi Decimal.")

            # 5. Verifikasi stok sistem benar-benar terbarui (Pelet=3, Showa=12)
            src_after = client_a.get("/api/v1/stock-opname/sources").json()["items"]
            pelet_after = next(i for i in src_after if i["item_name"] == "Pelet Opname 10kg")
            showa_after = next(i for i in src_after if i["item_name"] == "Showa Panen K1")
            assert Decimal(pelet_after["system_qty"]) == Decimal("3.00")
            assert Decimal(showa_after["system_qty"]) == Decimal("12.00")
            print("[PASS] 4. Stok sistem di gudang & katalog kolam otomatis tersinkronisasi.")

            # 6. Verifikasi Laba Rugi & Neraca SAK seimbang akibat penyesuaian opname
            pl = client_a.get("/api/v1/reports/profit-loss").json()
            bs = client_a.get("/api/v1/reports/balance-sheet").json()
            assert Decimal(pl["total_revenue"]) == Decimal("400000.00"), pl
            assert Decimal(pl["total_expenses"]) == Decimal("200000.00"), pl
            assert Decimal(pl["net_profit"]) == Decimal("200000.00"), pl
            assert bs["is_balanced"] is True
            print("[PASS] 5. Laporan Laba Rugi & Neraca SAK tersinkron & seimbang 100%.")

            # 7. Verifikasi riwayat, detail, masking Seller, & isolasi Tenant B
            hist_a = client_a.get("/api/v1/stock-opname").json()
            assert hist_a["total"] == 2
            det_a = client_a.get(f"/api/v1/stock-opname/{op_wh_json['public_id']}")
            assert det_a.status_code == 200

            hist_seller = client_seller_a.get("/api/v1/stock-opname").json()
            assert hist_seller["can_view_cost"] is False
            assert hist_seller["items"][0]["total_discrepancy_value"] is None

            hist_b = client_b.get("/api/v1/stock-opname").json()
            assert hist_b["total"] == 0
            det_cross = client_b.get(f"/api/v1/stock-opname/{op_wh_json['public_id']}")
            assert det_cross.status_code == 404
            print("[PASS] 6. Riwayat Stock Opname, masking Seller, & isolasi anti-IDOR antar tenant lulus.")

    finally:
        _cleanup_tenant(t_a["tenant_id"])
        _cleanup_tenant(t_b["tenant_id"])

    print("SELURUH VERIFIKASI TASK_14B BERHASIL 100%.")


if __name__ == "__main__":
    run()
