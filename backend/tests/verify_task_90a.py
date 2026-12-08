import json
import sys
import uuid
from datetime import datetime, timedelta, timezone
from decimal import Decimal
from pathlib import Path
from typing import Dict

from dotenv import load_dotenv
from fastapi.testclient import TestClient
from sqlalchemy import delete, select, text

BACKEND_DIR = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(BACKEND_DIR))
load_dotenv(BACKEND_DIR / ".env")

from app.core.database import SessionLocal  # noqa: E402
from app.core.init_db import init_db  # noqa: E402
from app.main import app  # noqa: E402
from app.models.accounting import ChartOfAccount, JournalEntry, JournalLine  # noqa: E402
from app.models.audit_log import AuditLog  # noqa: E402
from app.models.branch import Branch  # noqa: E402
from app.models.core_operations import InventoryMovement  # noqa: E402
from app.models.master_item import MasterItem  # noqa: E402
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
from app.services.master_item_import_service import normalize_item_name  # noqa: E402
from app.services.security_utils import hash_password, utcnow  # noqa: E402


def _login_and_csrf(client: TestClient, identifier: str, pin: str) -> Dict[str, str]:
    res = client.post("/api/v1/auth/login", json={"identifier": identifier, "pin": pin})
    assert res.status_code == 200, f"Login gagal ({identifier}): {res.status_code} {res.text}"
    csrf = client.cookies.get("XSRF-TOKEN") or ""
    assert csrf, "Cookie XSRF-TOKEN tidak ditemukan."
    return {"X-CSRF-Token": csrf}


def _cleanup_tenant(db, tid: str) -> None:
    db.execute(delete(StockOpnameItem).where(StockOpnameItem.tenant_id == tid))
    db.execute(delete(StockOpnameSession).where(StockOpnameSession.tenant_id == tid))
    db.execute(text("DELETE FROM inventory_movements WHERE tenant_id = :tid"), {"tid": tid})
    db.execute(delete(MasterItem).where(MasterItem.tenant_id == tid))
    db.execute(delete(JournalLine).where(JournalLine.tenant_id == tid))
    db.execute(delete(JournalEntry).where(JournalEntry.tenant_id == tid))
    db.execute(delete(ChartOfAccount).where(ChartOfAccount.tenant_id == tid))
    db.execute(delete(AuditLog).where(AuditLog.tenant_id == tid))
    uids = db.execute(select(User.id).where(User.tenant_id == tid)).scalars().all()
    if uids:
        db.execute(delete(RefreshToken).where(RefreshToken.user_id.in_(uids)))
    db.execute(delete(TenantSetting).where(TenantSetting.tenant_id == tid))
    db.execute(delete(TenantRolePermission).where(TenantRolePermission.tenant_id == tid))
    db.execute(delete(TenantRole).where(TenantRole.tenant_id == tid))
    db.execute(delete(TenantAddon).where(TenantAddon.tenant_id == tid))
    db.execute(delete(PondWarehouse).where(PondWarehouse.tenant_id == tid))
    db.execute(delete(User).where(User.tenant_id == tid))
    db.execute(delete(Branch).where(Branch.tenant_id == tid))
    db.execute(delete(Tenant).where(Tenant.public_id == tid))


