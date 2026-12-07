import sys
import uuid
from datetime import timedelta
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
from app.models.accounting import ChartOfAccount  # noqa: E402
from app.models.audit_log import AuditLog  # noqa: E402
from app.models.branch import Branch  # noqa: E402
from app.models.pond_warehouse import PondWarehouse  # noqa: E402
from app.models.refresh_token import RefreshToken  # noqa: E402
from app.models.tenant import Tenant  # noqa: E402
from app.models.tenant_entitlement import (  # noqa: E402
    AddonPurchaseOrder,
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


def _login_and_csrf(client: TestClient, identifier: str, pin: str) -> Dict[str, str]:
    res = client.post("/api/v1/auth/login", json={"identifier": identifier, "pin": pin})
    assert res.status_code == 200, f"Login gagal ({identifier}): {res.status_code} {res.text}"
    csrf = client.cookies.get("XSRF-TOKEN") or ""
    assert csrf, "Cookie XSRF-TOKEN tidak ditemukan."
    return {"X-CSRF-Token": csrf}


def _cleanup_tenant(db, tid: str) -> None:
    db.execute(delete(AddonPurchaseOrder).where(AddonPurchaseOrder.tenant_id == tid))
    db.execute(delete(ChartOfAccount).where(ChartOfAccount.tenant_id == tid))
    db.execute(delete(AuditLog).where(AuditLog.tenant_id == tid))
    uids = db.execute(select(User.id).where(User.tenant_id == tid)).scalars().all()
    if uids:
        db.execute(delete(RefreshToken).where(RefreshToken.user_id.in_(uids)))
    db.execute(delete(TenantSetting).where(TenantSetting.tenant_id == tid))
    db.execute(delete(TenantRolePermission).where(TenantRolePermission.tenant_id == tid))
    db.execute(delete(TenantRole).where(TenantRole.tenant_id == tid))
    db.execute(delete(TenantAddon).where(TenantAddon.tenant_id == tid))
    db.execute(text("DELETE FROM inventory_movements WHERE tenant_id = :tid"), {"tid": tid})
    db.execute(delete(PondWarehouse).where(PondWarehouse.tenant_id == tid))
    db.execute(delete(User).where(User.tenant_id == tid))
    db.execute(delete(Branch).where(Branch.tenant_id == tid))
    db.execute(delete(Tenant).where(Tenant.public_id == tid))


def main() -> int:
    init_db()
    tag = uuid.uuid4().hex[:8]
    sa_id = f"sa82a-{tag}@test.local"
    owner_a_id = f"own82a-a-{tag}@test.local"
    owner_b_id = f"own82a-b-{tag}@test.local"
    t_a_pub = f"t82aa-{tag}"
    t_b_pub = f"t82ab-{tag}"
    pin_code = "828299"

    with SessionLocal() as db:
        now = utcnow()
        sa_row = User(
            tenant_id=None,
            branch_id=None,
            full_name="Super Admin Uji 82A",
            identifier=sa_id,
            email=sa_id,
            password_hash=hash_password(pin_code),
            pin_hash=hash_password(pin_code),
            role="superadmin",
            is_active=True,
        )
        t_a = Tenant(
            public_id=t_a_pub,
            name=f"Farm 82A Basic {tag}",
            slug=f"farm-82a-a-{tag}",
            subscription_plan="BASIC",
            subscription_status="AKTIF",
            subscription_start_at=now,
            subscription_expires_at=now + timedelta(days=5),
            grace_period_days=3,
            billing_amount=Decimal("0.00"),
            max_branches=1,
            business_mode="koi_farm",
            is_active=True,
        )
        t_b = Tenant(
            public_id=t_b_pub,
            name=f"Toko 82A Kelontong {tag}",
            slug=f"toko-82a-b-{tag}",
            subscription_plan="BASIC",
            subscription_status="AKTIF",
            subscription_start_at=now,
            subscription_expires_at=now + timedelta(days=20),
            grace_period_days=3,
            billing_amount=Decimal("0.00"),
            max_branches=1,
            business_mode="grocery_store",
            is_active=True,
        )
        db.add_all([sa_row, t_a, t_b])
        db.flush()

        b_a = Branch(tenant_id=t_a_pub, name="Kolam A", is_main=True, is_active=True)
        b_b = Branch(tenant_id=t_b_pub, name="Toko B", is_main=True, is_active=True)
        db.add_all([b_a, b_b])
        db.flush()

        pin_hash = hash_password(pin_code)
        db.add_all(
            [
                User(
                    tenant_id=t_a_pub,
                    branch_id=b_a.public_id,
                    full_name="Owner A",
                    identifier=owner_a_id,
                    password_hash=pin_hash,
                    pin_hash=pin_hash,
                    role="owner",
                    is_active=True,
                ),
                User(
                    tenant_id=t_b_pub,
                    branch_id=b_b.public_id,
                    full_name="Owner B",
                    identifier=owner_b_id,
                    password_hash=pin_hash,
                    pin_hash=pin_hash,
                    role="owner",
                    is_active=True,
                ),
            ]
        )
        for t_obj, b_obj in [(t_a, b_a), (t_b, b_b)]:
            ensure_tenant_addons(db, t_obj)
            ensure_default_roles(db, t_obj.public_id)
            ensure_tenant_coa(db, t_obj.public_id)
            get_or_create_default_warehouse(db, t_obj.public_id, b_obj.public_id)
        db.commit()

    try:
        print("== Verify TASK_82A: Paket Basic 50rb & Tarif Add-On 10rb-50rb Lintas Halaman ==")
        client_sa = TestClient(app)
        hdr_sa = _login_and_csrf(client_sa, sa_id, pin_code)

        # 1. Superadmin /packages & /v1/packages konsisten: Basic = 50000.00, seluruh add-on berbayar 10000.00..50000.00
        pkg_res = client_sa.get("/api/superadmin/packages", headers=hdr_sa)
        assert pkg_res.status_code == 200, pkg_res.text
        pkg_data = pkg_res.json()

        v1_pkg_res = client_sa.get("/api/v1/packages", headers=hdr_sa)
        assert v1_pkg_res.status_code == 200, v1_pkg_res.text

        plans_map = {p["plan_code"]: p for p in pkg_data["plans"]}
        assert Decimal(str(plans_map["BASIC"]["monthly_price"])) == Decimal("50000.00")
        assert Decimal(str(plans_map["BASIC"]["yearly_price"])) == Decimal("500000.00")
        assert Decimal(str(plans_map["BISNIS"]["monthly_price"])) == Decimal("95000.00")
        assert Decimal(str(plans_map["TANI_BUDIDAYA"]["monthly_price"])) == Decimal("125000.00")

        paid_or_planned_addons = [
            a for a in pkg_data["catalog_addons"] if not a["is_core"]
        ]
        assert len(paid_or_planned_addons) >= 9
        for a in paid_or_planned_addons:
            price = Decimal(str(a["monthly_price"]))
            assert Decimal("10000.00") <= price <= Decimal("50000.00"), (
                f"Add-On {a['addon_code']} di luar rentang 10rb-50rb: {price}"
            )
        addon_map = {a["addon_code"]: a for a in pkg_data["catalog_addons"]}
        assert Decimal(str(addon_map["core_erp"]["monthly_price"])) == Decimal("50000.00")
        assert Decimal(str(addon_map["public_marketplace"]["monthly_price"])) == Decimal("10000.00")
        assert Decimal(str(addon_map["fixed_asset_management"]["monthly_price"])) == Decimal("20000.00")
        assert Decimal(str(addon_map["ai_assistant"]["monthly_price"])) == Decimal("25000.00")
        assert Decimal(str(addon_map["multi_branch"]["monthly_price"])) == Decimal("30000.00")
        assert Decimal(str(addon_map["pond_management"]["monthly_price"])) == Decimal("40000.00")
        assert Decimal(str(addon_map["fish_cultivation"]["monthly_price"])) == Decimal("50000.00")
        print("[PASS] Paket Basic 50.000/bln & seluruh add-on berada pada rentang 10.000-50.000/bln")

        # 2. Pemantauan Jatuh Tempo fallback memakai 50.000 untuk Paket Basic
        due_res = client_sa.get("/api/superadmin/billing-due-monitoring?soon_days=7", headers=hdr_sa)
        assert due_res.status_code == 200, due_res.text
        due_items = {it["tenant_public_id"]: it for it in due_res.json()["items"]}
        assert Decimal(str(due_items[t_a_pub]["due_amount"])) == Decimal("50000.00")

        # 3. Simulasi sewa Superadmin multi-durasi + override mode/outlet mengikuti harga baru
        q_res = client_sa.post(
            f"/api/superadmin/tenants/{t_b_pub}/rental-quote",
            headers=hdr_sa,
            json={
                "plan_code": "BASIC",
                "duration_code": "1_month",
                "addon_codes": ["public_marketplace"],
            },
        )
        assert q_res.status_code == 200, q_res.text
        qd = q_res.json()
        assert Decimal(str(qd["base_plan_price"])) == Decimal("50000.00")
        assert Decimal(str(qd["mode_adjustment_price"])) == Decimal("-10000.00")
        assert Decimal(str(qd["addons_total_price"])) == Decimal("10000.00")
        assert Decimal(str(qd["final_total_price"])) == Decimal("50000.00")
        print("[PASS] Jatuh tempo & quote sewa Superadmin sinkron dengan harga Basic 50.000 & add-on")

        # 4. Sinkron ke Pengaturan Outlet (/v1/settings/addons & /v1/settings/addons/store) + isolasi tenant_id
        client_a = TestClient(app)
        hdr_a = _login_and_csrf(client_a, owner_a_id, pin_code)
        store_a = client_a.get("/api/v1/settings/addons/store", headers=hdr_a)
        assert store_a.status_code == 200, store_a.text
        sa_items = {it["addon_code"]: it for it in store_a.json()["items"]}
        assert Decimal(str(sa_items["public_marketplace"]["monthly_price"])) == Decimal("10000.00")
        assert Decimal(str(sa_items["multi_branch"]["monthly_price"])) == Decimal("30000.00")
        mb_durs = {d["duration_code"]: d for d in sa_items["multi_branch"]["duration_options"]}
        assert Decimal(str(mb_durs["1_month"]["final_price"])) == Decimal("30000.00")
        assert Decimal(str(mb_durs["3_months"]["final_price"])) == Decimal("80000.00")
        assert Decimal(str(mb_durs["1_year"]["final_price"])) == Decimal("360000.00")

        client_b = TestClient(app)
        hdr_b = _login_and_csrf(client_b, owner_b_id, pin_code)
        cross = client_b.get(f"/api/v1/settings/addons?tenant_id={t_a_pub}", headers=hdr_b)
        assert cross.status_code == 200
        assert cross.json()["tenant_public_id"] == t_b_pub
        print("[PASS] Outlet Add-On Store konsisten & isolasi tenant_id terjaga")

        print("VERIFY_TASK_82A_OK")
        return 0
    finally:
        with SessionLocal() as db:
            _cleanup_tenant(db, t_a_pub)
            _cleanup_tenant(db, t_b_pub)
            db.execute(delete(User).where(User.identifier == sa_id))
            db.commit()


if __name__ == "__main__":
    raise SystemExit(main())
