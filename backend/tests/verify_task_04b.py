import http.cookiejar
import io
import json
import os
import random
import shutil
import sys
import urllib.error
import urllib.request
import uuid
from pathlib import Path
from typing import Optional, Tuple, Union

from dotenv import load_dotenv
from PIL import Image
from sqlalchemy import delete, select

BASE_DIR = Path(__file__).resolve().parents[1]
if str(BASE_DIR) not in sys.path:
    sys.path.insert(0, str(BASE_DIR))

load_dotenv(BASE_DIR / ".env")

from app.core.database import SessionLocal  # noqa: E402
from app.models import AuditLog, Tenant  # noqa: E402
from app.services.media_service import BRANDING_UPLOADS_DIR  # noqa: E402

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

    def request(
        self,
        method: str,
        path: str,
        payload: Optional[dict] = None,
        *,
        send_csrf: bool = True,
    ) -> Tuple[int, Optional[Union[dict, list]]]:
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
            with self.opener.open(req, timeout=15) as resp:
                raw = resp.read().decode("utf-8")
                return resp.status, json.loads(raw) if raw else None
        except urllib.error.HTTPError as err:
            raw = err.read().decode("utf-8")
            body = json.loads(raw) if raw else None
            return err.code, body

    def upload_file(
        self, path: str, field_name: str, filename: str, file_bytes: bytes, content_type: str
    ) -> Tuple[int, Optional[dict]]:
        boundary = f"----NiatraBoundary{uuid.uuid4().hex}"
        body = (
            f"--{boundary}\r\n"
            f'Content-Disposition: form-data; name="{field_name}"; filename="{filename}"\r\n'
            f"Content-Type: {content_type}\r\n\r\n"
        ).encode("utf-8") + file_bytes + f"\r\n--{boundary}--\r\n".encode("utf-8")

        headers = {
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
                return resp.status, json.loads(raw) if raw else None
        except urllib.error.HTTPError as err:
            raw = err.read().decode("utf-8")
            return err.code, json.loads(raw) if raw else None


def make_large_png(width: int = 1200, height: int = 1200) -> bytes:
    img = Image.new("RGB", (width, height))
    pixels = img.load()
    rng = random.Random(101)
    for y in range(0, height, 4):
        for x in range(0, width, 4):
            c = (
                (x * 3 + rng.randint(0, 70)) % 256,
                (y * 7 + rng.randint(0, 70)) % 256,
                ((x + y) * 5 + rng.randint(0, 70)) % 256,
            )
            for dy in range(4):
                for dx in range(4):
                    pixels[x + dx, y + dy] = c
    buf = io.BytesIO()
    img.save(buf, format="PNG")
    return buf.getvalue()


def main() -> None:
    sa_identifier = os.environ["SUPERADMIN_IDENTIFIER"]
    sa_password = os.environ["SUPERADMIN_PASSWORD"]

    run_tag = uuid.uuid4().hex[:8]
    owner_a_id = f"set_a_{run_tag}@niatra.local"
    owner_b_id = f"set_b_{run_tag}@niatra.local"
    staff_a_id = f"staff_a_{run_tag}@niatra.local"
    vendor_pass = "KoiAman123!"
    staff_pass = "StafKoi123!"

    created_tenant_ids: list = []

    try:
        sa = ApiClient(BASE_URL)
        sc, body = sa.request(
            "POST",
            "/api/auth/login",
            {"identifier": sa_identifier, "password": sa_password},
            send_csrf=False,
        )
        assert sc == 200, f"Login SA gagal: {sc} {body}"

        sc, tenant_a = sa.request(
            "POST",
            "/api/superadmin/tenants",
            {
                "farm_name": f"Farm Settings A {run_tag}",
                "city": "Blitar",
                "phone_wa": "0812300001",
                "main_branch_name": "Cabang Pusat A",
                "owner_name": "Owner A",
                "owner_identifier": owner_a_id,
                "owner_password": vendor_pass,
                "subscription_plan": "PRO",
                "duration_days": 30,
                "max_branches": 2,
            },
        )
        assert sc == 201, f"Buat Tenant A gagal: {sc} {tenant_a}"
        created_tenant_ids.append(tenant_a["public_id"])

        sc, tenant_b = sa.request(
            "POST",
            "/api/superadmin/tenants",
            {
                "farm_name": f"Farm Settings B {run_tag}",
                "city": "Tulungagung",
                "phone_wa": "0812300002",
                "main_branch_name": "Cabang Pusat B",
                "owner_name": "Owner B",
                "owner_identifier": owner_b_id,
                "owner_password": vendor_pass,
                "subscription_plan": "BASIC",
                "duration_days": 30,
                "max_branches": 1,
            },
        )
        assert sc == 201, f"Buat Tenant B gagal: {sc} {tenant_b}"
        created_tenant_ids.append(tenant_b["public_id"])

        owner_a = ApiClient(BASE_URL)
        sc, _ = owner_a.request(
            "POST",
            "/api/auth/login",
            {"identifier": owner_a_id, "password": vendor_pass},
            send_csrf=False,
        )
        assert sc == 200

        # 1. Profil Farm + Upload Logo WebP < 150 KB
        sc, prof = owner_a.request("GET", "/api/v1/settings/profile")
        assert sc == 200 and prof["name"].startswith("Farm Settings A")

        sc, prof_upd = owner_a.request(
            "PUT",
            "/api/v1/settings/profile",
            {
                "name": f"Koi Farm A Updated {run_tag}",
                "farm_address": "Jl. Koi No. 99 Blitar",
                "store_city": "Blitar",
                "store_whatsapp": "08129999000",
                "is_public_marketplace": True,
            },
        )
        assert sc == 200 and prof_upd["is_public_marketplace"] is True

        png_bytes = make_large_png()
        sc, logo_res = owner_a.upload_file(
            "/api/v1/settings/logo", "file", "logo.png", png_bytes, "image/png"
        )
        assert sc == 200 and logo_res["logo_path"].startswith("uploads/branding/"), logo_res
        logo_file = BASE_DIR / logo_res["logo_path"]
        assert logo_file.is_file() and logo_file.stat().st_size < 150 * 1024
        print(f"[PASS] 1. Profile & Upload Logo WebP ({logo_file.stat().st_size//1024} KB < 150 KB)")

        # 2. POS, Pajak Decimal, Struk, & Upload QRIS WebP < 150 KB
        sc, pos_get = owner_a.request("GET", "/api/v1/settings/pos")
        assert sc == 200 and pos_get["receipt_paper_size"] == "58mm"

        sc, pos_upd = owner_a.request(
            "PUT",
            "/api/v1/settings/pos",
            {
                "tax_enabled": True,
                "tax_percent": "11.00",
                "receipt_paper_size": "80mm",
                "receipt_show_logo": True,
                "receipt_show_whatsapp": True,
                "receipt_header_note": "Koi Grade A Blitar",
                "receipt_footer_note": "Garansi DOA 24 jam video unboxing.",
                "pay_cash_enabled": True,
                "pay_transfer_enabled": True,
                "pay_qris_enabled": True,
                "pay_tempo_enabled": False,
            },
        )
        assert sc == 200 and pos_upd["tax_enabled"] is True
        assert str(pos_upd["tax_percent"]) in ("11.00", "11.0", "11")
        assert pos_upd["receipt_paper_size"] == "80mm"

        sc, qris_res = owner_a.upload_file(
            "/api/v1/settings/qris", "file", "qris.png", png_bytes, "image/png"
        )
        assert sc == 200 and qris_res["qris_image_path"].startswith("uploads/branding/"), qris_res
        qris_file = BASE_DIR / qris_res["qris_image_path"]
        assert qris_file.is_file() and qris_file.stat().st_size < 150 * 1024
        print(f"[PASS] 2. POS Pajak Decimal, Struk 80mm, & QRIS WebP ({qris_file.stat().st_size//1024} KB < 150 KB)")

        # 3. CRUD Multi-Rekening Bank
        sc, bank_created = owner_a.request(
            "POST",
            "/api/v1/settings/bank-accounts",
            {
                "bank_name": "BCA",
                "account_number": "1234567890",
                "account_holder": "Petani A",
                "is_active": True,
                "sort_order": 1,
            },
        )
        assert sc == 201, bank_created
        bank_id = bank_created["public_id"]

        sc, bank_upd = owner_a.request(
            "PUT",
            f"/api/v1/settings/bank-accounts/{bank_id}",
            {"bank_name": "BRI", "account_number": "9988776655"},
        )
        assert sc == 200 and bank_upd["bank_name"] == "BRI"

        sc, bank_list = owner_a.request("GET", "/api/v1/settings/bank-accounts")
        assert sc == 200 and len(bank_list) == 1
        print("[PASS] 3. CRUD Multi-Rekening Bank berhasil")

        # 4. Tim & RBAC
        sc, branches_a = owner_a.request("GET", "/api/branches")
        branch_a_id = branches_a[0]["public_id"]

        sc, staff_created = owner_a.request(
            "POST",
            "/api/v1/settings/team",
            {
                "full_name": "Kasir Kolam 1",
                "identifier": staff_a_id,
                "password": staff_pass,
                "role": "staff",
                "branch_id": branch_a_id,
            },
        )
        assert sc == 201, staff_created
        staff_pub_id = staff_created["public_id"]

        sc, team_list = owner_a.request("GET", "/api/v1/settings/team")
        assert sc == 200 and len(team_list) == 1

        sc, staff_upd = owner_a.request(
            "PATCH",
            f"/api/v1/settings/team/{staff_pub_id}",
            {"role": "branch_admin", "is_active": True},
        )
        assert sc == 200 and staff_upd["role"] == "branch_admin"

        # Uji RBAC: staf tidak boleh akses /team
        staff_client = ApiClient(BASE_URL)
        sc, _ = staff_client.request(
            "POST",
            "/api/auth/login",
            {"identifier": staff_a_id, "password": staff_pass},
            send_csrf=False,
        )
        assert sc == 200
        sc, _ = staff_client.request("GET", "/api/v1/settings/team")
        assert sc == 403, f"branch_admin seharusnya ditolak 403 di /team, dapat {sc}"
        print("[PASS] 4. Manajemen Tim & RBAC ketat lulus (non-owner ditolak 403)")

        # 5. Anti-IDOR lintas tenant
        owner_b = ApiClient(BASE_URL)
        sc, _ = owner_b.request(
            "POST",
            "/api/auth/login",
            {"identifier": owner_b_id, "password": vendor_pass},
            send_csrf=False,
        )
        assert sc == 200

        for method, path, payload in [
            ("PUT", f"/api/v1/settings/bank-accounts/{bank_id}", {"bank_name": "Hijack"}),
            ("DELETE", f"/api/v1/settings/bank-accounts/{bank_id}", None),
            ("PATCH", f"/api/v1/settings/team/{staff_pub_id}", {"is_active": False}),
        ]:
            sc, _ = owner_b.request(method, path, payload)
            assert sc in (403, 404), f"Anti-IDOR bocor pada {method} {path}: {sc}"

        sc, del_res = owner_a.request("DELETE", f"/api/v1/settings/bank-accounts/{bank_id}")
        assert sc == 200 and del_res["status"] == "ok"
        print("[PASS] 5. Anti-IDOR lintas tenant pada rekening bank & tim ditolak 404/403")

    finally:
        for tid in created_tenant_ids:
            bdir = BRANDING_UPLOADS_DIR / tid
            if bdir.exists():
                shutil.rmtree(bdir, ignore_errors=True)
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
    print("SEMUA VERIFIKASI TASK_04B LULUS 100%.")