def main() -> int:
    init_db()
    tag = uuid.uuid4().hex[:8]
    owner_a_id = f"own90a-a-{tag}@test.local"
    staff_a_id = f"stf90a-a-{tag}@test.local"
    owner_b_id = f"own90a-b-{tag}@test.local"
    t_a_pub = f"t90aa-{tag}"
    t_b_pub = f"t90ab-{tag}"
    pin_code = "909011"
    wib_today = (datetime.now(timezone.utc) + timedelta(hours=7)).date()

    try:
        with SessionLocal() as db:
            now = utcnow()
            t_a = Tenant(
                public_id=t_a_pub,
                name=f"Farm Niatra 90A {tag}",
                slug=f"farm-niatra-90a-{tag}",
                subscription_plan="PRO",
                subscription_status="AKTIF",
                subscription_start_at=now,
                subscription_expires_at=now + timedelta(days=30),
                max_branches=5,
                is_public_marketplace=False,
            )
            t_b = Tenant(
                public_id=t_b_pub,
                name=f"Farm Pembanding 90A {tag}",
                slug=f"farm-b-90a-{tag}",
                subscription_plan="PRO",
                subscription_status="AKTIF",
                subscription_start_at=now,
                subscription_expires_at=now + timedelta(days=30),
                max_branches=5,
                is_public_marketplace=False,
            )
            db.add_all([t_a, t_b])
            db.flush()

            br_a1 = Branch(tenant_id=t_a_pub, name="Outlet Pusat 90A", is_main=True, is_active=True)
            br_b1 = Branch(tenant_id=t_b_pub, name="Outlet B 90A", is_main=True, is_active=True)
            db.add_all([br_a1, br_b1])
            db.flush()

            ensure_tenant_coa(db, t_a_pub)
            ensure_tenant_coa(db, t_b_pub)
            ensure_default_roles(db, t_a_pub)
            ensure_default_roles(db, t_b_pub)
            ensure_tenant_addons(db, t_a)
            ensure_tenant_addons(db, t_b)
            wh_a1 = get_or_create_default_warehouse(db, t_a_pub, br_a1.public_id)
            get_or_create_default_warehouse(db, t_b_pub, br_b1.public_id)

            staff_role = TenantRole(
                tenant_id=t_a_pub,
                name=f"Staf Opname Tanpa HPP {tag}",
                slug=f"staf-opname-90a-{tag}",
                is_system_owner=False,
                is_active=True,
            )
            db.add(staff_role)
            db.flush()
            db.add(
                TenantRolePermission(
                    tenant_id=t_a_pub,
                    role_id=staff_role.id,
                    module_code="inventory",
                    can_view=True,
                    can_create_edit=False,
                    can_delete=False,
                    can_view_cost=False,
                )
            )

            pin_hash = hash_password(pin_code)
            owner_a = User(
                tenant_id=t_a_pub,
                branch_id=br_a1.public_id,
                identifier=owner_a_id,
                email=owner_a_id,
                password_hash=pin_hash,
                pin_hash=pin_hash,
                full_name="Pemilik Farm 90A",
                role="owner",
                is_active=True,
            )
            staff_a = User(
                tenant_id=t_a_pub,
                branch_id=br_a1.public_id,
                identifier=staff_a_id,
                email=staff_a_id,
                password_hash=pin_hash,
                pin_hash=pin_hash,
                full_name="Staf Opname 90A",
                role="staff",
                custom_role_id=staff_role.id,
                is_active=True,
            )
            owner_b = User(
                tenant_id=t_b_pub,
                branch_id=br_b1.public_id,
                identifier=owner_b_id,
                email=owner_b_id,
                password_hash=pin_hash,
                pin_hash=pin_hash,
                full_name="Pemilik B 90A",
                role="owner",
                is_active=True,
            )
            db.add_all([owner_a, staff_a, owner_b])
            db.flush()

            # Seed 5 barang di gudang agar active_source_item_count = 5 (2 akan di-opname hari ini, 3 belum!)
            for idx in range(1, 6):
                nm = f"Barang Opname {idx:02d} {tag}"
                db.add(
                    MasterItem(
                        tenant_id=t_a_pub,
                        branch_id=br_a1.public_id,
                        name=nm,
                        normalized_name=normalize_item_name(nm)[1],
                        category="Pakan",
                        unit_label="sak",
                        default_cost_price=Decimal("50000.00"),
                        default_sell_price=Decimal("75000.00"),
                        default_stock_qty=10,
                        source_tag="manual",
                        is_active=True,
                    )
                )
                db.add(
                    InventoryMovement(
                        tenant_id=t_a_pub,
                        branch_id=br_a1.public_id,
                        warehouse_id=wh_a1.id,
                        item_name=nm,
                        movement_type="stock_in",
                        qty=10,
                        unit_cost=Decimal("50000.00"),
                        total_cost=Decimal("500000.00"),
                        reference_type="manual_stock",
                    )
                )

            # Seed 20 sesi lama (hari sebelumnya) agar total sesi = 23 (> 20 untuk uji paginasi)
            for s_idx in range(1, 21):
                day_past = wib_today - timedelta(days=s_idx)
                has_diff = s_idx <= 4  # 4 sesi lama punya selisih -2 unit (@ Rp50.000 = -Rp100.000)
                phys = Decimal("8.00") if has_diff else Decimal("10.00")
                diff_q = phys - Decimal("10.00")
                diff_v = (diff_q * Decimal("50000.00")).quantize(Decimal("0.01"))
                sess = StockOpnameSession(
                    tenant_id=t_a_pub,
                    branch_id=br_a1.public_id,
                    source_module="warehouse",
                    opname_date=day_past,
                    status="completed",
                    notes=f"Sesi Lama #{s_idx}",
                    total_discrepancy_value=diff_v,
                    has_unrecorded_hpp=False,
                    created_by=owner_a.id,
                )
                db.add(sess)
                db.flush()
                db.add(
                    StockOpnameItem(
                        tenant_id=t_a_pub,
                        session_id=sess.id,
                        item_name=f"Barang Opname 03 {tag}",
                        system_qty=Decimal("10.00"),
                        physical_qty=phys,
                        diff_qty=diff_q,
                        unit_cost=Decimal("50000.00"),
                        selling_price=Decimal("75000.00"),
                        diff_value=diff_v,
                        estimated_profit_loss=Decimal("0.00"),
                        hpp_missing=False,
                        reason="susut" if has_diff else "sesuai",
                    )
                )
            db.commit()
            br_a1_pub = br_a1.public_id
            wh_a1_pub = wh_a1.public_id

        with TestClient(app) as client_a, TestClient(app) as client_staff, TestClient(app) as client_b:
            hdr_a = _login_and_csrf(client_a, owner_a_id, pin_code)
            _login_and_csrf(client_staff, staff_a_id, pin_code)
            _login_and_csrf(client_b, owner_b_id, pin_code)

            # 1. Anti-float check di POST /api/v1/stock-opname
            bad_float = client_a.post(
                "/api/v1/stock-opname",
                content=json.dumps(
                    {
                        "branch_public_id": br_a1_pub,
                        "source_module": "warehouse",
                        "items": [
                            {
                                "item_name": f"Barang Opname 01 {tag}",
                                "warehouse_public_id": wh_a1_pub,
                                "physical_qty": 9.5,
                            }
                        ],
                    }
                ),
                headers={**hdr_a, "Content-Type": "application/json"},
            )
            assert bad_float.status_code == 422, bad_float.text

            # 2. Catat 3 sesi hari ini untuk 2 item berbeda ("Barang Opname 01", "Barang Opname 02")
            for sess_n, item_num, phys_str in [
                (1, 1, "9.00"),   # selisih -1 (@50rb -> -50rb)
                (2, 2, "10.00"),  # sesuai
                (3, 1, "9.00"),   # opname ulang hari ini (sesuai)
            ]:
                res_post = client_a.post(
                    "/api/v1/stock-opname",
                    json={
                        "branch_public_id": br_a1_pub,
                        "source_module": "warehouse",
                        "opname_date": str(wib_today),
                        "notes": f"Opname Hari Ini #{sess_n}",
                        "items": [
                            {
                                "item_name": f"Barang Opname {item_num:02d} {tag}",
                                "warehouse_public_id": wh_a1_pub,
                                "physical_qty": phys_str,
                                "unit_cost": "50000.00",
                                "reason": "susut" if phys_str == "9.00" else "sesuai",
                            }
                        ],
                    },
                    headers=hdr_a,
                )
                assert res_post.status_code == 201, res_post.text

            # 3. Cek GET /api/v1/stock-opname?page=1&page_size=20 -> paginasi 20 item + ringkasan lengkap
            p1 = client_a.get("/api/v1/stock-opname")
            assert p1.status_code == 200, p1.text
            d1 = p1.json()
            assert d1["total"] == 23, f"Total harus 23 sesi, dapat {d1['total']}"
            assert d1["page"] == 1
            assert d1["page_size"] == 20
            assert d1["total_pages"] == 2
            assert len(d1["items"]) == 20

            summ = d1["summary"]
            assert summ is not None
            assert summ["today_session_count"] == 3
            assert summ["today_item_count"] == 3
            assert f"Barang Opname 01 {tag}" in summ["today_item_names"]
            assert f"Barang Opname 02 {tag}" in summ["today_item_names"]
            assert summ["total_session_count"] == 23
            assert summ["total_opnamed_item_count"] == 23
            # 16 sesi x 10 + 4 sesi x 8 + (9 + 10 + 9) = 160 + 32 + 28 = 220 unit x Rp 50.000 = Rp 11.000.000.00
            assert Decimal(summ["total_physical_nominal_value"]) == Decimal("11000000.00"), (
                f"Expected 11000000.00, got {summ['total_physical_nominal_value']}"
            )
            # 4 sesi lama x 2 + 1 sesi hari ini x 1 = 9 unit x Rp 50.000 = Rp 450.000.00 abs selisih
            assert Decimal(summ["total_abs_discrepancy_nominal_value"]) == Decimal("450000.00"), (
                f"Expected 450000.00, got {summ['total_abs_discrepancy_nominal_value']}"
            )
            assert summ["discrepancy_item_count"] == 5
            assert summ["discrepancy_session_count"] == 5
            assert summ["active_source_item_count"] == 5
            # Item 01 & 02 di-opname hari ini -> tersisa 3 item belum opname hari ini (03, 04, 05)!
            assert summ["not_opnamed_today_count"] == 3
            assert summ["never_opnamed_count"] == 2  # Item 04 & 05 belum pernah di-opname sama sekali

            # Cek halaman 2
            p2 = client_a.get("/api/v1/stock-opname?page=2")
            assert p2.status_code == 200
            assert p2.json()["page"] == 2
            assert len(p2.json()["items"]) == 3

            # Filter today_only=true & discrepancy_only=true & q=Hari Ini
            t_only = client_a.get("/api/v1/stock-opname?today_only=true")
            assert t_only.status_code == 200
            assert t_only.json()["total"] == 3

            d_only = client_a.get("/api/v1/stock-opname?discrepancy_only=true")
            assert d_only.status_code == 200
            assert d_only.json()["total"] == 5

            # Staff tanpa izin HPP -> seluruh nominal nilai disembunyikan (None)
            stf_res = client_staff.get("/api/v1/stock-opname")
            assert stf_res.status_code == 200, stf_res.text
            stf_sum = stf_res.json()["summary"]
            assert stf_sum["total_physical_nominal_value"] is None
            assert stf_sum["total_discrepancy_nominal_value"] is None
            assert stf_sum["total_abs_discrepancy_nominal_value"] is None

            # Isolasi Tenant Mutlak
            cross = client_b.get(f"/api/v1/stock-opname?branch_public_id={br_a1_pub}")
            assert cross.status_code == 404, f"Harus 404 lintas tenant, dapat {cross.status_code}"

            own_b = client_b.get("/api/v1/stock-opname")
            assert own_b.status_code == 200
            assert own_b.json()["total"] == 0
            assert own_b.json()["summary"]["total_session_count"] == 0

        print("ALL TASK_90A CHECKS PASSED!")
        return 0
    finally:
        with SessionLocal() as db:
            _cleanup_tenant(db, t_a_pub)
            _cleanup_tenant(db, t_b_pub)
            db.commit()


if __name__ == "__main__":
    raise SystemExit(main())
