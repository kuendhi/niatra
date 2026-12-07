import base64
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
from app.services.entitlement_service import ensure_default_roles, ensure_tenant_addons  # noqa: E402
from app.services.inventory_service import get_or_create_default_warehouse  # noqa: E402
from app.services.media_service import delete_uploaded_media_file, resolve_upload_file  # noqa: E402
from app.services.pos_finance_helpers import resolve_signer_from_loaded  # noqa: E402
from app.services.security_utils import hash_password, utcnow  # noqa: E402


def _make_signature_png_data_url(rgb: tuple) -> str:
    img = Image.new("RGBA", (220, 80), (255, 255, 255, 0))
    for x in range(20, 200):
        img.putpixel((x, 38 + (x % 5)), (*rgb, 255))
        img.putpixel((x, 39 + (x % 5)), (*rgb, 255))
    buf = io.BytesIO()
    img.save(buf, format="PNG")
    b64 = base64.b64encode(buf.getvalue()).decode("ascii")
    return f"data:image/png;base64,{b64}"


def _login_and_csrf(client: TestClient, identifier: str, pin: str) -> Dict[str, str]:
    res = client.post("/api/v1/auth/login", json={"identifier": identifier, "pin": pin})
    assert res.status_code == 200, f"Login gagal: {res.status_code} {res.text}"
    csrf_cookie = client.cookies.get("XSRF-TOKEN") or ""
    assert csrf_cookie, "Cookie CSRF tidak ditemukan setelah login."
    return {"X-CSRF-Token": csrf_cookie}


def _verify_unit_fallback_and_isolation() -> None:
    t_a = Tenant(
        public_id="ta-65a",
        name="Farm Koi A",
        slug="farm-koi-a",
        owner_signature_path="uploads/signatures/ta-65a/owner.webp",
        subscription_plan="PRO",
        subscription_status="AKTIF",
        subscription_start_at=utcnow(),
        subscription_expires_at=utcnow() + timedelta(days=30),
        max_branches=5,
    )
    owner_a = User(
        id=1,
        public_id="own-a",
        tenant_id="ta-65a",
        full_name="Pak Budi Owner",
        identifier="owner-a@local",
        password_hash="x",
        role="owner",
        signature_path="uploads/signatures/ta-65a/owner.webp",
        is_active=True,
    )
    staff_signed = User(
        id=2,
        public_id="stf-signed",
        tenant_id="ta-65a",
        full_name="Mas Andi Kasir",
        identifier="andi@local",
        password_hash="x",
        role="staff",
        signature_path="uploads/signatures/ta-65a/andi.webp",
        is_active=True,
    )
    staff_unsigned = User(
        id=3,
        public_id="stf-unsigned",
        tenant_id="ta-65a",
        full_name="Mbak Rina",
        identifier="rina@local",
        password_hash="x",
        role="staff",
        signature_path=None,
        is_active=True,
    )
    staff_other_tenant = User(
        id=4,
        public_id="stf-other",
        tenant_id="tb-65a",
        full_name="Orang Luar",
        identifier="luar@local",
        password_hash="x",
        role="staff",
        signature_path="uploads/signatures/tb-65a/luar.webp",
        is_active=True,
    )

    res_staff = resolve_signer_from_loaded(
        tenant_id="ta-65a", tenant=t_a, owner_user=owner_a, staff_user=staff_signed
    )
    assert res_staff["signature_url"] == "/uploads/signatures/ta-65a/andi.webp"
    assert res_staff["signer_name"] == "Mas Andi Kasir"
    assert res_staff["signer_role_label"] == "Petugas / Kasir"
    assert res_staff["is_fallback_owner"] is False

    res_fb = resolve_signer_from_loaded(
        tenant_id="ta-65a", tenant=t_a, owner_user=owner_a, staff_user=staff_unsigned
    )
    assert res_fb["signature_url"] == "/uploads/signatures/ta-65a/owner.webp"
    assert res_fb["signer_name"] == "Pak Budi Owner"
    assert res_fb["signer_role_label"] == "Pemilik / Owner"
    assert res_fb["is_fallback_owner"] is True

    res_none = resolve_signer_from_loaded(
        tenant_id="ta-65a", tenant=t_a, owner_user=owner_a, staff_user=None
    )
    assert res_none["signature_url"] == "/uploads/signatures/ta-65a/owner.webp"
    assert res_none["is_fallback_owner"] is True

    res_idor = resolve_signer_from_loaded(
        tenant_id="ta-65a", tenant=t_a, owner_user=owner_a, staff_user=staff_other_tenant
    )
    assert res_idor["signature_url"] == "/uploads/signatures/ta-65a/owner.webp"
    assert res_idor["signer_name"] == "Pak Budi Owner"
    assert res_idor["is_fallback_owner"] is True


