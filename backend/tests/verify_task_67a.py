import sys
import uuid
from datetime import timedelta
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
    normalize_business_mode,
    validate_business_mode,
)
from app.services.entitlement_service import ensure_default_roles, ensure_tenant_addons  # noqa: E402
from app.services.inventory_service import get_or_create_default_warehouse  # noqa: E402
from app.services.security_utils import hash_password, utcnow  # noqa: E402


def _login_and_csrf(client: TestClient, identifier: str, pin: str) -> Dict[str, str]:
    res = client.post("/api/v1/auth/login", json={"identifier": identifier, "pin": pin})
    assert res.status_code == 200, f"Login gagal: {res.status_code} {res.text}"
    csrf_cookie = client.cookies.get("XSRF-TOKEN") or ""
    assert csrf_cookie, "Cookie CSRF tidak ditemukan setelah login."
    return {"X-CSRF-Token": csrf_cookie}


def main() -> int:
    # 1. Unit check normalisasi & validasi mode usaha
    assert normalize_business_mode(None) == "koi_farm"
    assert normalize_business_mode("unknown_mode") == "koi_farm"
    assert validate_business_mode("grocery_store") == "grocery_store"
    for mode in VALID_BUSINESS_MODES:
        assert normalize_business_mode(mode) == mode
    try:
        validate_business_mode("mode_tidak_valid")
        raise AssertionError("Harusnya menolak mode usaha tidak valid")
    except ValueError:
        pass
    print("[TASK_67A] Unit test business_mode_service LULUS.")

    init_db()
    tag = uuid.uuid4().hex[:8]
    sa_id = f"sa67a-{tag}@test.local"
    owner_id = f"own67a-{tag}@test.local"
    owner_created_id = f"own67a-new-{tag}@test.local"
    tenant_pub = f"t67a-{tag}"
    created_tenant_pub = ""
    pin_code = "676767"

    with SessionLocal() as db:
        now = utcnow()
        t_obj = Tenant(
            public_id=tenant_pub,
            name=f"Vendor 67A {tag}",
            slug=f"vendor-67a-{tag}",
            subscription_plan="BASIC",
            subscription_status="AKTIF",
            subscription_start_at=now - timedelta(days=1),
            subscription_expires_at=now + timedelta(days=30),
            max_branches=2,
            business_mode="koi_farm",
        )
        db.add(t_obj)
        db.flush()
        ensure_tenant_addons(db, t_obj)
        ensure_default_roles(db, tenant_pub)
        ensure_tenant_coa(db, tenant_pub)
        br = Branch(tenant_id=tenant_pub, name="Cabang Utama", is_main=True, is_active=True)
        db.add(br)
        db.flush()
        get_or_create_default_warehouse(db, tenant_pub, br.public_id)

        sa_user = User(
            tenant_id=None,
            branch_id=None,
            full_name=f"Superadmin {tag}",
            identifier=sa_id,
            email=sa_id,
            password_hash=hash_password(pin_code),
            pin_hash=hash_password(pin_code),
            role="superadmin",
            is_active=True,
        )
        own_user = User(
            tenant_id=tenant_pub,
            branch_id=br.public_id,
            full_name=f"Owner {tag}",
            identifier=owner_id,
            email=owner_id,
            password_hash=hash_password(pin_code),
            pin_hash=hash_password(pin_code),
            role="owner",
            is_active=True,
        )
        db.add_all([sa_user, own_user])
        db.commit()

    try:
        with TestClient(app) as client_sa, TestClient(app) as client_owner:
            hdr_sa = _login_and_csrf(client_sa, sa_id, pin_code)
            hdr_owner = _login_and_csrf(client_owner, owner_id, pin_code)

            # 2. Non-superadmin wajib ditolak (403)
            deny_put = client_owner.put(
                f"/api/superadmin/tenants/{tenant_pub}/business-mode",
                json={"business_mode": "grocery_store"},
                headers=hdr_owner,
            )
            assert deny_put.status_code == 403, f"Harusnya 403, dapat {deny_put.status_code}"

            # 3. Superadmin tolak nilai mode usaha tidak valid (422)
            bad_put = client_sa.put(
                f"/api/superadmin/tenants/{tenant_pub}/business-mode",
                json={"business_mode": "invalid_store"},
                headers=hdr_sa,
            )
            assert bad_put.status_code == 422, f"Harusnya 422, dapat {bad_put.status_code}"

            # 4. Superadmin ubah business_mode ke grocery_store -> /auth/me & /settings/profile sinkron
            ok_put = client_sa.put(
                f"/api/superadmin/tenants/{tenant_pub}/business-mode",
                json={"business_mode": "grocery_store"},
                headers=hdr_sa,
            )
            assert ok_put.status_code == 200, f"Gagal update business_mode: {ok_put.text}"
            assert ok_put.json().get("business_mode") == "grocery_store"

            me_owner = client_owner.get("/api/v1/auth/me")
            assert me_owner.status_code == 200
            assert me_owner.json()["tenant"]["business_mode"] == "grocery_store"

            prof_owner = client_owner.get("/api/v1/settings/profile")
            assert prof_owner.status_code == 200
            assert prof_owner.json().get("business_mode") == "grocery_store"

            # 5. Superadmin buat vendor baru langsung dengan mode palawija_farm
            create_res = client_sa.post(
                "/api/superadmin/tenants",
                json={
                    "farm_name": f"Kebun Jagung {tag}",
                    "city": "Blitar",
                    "owner_name": f"Petani Palawija {tag}",
                    "owner_identifier": owner_created_id,
                    "owner_pin": pin_code,
                    "subscription_plan": "BASIC",
                    "duration_days": 30,
                    "max_branches": 1,
                    "business_mode": "palawija_farm",
                },
                headers=hdr_sa,
            )
            assert create_res.status_code == 201, f"Create vendor gagal: {create_res.text}"
            created_tenant_pub = create_res.json()["public_id"]
            assert create_res.json().get("business_mode") == "palawija_farm"

            # 6. Superadmin ubah mode via PATCH /tenants/{public_id} ke nila_farm & audit log tercatat
            patch_res = client_sa.patch(
                f"/api/superadmin/tenants/{created_tenant_pub}",
                json={"business_mode": "nila_farm"},
                headers=hdr_sa,
            )
            assert patch_res.status_code == 200
            assert patch_res.json().get("business_mode") == "nila_farm"

        with SessionLocal() as db:
            audits = db.execute(
                select(AuditLog.action).where(AuditLog.tenant_id == tenant_pub)
            ).scalars().all()
            assert "SUPERADMIN_UPDATE_TENANT_BUSINESS_MODE" in audits

        print("[TASK_67A] Endpoint Superadmin business_mode, RBAC 403, validasi 422, /auth/me & Audit Log LULUS 100%.")
        return 0
    finally:
        with SessionLocal() as db:
            db.execute(delete(RefreshToken).where(RefreshToken.user_id.in_(
                select(User.id).where(User.identifier.in_([sa_id, owner_id, owner_created_id]))
            )))
            for tid in [t for t in (tenant_pub, created_tenant_pub) if t]:
                db.execute(delete(ChartOfAccount).where(ChartOfAccount.tenant_id == tid))
                db.execute(delete(AuditLog).where(AuditLog.tenant_id == tid))
                db.execute(delete(TenantSetting).where(TenantSetting.tenant_id == tid))
                db.execute(delete(TenantRolePermission).where(TenantRolePermission.tenant_id == tid))
                db.execute(delete(TenantRole).where(TenantRole.tenant_id == tid))
                db.execute(delete(TenantAddon).where(TenantAddon.tenant_id == tid))
                db.execute(delete(PondWarehouse).where(PondWarehouse.tenant_id == tid))
                db.execute(delete(User).where(User.tenant_id == tid))
                db.execute(delete(Branch).where(Branch.tenant_id == tid))
                db.execute(delete(Tenant).where(Tenant.public_id == tid))
            db.execute(delete(User).where(User.identifier == sa_id))
            db.commit()


if __name__ == "__main__":
    raise SystemExit(main())
