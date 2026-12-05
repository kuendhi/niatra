import http.cookiejar
import json
import os
import sys
import urllib.error
import urllib.request
import uuid
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

from dotenv import load_dotenv
from sqlalchemy import delete, select

BASE_DIR = Path(__file__).resolve().parents[1]
if str(BASE_DIR) not in sys.path:
    sys.path.insert(0, str(BASE_DIR))

load_dotenv(BASE_DIR / ".env")

from app.core.database import SessionLocal  # noqa: E402
from app.models import AuditLog, Branch, RefreshToken, Tenant, User  # noqa: E402

BASE_URL = os.getenv("NIATRA_TEST_URL", "http://127.0.0.1:8000")


class RawApiClient:
    def __init__(self, base_url: str) -> None:
        self.base_url = base_url.rstrip("/")
        self.jar = http.cookiejar.CookieJar()
        self.opener = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(self.jar))

    def get_cookie(self, name: str) -> Optional[str]:
        for cookie in self.jar:
            if cookie.name == name:
                return cookie.value
        return None

    def request_full(
        self,
        method: str,
        path: str,
        payload: Optional[Dict[str, Any]] = None,
        *,
        send_csrf: bool = True,
    ) -> Tuple[int, Any, List[Tuple[str, str]]]:
        url = f"{self.base_url}{path}"
        headers: Dict[str, str] = {"Accept": "application/json"}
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
            with self.opener.open(req, timeout=15) as resp:
                raw = resp.read().decode("utf-8")
                hdrs = list(resp.headers.items())
                return resp.status, (json.loads(raw) if raw else None), hdrs
        except urllib.error.HTTPError as err:
            raw = err.read().decode("utf-8")
            hdrs = list(err.headers.items())
            try:
                body = json.loads(raw) if raw else None
            except Exception:
                body = raw
            return err.code, body, hdrs


def _find_set_cookie(headers: List[Tuple[str, str]], cookie_name: str) -> str:
    for key, val in headers:
        if key.lower() == "set-cookie" and val.startswith(f"{cookie_name}="):
            return val
    return ""


def _header_value(headers: List[Tuple[str, str]], header_name: str) -> Optional[str]:
    for key, val in headers:
        if key.lower() == header_name.lower():
            return val
    return None


