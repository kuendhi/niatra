import os
import sys
import uuid
from datetime import datetime, timedelta, timezone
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
from app.models.core_operations import (  # noqa: E402
    InventoryMovement,
    OperationalExpense,
    OperationalIncome,
    SalesItem,
    SalesTransaction,
)
from app.models.koi_item import KoiItem  # noqa: E402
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
        db.execute(delete(JournalLine).where(JournalLine.tenant_id == tenant_public_id))
        db.execute(delete(JournalEntry).where(JournalEntry.tenant_id == tenant_public_id))
        db.execute(delete(SalesItem).where(SalesItem.tenant_id == tenant_public_id))
        db.execute(delete(SalesTransaction).where(SalesTransaction.tenant_id == tenant_public_id))
        db.execute(delete(OperationalIncome).where(OperationalIncome.tenant_id == tenant_public_id))
        db.execute(delete(OperationalExpense).where(OperationalExpense.tenant_id == tenant_public_id))
        db.execute(delete(InventoryMovement).where(InventoryMovement.tenant_id == tenant_public_id))
        db.execute(delete(KoiItem).where(KoiItem.tenant_id == tenant_public_id))
        db.execute(delete(PondWarehouse).where(PondWarehouse.tenant_id == tenant_public_id))
        db.execute(delete(PaymentAccount).where(PaymentAccount.tenant_id == tenant_public_id))
        db.execute(delete(TenantSetting).where(TenantSetting.tenant_id == tenant_public_id))
        db.execute(delete(TenantRolePermission).where(TenantRolePermission.tenant_id == tenant_public_id))
        db.execute(delete(TenantRole).where(TenantRole.tenant_id == tenant_public_id))
        db.execute(delete(TenantAddon).where(TenantAddon.tenant_id == tenant_public_id))
        db.execute(delete(ChartOfAccount).where(ChartOfAccount.tenant_id == tenant_public_id))
        db.execute(delete(User).where(User.tenant_id == tenant_public_id))
        db.execute(delete(Branch).where(Branch.tenant_id == tenant_public_id))
        db.execute(delete(Tenant).where(Tenant.public_id == tenant_public_id))
        db.commit()


