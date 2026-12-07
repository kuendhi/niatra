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
    RentalPricingRule,
    TenantAddon,
    TenantBillingPayment,
    TenantRole,
    TenantRolePermission,
    VendorRentalContract,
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
    db.execute(delete(TenantBillingPayment).where(TenantBillingPayment.tenant_id == tid))
    db.execute(delete(VendorRentalContract).where(VendorRentalContract.tenant_id == tid))
    db.execute(delete(RentalPricingRule).where(RentalPricingRule.tenant_id == tid))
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
    sa_id = f"sa75a-{tag}@test.local"
    owner_a_id = f"own75a-a-{tag}@test.local"
    owner_b_id = f"own75a-b-{tag}@test.local"
    t_a_pub = f"t75aa-{tag}"
    t_b_pub = f"t75ab-{tag}"
    pin_code = "757599"

    with SessionLocal() as db:
        now = utcnow()
        t_a = Tenant(
            public_id=t_a_pub,
            name=f"Vendor 75A Koi {tag}",
            slug=f"vendor-75a-a-{tag}",
            subscription_plan="BASIC",
            subscription_status="AKTIF",
            subscription_start_at=now - timedelta(days=27),
            subscription_expires_at=now + timedelta(days=3),
            grace_period_days=3,
            billing_amount=Decimal("199000.00"),
            max_branches=1,
            business_mode="koi_farm",
            is_active=True,
        )
        t_b = Tenant(
            public_id=t_b_pub,
            name=f"Vendor 75A Toko {tag}",
            slug=f"vendor-75a-b-{tag}",
            subscription_plan="PRO",
            subscription_status="AKTIF",
            subscription_start_at=now - timedelta(days=10),
            subscription_expires_at=now + timedelta(days=50),
            grace_period_days=3,
            billing_amount=Decimal("299000.00"),
            max_branches=2,
            business_mode="toko_kelontong",
            is_active=True,
        )
        db.add_all([t_a, t_b])
        db.flush()

        for t_obj in (t_a, t_b):
            ensure_tenant_addons(db, t_obj)
            ensure_default_roles(db, t_obj.public_id)
            ensure_tenant_coa(db, t_obj.public_id)

        br_a = Branch(tenant_id=t_a_pub, name="Kolam Utama A", is_main=True, is_active=True)
        br_b = Branch(tenant_id=t_b_pub, name="Toko Utama B", is_main=True, is_active=True)
        db.add_all([br_a, br_b])
        db.flush()
        get_or_create_default_warehouse(db, t_a_pub, br_a.public_id)
        get_or_create_default_warehouse(db, t_b_pub, br_b.public_id)
        b_b_pub = br_b.public_id

        pin_hash = hash_password(pin_code)
        u_sa = User(
            tenant_id=None,
            branch_id=None,
            identifier=sa_id,
            email=sa_id,
            full_name=f"SuperAdmin 75A {tag}",
            role="superadmin",
            password_hash=pin_hash,
            pin_hash=pin_hash,
            is_active=True,
        )
        u_a = User(
            tenant_id=t_a_pub,
            branch_id=br_a.public_id,
            identifier=owner_a_id,
            email=owner_a_id,
            full_name=f"Owner Koi 75A {tag}",
            role="owner",
            password_hash=pin_hash,
            pin_hash=pin_hash,
            is_active=True,
        )
        u_b = User(
            tenant_id=t_b_pub,
            branch_id=b_b_pub,
            identifier=owner_b_id,
            email=owner_b_id,
            full_name=f"Owner Toko 75A {tag}",
            role="owner",
            password_hash=pin_hash,
            pin_hash=pin_hash,
            is_active=True,
        )
        db.add_all([u_sa, u_a, u_b])
        db.commit()

    try:
        with TestClient(app) as owner_client, TestClient(app) as sa_client:
            # 1. Tahap DUE_SOON (3 hari lagi jatuh tempo): Owner masih bisa login & melihat status due_soon
            _login_and_csrf(owner_client, owner_a_id, pin_code)
            me_due_soon = owner_client.get("/api/v1/auth/me")
            assert me_due_soon.status_code == 200, me_due_soon.text
            me_tenant = me_due_soon.json()["tenant"]
            assert me_tenant["billing_lifecycle_status"] == "due_soon", me_tenant
            assert me_tenant["in_grace_period"] is False, me_tenant
            assert me_tenant["billing_notice"], "Harus ada pemberitahuan jatuh tempo."

            # RBAC: owner dilarang akses endpoint monitoring superadmin
            deny_mon = owner_client.get("/api/superadmin/billing-due-monitoring")
            assert deny_mon.status_code == 403, f"Harusnya 403 untuk owner, dapat {deny_mon.status_code}"

            # SuperAdmin melihat Tenant A masuk grup due_soon dengan nominal Decimal(18,2)
            sa_headers = _login_and_csrf(sa_client, sa_id, pin_code)
            mon_res = sa_client.get("/api/superadmin/billing-due-monitoring?soon_days=7")
            assert mon_res.status_code == 200, mon_res.text
            mon_data = mon_res.json()
            item_a = next((x for x in mon_data["items"] if x["tenant_public_id"] == t_a_pub), None)
            assert item_a is not None, "Tenant A tidak muncul di monitoring jatuh tempo."
            assert item_a["lifecycle_status"] == "due_soon", item_a
            assert Decimal(str(item_a["due_amount"])) == Decimal("199000.00"), item_a
            assert item_a["login_allowed"] is True, item_a

            # 2. Tahap GRACE_PERIOD (lewat 1 hari, grace default 3 hari): Login tetap DIIZINKAN
            with SessionLocal() as db:
                row_a = db.execute(select(Tenant).where(Tenant.public_id == t_a_pub)).scalar_one()
                row_a.subscription_expires_at = utcnow() - timedelta(days=1)
                db.commit()

            with TestClient(app) as owner_grace_client:
                grace_login = owner_grace_client.post(
                    "/api/v1/auth/login", json={"identifier": owner_a_id, "pin": pin_code}
                )
                assert grace_login.status_code == 200, (
                    f"Login masa tenggang harus tetap diizinkan: {grace_login.text}"
                )
                grace_tenant = grace_login.json()["tenant"]
                assert grace_tenant["billing_lifecycle_status"] == "grace_period", grace_tenant
                assert grace_tenant["in_grace_period"] is True, grace_tenant
                assert grace_tenant["grace_days_remaining"] >= 1, grace_tenant
                assert "masa tenggang" in (grace_tenant.get("billing_notice") or "").lower(), grace_tenant

                me_grace = owner_grace_client.get("/api/v1/auth/me")
                assert me_grace.status_code == 200
                assert me_grace.json()["tenant"]["in_grace_period"] is True

                mon_grace = sa_client.get("/api/superadmin/billing-due-monitoring?soon_days=7").json()
                item_a_grace = next((x for x in mon_grace["items"] if x["tenant_public_id"] == t_a_pub), None)
                assert item_a_grace is not None and item_a_grace["lifecycle_status"] == "grace_period", item_a_grace
                assert item_a_grace["login_allowed"] is True

                # 3. Ubah grace period oleh Superadmin & verifikasi RBAC owner ditolak
                deny_gp = owner_grace_client.patch(
                    f"/api/superadmin/tenants/{t_a_pub}/grace-period",
                    json={"grace_period_days": 5},
                    headers={"X-CSRF-Token": owner_grace_client.cookies.get("XSRF-TOKEN") or ""},
                )
                assert deny_gp.status_code == 403

            ok_gp = sa_client.patch(
                f"/api/superadmin/tenants/{t_a_pub}/grace-period",
                json={"grace_period_days": 5},
                headers=sa_headers,
            )
            assert ok_gp.status_code == 200, ok_gp.text
            assert ok_gp.json()["grace_period_days"] == 5

            # 4. Tahap EXPIRED_DISABLED (lewat 7 hari > grace 5 hari): Login OTOMATIS TERBLOKIR + DB auto-disable
            with SessionLocal() as db:
                row_a = db.execute(select(Tenant).where(Tenant.public_id == t_a_pub)).scalar_one()
                row_a.subscription_expires_at = utcnow() - timedelta(days=7)
                db.commit()

            with TestClient(app) as blocked_client:
                blocked_login = blocked_client.post(
                    "/api/v1/auth/login", json={"identifier": owner_a_id, "pin": pin_code}
                )
                assert blocked_login.status_code == 403, (
                    f"Lewat masa tenggang wajib blokir login (403), dapat {blocked_login.status_code}: {blocked_login.text}"
                )

            # Pastikan state auto-disable benar-benar ter-commit ke DB MySQL!
            with SessionLocal() as db:
                row_a_db = db.execute(select(Tenant).where(Tenant.public_id == t_a_pub)).scalar_one()
                assert row_a_db.subscription_status == "EXPIRED", (
                    f"Status DB harus EXPIRED, dapat {row_a_db.subscription_status}"
                )
                assert row_a_db.is_active is False, "is_active di DB harus False setelah melewati masa tenggang."

            mon_expired = sa_client.get("/api/superadmin/billing-due-monitoring?soon_days=7").json()
            item_a_exp = next((x for x in mon_expired["items"] if x["tenant_public_id"] == t_a_pub), None)
            assert item_a_exp is not None and item_a_exp["lifecycle_status"] == "expired_disabled", item_a_exp
            assert item_a_exp["login_allowed"] is False

            # 5. Anti-float & Anti-IDOR lintas tenant pada confirm-payment
            bad_float = sa_client.post(
                f"/api/superadmin/tenants/{t_a_pub}/confirm-payment",
                json={"amount_paid": 250000.5, "duration_code": "3_months", "payment_method": "transfer"},
                headers=sa_headers,
            )
            assert bad_float.status_code == 422, f"Float wajib ditolak 422, dapat {bad_float.status_code}"

            bad_idor_branch = sa_client.post(
                f"/api/superadmin/tenants/{t_a_pub}/confirm-payment",
                json={
                    "amount_paid": "250000.00",
                    "duration_code": "3_months",
                    "branch_public_id": b_b_pub,
                    "payment_method": "transfer",
                },
                headers=sa_headers,
            )
            assert bad_idor_branch.status_code == 404, (
                f"Branch lintas tenant wajib ditolak 404, dapat {bad_idor_branch.status_code}"
            )

            # 6. Konfirmasi bayar sah -> OTOMATIS aktif kembali & Owner bisa login lagi seketika!
            confirm_res = sa_client.post(
                f"/api/superadmin/tenants/{t_a_pub}/confirm-payment",
                json={
                    "amount_paid": "250000.00",
                    "duration_code": "3_months",
                    "payment_method": "transfer",
                    "payment_notes": "Pembayaran sewa 3 bulan terverifikasi",
                },
                headers=sa_headers,
            )
            assert confirm_res.status_code == 200, confirm_res.text
            c_data = confirm_res.json()
            assert c_data["tenant"]["subscription_status"] == "AKTIF", c_data["tenant"]
            assert c_data["tenant"]["is_active"] is True, c_data["tenant"]
            assert c_data["tenant"]["in_grace_period"] is False, c_data["tenant"]
            assert Decimal(str(c_data["payment"]["amount_paid"])) == Decimal("250000.00"), c_data["payment"]
            assert c_data["payment"]["duration_days"] == 90, c_data["payment"]

            with TestClient(app) as reactivated_client:
                relogin = reactivated_client.post(
                    "/api/v1/auth/login", json={"identifier": owner_a_id, "pin": pin_code}
                )
                assert relogin.status_code == 200, (
                    f"Setelah bayar, owner wajib bisa login lagi: {relogin.text}"
                )
                re_tenant = relogin.json()["tenant"]
                assert re_tenant["billing_lifecycle_status"] == "active", re_tenant
                assert re_tenant["in_grace_period"] is False, re_tenant
                assert re_tenant["days_remaining"] >= 89, re_tenant

            with SessionLocal() as db:
                audit_cnt = (
                    db.execute(
                        select(AuditLog).where(
                            AuditLog.tenant_id == t_a_pub,
                            AuditLog.action == "SUPERADMIN_CONFIRM_BILLING_PAYMENT",
                        )
                    )
                    .scalars()
                    .all()
                )
                assert len(audit_cnt) >= 1, "AuditLog konfirmasi pembayaran wajib tercatat."

        print("VERIFY_TASK_75A_OK")
        return 0
    finally:
        with SessionLocal() as db:
            _cleanup_tenant(db, t_a_pub)
            _cleanup_tenant(db, t_b_pub)
            sa_uids = db.execute(select(User.id).where(User.email == sa_id)).scalars().all()
            if sa_uids:
                db.execute(delete(RefreshToken).where(RefreshToken.user_id.in_(sa_uids)))
            db.execute(delete(User).where(User.email == sa_id))
            db.commit()


if __name__ == "__main__":
    raise SystemExit(main())
