import sys
import uuid
from pathlib import Path
from typing import Dict

from dotenv import load_dotenv
from fastapi.testclient import TestClient
from sqlalchemy import delete, select

BACKEND_DIR = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(BACKEND_DIR))
load_dotenv(BACKEND_DIR / ".env")

from app.core.crypto_vault import encrypt_secret  # noqa: E402
from app.core.database import SessionLocal  # noqa: E402
from app.core.init_db import init_db  # noqa: E402
from app.main import app  # noqa: E402
from app.models.accounting import ChartOfAccount  # noqa: E402
from app.models.audit_log import AuditLog  # noqa: E402
from app.models.branch import Branch  # noqa: E402
from app.models.refresh_token import RefreshToken  # noqa: E402
from app.models.tenant import Tenant  # noqa: E402
from app.models.tenant_entitlement import TenantAddon, TenantRole, TenantRolePermission  # noqa: E402
from app.models.tenant_integration import TenantAiProvider  # noqa: E402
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


def _create_tenant(tag: str, suffix: str) -> Dict[str, str]:
    t_pub = str(uuid.uuid4())
    pin = "357911"
    email = f"owner-104-{suffix}-{tag}@niatra.local"
    with SessionLocal() as db:
        now = utcnow()
        tenant = Tenant(
            public_id=t_pub,
            name=f"Farm Mic {suffix} {tag}",
            slug=f"farm-104-{suffix}-{tag}",
            subscription_plan="BASIC",
            subscription_status="AKTIF",
            subscription_start_at=now,
            subscription_expires_at=now.replace(year=2030),
            max_branches=1,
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
            full_name=f"Owner {suffix} {tag}",
            identifier=email,
            email=email,
            password_hash=pin_h,
            pin_hash=pin_h,
            role="owner",
            is_active=True,
        )
        db.add(owner)
        db.commit()
        return {
            "tenant_id": t_pub,
            "branch_id": branch.public_id,
            "email": email,
            "pin": pin,
        }


def _cleanup_tenant(db, tid: str) -> None:
    db.execute(delete(TenantAiProvider).where(TenantAiProvider.tenant_id == tid))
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


def main() -> int:
    init_db()
    tag = uuid.uuid4().hex[:8]
    t1 = _create_tenant(tag, "noapi")
    t2 = _create_tenant(tag, "withapi")

    status_paths = (
        "/api/v1/wizard/voice-sale/status",
        "/api/v1/wizard/voice-income/status",
        "/api/v1/wizard/voice-expense/status",
        "/api/v1/wizard/voice-quick-receipt/status",
    )

    try:
        # Tenant T2 memiliki API AI terenkripsi aktif
        with SessionLocal() as db:
            db.add(
                TenantAiProvider(
                    tenant_id=t2["tenant_id"],
                    provider_code="gemini",
                    display_name="Gemini API",
                    model_name="gemini-2.5-flash",
                    api_key_enc=encrypt_secret(f"AIzaTestKey104_{tag}"),
                    is_active=True,
                    is_primary=True,
                    priority_order=1,
                )
            )
            db.commit()

        c1 = TestClient(app)
        _login_and_csrf(c1, t1["email"], t1["pin"])

        c2 = TestClient(app)
        _login_and_csrf(c2, t2["email"], t2["pin"])

        # 1. T1 tidak punya API key -> wajib is_connected=False + pesan petani, tanpa bocor dari T2
        for path in status_paths:
            r1 = c1.get(f"{path}?branch_public_id={t1['branch_id']}")
            assert r1.status_code == 200, f"{path}: {r1.status_code} {r1.text}"
            j1 = r1.json()
            assert j1["is_connected"] is False, j1
            assert "kunci API" in j1["connection_message"], j1
            assert "AIzaTestKey104" not in r1.text

            # Cross-tenant branch_public_id dari T2 wajib ditolak (404/403 anti-IDOR)
            r_cross = c1.get(f"{path}?branch_public_id={t2['branch_id']}")
            assert r_cross.status_code in (403, 404), r_cross.text

        # 2. T2 punya API key aktif -> wajib is_connected=True dan secret API key tidak pernah terbocor
        for path in status_paths:
            r2 = c2.get(f"{path}?branch_public_id={t2['branch_id']}")
            assert r2.status_code == 200, r2.text
            j2 = r2.json()
            assert j2["is_connected"] is True, j2
            assert j2["ai_provider"] == "gemini"
            assert "AIzaTestKey104" not in r2.text

        # 3. Kunci hanya spasi ("   ") di T1 tidak boleh dianggap terkoneksi
        with SessionLocal() as db:
            t1_row = db.execute(
                select(Tenant).where(Tenant.public_id == t1["tenant_id"])
            ).scalar_one()
            t1_row.ai_api_enabled = True
            t1_row.ai_provider = "gemini"
            t1_row.ai_api_key = encrypt_secret("    ")
            db.commit()

        for path in status_paths:
            r_ws = c1.get(path)
            assert r_ws.status_code == 200
            assert r_ws.json()["is_connected"] is False, r_ws.json()

        # 4. Begitu T1 mengisi API key valid, semua endpoint status otomatis True
        with SessionLocal() as db:
            t1_row = db.execute(
                select(Tenant).where(Tenant.public_id == t1["tenant_id"])
            ).scalar_one()
            t1_row.ai_api_key = encrypt_secret(f"AIzaValidT1_{tag}")
            db.commit()

        for path in status_paths:
            r_ok = c1.get(path)
            assert r_ok.status_code == 200
            assert r_ok.json()["is_connected"] is True, r_ok.json()
            assert "AIzaValidT1" not in r_ok.text

        print("VERIFY_TASK_104=ALL_PASS")
        return 0
    finally:
        with SessionLocal() as db:
            _cleanup_tenant(db, t1["tenant_id"])
            _cleanup_tenant(db, t2["tenant_id"])


if __name__ == "__main__":
    raise SystemExit(main())
