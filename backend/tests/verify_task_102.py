import sys
import uuid
from decimal import Decimal
from pathlib import Path
from typing import Dict, List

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
from app.models.refresh_token import RefreshToken  # noqa: E402
from app.models.tenant import Tenant  # noqa: E402
from app.models.tenant_entitlement import (  # noqa: E402
    SubscriptionPlan,
    SubscriptionPlanFeature,
    TenantAddon,
    TenantRole,
    TenantRolePermission,
)
from app.models.tenant_setting import TenantSetting  # noqa: E402
from app.models.user import User  # noqa: E402
from app.services.accounting_service import ensure_tenant_coa  # noqa: E402
from app.services.entitlement_service import ensure_default_roles, ensure_tenant_addons  # noqa: E402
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
    db.execute(delete(User).where(User.tenant_id == tid))
    db.execute(delete(Branch).where(Branch.tenant_id == tid))
    db.execute(delete(Tenant).where(Tenant.public_id == tid))
    db.commit()


def _cleanup_custom_plan(db, plan_code: str) -> None:
    plan = db.execute(
        select(SubscriptionPlan).where(SubscriptionPlan.plan_code == plan_code)
    ).scalar_one_or_none()
    if plan is not None:
        db.execute(delete(SubscriptionPlanFeature).where(SubscriptionPlanFeature.plan_id == plan.id))
        db.delete(plan)
        db.commit()


