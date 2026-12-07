import io
import sys
import uuid
from datetime import timedelta
from pathlib import Path
from typing import Dict, List

from dotenv import load_dotenv
from fastapi.testclient import TestClient
from PIL import Image
from sqlalchemy import delete, select

BACKEND_DIR = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(BACKEND_DIR))
load_dotenv(BACKEND_DIR / ".env")

from app.core.config import get_settings  # noqa: E402
from app.core.database import SessionLocal  # noqa: E402
from app.core.init_db import init_db  # noqa: E402
from app.main import app  # noqa: E402
from app.models.accounting import ChartOfAccount  # noqa: E402
from app.models.audit_log import AuditLog  # noqa: E402
from app.models.branch import Branch  # noqa: E402
from app.models.payment_account import PaymentAccount  # noqa: E402
from app.models.pond_warehouse import PondWarehouse  # noqa: E402
from app.models.refresh_token import RefreshToken  # noqa: E402
from app.models.tenant import Tenant  # noqa: E402
from app.models.tenant_entitlement import TenantAddon, TenantRole, TenantRolePermission  # noqa: E402
from app.models.tenant_setting import TenantSetting  # noqa: E402
from app.models.user import User  # noqa: E402
from app.services.accounting_service import ensure_tenant_coa  # noqa: E402
from app.services.entitlement_service import ensure_default_roles, ensure_tenant_addons  # noqa: E402
from app.services.inventory_service import get_or_create_default_warehouse  # noqa: E402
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
        db.execute(delete(PaymentAccount).where(PaymentAccount.tenant_id == tenant_pub))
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
    pin_code = "515151"
    with SessionLocal() as db:
        tenant = Tenant(
            name=f"Farm QRIS 51A {suffix}",
            slug=f"qris51a-{suffix.lower()}-{uuid.uuid4().hex[:6]}",
            store_slug=f"qris51a-store-{suffix.lower()}-{uuid.uuid4().hex[:6]}",
            phone_wa="081251515151",
            city="Blitar",
            address="Jl. Kolam Utama",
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

        ensure_default_roles(db, tenant.public_id)
        owner_ident = f"owner51a_{suffix.lower()}_{uuid.uuid4().hex[:5]}@niatra.test"
        owner = User(
            tenant_id=tenant.public_id,
            branch_id=branch.public_id,
            full_name=f"Owner {suffix}",
            identifier=owner_ident,
            password_hash=hash_password(pin_code),
            pin_hash=hash_password(pin_code),
            role="owner",
            is_active=True,
        )
        db.add(owner)
        ensure_tenant_coa(db, tenant.public_id)
        ensure_tenant_addons(db, tenant)
        get_or_create_default_warehouse(db, tenant.public_id, branch.public_id)
        db.commit()
        return {
            "tenant_id": tenant.public_id,
            "branch_id": branch.public_id,
            "owner_ident": owner_ident,
            "pin": pin_code,
        }


def _make_sample_png() -> bytes:
    img = Image.new("RGB", (280, 280), color=(10, 110, 189))
    buf = io.BytesIO()
    img.save(buf, format="PNG")
    return buf.getvalue()


def main() -> None:
    init_db()
    init_db()
    print("[PASS] init_db() idempotent (2x)")

    t_a: Dict[str, str] = {}
    t_b: Dict[str, str] = {}
    created_files: List[Path] = []

    try:
        t_a = _create_tenant("A")
        t_b = _create_tenant("B")

        with TestClient(app) as client_a:
            login_a = client_a.post(
                "/api/auth/login",
                json={"identifier": t_a["owner_ident"], "password": t_a["pin"]},
            )
            assert login_a.status_code == 200, login_a.text

            # 1. Simpan info rekening bank melalui Pengaturan Profil Outlet (tanpa halaman baru)
            prof_put = client_a.put(
                "/api/v1/settings/profile",
                json={
                    "bank_name": "BCA",
                    "bank_account_number": "8810992233",
                    "bank_account_holder": "Niatra Koi Blitar",
                },
                headers=_csrf_headers(client_a),
            )
            assert prof_put.status_code == 200, prof_put.text
            prof_data = prof_put.json()
            assert prof_data["bank_name"] == "BCA"
            assert prof_data["bank_account_number"] == "8810992233"
            assert prof_data["bank_account_holder"] == "Niatra Koi Blitar"

            # Update ulang rekening -> memastikan row PaymentAccount tersinkron in-place (1 row)
            prof_put2 = client_a.put(
                "/api/v1/settings/profile",
                json={
                    "bank_name": "BRI",
                    "bank_account_number": "005511223344",
                    "bank_account_holder": "Farm Koi Blitar",
                },
                headers=_csrf_headers(client_a),
            )
            assert prof_put2.status_code == 200, prof_put2.text
            with SessionLocal() as db:
                pa_rows = db.execute(
                    select(PaymentAccount).where(PaymentAccount.tenant_id == t_a["tenant_id"])
                ).scalars().all()
                assert len(pa_rows) == 1, f"Expected 1 synced PaymentAccount, got {len(pa_rows)}"
                assert pa_rows[0].bank_name == "BRI"
                assert pa_rows[0].account_number == "005511223344"
                assert pa_rows[0].account_holder == "Farm Koi Blitar"
            print("[PASS] Profile bank fields saved & synced to primary PaymentAccount")

            # 2. Tolak upload QRIS palsu (validasi magic-bytes wajib aktif)
            spoof_qris = client_a.post(
                "/api/v1/settings/qris",
                files={"file": ("evil.png", b"<html><script>alert(1)</script></html>", "image/png")},
                headers=_csrf_headers(client_a),
            )
            assert spoof_qris.status_code == 400, f"Expected 400 on fake image, got {spoof_qris.status_code}"

            # 3. Upload QRIS PNG valid -> dikonversi WebP & aman
            png_bytes = _make_sample_png()
            ok_qris = client_a.post(
                "/api/v1/settings/qris",
                files={"file": ("qris_toko.png", png_bytes, "image/png")},
                headers=_csrf_headers(client_a),
            )
            assert ok_qris.status_code == 200, ok_qris.text
            qris_res = ok_qris.json()
            qris_path = qris_res.get("qris_image_path")
            assert qris_path and qris_path.endswith(".webp"), qris_res
            assert t_a["tenant_id"] in qris_path
            full_qris_file = get_settings().UPLOAD_ROOT.parent / qris_path
            if full_qris_file.exists():
                created_files.append(full_qris_file)
            print("[PASS] QRIS spoof blocked (400) and valid PNG encoded safely to WebP")

            # 4. Pastikan /api/auth/me, /api/v1/settings/profile, dan /api/v1/pos/bootstrap serempak memuat QRIS & bank
            me_res = client_a.get("/api/auth/me")
            assert me_res.status_code == 200, me_res.text
            me_tenant = me_res.json()["tenant"]
            assert me_tenant["qris_image_url"] == f"/{qris_path}"
            assert me_tenant["bank_name"] == "BRI"
            assert me_tenant["bank_account_number"] == "005511223344"
            assert me_tenant["bank_account_holder"] == "Farm Koi Blitar"

            prof_get = client_a.get("/api/v1/settings/profile")
            assert prof_get.status_code == 200, prof_get.text
            pg = prof_get.json()
            assert pg["qris_image_url"] == f"/{qris_path}"
            assert pg["bank_account_number"] == "005511223344"

            boot_res = client_a.get("/api/v1/pos/bootstrap")
            assert boot_res.status_code == 200, boot_res.text
            boot = boot_res.json()
            assert boot["settings"]["qris_image_url"] == f"/{qris_path}"
            assert boot["settings"]["bank_name"] == "BRI"
            assert boot["settings"]["bank_account_number"] == "005511223344"
            assert boot["settings"]["bank_account_holder"] == "Farm Koi Blitar"
            assert len(boot["payment_accounts"]) >= 1
            assert boot["payment_accounts"][0]["account_number"] == "005511223344"
            print("[PASS] /auth/me, /v1/settings/profile, and /v1/pos/bootstrap propagate QRIS & bank info")

        # 5. Isolasi antar-tenant: Tenant B tidak boleh melihat QRIS atau rekening Tenant A
        with TestClient(app) as client_b:
            login_b = client_b.post(
                "/api/auth/login",
                json={"identifier": t_b["owner_ident"], "password": t_b["pin"]},
            )
            assert login_b.status_code == 200, login_b.text
            me_b = client_b.get("/api/auth/me").json()["tenant"]
            assert me_b["qris_image_url"] is None
            assert me_b["bank_name"] is None
            assert me_b["bank_account_number"] is None
            boot_b = client_b.get("/api/v1/pos/bootstrap").json()
            assert boot_b["settings"]["qris_image_url"] is None
            assert boot_b["settings"]["bank_account_number"] is None
            assert boot_b["payment_accounts"] == []
            print("[PASS] Strict tenant isolation verified for QRIS & bank transfer")
    finally:
        for fp in created_files:
            try:
                fp.unlink(missing_ok=True)
            except OSError:
                pass
        _cleanup_tenant(t_a.get("tenant_id", ""))
        _cleanup_tenant(t_b.get("tenant_id", ""))

    print("ALL TASK_51A BACKEND VERIFICATIONS PASSED.")


if __name__ == "__main__":
    main()
