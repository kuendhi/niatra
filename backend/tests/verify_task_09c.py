import http.cookiejar
import io
import json
import os
import sys
import urllib.error
import urllib.request
import uuid
from pathlib import Path
from typing import Any, Dict, Optional, Tuple

from dotenv import load_dotenv
from PIL import Image
from sqlalchemy import delete, select

BASE_DIR = Path(__file__).resolve().parents[1]
if str(BASE_DIR) not in sys.path:
    sys.path.insert(0, str(BASE_DIR))

load_dotenv(BASE_DIR / ".env")

from app.core.database import SessionLocal  # noqa: E402
from app.models import AuditLog, RefreshToken, Tenant, User  # noqa: E402
from app.services.media_service import delete_uploaded_media_file  # noqa: E402

BASE_URL = os.getenv("NIATRA_TEST_URL", "http://127.0.0.1:8000")


class ApiClient:
    def __init__(self, base_url: str) -> None:
        self.base_url = base_url.rstrip("/")
        self.jar = http.cookiejar.CookieJar()
        self.opener = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(self.jar))

    def get_cookie(self, name: str) -> Optional[str]:
        for cookie in self.jar:
            if cookie.name == name:
                return cookie.value
        return None

    def request_raw(
        self,
        method: str,
        path: str,
        payload: Optional[Dict[str, Any]] = None,
        *,
        send_csrf: bool = True,
    ) -> Tuple[int, bytes, Dict[str, str]]:
        url = f"{self.base_url}{path}"
        headers: Dict[str, str] = {"Accept": "application/json, image/webp, */*"}
        data: Optional[bytes] = None
        if payload is not None:
            data = json.dumps(payload).encode("utf-8")
            headers["Content-Type"] = "application/json"
        if send_csrf and method.upper() in {"POST", "PUT", "PATCH", "DELETE"}:
            csrf = self.get_cookie("XSRF-TOKEN")
            if csrf:
                headers["X-CSRF-Token"] = csrf
        req = urllib.request.Request(url, data=data, headers=headers, method=method.upper())
        try:
            with self.opener.open(req, timeout=20) as resp:
                return resp.status, resp.read(), dict(resp.headers)
        except urllib.error.HTTPError as err:
            return err.code, err.read(), dict(err.headers)

    def request(
        self,
        method: str,
        path: str,
        payload: Optional[Dict[str, Any]] = None,
        *,
        send_csrf: bool = True,
    ) -> Tuple[int, Any]:
        code, body, _ = self.request_raw(method, path, payload, send_csrf=send_csrf)
        if not body:
            return code, None
        try:
            return code, json.loads(body.decode("utf-8"))
        except Exception:
            return code, body.decode("utf-8", errors="replace")

    def upload_file(
        self,
        path: str,
        filename: str,
        content: bytes,
        content_type: str = "image/png",
    ) -> Tuple[int, Any]:
        boundary = f"----NiatraBoundary{uuid.uuid4().hex}"
        body_parts = [
            f"--{boundary}\r\n".encode("utf-8"),
            (
                f'Content-Disposition: form-data; name="file"; filename="{filename}"\r\n'
                f"Content-Type: {content_type}\r\n\r\n"
            ).encode("utf-8"),
            content,
            f"\r\n--{boundary}--\r\n".encode("utf-8"),
        ]
        body = b"".join(body_parts)
        headers: Dict[str, str] = {
            "Accept": "application/json",
            "Content-Type": f"multipart/form-data; boundary={boundary}",
        }
        csrf = self.get_cookie("XSRF-TOKEN")
        if csrf:
            headers["X-CSRF-Token"] = csrf
        req = urllib.request.Request(
            f"{self.base_url}{path}", data=body, headers=headers, method="POST"
        )
        try:
            with self.opener.open(req, timeout=20) as resp:
                raw = resp.read().decode("utf-8")
                return resp.status, (json.loads(raw) if raw else None)
        except urllib.error.HTTPError as err:
            raw = err.read().decode("utf-8")
            try:
                return err.code, json.loads(raw)
            except Exception:
                return err.code, raw


def _make_sample_png(width: int = 900, height: int = 700) -> bytes:
    img = Image.new("RGB", (width, height), (10, 110, 189))
    buf = io.BytesIO()
    img.save(buf, format="PNG")
    return buf.getvalue()


