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
from app.core.init_db import init_db  # noqa: E402
from app.main import app  # noqa: E402
from app.models.accounting import ChartOfAccount, JournalEntry, JournalLine  # noqa: E402
from app.models.audit_log import AuditLog  # noqa: E402
from app.models.branch import Branch  # noqa: E402
from app.models.core_operations import InventoryMovement, SalesItem, SalesTransaction  # noqa: E402
from app.models.customer_recurring import Customer  # noqa: E402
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
from app.services.barcode_service import detect_barcode_format  # noqa: E402
from app.services.entitlement_service import ensure_default_roles, ensure_tenant_addons  # noqa: E402
from app.services.inventory_service import get_or_create_default_warehouse  # noqa: E402
from app.services.master_item_import_service import normalize_item_name  # noqa: E402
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
        db.execute(delete(JournalLine).where(JournalLine.tenant_id == tenant_pub))
        db.execute(delete(JournalEntry).where(JournalEntry.tenant_id == tenant_pub))
        db.execute(delete(SalesItem).where(SalesItem.tenant_id == tenant_pub))
        db.execute(delete(SalesTransaction).where(SalesTransaction.tenant_id == tenant_pub))
        db.execute(delete(InventoryMovement).where(InventoryMovement.tenant_id == tenant_pub))
        db.execute(delete(KoiItem).where(KoiItem.tenant_id == tenant_pub))
        db.execute(delete(MasterItem).where(MasterItem.tenant_id == tenant_pub))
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
    pin_code = "135792"
    with SessionLocal() as db:
        tenant = Tenant(
            name=f"Barcode 32B {suffix}",
            slug=f"bc32b-{suffix.lower()}-{uuid.uuid4().hex[:6]}",
            store_slug=f"bc32b-store-{suffix.lower()}-{uuid.uuid4().hex[:6]}",
            phone_wa="081234563232",
            city="Blitar",
            address="Jl. Koi 32B",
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
        owner_ident = f"owner32b_{suffix.lower()}_{uuid.uuid4().hex[:5]}@niatra.test"
        seller_ident = f"seller32b_{suffix.lower()}_{uuid.uuid4().hex[:5]}@niatra.test"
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
        db.add(
            User(
                tenant_id=tenant.public_id,
                branch_id=branch.public_id,
                full_name=f"Seller {suffix}",
                identifier=seller_ident,
                password_hash=hash_password(pin_code),
                pin_hash=hash_password(pin_code),
                role="staff",
                custom_role_id=seller_role.id,
                is_active=True,
            )
        )
        ensure_tenant_coa(db, tenant.public_id)
        ensure_tenant_addons(db, tenant)
        wh = get_or_create_default_warehouse(db, tenant.public_id, branch.public_id)
        db.commit()
        return {
            "tenant_id": tenant.public_id,
            "branch_id": branch.public_id,
            "wh_id": str(wh.id),
            "owner_ident": owner_ident,
            "seller_ident": seller_ident,
            "pin": pin_code,
        }


def run() -> None:
    print("== Verify TASK_32B_REVISI: Warehouse Barcode Icon, POS Barcode Lookup, Duplicate Picker & Tenant Isolation ==")
    init_db()

    # 1. Cek schema & format auto-detection
    insp = inspect(engine)
    m_cols = {c["name"] for c in insp.get_columns("master_items")}
    k_cols = {c["name"] for c in insp.get_columns("koi_items")}
    assert "barcode" in m_cols and "barcode_format" in m_cols, f"Kolom master_items kurang: {m_cols}"
    assert "barcode" in k_cols and "barcode_format" in k_cols, f"Kolom koi_items kurang: {k_cols}"
    assert detect_barcode_format("8991234567892") == "EAN-13"
    assert detect_barcode_format("12345670") == "EAN-8"
    assert detect_barcode_format("036000291452") == "UPC-A"
    assert detect_barcode_format("KOI-SHW-42") == "CODE-128"
    assert detect_barcode_format("https://nuhago.id/niatra/koi/123") == "QR"

    tag = uuid.uuid4().hex[:6]
    ta = _create_tenant(f"A{tag}")
    tb = _create_tenant(f"B{tag}")

    try:
        with TestClient(app) as client_a, TestClient(app) as client_b, TestClient(app) as client_seller:
            la = client_a.post("/api/v1/auth/login", json={"identifier": ta["owner_ident"], "pin": ta["pin"]})
            assert la.status_code == 200, la.text
            ha = _csrf_headers(client_a)

            lb = client_b.post("/api/v1/auth/login", json={"identifier": tb["owner_ident"], "pin": tb["pin"]})
            assert lb.status_code == 200, lb.text
            hb = _csrf_headers(client_b)

            ls = client_seller.post("/api/v1/auth/login", json={"identifier": ta["seller_ident"], "pin": ta["pin"]})
            assert ls.status_code == 200, ls.text

            with SessionLocal() as db:
                wh_id = int(ta["wh_id"])
                mov = InventoryMovement(
                    tenant_id=ta["tenant_id"],
                    branch_id=ta["branch_id"],
                    warehouse_id=wh_id,
                    item_name="Pelet Taisho Premium 5Kg",
                    movement_type="stock_in",
                    qty=10,
                    unit_cost=Decimal("65000.00"),
                    total_cost=Decimal("650000.00"),
                    reference_type="manual_stock",
                )
                m_dup_1 = MasterItem(
                    tenant_id=ta["tenant_id"],
                    branch_id=ta["branch_id"],
                    barcode="8997770001112",
                    barcode_format="EAN-13",
                    name="Obat Jamur Kolam 250ml",
                    normalized_name=normalize_item_name("Obat Jamur Kolam 250ml")[1],
                    category="Obat",
                    unit_label="botol",
                    default_cost_price=Decimal("18000.00"),
                    default_sell_price=Decimal("32000.00"),
                    source_tag="manual",
                    is_active=True,
                )
                m_dup_2 = MasterItem(
                    tenant_id=ta["tenant_id"],
                    branch_id=ta["branch_id"],
                    barcode="8997770001112",
                    barcode_format="EAN-13",
                    name="Obat Jamur Kolam 500ml",
                    normalized_name=normalize_item_name("Obat Jamur Kolam 500ml")[1],
                    category="Obat",
                    unit_label="botol",
                    default_cost_price=Decimal("30000.00"),
                    default_sell_price=Decimal("52000.00"),
                    source_tag="manual",
                    is_active=True,
                )
                koi_qr = KoiItem(
                    tenant_id=ta["tenant_id"],
                    branch_id=ta["branch_id"],
                    sku="KOI-QR-01",
                    barcode="NIATRA-KOI-QR-99",
                    barcode_format="CODE-128",
                    name="Kohaku Super 45cm",
                    variety="Kohaku",
                    size_cm=Decimal("45.00"),
                    cost_price=Decimal("500000.00"),
                    sell_price=Decimal("950000.00"),
                    stock_qty=3,
                    status="available",
                )
                db.add_all([mov, m_dup_1, m_dup_2, koi_qr])
                db.commit()
                mov_pub = mov.public_id

            # 2. Simpan barcode lewat endpoint ikon Gudang -> otomatis buat MasterItem & sinkron ke movements
            res_patch = client_a.patch(
                f"/api/v1/inventory/movements/{mov_pub}/barcode",
                json={"barcode": "8991234567892"},
                headers=ha,
            )
            assert res_patch.status_code == 200, res_patch.text
            patch_body = res_patch.json()
            assert patch_body["barcode"] == "8991234567892"
            assert patch_body["barcode_format"] == "EAN-13"

            # Pastikan list_inventory_movements ikut mengembalikan barcode & barcode_format
            res_movs = client_a.get("/api/v1/inventory/movements")
            assert res_movs.status_code == 200, res_movs.text
            found_mov = next(m for m in res_movs.json()["items"] if m["public_id"] == mov_pub)
            assert found_mov["barcode"] == "8991234567892"
            assert found_mov["barcode_format"] == "EAN-13"

            # 3. Lookup barcode tunggal di POS
            res_single = client_a.get("/api/v1/pos/barcode-lookup", params={"code": "8991234567892"})
            assert res_single.status_code == 200, res_single.text
            single_data = res_single.json()
            assert single_data["duplicate_barcode"] is False
            assert len(single_data["matches"]) == 1
            assert single_data["matches"][0]["item_name"] == "Pelet Taisho Premium 5Kg"
            assert single_data["matches"][0]["barcode_format"] == "EAN-13"

            # 4. Lookup barcode Koi Catalog
            res_koi = client_a.get("/api/v1/pos/barcode-lookup", params={"code": "NIATRA-KOI-QR-99"})
            assert res_koi.status_code == 200, res_koi.text
            assert len(res_koi.json()["matches"]) == 1
            assert res_koi.json()["matches"][0]["match_source"] == "koi_catalog"

            # 5. Lookup barcode duplikat -> duplicate_barcode = True & kembalikan >= 2 pilihan
            res_dup = client_a.get("/api/v1/pos/barcode-lookup", params={"code": "8997770001112"})
            assert res_dup.status_code == 200, res_dup.text
            dup_data = res_dup.json()
            assert dup_data["duplicate_barcode"] is True
            assert len(dup_data["matches"]) == 2

            # 6. Seller RBAC (tanpa izin HPP): unit_cost disembunyikan (None)
            res_seller = client_seller.get("/api/v1/pos/barcode-lookup", params={"code": "8997770001112"})
            assert res_seller.status_code == 200, res_seller.text
            for item in res_seller.json()["matches"]:
                assert item["unit_cost"] is None, f"Seller tidak boleh melihat HPP: {item}"

            # 7. Isolasi Tenant Mutlak (Tenant B tidak bisa lookup atau patch Tenant A)
            res_iso_lookup = client_b.get("/api/v1/pos/barcode-lookup", params={"code": "8991234567892"})
            assert res_iso_lookup.status_code == 200
            assert len(res_iso_lookup.json()["matches"]) == 0
            res_iso_patch = client_b.patch(
                f"/api/v1/inventory/movements/{mov_pub}/barcode",
                json={"barcode": "9999999999999"},
                headers=hb,
            )
            assert res_iso_patch.status_code == 404

            # 8. Audit trail tercatat
            with SessionLocal() as db:
                aud = db.execute(
                    select(AuditLog).where(
                        AuditLog.tenant_id == ta["tenant_id"],
                        AuditLog.action == "INVENTORY_MOVEMENT_BARCODE_UPDATE",
                        AuditLog.entity_public_id == mov_pub,
                    )
                ).scalar_one_or_none()
                assert aud is not None

        print("SEMUA UJI BACKEND TASK_32B_REVISI LULUS!")
    finally:
        _cleanup_tenant(ta["tenant_id"])
        _cleanup_tenant(tb["tenant_id"])


if __name__ == "__main__":
    run()
