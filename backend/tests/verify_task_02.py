import http.cookiejar
import json
import os
import sys
import urllib.error
import urllib.request
import uuid
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Optional, Union

from dotenv import load_dotenv
from sqlalchemy import delete, select

BASE_DIR = Path(__file__).resolve().parents[1]
if str(BASE_DIR) not in sys.path:
    sys.path.insert(0, str(BASE_DIR))

load_dotenv(BASE_DIR / ".env")

from app.core.database import SessionLocal  # noqa: E402
from app.models import AuditLog, Tenant  # noqa: E402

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

    def set_cookie(self, name: str, value: str) -> None:
        for cookie in self.jar:
            if cookie.name == name:
                cookie.value = value
                return

    def request(
        self,
        method: str,
        path: str,
        payload: Optional[dict] = None,
        *,
        send_csrf: bool = True,
    ) -> tuple[int, Optional[Union[dict, list]]]:
        url = f"{self.base_url}{path}"
        headers = {"Accept": "application/json"}
        data = None
        if payload is not None:
            data = json.dumps(payload).encode("utf-8")
            headers["Content-Type"] = "application/json"

        if send_csrf and method.upper() in {"POST", "PUT", "PATCH", "DELETE"}:
            csrf = self.get_cookie("XSRF-TOKEN")
            if csrf:
                headers["X-CSRF-Token"] = csrf

        req = urllib.request.Request(url, data=data, headers=headers, method=method.upper())
        try:
            with self.opener.open(req, timeout=10) as resp:
                raw = resp.read().decode("utf-8")
                return resp.status, json.loads(raw) if raw else None
        except urllib.error.HTTPError as err:
            raw = err.read().decode("utf-8")
            body = json.loads(raw) if raw else None
            return err.code, body


