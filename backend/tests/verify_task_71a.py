import json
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
REPO_ROOT = BACKEND_DIR.parent
FRONTEND_DIST_DIR = REPO_ROOT / "frontend" / "dist"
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
    VALID_BUSINESS_MODES,
    is_addon_allowed_for_business_mode,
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


def _verify_frontend_build_artifacts() -> None:
    version_file = FRONTEND_DIST_DIR / "version.json"
    htaccess_file = FRONTEND_DIST_DIR / ".htaccess"
    index_file = FRONTEND_DIST_DIR / "index.html"

    assert version_file.exists(), "frontend/dist/version.json tidak ditemukan."
    assert htaccess_file.exists(), "frontend/dist/.htaccess wajib ada untuk SPA Shared Hosting."
    assert index_file.exists(), "frontend/dist/index.html tidak ditemukan."

    version_data = json.loads(version_file.read_text(encoding="utf-8"))
    assert version_data.get("build_id"), "build_id pada version.json kosong."
    assert version_data.get("built_at"), "built_at pada version.json kosong."

    map_files = list(FRONTEND_DIST_DIR.rglob("*.map"))
    assert len(map_files) == 0, f"Ditemukan file sourcemap terlarang: {map_files}"

    index_html = index_file.read_text(encoding="utf-8")
    assert "/niatra/assets/" in index_html, "Asset path /niatra/assets/ tidak ditemukan pada dist/index.html."
    assert "http://127.0.0.1" not in index_html and "http://localhost" not in index_html