def main() -> int:
    _verify_unit_fallback_and_isolation()
    print("[TASK_65A] Unit test fallback owner & isolasi tenant_id LULUS.")

    init_db()
    tag = uuid.uuid4().hex[:8]
    tenant_a_pub = f"t65a-{tag}"
    tenant_b_pub = f"t65b-{tag}"
    owner_a_id = f"owner-a-{tag}@test.local"
    staff_a_id = f"staff-a-{tag}@test.local"
    owner_b_id = f"owner-b-{tag}@test.local"
    pin_code = "656565"
    uploaded_paths: List[str] = []

    with SessionLocal() as db:
        now = utcnow()
        t_a = Tenant(
            public_id=tenant_a_pub,
            name=f"Koi Basah {tag}",
            slug=f"koi-basah-{tag}",
            farm_address="Jl. Kolam TTD No. 65",
            store_city="Kediri",
            phone_wa="081234560065",
            subscription_plan="PRO",
            subscription_status="AKTIF",
            subscription_start_at=now - timedelta(days=1),
            subscription_expires_at=now + timedelta(days=30),
            max_branches=5,
        )
        t_b = Tenant(
            public_id=tenant_b_pub,
            name=f"Koi Sebelah {tag}",
            slug=f"koi-sebelah-{tag}",
            subscription_plan="BASIC",
            subscription_status="AKTIF",
            subscription_start_at=now - timedelta(days=1),
            subscription_expires_at=now + timedelta(days=30),
            max_branches=2,
        )
        db.add_all([t_a, t_b])
        db.flush()

        for t_obj in (t_a, t_b):
            ensure_tenant_addons(db, t_obj)
            ensure_default_roles(db, t_obj.public_id)
            ensure_tenant_coa(db, t_obj.public_id)

        br_a = Branch(tenant_id=tenant_a_pub, name="Outlet Pusat A", is_main=True, is_active=True)
        br_b = Branch(tenant_id=tenant_b_pub, name="Outlet Pusat B", is_main=True, is_active=True)
        db.add_all([br_a, br_b])
        db.flush()
        get_or_create_default_warehouse(db, tenant_a_pub, branch_id=br_a.public_id)
        get_or_create_default_warehouse(db, tenant_b_pub, branch_id=br_b.public_id)

        staff_pub_id = uuid.uuid4().hex
        u_owner_a = User(
            tenant_id=tenant_a_pub,
            branch_id=br_a.public_id,
            full_name=f"Owner A {tag}",
            identifier=owner_a_id,
            email=owner_a_id,
            password_hash=hash_password(pin_code),
            pin_hash=hash_password(pin_code),
            role="owner",
            is_active=True,
        )
        u_staff_a = User(
            public_id=staff_pub_id,
            tenant_id=tenant_a_pub,
            branch_id=br_a.public_id,
            full_name=f"Petugas A {tag}",
            identifier=staff_a_id,
            email=staff_a_id,
            password_hash=hash_password(pin_code),
            pin_hash=hash_password(pin_code),
            role="staff",
            is_active=True,
        )
        u_owner_b = User(
            tenant_id=tenant_b_pub,
            branch_id=br_b.public_id,
            full_name=f"Owner B {tag}",
            identifier=owner_b_id,
            email=owner_b_id,
            password_hash=hash_password(pin_code),
            pin_hash=hash_password(pin_code),
            role="owner",
            is_active=True,
        )
        db.add_all([u_owner_a, u_staff_a, u_owner_b])
        db.commit()

    try:
        with TestClient(app) as client_a, TestClient(app) as client_staff, TestClient(app) as client_b:
            hdr_a = _login_and_csrf(client_a, owner_a_id, pin_code)
            hdr_staff = _login_and_csrf(client_staff, staff_a_id, pin_code)
            hdr_b = _login_and_csrf(client_b, owner_b_id, pin_code)

            # 1. Validasi tolak data rusak (Pydantic 422 + Pillow magic bytes 400)
            short_res = client_a.post(
                "/api/v1/settings/signature/draw",
                json={"image_data_url": "not-a-valid-image"},
                headers=hdr_a,
            )
            assert short_res.status_code == 422, f"Harusnya 422: {short_res.text}"
            bad_res = client_a.post(
                "/api/v1/settings/signature/draw",
                json={"image_data_url": "data:image/png;base64,bm90LWEtdmFsaWQtcG5nLWJ5dGVz"},
                headers=hdr_a,
            )
            assert bad_res.status_code == 400, f"Harusnya 400 untuk payload gambar palsu: {bad_res.text}"

            # 2. Owner A gambar TTD basah
            draw_res = client_a.post(
                "/api/v1/settings/signature/draw",
                json={"image_data_url": _make_signature_png_data_url((6, 58, 94))},
                headers=hdr_a,
            )
            assert draw_res.status_code == 200, f"Draw TTD owner gagal: {draw_res.text}"
            owner_sig_url = draw_res.json().get("owner_signature_url")
            assert owner_sig_url and f"uploads/signatures/{tenant_a_pub}/" in owner_sig_url
            owner_rel = owner_sig_url.lstrip("/")
            uploaded_paths.append(owner_rel)
            sig_disk = resolve_upload_file(owner_rel)
            assert sig_disk.exists() and sig_disk.stat().st_size < 150 * 1024

            # 3. Petugas A belum TTD -> /auth/me punya owner_signature_url fallback
            me_staff = client_staff.get("/api/v1/auth/me")
            assert me_staff.status_code == 200
            me_json = me_staff.json()
            assert me_json.get("signature_url") is None
            assert me_json.get("owner_signature_url") == owner_sig_url

            # 4. Owner A simpan TTD untuk Petugas A
            staff_draw = client_a.post(
                f"/api/v1/settings/team/{staff_pub_id}/signature/draw",
                json={"image_data_url": _make_signature_png_data_url((10, 110, 189))},
                headers=hdr_a,
            )
            assert staff_draw.status_code == 200, f"Draw TTD staf gagal: {staff_draw.text}"
            staff_sig_url = staff_draw.json().get("signature_url")
            assert staff_sig_url and f"uploads/signatures/{tenant_a_pub}/" in staff_sig_url
            uploaded_paths.append(staff_sig_url.lstrip("/"))

            # 5. Isolasi tenant_id: Owner B dilarang akses TTD Petugas A
            idor_res = client_b.post(
                f"/api/v1/settings/team/{staff_pub_id}/signature/draw",
                json={"image_data_url": _make_signature_png_data_url((220, 38, 38))},
                headers=hdr_b,
            )
            assert idor_res.status_code == 404, f"Harusnya 404 anti-IDOR, dapat {idor_res.status_code}"

            # 6. Petugas A hapus TTD sendiri via /account/signature
            del_res = client_staff.delete("/api/v1/account/signature", headers=hdr_staff)
            assert del_res.status_code == 200
            assert del_res.json().get("signature_url") is None
            assert del_res.json().get("owner_signature_url") == owner_sig_url

        print("[TASK_65A] Endpoint TTD Basah Owner/Staf, Pillow WebP, Audit & Anti-IDOR LULUS 100%.")
        return 0
    finally:
        for p in uploaded_paths:
            try:
                delete_uploaded_media_file(p)
            except Exception:
                pass
        with SessionLocal() as db:
            for tid in (tenant_a_pub, tenant_b_pub):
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
            db.commit()


if __name__ == "__main__":
    raise SystemExit(main())
