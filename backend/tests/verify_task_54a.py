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
from app.services.media_service import ALLOWED_IMAGE_FORMATS  # noqa: E402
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


def _create_tenant_with_users(suffix: str) -> Dict[str, str]:
    now = utcnow()
    pin_code = "545454"
    with SessionLocal() as db:
        tenant = Tenant(
            name=f"Farm QRIS 54A {suffix}",
            slug=f"qris54a-{suffix.lower()}-{uuid.uuid4().hex[:6]}",
            store_slug=f"qris54a-store-{suffix.lower()}-{uuid.uuid4().hex[:6]}",
            phone_wa="081254545454",
            city="Blitar",
            address="Jl. Koi Kolam 54",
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

        custom_role = TenantRole(
            tenant_id=tenant.public_id,
            name="Admin Kasir QRIS",
            slug=f"admin-kasir-qris-{uuid.uuid4().hex[:4]}",
            is_system_owner=False,
            is_active=True,
        )
        db.add(custom_role)
        db.flush()
        db.add(
            TenantRolePermission(
                tenant_id=tenant.public_id,
                role_id=custom_role.id,
                module_code="settings",
                can_view=True,
                can_create_edit=True,
                can_delete=False,
                can_view_cost=False,
            )
        )

        owner_ident = f"owner54a_{suffix.lower()}_{uuid.uuid4().hex[:5]}@niatra.test"
        staff_ident = f"staff54a_{suffix.lower()}_{uuid.uuid4().hex[:5]}@niatra.test"
        rbac_ident = f"rbac54a_{suffix.lower()}_{uuid.uuid4().hex[:5]}@niatra.test"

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
        staff = User(
            tenant_id=tenant.public_id,
            branch_id=branch.public_id,
            full_name=f"Staff Biasa {suffix}",
            identifier=staff_ident,
            password_hash=hash_password(pin_code),
            pin_hash=hash_password(pin_code),
            role="staff",
            is_active=True,
        )
        rbac_user = User(
            tenant_id=tenant.public_id,
            branch_id=branch.public_id,
            full_name=f"Staf Settings RBAC {suffix}",
            identifier=rbac_ident,
            password_hash=hash_password(pin_code),
            pin_hash=hash_password(pin_code),
            role="staff",
            custom_role_id=custom_role.id,
            is_active=True,
        )
        db.add_all([owner, staff, rbac_user])
        ensure_tenant_coa(db, tenant.public_id)
        ensure_tenant_addons(db, tenant)
        get_or_create_default_warehouse(db, tenant.public_id, branch.public_id)
        db.commit()
        return {
            "tenant_id": tenant.public_id,
            "branch_id": branch.public_id,
            "owner_ident": owner_ident,
            "staff_ident": staff_ident,
            "rbac_ident": rbac_ident,
            "pin": pin_code,
        }


def _make_sample_image(fmt: str, mode: str = "RGB") -> bytes:
    if mode == "RGBA":
        img = Image.new("RGBA", (320, 320), color=(0, 0, 0, 0))
        for x in range(80, 240):
            for y in range(80, 240):
                img.putpixel((x, y), (11, 42, 63, 255))
    elif mode == "I;16":
        img = Image.new("I;16", (320, 320))
    else:
        img = Image.new(mode, (320, 320), color=(10, 110, 189))
    buf = io.BytesIO()
    img.save(buf, format=fmt)
    return buf.getvalue()


def main() -> None:
    init_db()
    assert "MPO" in ALLOWED_IMAGE_FORMATS, "MPO harus masuk ALLOWED_IMAGE_FORMATS untuk kamera Android"
    assert "BMP" in ALLOWED_IMAGE_FORMATS and "GIF" in ALLOWED_IMAGE_FORMATS
    print("[PASS] init_db() & ALLOWED_IMAGE_FORMATS check")

    t_a: Dict[str, str] = {}
    t_b: Dict[str, str] = {}
    created_files: List[Path] = []
    uploads_root = get_settings().UPLOAD_ROOT.resolve()

    try:
        t_a = _create_tenant_with_users("A")
        t_b = _create_tenant_with_users("B")

        # 0. Request tanpa autentikasi harus ditolak
        with TestClient(app) as anon_client:
            r_anon = anon_client.post(
                "/api/v1/settings/qris/fallback",
                json={"image_data_url": "data:image/png;base64," + base64.b64encode(_make_sample_image("PNG")).decode("ascii")},
            )
            assert r_anon.status_code in (401, 403), r_anon.text
        print("[PASS] Unauthenticated QRIS upload blocked (401/403)")

        # 1. Login owner Tenant A -> validasi penolakan file kosong & spoofing HTML/SVG/PDF
        with TestClient(app) as client_a:
            login_a = client_a.post(
                "/api/auth/login",
                json={"identifier": t_a["owner_ident"], "password": t_a["pin"]},
            )
            assert login_a.status_code == 200, login_a.text
            headers_a = _csrf_headers(client_a)

            empty_res = client_a.post(
                "/api/v1/settings/qris",
                headers=headers_a,
                files={"file": ("empty.png", b"", "image/png")},
            )
            assert empty_res.status_code == 400, empty_res.text
            assert "kosong" in empty_res.json().get("detail", "").lower(), empty_res.text

            spoof_payloads = [
                ("html", b"<!DOCTYPE html><html><script>alert(1)</script></html>"),
                ("svg", b"<svg xmlns='http://www.w3.org/2000/svg'><script>alert(1)</script></svg>"),
                ("pdf", b"%PDF-1.4\n1 0 obj\n<<>>\nendobj\n"),
            ]
            for label, payload_bytes in spoof_payloads:
                spoof_res = client_a.post(
                    "/api/v1/settings/qris",
                    headers=headers_a,
                    files={"file": (f"{label}.png", payload_bytes, "image/png")},
                )
                assert spoof_res.status_code == 400, f"{label} spoof multipart status={spoof_res.status_code}"

                spoof_b64 = "data:image/png;base64," + base64.b64encode(payload_bytes).decode("ascii")
                spoof_fb = client_a.post(
                    "/api/v1/settings/qris/fallback",
                    headers=headers_a,
                    json={"image_data_url": spoof_b64},
                )
                assert spoof_fb.status_code == 400, f"{label} spoof fallback status={spoof_fb.status_code}"
            print("[PASS] 0-byte & HTML/SVG/PDF spoofed QRIS rejected (400)")

            # 2. Upload RGBA PNG transparan -> latar putih terjaga & WebP <= 200 KB
            rgba_res = client_a.post(
                "/api/v1/settings/qris",
                headers=headers_a,
                files={"file": ("qris_transparan.png", _make_sample_image("PNG", "RGBA"), "image/png")},
            )
            assert rgba_res.status_code == 200, rgba_res.text
            first_rel = rgba_res.json()["qris_image_path"]
            assert first_rel and first_rel.endswith(".webp"), rgba_res.json()
            first_disk = uploads_root / first_rel[len("uploads/"):]
            assert first_disk.is_file() and first_disk.stat().st_size <= 200 * 1024
            created_files.append(first_disk)
            with Image.open(first_disk) as check_img:
                corner_px = check_img.convert("RGB").getpixel((5, 5))
                assert corner_px[0] > 235 and corner_px[1] > 235 and corner_px[2] > 235, (
                    f"Sudut transparan QR harus putih agar terbaca scanner, bukan {corner_px}"
                )

            # 3. Upload JPEG & 16-bit PNG -> replace file lama terhapus
            i16_res = client_a.post(
                "/api/v1/settings/qris",
                headers=headers_a,
                files={"file": ("qris_16bit.png", _make_sample_image("PNG", "I;16"), "image/png")},
            )
            assert i16_res.status_code == 200, i16_res.text
            second_rel = i16_res.json()["qris_image_path"]
            second_disk = uploads_root / second_rel[len("uploads/"):]
            assert second_disk.is_file()
            created_files.append(second_disk)
            assert not first_disk.exists(), "File QRIS lama harus otomatis dihapus saat diganti"

            # 4. Upload BMP & fallback Base64 endpoint
            bmp_res = client_a.post(
                "/api/v1/settings/qris",
                headers=headers_a,
                files={"file": ("qris_hp.bmp", _make_sample_image("BMP"), "image/bmp")},
            )
            assert bmp_res.status_code == 200, bmp_res.text
            third_rel = bmp_res.json()["qris_image_path"]
            third_disk = uploads_root / third_rel[len("uploads/"):]
            created_files.append(third_disk)

            valid_b64 = "data:image/jpeg;base64," + base64.b64encode(_make_sample_image("JPEG")).decode("ascii")
            fb_res = client_a.post(
                "/api/v1/settings/qris/fallback",
                headers=headers_a,
                json={"image_data_url": valid_b64},
            )
            assert fb_res.status_code == 200, fb_res.text
            fourth_rel = fb_res.json()["qris_image_path"]
            fourth_disk = uploads_root / fourth_rel[len("uploads/"):]
            assert fourth_disk.is_file() and fourth_disk.stat().st_size <= 200 * 1024
            created_files.append(fourth_disk)
            assert not third_disk.exists()

            # 4b. Android WebView octet-stream fallback (valid magic bytes lolos, spoof tetap 400)
            spoof_octet = "data:application/octet-stream;base64," + base64.b64encode(b"<html>fake</html>").decode("ascii")
            spoof_octet_res = client_a.post(
                "/api/v1/settings/qris/fallback",
                headers=headers_a,
                json={"image_data_url": spoof_octet},
            )
            assert spoof_octet_res.status_code == 400, spoof_octet_res.text

            valid_octet = "data:application/octet-stream;base64," + base64.b64encode(_make_sample_image("PNG")).decode("ascii")
            octet_res = client_a.post(
                "/api/v1/settings/qris/fallback",
                headers=headers_a,
                json={"image_data_url": valid_octet},
            )
            assert octet_res.status_code == 200, octet_res.text
            fourth_rel = octet_res.json()["qris_image_path"]
            fourth_disk_2 = uploads_root / fourth_rel[len("uploads/"):]
            assert fourth_disk_2.is_file()
            created_files.append(fourth_disk_2)
            assert not fourth_disk.exists()

            # 5. Propagasi ke /api/auth/me dan /api/v1/pos/bootstrap
            me_res = client_a.get("/api/auth/me")
            assert me_res.status_code == 200, me_res.text
            assert me_res.json().get("tenant", {}).get("qris_image_url") == f"/{fourth_rel}", me_res.json()

            pos_res = client_a.get("/api/v1/pos/bootstrap")
            assert pos_res.status_code == 200, pos_res.text
            assert pos_res.json().get("settings", {}).get("qris_image_url") == f"/{fourth_rel}", pos_res.json()
            print("[PASS] Multipart RGBA/16-bit/BMP + Base64 fallback + cleanup + bootstrap sync OK")

        # 6. Staf biasa tanpa izin -> 403
        with TestClient(app) as client_staff:
            ls = client_staff.post(
                "/api/auth/login",
                json={"identifier": t_a["staff_ident"], "password": t_a["pin"]},
            )
            assert ls.status_code == 200, ls.text
            st_headers = _csrf_headers(client_staff)
            st_res = client_staff.post(
                "/api/v1/settings/qris",
                headers=st_headers,
                files={"file": ("blocked.png", _make_sample_image("PNG"), "image/png")},
            )
            assert st_res.status_code == 403, st_res.text
        print("[PASS] Regular staff without settings.create_edit blocked (403)")

        # 7. Custom RBAC user dengan settings.can_create_edit=True -> 200
        with TestClient(app) as client_rbac:
            lr = client_rbac.post(
                "/api/auth/login",
                json={"identifier": t_a["rbac_ident"], "password": t_a["pin"]},
            )
            assert lr.status_code == 200, lr.text
            rb_headers = _csrf_headers(client_rbac)
            valid_b64_2 = "data:image/webp;base64," + base64.b64encode(_make_sample_image("WEBP")).decode("ascii")
            rb_res = client_rbac.post(
                "/api/v1/settings/qris/fallback",
                headers=rb_headers,
                json={"image_data_url": valid_b64_2},
            )
            assert rb_res.status_code == 200, rb_res.text
            fifth_rel = rb_res.json()["qris_image_path"]
            fifth_disk = uploads_root / fifth_rel[len("uploads/"):]
            assert fifth_disk.is_file()
            created_files.append(fifth_disk)
        print("[PASS] Custom RBAC user (settings.can_create_edit=True) upload QRIS OK")

        # 8. Isolasi Tenant B + audit log verification
        with TestClient(app) as client_b:
            lb = client_b.post(
                "/api/auth/login",
                json={"identifier": t_b["owner_ident"], "password": t_b["pin"]},
            )
            assert lb.status_code == 200, lb.text
            boot_b = client_b.get("/api/v1/pos/bootstrap")
            assert boot_b.status_code == 200, boot_b.text
            assert boot_b.json().get("settings", {}).get("qris_image_url") is None, boot_b.json()

        with SessionLocal() as db:
            logs = (
                db.execute(
                    select(AuditLog).where(
                        AuditLog.tenant_id == t_a["tenant_id"],
                        AuditLog.action == "SETTINGS_QRIS_UPLOAD",
                    )
                )
                .scalars()
                .all()
            )
            assert len(logs) >= 4, f"Expected audit logs >= 4, got {len(logs)}"
        print("[PASS] Tenant B isolation & SETTINGS_QRIS_UPLOAD audit trail verified")
        print("\nALL TASK_54A CHECKS PASSED!")
    finally:
        for fpath in created_files:
            if fpath.is_file():
                fpath.unlink(missing_ok=True)
        for tpub in (t_a.get("tenant_id", ""), t_b.get("tenant_id", "")):
            if tpub:
                _cleanup_tenant(tpub)
                t_dir = uploads_root / "branding" / tpub
                if t_dir.is_dir():
                    for leftover in t_dir.iterdir():
                        leftover.unlink(missing_ok=True)
                    t_dir.rmdir()


if __name__ == "__main__":
    main()