def main() -> None:
    sa_identifier = os.environ["SUPERADMIN_IDENTIFIER"]
    sa_password = os.environ["SUPERADMIN_PASSWORD"]

    tag = uuid.uuid4().hex[:8]
    owner_a_email = f"owner-09c-a-{tag}@niatra.local"
    owner_b_email = f"owner-09c-b-{tag}@niatra.local"
    updated_email = f"owner-09c-new-{tag}@niatra.local"
    updated_phone = f"0813{int(tag[:8], 16) % 100000000:08d}"
    pass_old = "KoiNiatra#2026"
    pass_new = "KolamBaru#2027"

    tenant_ids = []
    uploaded_avatar_paths = []

    try:
        # 1. Buat 2 tenant terisolasi
        sa = ApiClient(BASE_URL)
        code, body = sa.request(
            "POST",
            "/api/auth/login",
            {"identifier": sa_identifier, "password": sa_password},
            send_csrf=False,
        )
        assert code == 200, f"Login SA gagal: {code} {body}"

        for idx, em in enumerate((owner_a_email, owner_b_email), start=1):
            code, t_res = sa.request(
                "POST",
                "/api/superadmin/tenants",
                {
                    "farm_name": f"Kolam 09C {idx} {tag}",
                    "phone_wa": f"08120909000{idx}",
                    "city": "Blitar",
                    "owner_name": f"Owner 09C {idx}",
                    "owner_identifier": em,
                    "owner_password": pass_old,
                    "duration_days": 30,
                    "max_branches": 1,
                },
            )
            assert code == 201, f"Create tenant {idx} gagal: {code} {t_res}"
            tenant_ids.append(t_res["public_id"])

        owner = ApiClient(BASE_URL)
        code, me = owner.request(
            "POST",
            "/api/auth/login",
            {"identifier": owner_a_email, "password": pass_old},
            send_csrf=False,
        )
        assert code == 200 and me.get("email") == owner_a_email, f"Login owner A gagal: {code} {me}"

        # 2. Uji PUT /api/v1/account/profile
        # a) Ubah nama saja tanpa current_password -> 200
        code, res = owner.request(
            "PUT",
            "/api/v1/account/profile",
            {
                "full_name": "Pak Budi Koi Baru",
                "email": owner_a_email,
                "phone": None,
            },
        )
        assert code == 200 and res["full_name"] == "Pak Budi Koi Baru", f"Update nama gagal: {code} {res}"

        # b) Ubah email ke email milik Owner B -> 409 (anti-tabrakan akun tetap ketat)
        code, res = owner.request(
            "PUT",
            "/api/v1/account/profile",
            {
                "full_name": "Pak Budi Koi Baru",
                "email": owner_b_email,
                "phone": updated_phone,
            },
        )
        assert code == 409, f"Harusnya 409 email bentrok user lain: {code} {res}"

        # c) Ubah email + No. HP/WA valid langsung di sesi aktif (tanpa wajib current_password) -> 200
        code, res = owner.request(
            "PUT",
            "/api/v1/account/profile",
            {
                "full_name": "Pak Budi Koi Resmi",
                "email": updated_email.upper(),
                "phone": f"+62 {updated_phone[1:4]}-{updated_phone[4:]}",
            },
        )
        assert code == 200, f"Update profil valid gagal: {code} {res}"
        assert res["email"] == updated_email
        assert res["phone"] == updated_phone

        # Cek /api/v1/auth/me mengembalikan email, phone, full_name
        code, me_check = owner.request("GET", "/api/v1/auth/me")
        assert code == 200
        assert me_check["email"] == updated_email
        assert me_check["phone"] == updated_phone
        print("[PASS] 1. PUT /api/v1/account/profile (langsung di sesi aktif, anti-konflik, & /auth/me)")

        # 3. Uji POST & DELETE /api/v1/account/avatar
        # a) Tolak file palsu/non-gambar (400)
        code, fake_res = owner.upload_file(
            "/api/v1/account/avatar",
            "fake.png",
            b"INI_BUKAN_GAMBAR_PNG_VALID",
            "image/png",
        )
        assert code == 400, f"File non-gambar seharusnya ditolak 400: {code} {fake_res}"

        # b) Unggah PNG valid 900x700 -> terkompresi WebP < 150 KB, maks 512x512, dapat diakses GET
        png_bytes = _make_sample_png(900, 700)
        code, av_res = owner.upload_file(
            "/api/v1/account/avatar",
            "avatar.png",
            png_bytes,
            "image/png",
        )
        assert code == 200 and av_res.get("avatar_url"), f"Upload avatar gagal: {code} {av_res}"
        avatar_url = av_res["avatar_url"]
        uploaded_avatar_paths.append(avatar_url)
        assert avatar_url.endswith(".webp"), f"Avatar harus WebP: {avatar_url}"

        code_img, img_bytes, img_hdrs = owner.request_raw("GET", f"/api{avatar_url}")
        assert code_img == 200, f"Akses avatar WebP gagal: {code_img}"
        assert len(img_bytes) < 150 * 1024, f"Ukuran WebP >= 150KB: {len(img_bytes)}"
        with Image.open(io.BytesIO(img_bytes)) as parsed_img:
            assert parsed_img.format == "WEBP"
            assert parsed_img.width <= 512 and parsed_img.height <= 512

        # c) Hapus avatar -> null
        code_del, del_res = owner.request("DELETE", "/api/v1/account/avatar")
        assert code_del == 200 and del_res.get("avatar_url") is None
        print("[PASS] 2. POST/DELETE /api/v1/account/avatar (tolak file palsu, WebP <150KB <=512px)")

        # 4. Uji PUT /api/v1/account/password (TASK_09D: tanpa wajib current_password, tetap JWT+CSRF)
        # a) Tanpa sesi JWT (meski CSRF cookie dummy) -> 401/403
        anon = ApiClient(BASE_URL)
        c_unauth, _ = anon.request(
            "PUT",
            "/api/v1/account/password",
            {"new_password": pass_new, "confirm_password": pass_new},
            send_csrf=False,
        )
        assert c_unauth in (401, 403), f"Tanpa sesi harus ditolak 401/403, dapat {c_unauth}"

        # b) Mismatch confirm_password -> 400
        code, bad_pw = owner.request(
            "PUT",
            "/api/v1/account/password",
            {
                "new_password": pass_new,
                "confirm_password": "BedaKonfirmasi#999",
            },
        )
        assert code == 400, f"Konfirmasi beda seharusnya 400: {code} {bad_pw}"

        # c) Sukses tanpa mengirimkan current_password
        code, ok_pw = owner.request(
            "PUT",
            "/api/v1/account/password",
            {
                "new_password": pass_new,
                "confirm_password": pass_new,
            },
        )
        assert code == 200, f"Ubah password langsung gagal: {code} {ok_pw}"

        # Login dengan password lama -> 401
        relogin_old = ApiClient(BASE_URL)
        c_old, _ = relogin_old.request(
            "POST",
            "/api/auth/login",
            {"identifier": updated_email, "password": pass_old},
            send_csrf=False,
        )
        assert c_old == 401, f"Password lama seharusnya gagal 401: {c_old}"

        # Login dengan No. HP/WA format +62 & password baru -> 200
        relogin_wa = ApiClient(BASE_URL)
        c_wa, b_wa = relogin_wa.request(
            "POST",
            "/api/auth/login",
            {"identifier": f"+62 {updated_phone[1:4]}-{updated_phone[4:]}", "password": pass_new},
            send_csrf=False,
        )
        assert c_wa == 200 and b_wa["email"] == updated_email, f"Login via +62 WA gagal: {c_wa} {b_wa}"
        print("[PASS] 3. PUT /api/v1/account/password & login ulang via +62 WA / Email + sandi baru")

        # 5. Verifikasi Audit Logs
        with SessionLocal() as db:
            actions = {
                row.action
                for row in db.execute(
                    select(AuditLog).where(AuditLog.tenant_id == tenant_ids[0])
                )
                .scalars()
                .all()
            }
            for expected in (
                "account_profile_updated",
                "account_avatar_updated",
                "account_avatar_deleted",
                "account_password_changed",
            ):
                assert expected in actions, f"Audit {expected} tidak tercatat: {actions}"
        print("[PASS] 4. Audit log mencatat seluruh perubahan akun dengan aman")

    finally:
        for av in uploaded_avatar_paths:
            delete_uploaded_media_file(av)
        with SessionLocal() as db:
            for tid in tenant_ids:
                uids = (
                    db.execute(select(User.id).where(User.tenant_id == tid))
                    .scalars()
                    .all()
                )
                if uids:
                    db.execute(delete(RefreshToken).where(RefreshToken.user_id.in_(uids)))
                db.execute(delete(AuditLog).where(AuditLog.tenant_id == tid))
                t_obj = db.execute(
                    select(Tenant).where(Tenant.public_id == tid)
                ).scalar_one_or_none()
                if t_obj is not None:
                    db.delete(t_obj)
            db.commit()


if __name__ == "__main__":
    main()
    print("SEMUA VERIFIKASI TASK_09C LULUS 100%.")