def main() -> None:
    sa_identifier = os.environ["SUPERADMIN_IDENTIFIER"]
    sa_password = os.environ["SUPERADMIN_PASSWORD"]

    tag = uuid.uuid4().hex[:8]
    owner_identifier = f"owner-09b-{tag}@niatra.local"
    inactive_identifier = f"inactive-09b-{tag}@niatra.local"
    unknown_identifier = f"nonexistent-09b-{tag}@niatra.local"
    brute_identifier = f"BruteForce-09B-{tag}@niatra.local"
    owner_pass = "KoiNiatra#2026"
    wrong_pass = "WrongPass#999"

    tenant_id = ""
    audit_identifiers = [
        owner_identifier.lower(),
        inactive_identifier.lower(),
        unknown_identifier.lower(),
        brute_identifier.lower(),
    ]

    try:
        # 1. Login SuperAdmin & buat tenant uji
        sa = RawApiClient(BASE_URL)
        code, body, _ = sa.request_full(
            "POST",
            "/api/auth/login",
            {"identifier": sa_identifier, "password": sa_password},
            send_csrf=False,
        )
        assert code == 200, f"Login SA gagal: {code} {body}"

        code, t_res, _ = sa.request_full(
            "POST",
            "/api/superadmin/tenants",
            {
                "farm_name": f"Kolam 09B {tag}",
                "phone_wa": "081209090999",
                "city": "Blitar",
                "owner_name": "Pak Uji 09B",
                "owner_identifier": owner_identifier,
                "owner_password": owner_pass,
                "duration_days": 30,
                "max_branches": 1,
            },
        )
        assert code == 201, f"Create tenant gagal: {code} {t_res}"
        tenant_id = t_res["public_id"]

        # Buat 1 user staff nonaktif pada tenant uji untuk cek anti-leak is_active
        with SessionLocal() as db:
            branch = db.execute(
                select(Branch).where(Branch.tenant_id == tenant_id)
            ).scalar_one()
            branch_pub = branch.public_id

        code, st_res, _ = sa.request_full(
            "POST",
            f"/api/v1/settings/team?tenant_id={tenant_id}",
            {
                "full_name": "Staf Nonaktif 09B",
                "identifier": inactive_identifier,
                "password": owner_pass,
                "role": "staff",
                "branch_id": branch_pub,
            },
        )
        assert code == 201, f"Create inactive staff gagal: {code} {st_res}"
        code, _, _ = sa.request_full(
            "PATCH",
            f"/api/v1/settings/team/{st_res['public_id']}?tenant_id={tenant_id}",
            {"is_active": False},
        )
        assert code == 200

        # 2. Uji remember_me=True -> Set-Cookie HttpOnly & Max-Age=2592000 (30 hari) + rotasi /refresh mempertahankan 30 hari
        client_true = RawApiClient(BASE_URL)
        code, body, hdrs = client_true.request_full(
            "POST",
            "/api/auth/login",
            {"identifier": owner_identifier, "password": owner_pass, "remember_me": True},
            send_csrf=False,
        )
        assert code == 200, f"Login remember_me=True gagal: {code} {body}"
        refresh_cookie_true = _find_set_cookie(hdrs, "niatra_refresh")
        access_cookie_true = _find_set_cookie(hdrs, "niatra_access")
        assert "httponly" in refresh_cookie_true.lower(), f"Refresh cookie tidak HttpOnly: {refresh_cookie_true}"
        assert "httponly" in access_cookie_true.lower(), f"Access cookie tidak HttpOnly: {access_cookie_true}"
        assert "max-age=2592000" in refresh_cookie_true.lower(), f"Durasi remember_me=True bukan 2592000: {refresh_cookie_true}"

        code, _, r_hdrs = client_true.request_full("POST", "/api/auth/refresh")
        assert code == 200
        rotated_cookie_true = _find_set_cookie(r_hdrs, "niatra_refresh")
        assert "max-age=2592000" in rotated_cookie_true.lower(), f"Rotasi remember_me=True tidak mempertahankan 30 hari: {rotated_cookie_true}"
        print("[PASS] 1. remember_me=True menghasilkan cookie HttpOnly Max-Age=2592000 & bertahan saat /refresh")

        # 3. Uji remember_me=False -> Set-Cookie HttpOnly & Max-Age=86400 (1 hari)
        client_false = RawApiClient(BASE_URL)
        code, body, hdrs = client_false.request_full(
            "POST",
            "/api/auth/login",
            {"identifier": owner_identifier, "password": owner_pass, "remember_me": False},
            send_csrf=False,
        )
        assert code == 200, f"Login remember_me=False gagal: {code} {body}"
        refresh_cookie_false = _find_set_cookie(hdrs, "niatra_refresh")
        assert "httponly" in refresh_cookie_false.lower(), f"Refresh cookie tidak HttpOnly: {refresh_cookie_false}"
        assert "max-age=86400" in refresh_cookie_false.lower(), f"Durasi remember_me=False bukan 86400: {refresh_cookie_false}"
        print("[PASS] 2. remember_me=False menghasilkan cookie HttpOnly Max-Age=86400 (1 hari)")

        # 4. Anti-User Enumeration & Anti-Leak is_active sebelum sandi cocok
        anon = RawApiClient(BASE_URL)
        code_u, body_u, _ = anon.request_full(
            "POST",
            "/api/auth/login",
            {"identifier": unknown_identifier, "password": wrong_pass},
            send_csrf=False,
        )
        code_p, body_p, _ = anon.request_full(
            "POST",
            "/api/auth/login",
            {"identifier": owner_identifier, "password": wrong_pass},
            send_csrf=False,
        )
        code_i, body_i, _ = anon.request_full(
            "POST",
            "/api/auth/login",
            {"identifier": inactive_identifier, "password": wrong_pass},
            send_csrf=False,
        )
        assert code_u == 401 and code_p == 401 and code_i == 401
        assert body_u["detail"] == body_p["detail"] == body_i["detail"] == "Email/No. WA atau kata sandi salah.", (
            f"Pesan error enumeration bocor: {body_u} / {body_p} / {body_i}"
        )

        # Inactive user dengan sandi benar tetap ditolak 403
        code_inact_ok, body_inact_ok, _ = anon.request_full(
            "POST",
            "/api/auth/login",
            {"identifier": inactive_identifier, "password": owner_pass},
            send_csrf=False,
        )
        assert code_inact_ok == 403, f"User nonaktif sandi benar harus ditolak 403: {code_inact_ok} {body_inact_ok}"
        print("[PASS] 3. Pesan gagal identik (anti-user enumeration & tidak bocor is_active)")

        # 5. Uji Brute-Force Lockout: 5x gagal -> ke-6 mengembalikan HTTP 429 + Retry-After
        brute = RawApiClient(BASE_URL)
        for attempt in range(1, 6):
            # Variasikan huruf besar/kecil pada attempt 3 untuk verifikasi normalisasi lowercase
            ident_variant = brute_identifier.lower() if attempt == 3 else brute_identifier
            c_fail, b_fail, _ = brute.request_full(
                "POST",
                "/api/auth/login",
                {"identifier": ident_variant, "password": wrong_pass},
                send_csrf=False,
            )
            assert c_fail == 401, f"Percobaan gagal ke-{attempt} seharusnya 401, dapat {c_fail}: {b_fail}"

        c_lock, b_lock, h_lock = brute.request_full(
            "POST",
            "/api/auth/login",
            {"identifier": brute_identifier.lower(), "password": wrong_pass},
            send_csrf=False,
        )
        assert c_lock == 429, f"Percobaan ke-6 seharusnya 429, dapat {c_lock}: {b_lock}"
        retry_after = _header_value(h_lock, "Retry-After")
        assert retry_after is not None and int(retry_after) > 0, f"Header Retry-After tidak ada: {retry_after}"
        assert "tunggu" in str(b_lock.get("detail", "")).lower(), f"Pesan 429 kurang ramah: {b_lock}"
        print("[PASS] 4. Lockout brute-force 5x gagal -> percobaan ke-6 HTTP 429 + Retry-After")

        # 6. Verifikasi Audit Log (login_success, login_failed, login_rate_limited) tanpa password mentah
        with SessionLocal() as db:
            logs = (
                db.execute(
                    select(AuditLog).where(
                        AuditLog.action.in_(["login_success", "login_failed", "login_rate_limited"])
                    )
                )
                .scalars()
                .all()
            )
            matched_actions = set()
            for entry in logs:
                after = entry.after_data or {}
                if after.get("identifier") in audit_identifiers:
                    matched_actions.add(entry.action)
                    assert "password" not in json.dumps(after).lower(), "Password tidak boleh masuk audit_logs!"
            assert {"login_success", "login_failed", "login_rate_limited"}.issubset(matched_actions), (
                f"Audit actions belum lengkap: {matched_actions}"
            )
        print("[PASS] 5. Audit log mencatat login_success, login_failed, & login_rate_limited tanpa password")

    finally:
        with SessionLocal() as db:
            if tenant_id:
                user_ids = (
                    db.execute(select(User.id).where(User.tenant_id == tenant_id))
                    .scalars()
                    .all()
                )
                if user_ids:
                    db.execute(delete(RefreshToken).where(RefreshToken.user_id.in_(user_ids)))
                db.execute(delete(AuditLog).where(AuditLog.tenant_id == tenant_id))
                tenant_obj = db.execute(
                    select(Tenant).where(Tenant.public_id == tenant_id)
                ).scalar_one_or_none()
                if tenant_obj is not None:
                    db.delete(tenant_obj)
            # Bersihkan audit log auth test tanpa tenant (user_id=0 / brute_force)
            auth_logs = (
                db.execute(
                    select(AuditLog).where(
                        AuditLog.action.in_(["login_failed", "login_rate_limited"])
                    )
                )
                .scalars()
                .all()
            )
            for row in auth_logs:
                if (row.after_data or {}).get("identifier") in audit_identifiers:
                    db.delete(row)
            db.commit()


if __name__ == "__main__":
    main()
    print("SEMUA VERIFIKASI TASK_09B LULUS 100%.")