def main() -> None:
    sa_identifier = os.environ["SUPERADMIN_IDENTIFIER"]
    sa_password = os.environ["SUPERADMIN_PASSWORD"]

    run_tag = uuid.uuid4().hex[:8]
    vendor_a_identifier = f"owner_a_{run_tag}@niatra.local"
    vendor_b_identifier = f"owner_b_{run_tag}@niatra.local"
    vendor_pass = "KoiAman123!"

    created_tenant_ids: list[str] = []

    try:
        # 1. GET /api/health
        anon = ApiClient(BASE_URL)
        status_code, body = anon.request("GET", "/api/health")
        assert status_code == 200 and isinstance(body, dict), f"Health gagal: {status_code} {body}"
        assert body.get("database") == "connected", f"DB belum terkoneksi: {body}"
        print("[PASS] 1. GET /api/health -> 200 OK & database connected")

        # 2. Login Super Admin -> buat Vendor A & Vendor B
        sa = ApiClient(BASE_URL)
        status_code, body = sa.request(
            "POST",
            "/api/auth/login",
            {"identifier": sa_identifier, "password": sa_password},
            send_csrf=False,
        )
        assert status_code == 200 and body["role"] == "superadmin", f"Login SA gagal: {status_code} {body}"

        status_code, vendor_a = sa.request(
            "POST",
            "/api/superadmin/tenants",
            {
                "farm_name": f"Koi Farm A {run_tag}",
                "city": "Blitar",
                "phone_wa": "08111111111",
                "main_branch_name": "Cabang Pusat A",
                "owner_name": "Petani A",
                "owner_identifier": vendor_a_identifier,
                "owner_password": vendor_pass,
                "subscription_plan": "PRO",
                "duration_days": 30,
                "max_branches": 2,
            },
        )
        assert status_code == 201, f"Buat Vendor A gagal: {status_code} {vendor_a}"
        created_tenant_ids.append(vendor_a["public_id"])

        status_code, vendor_b = sa.request(
            "POST",
            "/api/superadmin/tenants",
            {
                "farm_name": f"Koi Farm B {run_tag}",
                "city": "Tulungagung",
                "phone_wa": "08222222222",
                "main_branch_name": "Cabang Pusat B",
                "owner_name": "Petani B",
                "owner_identifier": vendor_b_identifier,
                "owner_password": vendor_pass,
                "subscription_plan": "BASIC",
                "duration_days": 30,
                "max_branches": 1,
            },
        )
        assert status_code == 201, f"Buat Vendor B gagal: {status_code} {vendor_b}"
        created_tenant_ids.append(vendor_b["public_id"])
        print("[PASS] 2. Login Super Admin & buat Vendor A + Vendor B berhasil")

        # 3. Owner Vendor A akses /api/superadmin/tenants -> wajib 403
        owner_a = ApiClient(BASE_URL)
        status_code, body = owner_a.request(
            "POST",
            "/api/auth/login",
            {"identifier": vendor_a_identifier, "password": vendor_pass},
            send_csrf=False,
        )
        assert status_code == 200 and body["role"] == "owner", f"Login Owner A gagal: {status_code} {body}"

        status_code, body = owner_a.request("GET", "/api/superadmin/tenants")
        assert status_code == 403, f"RBAC superadmin bocor! Status: {status_code} {body}"
        print("[PASS] 3. Owner Vendor A ditolak 403 saat akses endpoint Super Admin")

        # 4. Uji CSRF: POST /api/branches tanpa X-CSRF-Token -> wajib 403
        status_code, body = owner_a.request(
            "POST",
            "/api/branches",
            {"name": "Cabang Tanpa CSRF"},
            send_csrf=False,
        )
        assert status_code == 403, f"CSRF gagal menolak! Status: {status_code} {body}"
        print("[PASS] 4. POST /api/branches tanpa X-CSRF-Token ditolak 403")

        # Buat cabang & kolam milik Vendor A untuk uji Anti-IDOR
        status_code, branch_a2 = owner_a.request(
            "POST",
            "/api/branches",
            {"name": "Cabang 2 Farm A"},
        )
        assert status_code == 201, f"Buat cabang A2 gagal: {status_code} {branch_a2}"

        status_code, pond_a = owner_a.request(
            "POST",
            "/api/ponds-warehouses",
            {
                "branch_id": branch_a2["public_id"],
                "name": "Kolam Show A",
                "type": "KOLAM",
                "capacity_info": "5000L",
                "status": "AKTIF",
            },
        )
        assert status_code == 201, f"Buat kolam A gagal: {status_code} {pond_a}"

        # 5. Uji Anti-IDOR: Owner Vendor B coba PATCH/DELETE cabang & kolam Vendor A -> wajib 404/403
        owner_b = ApiClient(BASE_URL)
        status_code, body = owner_b.request(
            "POST",
            "/api/auth/login",
            {"identifier": vendor_b_identifier, "password": vendor_pass},
            send_csrf=False,
        )
        assert status_code == 200, f"Login Owner B gagal: {status_code} {body}"

        for method, path, payload in [
            ("PATCH", f"/api/branches/{branch_a2['public_id']}", {"name": "Hijacked"}),
            ("DELETE", f"/api/branches/{branch_a2['public_id']}", None),
            ("PATCH", f"/api/ponds-warehouses/{pond_a['public_id']}", {"name": "Hijacked Pond"}),
            ("DELETE", f"/api/ponds-warehouses/{pond_a['public_id']}", None),
        ]:
            sc, b = owner_b.request(method, path, payload)
            assert sc in (403, 404), f"Anti-IDOR bocor pada {method} {path}: {sc} {b}"
        print("[PASS] 5. Anti-IDOR lintas tenant (PATCH/DELETE cabang & kolam A oleh B) ditolak 404/403")

        # 6. Uji Kunci Masa Sewa: Suspend & Expired Vendor B -> request & login ditolak 403
        status_code, _ = sa.request(
            "PATCH",
            f"/api/superadmin/tenants/{vendor_b['public_id']}",
            {"subscription_status": "SUSPENDED", "is_active": False},
        )
        assert status_code == 200

        status_code, body = owner_b.request("GET", "/api/auth/me")
        assert status_code == 403, f"Vendor B SUSPENDED masih bisa akses /me: {status_code} {body}"

        # Juga cek tanggal sewa mundur (EXPIRED)
        yesterday = (datetime.now(timezone.utc) - timedelta(days=1)).isoformat()
        status_code, _ = sa.request(
            "PATCH",
            f"/api/superadmin/tenants/{vendor_b['public_id']}",
            {
                "subscription_status": "AKTIF",
                "is_active": True,
                "subscription_expires_at": yesterday,
            },
        )
        assert status_code == 200

        login_expired = ApiClient(BASE_URL)
        status_code, body = login_expired.request(
            "POST",
            "/api/auth/login",
            {"identifier": vendor_b_identifier, "password": vendor_pass},
            send_csrf=False,
        )
        assert status_code == 403, f"Vendor B EXPIRED masih bisa login: {status_code} {body}"
        print("[PASS] 6. Kunci Masa Sewa (SUSPENDED & EXPIRED) otomatis memblokir 403")

        # 7. Uji Refresh Token Rotation: reuse refresh token lama wajib 401
        old_refresh = owner_a.get_cookie("niatra_refresh")
        assert old_refresh, "Cookie niatra_refresh tidak ada"

        status_code, body = owner_a.request("POST", "/api/auth/refresh")
        assert status_code == 200, f"Refresh pertama gagal: {status_code} {body}"
        new_refresh = owner_a.get_cookie("niatra_refresh")
        assert new_refresh and new_refresh != old_refresh, "Refresh token tidak berotasi"

        # Coba pakai ulang old_refresh -> wajib ditolak 401
        owner_a.set_cookie("niatra_refresh", old_refresh)
        status_code, body = owner_a.request("POST", "/api/auth/refresh")
        assert status_code == 401, f"Reuse refresh token lama tidak ditolak 401: {status_code} {body}"
        print("[PASS] 7. Refresh Token Rotation & reuse attack detection -> 401")

    finally:
        # Bersihkan data uji Vendor A & B agar DB lokal tetap bersih
        if created_tenant_ids:
            with SessionLocal() as db:
                for tid in created_tenant_ids:
                    db.execute(delete(AuditLog).where(AuditLog.tenant_id == tid))
                    tenant_obj = db.execute(
                        select(Tenant).where(Tenant.public_id == tid)
                    ).scalar_one_or_none()
                    if tenant_obj is not None:
                        db.delete(tenant_obj)
                db.commit()


if __name__ == "__main__":
    main()
    print("SEMUA VERIFIKASI TASK_02 LULUS 100%.")