def _create_test_tenant(suffix: str, enable_pond_addon: bool) -> Dict[str, str]:
    now = utcnow()
    with SessionLocal() as db:
        tenant = Tenant(
            name=f"Farm Bridge {suffix}",
            slug=f"farm-bridge-{suffix.lower()}-{uuid.uuid4().hex[:6]}",
            store_slug=f"store-bridge-{suffix.lower()}-{uuid.uuid4().hex[:6]}",
            phone_wa="081200001400",
            city="Blitar",
            address="Jl. Koi Kolam No. 14",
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

        owner_ident = f"owner14a_{suffix.lower()}_{uuid.uuid4().hex[:5]}"
        seller_ident = f"seller14a_{suffix.lower()}_{uuid.uuid4().hex[:5]}"
        pwd = "Password123!"

        roles = ensure_default_roles(db, tenant.public_id)
        seller_role = next(r for r in roles if r.name == "Seller")

        owner = User(
            tenant_id=tenant.public_id,
            branch_id=branch.public_id,
            full_name=f"Owner {suffix}",
            identifier=owner_ident,
            password_hash=hash_password(pwd),
            role="owner",
            is_active=True,
        )
        seller = User(
            tenant_id=tenant.public_id,
            branch_id=branch.public_id,
            full_name=f"Seller {suffix}",
            identifier=seller_ident,
            password_hash=hash_password(pwd),
            role="staff",
            custom_role_id=seller_role.id,
            is_active=True,
        )
        db.add(owner)
        db.add(seller)
        ensure_tenant_addons(db, tenant)
        if enable_pond_addon:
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
            name="Kolam Panen B1",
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
    print("== Verify TASK_14A: Registry Core Add-On, Deteksi Stok & Koneksi Keuangan ==")

    # 1. Uji migrasi idempoten 2x berturut-turut
    run_migrations()
    run_migrations()
    inspector = inspect(engine)
    for table_name in (
        "sales_items",
        "operational_incomes",
        "operational_expenses",
        "inventory_movements",
    ):
        cols = {c["name"] for c in inspector.get_columns(table_name)}
        assert "source_module" in cols, f"Kolom source_module hilang di {table_name}"
        assert "source_ref_id" in cols, f"Kolom source_ref_id hilang di {table_name}"
    print("[PASS] 1. Kolom source_module & source_ref_id idempoten pada 4 tabel transaksi/stok.")

    t_a = _create_test_tenant("Alpha", enable_pond_addon=True)
    t_b = _create_test_tenant("Beta", enable_pond_addon=False)

    try:
        # Siapkan stok untuk Tenant A & Tenant B
        with SessionLocal() as db:
            koi_a = KoiItem(
                tenant_id=t_a["tenant_id"],
                branch_id=t_a["branch_id"],
                pond_id=t_a["pond_pub"],
                sku="KOI-14A-01",
                name="Kohaku Super Panen A",
                variety="Kohaku",
                size_cm=Decimal("42.00"),
                gender="female",
                cost_price=Decimal("200000.00"),
                sell_price=Decimal("450000.00"),
                stock_qty=5,
                status="available",
            )
            koi_b = KoiItem(
                tenant_id=t_b["tenant_id"],
                branch_id=t_b["branch_id"],
                pond_id=t_b["pond_pub"],
                sku="KOI-14B-99",
                name="Kohaku Rahasia Tenant B",
                variety="Kohaku",
                size_cm=Decimal("50.00"),
                gender="male",
                cost_price=Decimal("999000.00"),
                sell_price=Decimal("1999000.00"),
                stock_qty=3,
                status="available",
            )
            db.add(koi_a)
            db.add(koi_b)
            db.commit()
            koi_a_pub = koi_a.public_id

        with TestClient(app) as client_a, TestClient(app) as client_b, TestClient(app) as client_seller_a:
            # Login Owner A, Owner B, Seller A
            for cl, info_ident, info_pwd in (
                (client_a, t_a["owner_ident"], t_a["password"]),
                (client_b, t_b["owner_ident"], t_b["password"]),
                (client_seller_a, t_a["seller_ident"], t_a["password"]),
            ):
                r_login = cl.post(
                    "/api/auth/login",
                    json={"identifier": info_ident, "password": info_pwd},
                )
                assert r_login.status_code == 200, f"Login gagal: {r_login.text}"

            # 2. Cek Registry Core Add-On
            reg_a = client_a.get("/api/v1/addons/registry")
            assert reg_a.status_code == 200, reg_a.text
            reg_a_json = reg_a.json()
            assert "core" in reg_a_json["active_modules"]
            assert "warehouse" in reg_a_json["active_modules"]
            assert "pond_cultivation" in reg_a_json["active_modules"]

            reg_b = client_b.get("/api/v1/addons/registry")
            assert reg_b.status_code == 200
            reg_b_json = reg_b.json()
            assert reg_b_json["active_modules"] == ["core", "warehouse"], reg_b_json
            print("[PASS] 2. Registry kontrak Core Add-On aktif sesuai entitlement tenant.")

            # 3. Tambah stok gudang non-katalog di Tenant A via endpoint stock-in
            res_in = client_a.post(
                "/api/v1/inventory/stock-in",
                json={
                    "warehouse_public_id": t_a["default_wh_pub"],
                    "item_name": "Pelet Super 10kg",
                    "movement_type": "stock_in",
                    "qty": 6,
                    "unit_cost": "120000.00",
                    "credit_account_code": "1101",
                    "source_module": "warehouse",
                    "source_ref_id": "po-pelet-001",
                },
                headers=_csrf_headers(client_a),
            )
            assert res_in.status_code == 201, res_in.text
            assert res_in.json()["source_module"] == "warehouse"
            print("[PASS] 3. Stok masuk gudang menyimpan penanda asal sumber & menjurnal 1104/1101.")

            # 4. Uji stock-lookup isolasi tenant & masking HPP untuk Seller
            lk_koi = client_a.get("/api/v1/inventory/stock-lookup?q=Kohaku")
            assert lk_koi.status_code == 200, lk_koi.text
            lk_koi_items = lk_koi.json()["items"]
            assert len(lk_koi_items) == 1
            assert lk_koi_items[0]["item_name"] == "Kohaku Super Panen A"
            assert lk_koi_items[0]["available_qty"] == 5
            assert lk_koi_items[0]["source_module"] == "pond_cultivation"
            assert Decimal(lk_koi_items[0]["unit_cost"]) == Decimal("200000.00")

            lk_seller = client_seller_a.get("/api/v1/inventory/stock-lookup?q=Kohaku")
            assert lk_seller.status_code == 200
            assert lk_seller.json()["can_view_cost"] is False
            assert lk_seller.json()["items"][0]["unit_cost"] is None

            lk_pelet = client_a.get("/api/v1/inventory/stock-lookup?q=Pelet")
            assert lk_pelet.status_code == 200
            assert len(lk_pelet.json()["items"]) == 1
            assert lk_pelet.json()["items"][0]["available_qty"] == 6
            assert lk_pelet.json()["items"][0]["stock_source"] == "warehouse_stock"

            # Pastikan Tenant B tidak pernah melihat Pelet atau Kohaku milik Tenant A
            lk_b = client_b.get("/api/v1/inventory/stock-lookup?q=Pelet")
            assert lk_b.status_code == 200
            assert lk_b.json()["items"] == []
            print("[PASS] 4. Stock-lookup mendeteksi hasil panen & gudang + isolasi tenant + masking HPP.")

            # 5. Penjualan POS mengambil stok gudang existing (`use_existing_stock=True`) -> kurangi stok, NO auto_in ganda
            sale_res = client_a.post(
                "/api/v1/pos/sales",
                json={
                    "client_request_id": str(uuid.uuid4()),
                    "customer_name": "Pembeli Stok Gudang",
                    "payment_method": "cash",
                    "paid_amount": "400000.00",
                    "items": [
                        {
                            "source_mode": "direct",
                            "warehouse_public_id": t_a["default_wh_pub"],
                            "item_name": "Pelet Super 10kg",
                            "qty": 2,
                            "unit_hpp": "120000.00",
                            "unit_price": "200000.00",
                            "source_module": "warehouse",
                            "source_ref_id": "po-pelet-001",
                            "use_existing_stock": True,
                        }
                    ],
                },
                headers=_csrf_headers(client_a),
            )
            assert sale_res.status_code == 201, sale_res.text
            sale_item = sale_res.json()["items"][0]
            assert sale_item["source_module"] == "warehouse"
            assert sale_item["source_ref_id"] == "po-pelet-001"

            # Sisa Pelet wajib turun 6 -> 4!
            lk_pelet_after_sale = client_a.get("/api/v1/inventory/stock-lookup?q=Pelet").json()["items"][0]
            assert lk_pelet_after_sale["available_qty"] == 4, lk_pelet_after_sale
            print("[PASS] 5. Penjualan POS ambil stok gudang menurunkan sisa stok (6 -> 4) & tandai asal sumber.")

            # 6. Pengeluaran mengambil stok gudang (`use_existing_stock=True`) -> kurangi stok 4 -> 3, Debit 6102 / Kredit 1104
            exp_res = client_a.post(
                "/api/v1/finance/expenses",
                json={
                    "client_request_id": str(uuid.uuid4()),
                    "category_account_code": "6102",
                    "title": "Pelet Super 10kg",
                    "amount": "120000.00",
                    "payment_method": "cash",
                    "source_module": "warehouse",
                    "source_ref_id": "po-pelet-001",
                    "use_existing_stock": True,
                    "stock_item_name": "Pelet Super 10kg",
                    "stock_qty": 1,
                    "warehouse_public_id": t_a["default_wh_pub"],
                },
                headers=_csrf_headers(client_a),
            )
            assert exp_res.status_code == 201, exp_res.text
            assert exp_res.json()["source_module"] == "warehouse"
            lk_pelet_after_exp = client_a.get("/api/v1/inventory/stock-lookup?q=Pelet").json()["items"][0]
            assert lk_pelet_after_exp["available_qty"] == 3, lk_pelet_after_exp
            print("[PASS] 6. Pengeluaran ambil stok gudang menurunkan sisa stok (4 -> 3) & terjurnal ke Beban SAK.")

            # 7. Pemasukan Non-POS mengambil hasil panen kolam (`koi_item_public_id`) -> kurangi stok 5 -> 4 + HPP
            inc_res = client_a.post(
                "/api/v1/finance/incomes",
                json={
                    "client_request_id": str(uuid.uuid4()),
                    "category_account_code": "4105",
                    "title": "Kohaku Super Panen A",
                    "amount": "450000.00",
                    "payment_method": "transfer",
                    "source_module": "pond_cultivation",
                    "source_ref_id": f"koi:{koi_a_pub}",
                    "use_existing_stock": True,
                    "stock_item_name": "Kohaku Super Panen A",
                    "stock_qty": 1,
                    "koi_item_public_id": koi_a_pub,
                    "warehouse_public_id": t_a["pond_pub"],
                },
                headers=_csrf_headers(client_a),
            )
            assert inc_res.status_code == 201, inc_res.text
            assert inc_res.json()["source_module"] == "pond_cultivation"
            lk_koi_after_inc = client_a.get("/api/v1/inventory/stock-lookup?q=Kohaku").json()["items"][0]
            assert lk_koi_after_inc["available_qty"] == 4, lk_koi_after_inc
            print("[PASS] 7. Pemasukan Non-POS ambil stok panen menurunkan stok (5 -> 4) & menjurnal HPP 5101/1104.")

            # 8. Verifikasi seluruh Jurnal SAK Tenant A seimbang & terhubung ke Laba Rugi / Neraca
            with SessionLocal() as db:
                entries = (
                    db.execute(
                        select(JournalEntry).where(JournalEntry.tenant_id == t_a["tenant_id"])
                    )
                    .scalars()
                    .all()
                )
                assert len(entries) >= 4
                for ent in entries:
                    assert ent.total_debit == ent.total_credit, f"Jurnal tidak seimbang: {ent.entry_number}"
                    assert ent.total_debit > Decimal("0.00")

            pl_res = client_a.get("/api/v1/reports/profit-loss")
            assert pl_res.status_code == 200, pl_res.text
            pl_json = pl_res.json()
            assert Decimal(pl_json["total_revenue"]) == Decimal("850000.00"), pl_json
            assert Decimal(pl_json["total_cogs"]) == Decimal("440000.00"), pl_json
            assert Decimal(pl_json["total_expenses"]) == Decimal("120000.00"), pl_json
            bs_res = client_a.get("/api/v1/reports/balance-sheet")
            assert bs_res.status_code == 200
            assert bs_res.json()["is_balanced"] is True
            print("[PASS] 8. Seluruh jurnal SAK seimbang & laporan Laba Rugi + Neraca sinkron presisi Decimal.")

            # 9. Uji pengaman stok tidak cukup -> HTTP 400
            over_res = client_a.post(
                "/api/v1/finance/expenses",
                json={
                    "client_request_id": str(uuid.uuid4()),
                    "category_account_code": "6102",
                    "title": "Pelet Super 10kg",
                    "amount": "1200000.00",
                    "payment_method": "cash",
                    "use_existing_stock": True,
                    "stock_item_name": "Pelet Super 10kg",
                    "stock_qty": 99,
                    "warehouse_public_id": t_a["default_wh_pub"],
                },
                headers=_csrf_headers(client_a),
            )
            assert over_res.status_code == 400, over_res.text
            print("[PASS] 9. Penolakan otomatis saat jumlah ambil melebihi sisa stok gudang.")

    finally:
        _cleanup_tenant(t_a["tenant_id"])
        _cleanup_tenant(t_b["tenant_id"])

    print("SELURUH VERIFIKASI TASK_14A BERHASIL 100%.")


if __name__ == "__main__":
    run()
