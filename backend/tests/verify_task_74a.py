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
    TenantAddon,
    TenantRole,
    TenantRolePermission,
)
from app.models.tenant_setting import TenantSetting  # noqa: E402
from app.models.user import User  # noqa: E402
from app.services.accounting_service import ensure_tenant_coa  # noqa: E402
from app.services.business_mode_service import (  # noqa: E402
    resolve_effective_business_mode,
    sync_addons_with_business_mode,
    validate_optional_branch_business_mode,
)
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
    # 1. Unit test helper fallback outlet -> vendor
    assert validate_optional_branch_business_mode(None) is None
    assert validate_optional_branch_business_mode("") is None
    assert validate_optional_branch_business_mode("inherit") is None
    assert validate_optional_branch_business_mode("grocery_store") == "grocery_store"
    assert resolve_effective_business_mode("nila_farm", None) == "nila_farm"
    assert resolve_effective_business_mode("koi_farm", "grocery_store") == "grocery_store"

    init_db()
    tag = uuid.uuid4().hex[:8]
    sa_id = f"sa74a-{tag}@test.local"
    owner_a_id = f"own74a-{tag}@test.local"
    staff_a_b2_id = f"stf74a-b2-{tag}@test.local"
    t_a_pub = f"t74a-{tag}"
    t_b_pub = f"t74b-{tag}"
    pin_code = "747474"

    with SessionLocal() as db:
        now = utcnow()
        t_a = Tenant(
            public_id=t_a_pub,
            name=f"Vendor Multi Outlet {tag}",
            slug=f"vendor-74a-{tag}",
            subscription_plan="TANI_BUDIDAYA",
            subscription_status="AKTIF",
            subscription_start_at=now - timedelta(days=1),
            subscription_expires_at=now + timedelta(days=30),
            max_branches=5,
            business_mode="koi_farm",
        )
        t_b = Tenant(
            public_id=t_b_pub,
            name=f"Vendor Sebelah {tag}",
            slug=f"vendor-74b-{tag}",
            subscription_plan="BASIC",
            subscription_status="AKTIF",
            subscription_start_at=now - timedelta(days=1),
            subscription_expires_at=now + timedelta(days=30),
            max_branches=1,
            business_mode="grocery_store",
        )
        db.add_all([t_a, t_b])
        db.flush()

        for t_obj in (t_a, t_b):
            ensure_tenant_addons(db, t_obj)
            sync_addons_with_business_mode(db, t_obj, enable_recommended=True)
            ensure_default_roles(db, t_obj.public_id)
            ensure_tenant_coa(db, t_obj.public_id)

        br_a1 = Branch(
            tenant_id=t_a_pub,
            name="Outlet Pusat Koi",
            is_main=True,
            is_active=True,
        )
        br_a2 = Branch(
            tenant_id=t_a_pub,
            name="Outlet Cabang Toko",
            is_main=False,
            is_active=True,
        )
        br_b1 = Branch(
            tenant_id=t_b_pub,
            name="Outlet Sebelah",
            is_main=True,
            is_active=True,
        )
        db.add_all([br_a1, br_a2, br_b1])
        db.flush()
        get_or_create_default_warehouse(db, t_a_pub, br_a1.public_id)
        get_or_create_default_warehouse(db, t_b_pub, br_b1.public_id)

        br_a1_pub = br_a1.public_id
        br_a2_pub = br_a2.public_id
        br_b1_pub = br_b1.public_id

        admin_role_a = db.execute(
            select(TenantRole).where(
                TenantRole.tenant_id == t_a_pub,
                TenantRole.name == "Admin",
            )
        ).scalar_one_or_none()

        u_sa = User(
            tenant_id=None,
            branch_id=None,
            full_name=f"SuperAdmin 74A {tag}",
            identifier=sa_id,
            email=sa_id,
            password_hash=hash_password(pin_code),
            pin_hash=hash_password(pin_code),
            role="superadmin",
            is_active=True,
        )
        u_own_a = User(
            tenant_id=t_a_pub,
            branch_id=br_a1_pub,
            full_name=f"Owner A {tag}",
            identifier=owner_a_id,
            email=owner_a_id,
            password_hash=hash_password(pin_code),
            pin_hash=hash_password(pin_code),
            role="owner",
            is_active=True,
        )
        u_stf_b2 = User(
            tenant_id=t_a_pub,
            branch_id=br_a2_pub,
            full_name=f"Staff Cabang 2 {tag}",
            identifier=staff_a_b2_id,
            email=staff_a_b2_id,
            password_hash=hash_password(pin_code),
            pin_hash=hash_password(pin_code),
            role="branch_admin",
            custom_role_id=admin_role_a.id if admin_role_a else None,
            is_active=True,
        )
        db.add_all([u_sa, u_own_a, u_stf_b2])
        db.commit()

    try:
        with (
            TestClient(app) as client_sa,
            TestClient(app) as client_own_a,
            TestClient(app) as client_stf_b2,
        ):
            hdr_sa = _login_and_csrf(client_sa, sa_id, pin_code)
            hdr_own_a = _login_and_csrf(client_own_a, owner_a_id, pin_code)
            _login_and_csrf(client_stf_b2, staff_a_b2_id, pin_code)

            # 2. Pastikan Superadmin /tenants mengembalikan daftar outlet + fallback default vendor
            sa_tenants = client_sa.get("/api/superadmin/tenants")
            assert sa_tenants.status_code == 200
            t_a_row = next(x for x in sa_tenants.json() if x["public_id"] == t_a_pub)
            assert t_a_row["business_mode"] == "koi_farm"
            assert len(t_a_row["branches"]) == 2
            b2_init = next(b for b in t_a_row["branches"] if b["public_id"] == br_a2_pub)
            assert b2_init["business_mode"] is None
            assert b2_init["effective_business_mode"] == "koi_farm"
            assert b2_init["uses_vendor_default"] is True

            # 3. Override Outlet 2 (br_a2_pub) menjadi grocery_store sementara Vendor & Outlet 1 tetap koi_farm
            sw_b2 = client_sa.put(
                f"/api/superadmin/tenants/{t_a_pub}/branches/{br_a2_pub}/business-mode",
                json={"business_mode": "grocery_store"},
                headers=hdr_sa,
            )
            assert sw_b2.status_code == 200, sw_b2.text
            assert sw_b2.json()["business_mode"] == "grocery_store"
            assert sw_b2.json()["effective_business_mode"] == "grocery_store"
            assert sw_b2.json()["uses_vendor_default"] is False

            # Cek /auth/me Owner (di Outlet 1 -> koi_farm, pond_management aktif) vs Staff Cabang 2 (grocery_store, pond_management off!)
            me_own = client_own_a.get("/api/v1/auth/me").json()
            assert me_own["tenant"]["business_mode"] == "koi_farm"
            assert "pond_management" in me_own["active_addons"]

            me_b2 = client_stf_b2.get("/api/v1/auth/me").json()
            assert me_b2["tenant"]["business_mode"] == "grocery_store"
            assert me_b2["vendor_business_mode"] == "koi_farm"
            assert me_b2["branch_business_mode"] == "grocery_store"
            assert "pond_management" not in me_b2["active_addons"]

            # 4. Ubah mode Vendor -> nila_farm: Outlet 1 ikut nila_farm (fallback), Outlet 2 tetap grocery_store
            sw_vendor = client_sa.put(
                f"/api/superadmin/tenants/{t_a_pub}/business-mode",
                json={"business_mode": "nila_farm"},
                headers=hdr_sa,
            )
            assert sw_vendor.status_code == 200
            branches_after = client_sa.get(f"/api/superadmin/tenants/{t_a_pub}/branches").json()
            b1_after = next(b for b in branches_after if b["public_id"] == br_a1_pub)
            b2_after = next(b for b in branches_after if b["public_id"] == br_a2_pub)
            assert b1_after["uses_vendor_default"] is True
            assert b1_after["effective_business_mode"] == "nila_farm"
            assert b2_after["uses_vendor_default"] is False
            assert b2_after["effective_business_mode"] == "grocery_store"

            # 5. Reset Outlet 2 ke "inherit" (null) -> kembali fallback mengikuti vendor (nila_farm)
            reset_b2 = client_sa.patch(
                f"/api/superadmin/tenants/{t_a_pub}/branches/{br_a2_pub}/business-mode",
                json={"business_mode": None},
                headers=hdr_sa,
            )
            assert reset_b2.status_code == 200
            assert reset_b2.json()["uses_vendor_default"] is True
            assert reset_b2.json()["effective_business_mode"] == "nila_farm"

            me_b2_reset = client_stf_b2.get("/api/v1/auth/me").json()
            assert me_b2_reset["tenant"]["business_mode"] == "nila_farm"
            assert "pond_management" in me_b2_reset["active_addons"]

            # 6. Verifikasi pemisahan Add-On Tersedia vs Rencana Add-On + Decimal(18,2)
            addons_sum = client_sa.get(f"/api/v1/settings/addons?tenant_id={t_a_pub}").json()
            catalog = addons_sum["catalog_addons"]
            ready_items = [c for c in catalog if c["availability_status"] == "tersedia"]
            planned_items = [c for c in catalog if c["availability_status"] == "rencana_addon"]
            assert len(ready_items) >= 5
            assert len(planned_items) >= 1
            for c in catalog:
                Decimal(str(c["monthly_price"]))

            # 7. Isolasi tenant_id & RBAC ketat
            cross_branch = client_sa.put(
                f"/api/superadmin/tenants/{t_a_pub}/branches/{br_b1_pub}/business-mode",
                json={"business_mode": "koi_farm"},
                headers=hdr_sa,
            )
            assert cross_branch.status_code == 404, "Tidak boleh mengubah outlet tenant lain!"

            bad_mode = client_sa.put(
                f"/api/superadmin/tenants/{t_a_pub}/branches/{br_a1_pub}/business-mode",
                json={"business_mode": "mode_ilegal"},
                headers=hdr_sa,
            )
            assert bad_mode.status_code == 400

            non_sa_list = client_own_a.get(f"/api/superadmin/tenants/{t_a_pub}/branches")
            assert non_sa_list.status_code == 403
            non_sa_put = client_own_a.put(
                f"/api/superadmin/tenants/{t_a_pub}/branches/{br_a1_pub}/business-mode",
                json={"business_mode": "grocery_store"},
                headers=hdr_own_a,
            )
            assert non_sa_put.status_code == 403

        print("[TASK_74A] Switch mode vendor & outlet, fallback outlet, Add-On tersedia vs rencana, & isolasi tenant LULUS 100%.")
        return 0
    finally:
        with SessionLocal() as db:
            _cleanup_tenant(db, t_a_pub)
            _cleanup_tenant(db, t_b_pub)
            db.execute(delete(User).where(User.identifier == sa_id))
            db.commit()


if __name__ == "__main__":
    raise SystemExit(main())
