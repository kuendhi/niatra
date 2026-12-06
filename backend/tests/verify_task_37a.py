import sys
import uuid
from datetime import timedelta
from pathlib import Path
from typing import Dict, Optional

from dotenv import load_dotenv
from fastapi.testclient import TestClient
from sqlalchemy import delete, select

BACKEND_DIR = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(BACKEND_DIR))
load_dotenv(BACKEND_DIR / ".env")

from app.controllers.auth_controller import (  # noqa: E402
    DEFAULT_REFRESH_DAYS,
    NON_SUPERADMIN_SESSION_DAYS,
    REMEMBER_ME_REFRESH_DAYS,
    resolve_refresh_days,
)
from app.core.database import SessionLocal  # noqa: E402
from app.middlewares.auth_guard import REFRESH_COOKIE_NAME  # noqa: E402
from app.core.init_db import init_db  # noqa: E402
from app.main import app  # noqa: E402
from app.models.audit_log import AuditLog  # noqa: E402
from app.models.branch import Branch  # noqa: E402
from app.models.refresh_token import RefreshToken  # noqa: E402
from app.models.tenant import Tenant  # noqa: E402
from app.models.tenant_entitlement import TenantAddon, TenantRole, TenantRolePermission  # noqa: E402
from app.models.user import User  # noqa: E402
from app.services.entitlement_service import ensure_default_roles, ensure_tenant_addons  # noqa: E402
from app.services.security_utils import ensure_utc, hash_password, utcnow  # noqa: E402

PIN = "357159"


def _cleanup(tenant_pub: str, superadmin_ident: Optional[str]) -> None:
    with SessionLocal() as db:
        if superadmin_ident:
            sa = db.execute(select(User).where(User.identifier == superadmin_ident)).scalar_one_or_none()
            if sa is not None:
                db.execute(delete(RefreshToken).where(RefreshToken.user_id == sa.id))
                db.execute(delete(AuditLog).where(AuditLog.user_id == sa.id))
                db.execute(delete(User).where(User.id == sa.id))
        if tenant_pub:
            uids = db.execute(select(User.id).where(User.tenant_id == tenant_pub)).scalars().all()
            if uids:
                db.execute(delete(RefreshToken).where(RefreshToken.user_id.in_(uids)))
            db.execute(delete(AuditLog).where(AuditLog.tenant_id == tenant_pub))
            db.execute(delete(TenantRolePermission).where(TenantRolePermission.tenant_id == tenant_pub))
            db.execute(delete(TenantRole).where(TenantRole.tenant_id == tenant_pub))
            db.execute(delete(TenantAddon).where(TenantAddon.tenant_id == tenant_pub))
            db.execute(delete(User).where(User.tenant_id == tenant_pub))
            db.execute(delete(Branch).where(Branch.tenant_id == tenant_pub))
            db.execute(delete(Tenant).where(Tenant.public_id == tenant_pub))
        db.commit()


