import json
import sys
import uuid
from datetime import timedelta
from decimal import Decimal
from pathlib import Path
from typing import Dict

from dotenv import load_dotenv
from fastapi.testclient import TestClient
from sqlalchemy import delete, select

BACKEND_DIR = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(BACKEND_DIR))
load_dotenv(BACKEND_DIR / ".env")

from app.core.database import SessionLocal  # noqa: E402
from app.core.init_db import init_db  # noqa: E402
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
    pin_code = "135791"
    with SessionLocal() as db:
        tenant = Tenant(
            name=f"Warehouse 31A {suffix}",
            slug=f"wh31a-{suffix.lower()}-{uuid.uuid4().hex[:6]}",
            store_slug=f"wh31a-store-{suffix.lower()}-{uuid.uuid4().hex[:6]}",
            phone_wa="081234563131",
            city="Blitar",
            address="Jl. Koi 31A",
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
        owner_ident = f"owner31a_{suffix.lower()}_{uuid.uuid4().hex[:5]}@niatra.test"
        seller_ident = f"seller31a_{suffix.lower()}_{uuid.uuid4().hex[:5]}@niatra.test"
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
    print("== Verify TASK_31A: Quick Filter 'Belum ada HPP' & Inline HPP Completion ==")
    init_db()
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
                m_missing = MasterItem(
                    tenant_id=ta["tenant_id"],
                    branch_id=ta["branch_id"],
                    name="Filter Saringan Kolam",
                    normalized_name=normalize_item_name("Filter Saringan Kolam")[1],
                    category="Peralatan",
                    unit_label="pcs",
                    default_cost_price=Decimal("0.00"),
                    default_sell_price=Decimal("75000.00"),
                    source_tag="manual",
                    is_active=True,
                )
                m_ok = MasterItem(
                    tenant_id=ta["tenant_id"],
                    branch_id=ta["branch_id"],
                    name="Pompa Celup 30W",
                    normalized_name=normalize_item_name("Pompa Celup 30W")[1],
                    category="Peralatan",
                    unit_label="unit",
                    default_cost_price=Decimal("120000.00"),
                    default_sell_price=Decimal("180000.00"),
                    source_tag="manual",
                    is_active=True,
                )
                db.add_all([m_missing, m_ok])
                mov_missing = InventoryMovement(
                    tenant_id=ta["tenant_id"],
                    branch_id=ta["branch_id"],
                    warehouse_id=wh_id,
                    item_name="Filter Saringan Kolam",
                    movement_type="stock_in",
                    qty=3,
                    unit_cost=Decimal("0.00"),
                    total_cost=Decimal("0.00"),
                    reference_type="manual_stock",
                )
                mov_ok = InventoryMovement(
                    tenant_id=ta["tenant_id"],
                    branch_id=ta["branch_id"],
                    warehouse_id=wh_id,
                    item_name="Pompa Celup 30W",
                    movement_type="stock_in",
                    qty=2,
                    unit_cost=Decimal("120000.00"),
                    total_cost=Decimal("240000.00"),
                    reference_type="manual_stock",
                )
                db.add_all([mov_missing, mov_ok])
                db.commit()
                master_missing_pub = m_missing.public_id
                mov_missing_pub = mov_missing.public_id

            # 1. Master Items: cek missing_hpp_count & filter server-side missing_hpp=true
            mi_all = client_a.get("/api/v1/master-items")
            assert mi_all.status_code == 200, mi_all.text
            assert mi_all.json()["missing_hpp_count"] == 1
            assert mi_all.json()["total"] == 2

            mi_flt = client_a.get("/api/v1/master-items?missing_hpp=true")
            assert mi_flt.status_code == 200, mi_flt.text
            assert mi_flt.json()["total"] == 1
            assert mi_flt.json()["items"][0]["public_id"] == master_missing_pub

            # Anti-float check di MasterItemUpdateRequest
            bad_float = client_a.patch(
                f"/api/v1/master-items/{master_missing_pub}",
                content=json.dumps({"default_cost_price": 45000.5}),
                headers={**ha, "Content-Type": "application/json"},
            )
            assert bad_float.status_code == 422, bad_float.text

            # 2. Inventory Movements: cek missing_hpp_count, filter missing_hpp=true, dan Isi HPP bertahap
            inv_all = client_a.get("/api/v1/inventory/movements")
            assert inv_all.status_code == 200, inv_all.text
            assert inv_all.json()["missing_hpp_count"] == 1
            assert inv_all.json()["total"] == 2

            inv_flt = client_a.get("/api/v1/inventory/movements?missing_hpp=true")
            assert inv_flt.status_code == 200, inv_flt.text
            assert inv_flt.json()["total"] == 1
            assert inv_flt.json()["items"][0]["public_id"] == mov_missing_pub

            # Seller tanpa izin HPP tidak mendapat hitungan HPP
            seller_mi = client_seller.get("/api/v1/master-items")
            assert seller_mi.status_code == 200
            assert seller_mi.json()["missing_hpp_count"] is None

            # Update HPP pergerakan gudang bertahap -> hitung total_cost = 3 * 52000 = 156000 & sinkron MasterItem!
            patch_mov = client_a.patch(
                f"/api/v1/inventory/movements/{mov_missing_pub}/hpp",
                json={"unit_cost": "52000.00"},
                headers=ha,
            )
            assert patch_mov.status_code == 200, patch_mov.text
            assert Decimal(patch_mov.json()["unit_cost"]) == Decimal("52000.00")
            assert Decimal(patch_mov.json()["total_cost"]) == Decimal("156000.00")

            # Sekarang missing_hpp_count di Inventory & MasterItem langsung turun jadi 0!
            inv_after = client_a.get("/api/v1/inventory/movements?missing_hpp=true")
            assert inv_after.status_code == 200
            assert inv_after.json()["missing_hpp_count"] == 0
            assert inv_after.json()["total"] == 0

            mi_after = client_a.get("/api/v1/master-items?missing_hpp=true")
            assert mi_after.status_code == 200
            assert mi_after.json()["missing_hpp_count"] == 0
            assert mi_after.json()["total"] == 0

            # 3. IDOR check Tenant B tidak boleh ubah HPP Tenant A
            idor = client_b.patch(
                f"/api/v1/inventory/movements/{mov_missing_pub}/hpp",
                json={"unit_cost": "99000.00"},
                headers=hb,
            )
            assert idor.status_code == 404, idor.text

        print("VERIFY_TASK_31A: ALL MISSING-HPP QUICK FILTER, INLINE UPDATE & IDOR CHECKS PASSED!")
    finally:
        _cleanup_tenant(ta["tenant_id"])
        _cleanup_tenant(tb["tenant_id"])


if __name__ == "__main__":
    run()