def main() -> int:
    _verify_frontend_build_artifacts()
    print("[TASK_71A] Verifikasi artefak build produksi frontend & version.json LULUS.")

    init_db()
    tag = uuid.uuid4().hex[:8]
    sa_id = f"sa71a-{tag}@test.local"
    owner_a_id = f"own71a-a-{tag}@test.local"
    owner_b_id = f"own71a-b-{tag}@test.local"
    staff_a_id = f"stf71a-a-{tag}@test.local"
    t_a_pub = f"t71a-{tag}"
    t_b_pub = f"t71b-{tag}"
    created_tenant_pub = ""
    pin_code = "717171"

    with SessionLocal() as db:
        now = utcnow()
        t_a = Tenant(
            public_id=t_a_pub,
            name=f"Vendor 71A {tag}",
            slug=f"vendor-71a-{tag}",
            subscription_plan="TANI_BUDIDAYA",
            subscription_status="AKTIF",
            subscription_start_at=now - timedelta(days=1),
            subscription_expires_at=now + timedelta(days=30),
            max_branches=5,
            business_mode="koi_farm",
        )
        t_b = Tenant(
            public_id=t_b_pub,
            name=f"Toko 71B {tag}",
            slug=f"toko-71b-{tag}",
            subscription_plan="BISNIS",
            subscription_status="AKTIF",
            subscription_start_at=now - timedelta(days=1),
            subscription_expires_at=now + timedelta(days=30),
            max_branches=3,
            business_mode="grocery_store",
        )
        db.add_all([t_a, t_b])
        db.flush()

        for t_obj in (t_a, t_b):
            ensure_tenant_addons(db, t_obj)
            ensure_default_roles(db, t_obj.public_id)
            ensure_tenant_coa(db, t_obj.public_id)

        br_a = Branch(tenant_id=t_a_pub, name="Cabang A", is_main=True, is_active=True)
        br_b = Branch(tenant_id=t_b_pub, name="Cabang B", is_main=True, is_active=True)
        db.add_all([br_a, br_b])
        db.flush()
        get_or_create_default_warehouse(db, t_a_pub, br_a.public_id)
        get_or_create_default_warehouse(db, t_b_pub, br_b.public_id)

        seller_role_a = db.execute(
            select(TenantRole).where(
                TenantRole.tenant_id == t_a_pub,
                TenantRole.name == "Seller",
            )
        ).scalar_one_or_none()

        u_sa = User(
            tenant_id=None,
            branch_id=None,
            full_name=f"SuperAdmin 71A {tag}",
            identifier=sa_id,
            email=sa_id,
            password_hash=hash_password(pin_code),
            pin_hash=hash_password(pin_code),
            role="superadmin",
            is_active=True,
        )
        u_own_a = User(
            tenant_id=t_a_pub,
            branch_id=br_a.public_id,
            full_name=f"Owner A {tag}",
            identifier=owner_a_id,
            email=owner_a_id,
            password_hash=hash_password(pin_code),
            pin_hash=hash_password(pin_code),
            role="owner",
            is_active=True,
        )
        u_own_b = User(
            tenant_id=t_b_pub,
            branch_id=br_b.public_id,
            full_name=f"Owner B {tag}",
            identifier=owner_b_id,
            email=owner_b_id,
            password_hash=hash_password(pin_code),
            pin_hash=hash_password(pin_code),
            role="owner",
            is_active=True,
        )
        u_stf_a = User(
            tenant_id=t_a_pub,
            branch_id=br_a.public_id,
            full_name=f"Seller A {tag}",
            identifier=staff_a_id,
            email=staff_a_id,
            password_hash=hash_password(pin_code),
            pin_hash=hash_password(pin_code),
            role="staff",
            custom_role_id=seller_role_a.id if seller_role_a else None,
            is_active=True,
        )
        db.add_all([u_sa, u_own_a, u_own_b, u_stf_a])
        db.commit()

    try:
        with (
            TestClient(app) as client_anon,
            TestClient(app) as client_sa,
            TestClient(app) as client_a,
            TestClient(app) as client_b,
            TestClient(app) as client_stf,
        ):
            # 1. Health & Auth guards
            assert client_anon.get("/api/v1/health").status_code == 200
            assert client_anon.get("/api/v1/packages").status_code == 401
            assert client_anon.get("/api/v1/settings/addons").status_code == 401

            hdr_sa = _login_and_csrf(client_sa, sa_id, pin_code)
            _login_and_csrf(client_a, owner_a_id, pin_code)
            hdr_b = _login_and_csrf(client_b, owner_b_id, pin_code)
            _login_and_csrf(client_stf, staff_a_id, pin_code)

            # 2. RBAC & Anti-IDOR checks pada endpoint paket, add-on, dan mode usaha
            assert client_a.get("/api/superadmin/packages").status_code == 403
            assert client_stf.get("/api/v1/settings/addons").status_code == 403
            assert client_stf.get("/api/v1/settings/rbac/roles").status_code == 403

            sa_pkg_res = client_sa.get("/api/superadmin/packages")
            assert sa_pkg_res.status_code == 200, sa_pkg_res.text
            sa_pkgs = sa_pkg_res.json()
            assert len(sa_pkgs.get("plans", [])) >= 3
            for p in sa_pkgs["plans"]:
                assert Decimal(str(p["monthly_price"])) >= Decimal("0.00")
                assert Decimal(str(p["yearly_price"])) >= Decimal("0.00")

            # Tenant Owner B mencoba query tenant_id milik A -> sistem mengunci ke B (anti-IDOR)
            b_addons = client_b.get(f"/api/v1/settings/addons?tenant_id={t_a_pub}")
            assert b_addons.status_code == 200
            assert b_addons.json()["tenant_public_id"] == t_b_pub
            assert b_addons.json()["business_mode"] == "grocery_store"

            # 3. Smoke-test semua 5 Mode Usaha + Add-On Sync + RBAC Matrix + Bridge Registry
            for mode in VALID_BUSINESS_MODES:
                sw = client_sa.patch(
                    f"/api/superadmin/tenants/{t_a_pub}/business-mode",
                    json={"business_mode": mode},
                    headers=hdr_sa,
                )
                assert sw.status_code == 200, f"Switch mode {mode} gagal: {sw.text}"
                assert sw.json()["business_mode"] == mode

                addons_data = client_a.get("/api/v1/settings/addons").json()
                assert addons_data["business_mode"] == mode
                pond_row = next(
                    x for x in addons_data["addons"] if x["addon_code"] == "pond_management"
                )
                expected_pond_relevant = is_addon_allowed_for_business_mode(mode, "pond_management")
                assert pond_row["is_relevant_for_mode"] is expected_pond_relevant
                if mode in ("koi_farm", "nila_farm"):
                    assert pond_row["is_effectively_active"] is True
                elif mode in ("palawija_farm", "grocery_store"):
                    assert pond_row["is_effectively_active"] is False

                reg_data = client_a.get("/api/v1/addons/registry").json()
                assert "core" in reg_data["active_modules"]
                assert "warehouse" in reg_data["active_modules"]
                if mode == "palawija_farm":
                    assert "land_orchard" in reg_data["active_modules"]
                    assert "pond_cultivation" not in reg_data["active_modules"]
                elif mode == "grocery_store":
                    assert "pond_cultivation" not in reg_data["active_modules"]
                    assert "land_orchard" not in reg_data["active_modules"]

                rbac_data = client_a.get("/api/v1/settings/rbac/roles").json()
                ponds_mod = next(m for m in rbac_data["modules"] if m["module_code"] == "ponds")
                assert ponds_mod["addon_active"] is pond_row["is_effectively_active"]

            # 4. Smoke-test buat vendor baru dengan mode grocery_store + paket TANI_BUDIDAYA
            create_res = client_sa.post(
                "/api/superadmin/tenants",
                json={
                    "farm_name": f"Toko Smoke 71A {tag}",
                    "owner_name": f"Pemilik Smoke {tag}",
                    "owner_identifier": f"own71a-new-{tag}@test.local",
                    "owner_pin": pin_code,
                    "subscription_plan": "TANI_BUDIDAYA",
                    "business_mode": "grocery_store",
                    "duration_days": 30,
                    "max_branches": 3,
                },
                headers=hdr_sa,
            )
            assert create_res.status_code == 201, create_res.text
            created_tenant_pub = create_res.json()["public_id"]
            assert create_res.json()["business_mode"] == "grocery_store"

            new_addons = client_sa.get(
                f"/api/v1/settings/addons?tenant_id={created_tenant_pub}"
            ).json()
            new_pond = next(
                x for x in new_addons["addons"] if x["addon_code"] == "pond_management"
            )
            assert new_pond["is_effectively_active"] is False

            # Uji ganti paket pada tenant B -> tetap mematuhi RBAC & mode grocery_store
            apply_b = client_sa.post(
                f"/api/superadmin/tenants/{t_b_pub}/apply-package",
                json={"plan_code": "BISNIS"},
                headers=hdr_sa,
            )
            assert apply_b.status_code == 200, apply_b.text
            assert apply_b.json()["current_plan_code"] == "BISNIS"
            assert client_b.put(
                f"/api/superadmin/tenants/{t_a_pub}/business-mode",
                json={"business_mode": "koi_farm"},
                headers=hdr_b,
            ).status_code == 403

        print("[TASK_71A] Smoke-test endpoint mode usaha, paket, add-on, RBAC, & build LULUS 100%.")
        return 0
    finally:
        with SessionLocal() as db:
            for tid in (t_a_pub, t_b_pub, created_tenant_pub):
                if tid:
                    _cleanup_tenant(db, tid)
            db.execute(delete(User).where(User.identifier == sa_id))
            db.commit()


if __name__ == "__main__":
    raise SystemExit(main())