def _setup(tag: str) -> Dict[str, str]:
    now = utcnow()
    with SessionLocal() as db:
        tenant = Tenant(
            name=f"Sesi 90 Hari 37A {tag}",
            slug=f"ses37a-{tag}-{uuid.uuid4().hex[:6]}",
            store_slug=f"ses37a-store-{tag}-{uuid.uuid4().hex[:6]}",
            phone_wa="081234563737",
            city="Blitar",
            address="Jl. Koi 37A",
            subscription_plan="BASIC",
            subscription_status="AKTIF",
            subscription_start_at=now,
            subscription_expires_at=now + timedelta(days=200),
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
        ensure_default_roles(db, tenant.public_id)
        ensure_tenant_addons(db, tenant)
        owner_ident = f"owner37a_{tag}_{uuid.uuid4().hex[:5]}@niatra.test"
        db.add(
            User(
                tenant_id=tenant.public_id,
                branch_id=branch.public_id,
                full_name=f"Owner {tag}",
                identifier=owner_ident,
                email=owner_ident,
                phone="081200003737",
                password_hash=hash_password(PIN),
                pin_hash=hash_password(PIN),
                role="owner",
                is_active=True,
            )
        )
        sa_ident = f"super37a_{tag}_{uuid.uuid4().hex[:5]}@niatra.test"
        db.add(
            User(
                tenant_id=None,
                branch_id=None,
                full_name=f"Super {tag}",
                identifier=sa_ident,
                password_hash=hash_password(PIN),
                pin_hash=hash_password(PIN),
                role="superadmin",
                is_active=True,
            )
        )
        db.commit()
        return {"tenant_id": tenant.public_id, "owner": owner_ident, "super": sa_ident}


def _latest_token_days(user_ident: str) -> float:
    with SessionLocal() as db:
        user = db.execute(select(User).where(User.identifier == user_ident)).scalar_one()
        row = db.execute(
            select(RefreshToken)
            .where(RefreshToken.user_id == user.id, RefreshToken.revoked_at.is_(None))
            .order_by(RefreshToken.id.desc())
        ).scalars().first()
        assert row is not None
        delta = ensure_utc(row.expires_at) - utcnow()
        return delta.total_seconds() / 86400.0


def _cookie_max_age(res, name: str) -> int:
    for header in res.headers.get_list("set-cookie"):
        if header.startswith(f"{name}="):
            for part in header.split(";"):
                part = part.strip()
                if part.lower().startswith("max-age="):
                    return int(part.split("=", 1)[1])
    raise AssertionError(f"Cookie {name} tanpa Max-Age")


def run() -> None:
    print("== Verify TASK_37A: Sesi 90 hari non-superadmin, superadmin normal, profil login ==")

    # 1. Unit helper
    assert NON_SUPERADMIN_SESSION_DAYS == 90
    assert resolve_refresh_days("owner", False) == 90
    assert resolve_refresh_days("owner", True) == 90
    assert resolve_refresh_days("branch_admin", False) == 90
    assert resolve_refresh_days("staff", True) == 90
    assert resolve_refresh_days("superadmin", False) == DEFAULT_REFRESH_DAYS == 1
    assert resolve_refresh_days("superadmin", True) == REMEMBER_ME_REFRESH_DAYS == 30

    init_db()
    tag = uuid.uuid4().hex[:6]
    data = _setup(tag)
    try:
        # 2. Login owner (tanpa remember_me) -> refresh token 90 hari + cookie Max-Age 90 hari
        with TestClient(app) as client:
            res = client.post(
                "/api/v1/auth/login",
                json={"identifier": data["owner"], "pin": PIN, "remember_me": False},
            )
            assert res.status_code == 200, res.text
            body = res.json()
            # Data profil untuk halaman login tersimpan (nama, kontak, avatar key)
            assert body["full_name"].startswith("Owner")
            assert body.get("phone") == "081200003737"
            assert body.get("email") == data["owner"]
            assert "avatar_url" in body
            assert "pin" not in body and "pin_hash" not in body and "password_hash" not in body
            assert _cookie_max_age(res, REFRESH_COOKIE_NAME) == 90 * 86400
            days = _latest_token_days(data["owner"])
            assert 89.9 < days <= 90.01, f"Owner harus 90 hari, dapat {days}"

            # Refresh (rotasi) tetap 90 hari
            res_ref = client.post("/api/auth/refresh", headers={"X-CSRF-Token": client.cookies.get("XSRF-TOKEN") or ""})
            assert res_ref.status_code == 200, res_ref.text
            days_ref = _latest_token_days(data["owner"])
            assert 89.9 < days_ref <= 90.01, f"Refresh owner harus 90 hari, dapat {days_ref}"

        # 3. Login superadmin: normal (1 hari tanpa remember_me, 30 hari dengan remember_me)
        with TestClient(app) as client_sa:
            res_sa = client_sa.post(
                "/api/v1/auth/login",
                json={"identifier": data["super"], "pin": PIN, "remember_me": False},
            )
            assert res_sa.status_code == 200, res_sa.text
            d_sa = _latest_token_days(data["super"])
            assert 0.9 < d_sa <= 1.01, f"Superadmin harus normal 1 hari, dapat {d_sa}"

        with TestClient(app) as client_sa2:
            res_sa2 = client_sa2.post(
                "/api/v1/auth/login",
                json={"identifier": data["super"], "pin": PIN, "remember_me": True},
            )
            assert res_sa2.status_code == 200, res_sa2.text
            d_sa2 = _latest_token_days(data["super"])
            assert 29.9 < d_sa2 <= 30.01, f"Superadmin remember_me harus 30 hari, dapat {d_sa2}"
            assert d_sa2 < 90

        print("SEMUA UJI TASK_37A (SESI 90 HARI NON-SUPERADMIN, SUPERADMIN NORMAL, DATA PROFIL LOGIN) LULUS!")
    finally:
        _cleanup(data["tenant_id"], data["super"])


if __name__ == "__main__":
    run()