def main() -> int:
    init_db()
    tag = uuid.uuid4().hex[:8]
    t_pub = str(uuid.uuid4())
    pin = "357911"
    owner_email = f"owner-102-{tag}@niatra.local"
    custom_plan_code = f"PAKET_102_{tag.upper()}"

    try:
        with SessionLocal() as db:
            now = utcnow()
            tenant = Tenant(
                public_id=t_pub,
                name=f"Usaha Uji Paket {tag}",
                slug=f"usaha-102-{tag}",
                subscription_plan="BASIC",
                subscription_status="AKTIF",
                subscription_start_at=now,
                subscription_expires_at=now.replace(year=2030),
                max_branches=2,
                ai_api_enabled=False,
            )
            db.add(tenant)
            db.flush()
            branch = Branch(
                tenant_id=t_pub,
                name="Cabang Utama",
                is_main=True,
                is_active=True,
            )
            db.add(branch)
            db.flush()
            ensure_tenant_addons(db, tenant)
            ensure_default_roles(db, t_pub)
            ensure_tenant_coa(db, t_pub)
            db.add(TenantSetting(tenant_id=t_pub, is_pkp=False, tax_enabled=False))
            pin_h = hash_password(pin)
            owner = User(
                public_id=str(uuid.uuid4()),
                tenant_id=t_pub,
                branch_id=branch.public_id,
                full_name=f"Owner {tag}",
                identifier=owner_email,
                email=owner_email,
                password_hash=pin_h,
                pin_hash=pin_h,
                role="owner",
                is_active=True,
            )
            db.add(owner)
            db.commit()

        sa_client = TestClient(app)
        sa_csrf = _login_and_csrf(sa_client, "superadmin@nuha.go.id", "191333")

        owner_client = TestClient(app)
        _login_and_csrf(owner_client, owner_email, pin)

        # 1. Pastikan add-on `proposal` terdaftar eksplisit di katalog Super Admin (`Decimal(18,2)`)
        cat_res = sa_client.get("/api/superadmin/packages")
        assert cat_res.status_code == 200, cat_res.text
        catalog_addons: List[Dict] = cat_res.json()["catalog_addons"]
        proposal_cat = [a for a in catalog_addons if a["addon_code"] == "proposal"]
        assert len(proposal_cat) == 1, "Add-On `proposal` wajib terdaftar di katalog Super Admin."
        assert proposal_cat[0]["availability_status"] == "tersedia"
        assert proposal_cat[0]["runtime_addon_code"] == "proposal"
        assert Decimal(str(proposal_cat[0]["monthly_price"])) == Decimal("15000.00")

        # Owner tidak boleh mengakses endpoint Superadmin packages
        assert owner_client.get("/api/superadmin/packages").status_code == 403

        # 2. Buat paket penawaran baru TANPA `proposal`, terapkan ke tenant, pastikan nonaktif
        create_pkg_res = sa_client.post(
            "/api/superadmin/packages",
            headers=sa_csrf,
            json={
                "plan_code": custom_plan_code,
                "name": f"Paket Uji Proposal {tag}",
                "badge_label": "Uji",
                "description": "Paket uji keluar-masuk add-on Proposal",
                "monthly_price": "65000.00",
                "yearly_price": "650000.00",
                "default_max_branches": 1,
                "inherits_core": True,
                "is_recommended": False,
                "is_active": True,
                "sort_order": 99,
                "features": [
                    {"addon_code": "core_erp", "is_inherited_core": False},
                ],
            },
        )
        assert create_pkg_res.status_code == 201, create_pkg_res.text
        assert Decimal(str(create_pkg_res.json()["monthly_price"])) == Decimal("65000.00")

        apply_res = sa_client.post(
            f"/api/superadmin/tenants/{t_pub}/apply-package",
            headers=sa_csrf,
            json={"plan_code": custom_plan_code},
        )
        assert apply_res.status_code == 200, apply_res.text
        applied_prop = [
            a for a in apply_res.json()["addons"] if a["addon_code"] == "proposal"
        ][0]
        assert applied_prop["is_effectively_active"] is False

        me_before = owner_client.get("/api/auth/me")
        assert me_before.status_code == 200
        assert "proposal" not in me_before.json()["active_addons"]
        assert owner_client.get("/api/v1/proposals").status_code == 403

        # 3. Masukkan add-on `proposal` ke dalam paket tersebut via PUT /api/superadmin/packages/{plan_code}
        add_res = sa_client.put(
            f"/api/superadmin/packages/{custom_plan_code}",
            headers=sa_csrf,
            json={
                "features": [
                    {"addon_code": "core_erp", "is_inherited_core": False},
                    {"addon_code": "proposal", "is_inherited_core": False, "note": "Termasuk Add-On Proposal"},
                ],
            },
        )
        assert add_res.status_code == 200, add_res.text
        feat_codes_after_add = [f["addon_code"] for f in add_res.json()["features"]]
        assert "proposal" in feat_codes_after_add

        # Pastikan status terbaca konsisten saat paket dibuka ulang DAN saat dicek tenant pemakai paket
        reopen_pkg = [p for p in sa_client.get("/api/superadmin/packages").json()["plans"] if p["plan_code"] == custom_plan_code][0]
        assert "proposal" in [f["addon_code"] for f in reopen_pkg["features"]]

        me_included = owner_client.get("/api/auth/me")
        assert me_included.status_code == 200
        assert "proposal" in me_included.json()["active_addons"]

        addons_summary_in = owner_client.get("/api/v1/settings/addons")
        assert addons_summary_in.status_code == 200
        prop_addon_row = [a for a in addons_summary_in.json()["addons"] if a["addon_code"] == "proposal"][0]
        assert prop_addon_row["is_effectively_active"] is True
        assert owner_client.get("/api/v1/proposals").status_code == 200

        # 4. Keluarkan add-on `proposal` dari paket penawaran tersebut & cek konsistensi ulang
        rem_res = sa_client.put(
            f"/api/superadmin/packages/{custom_plan_code}",
            headers=sa_csrf,
            json={
                "features": [
                    {"addon_code": "core_erp", "is_inherited_core": False},
                ],
            },
        )
        assert rem_res.status_code == 200, rem_res.text
        assert "proposal" not in [f["addon_code"] for f in rem_res.json()["features"]]

        me_removed = owner_client.get("/api/auth/me")
        assert me_removed.status_code == 200
        assert "proposal" not in me_removed.json()["active_addons"]

        addons_summary_out = owner_client.get("/api/v1/settings/addons")
        assert addons_summary_out.status_code == 200
        prop_addon_out = [a for a in addons_summary_out.json()["addons"] if a["addon_code"] == "proposal"][0]
        assert prop_addon_out["is_effectively_active"] is False
        assert owner_client.get("/api/v1/proposals").status_code == 403

        # 5. Pastikan audit log perubahan paket & apply tercatat
        with SessionLocal() as db:
            pkg_plan = db.execute(
                select(SubscriptionPlan).where(SubscriptionPlan.plan_code == custom_plan_code)
            ).scalar_one()
            pkg_audits = (
                db.execute(
                    select(AuditLog.action).where(AuditLog.entity_public_id == pkg_plan.public_id)
                )
                .scalars()
                .all()
            )
            assert "SUPERADMIN_CREATE_PACKAGE" in pkg_audits
            assert "SUPERADMIN_UPDATE_PACKAGE" in pkg_audits

        print("[PASS] TASK_102 Proposal add-on registration, package include/exclude toggle, Decimal(18,2), and tenant consistency verified.")
        return 0
    finally:
        with SessionLocal() as db:
            _cleanup_tenant(db, t_pub)
            _cleanup_custom_plan(db, custom_plan_code)


if __name__ == "__main__":
    raise SystemExit(main())
