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
from app.services.media_service import KOI_UPLOADS_DIR  # noqa: E402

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

    def get_bytes(self, path: str) -> Tuple[int, bytes, str]:
        req = urllib.request.Request(f"{self.base_url}{path}", method="GET")
        try:
            with self.opener.open(req, timeout=10) as resp:
                return resp.status, resp.read(), resp.headers.get("Content-Type", "")
        except urllib.error.HTTPError as err:
            return err.code, err.read(), ""


def make_large_noisy_png(width: int = 1600, height: int = 1200) -> bytes:
    """Buat PNG beresolusi tinggi dan berpola kompleks (>150 KB mentah) untuk uji kompresi WebP."""
    img = Image.new("RGB", (width, height))
    pixels = img.load()
    rng = random.Random(42)
    for y in range(0, height, 4):
        for x in range(0, width, 4):
            c = (
                (x * 7 + rng.randint(0, 60)) % 256,
                (y * 5 + rng.randint(0, 60)) % 256,
                ((x + y) * 3 + rng.randint(0, 60)) % 256,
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
    owner_a_id = f"koi_a_{run_tag}@niatra.local"
    owner_b_id = f"koi_b_{run_tag}@niatra.local"
    vendor_pass = "KoiAman123!"

    created_tenant_ids: list = []

    try:
        sa = ApiClient(BASE_URL)
        sc, body = sa.request(
            "POST",
            "/api/auth/login",
            {"identifier": sa_identifier, "password": sa_password},
            send_csrf=False,
        )
        assert sc == 200, f"Login Super Admin gagal: {sc} {body}"

        sc, tenant_a = sa.request(
            "POST",
            "/api/superadmin/tenants",
            {
                "farm_name": f"Niatra Koi A {run_tag}",
                "city": "Blitar",
                "phone_wa": "08123400001",
                "main_branch_name": "Kolam Pusat A",
                "owner_name": "Petani Koi A",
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
                "farm_name": f"Niatra Koi B {run_tag}",
                "city": "Kediri",
                "phone_wa": "08123400002",
                "main_branch_name": "Kolam Pusat B",
                "owner_name": "Petani Koi B",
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

        sc, branches_a = owner_a.request("GET", "/api/branches")
        assert sc == 200 and len(branches_a) >= 1
        branch_a_id = branches_a[0]["public_id"]

        sc, pond_a = owner_a.request(
            "POST",
            "/api/ponds-warehouses",
            {"branch_id": branch_a_id, "name": "Kolam Koi 1", "type": "KOLAM"},
        )
        assert sc == 201

        # 1. Validasi video_url & buat Koi A
        sc, bad_video = owner_a.request(
            "POST",
            "/api/v1/koi",
            {
                "branch_id": branch_a_id,
                "pond_id": pond_a["public_id"],
                "sku": f"KOI-{run_tag}",
                "name": "Kohaku Maruten",
                "variety": "Kohaku",
                "size_cm": "45.50",
                "gender": "female",
                "cost_price": "500000.00",
                "sell_price": "1500000.00",
                "video_url": "https://evil.example.com/video.mp4",
            },
        )
        assert sc == 422, f"Video URL non-whitelist tidak ditolak: {sc} {bad_video}"

        sc, koi_a = owner_a.request(
            "POST",
            "/api/v1/koi",
            {
                "branch_id": branch_a_id,
                "pond_id": pond_a["public_id"],
                "sku": f"KOI-{run_tag}",
                "name": "Kohaku Maruten Blitar",
                "variety": "Kohaku",
                "size_cm": "45.50",
                "gender": "female",
                "age_months": 18,
                "breeder": "Dainichi",
                "cost_price": "500000.00",
                "sell_price": "1500000.00",
                "promo_price": "1350000.00",
                "stock_qty": 1,
                "status": "available",
                "video_url": "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
                "description": "Pola bersih merah pekat.",
            },
        )
        assert sc == 201, f"Create Koi gagal: {sc} {koi_a}"
        koi_id = koi_a["public_id"]
        print("[PASS] 1. Create Koi + validasi Decimal & video URL ketat")

        # 2. Toggle online sebelum ada foto -> wajib ditolak 400
        sc, err_toggle = owner_a.request(
            "PATCH", f"/api/v1/koi/{koi_id}/toggle-online", {"is_listed_online": True}
        )
        assert sc == 400, f"Toggle online tanpa foto seharusnya ditolak 400: {sc} {err_toggle}"

        # 3. Upload gambar palsu (bukan gambar) -> wajib ditolak 400
        sc, err_fake = owner_a.upload_file(
            f"/api/v1/koi/{koi_id}/media", "file", "fake.jpg", b"not-an-image", "image/jpeg"
        )
        assert sc == 400, f"File palsu tidak ditolak: {sc} {err_fake}"

        # 4. Upload PNG besar -> harus menjadi .webp < 150 KB & tersaji lewat /uploads
        png_bytes = make_large_noisy_png()
        assert len(png_bytes) > 150 * 1024
        sc, media_1 = owner_a.upload_file(
            f"/api/v1/koi/{koi_id}/media", "file", "kohaku.png", png_bytes, "image/png"
        )
        assert sc == 201, f"Upload PNG gagal: {sc} {media_1}"
        assert media_1["file_path"].endswith(".webp"), media_1
        saved_file = BASE_DIR / media_1["file_path"]
        assert saved_file.is_file(), f"File WebP tidak tersimpan di {saved_file}"
        assert saved_file.stat().st_size < 150 * 1024, (
            f"Ukuran WebP >= 150 KB: {saved_file.stat().st_size}"
        )

        sc_img, img_bytes, content_type = owner_a.get_bytes(media_1["url"])
        assert sc_img == 200 and len(img_bytes) == saved_file.stat().st_size
        print(
            f"[PASS] 2. Upload PNG ({len(png_bytes)//1024} KB) -> WebP ({saved_file.stat().st_size//1024} KB < 150 KB) & file palsu ditolak"
        )

        # 5. Uji Privasi 2 Lapis
        # Lapis 2 ON, tetapi Lapis 1 (tenant) masih OFF -> TIDAK BOLEH muncul di publik
        sc, koi_online = owner_a.request(
            "PATCH", f"/api/v1/koi/{koi_id}/toggle-online", {"is_listed_online": True}
        )
        assert sc == 200 and koi_online["is_listed_online"] is True

        anon = ApiClient(BASE_URL)
        sc, pub_detail_hidden = anon.request("GET", f"/api/public/marketplace/items/{koi_id}")
        assert sc == 404, f"Item bocor ke publik saat Lapis 1 OFF! {sc} {pub_detail_hidden}"

        sc, pub_list_hidden = anon.request(
            "GET", f"/api/public/marketplace/items?q={run_tag}"
        )
        assert sc == 200 and pub_list_hidden["total"] == 0, (
            f"Item muncul di list publik saat Lapis 1 OFF! {pub_list_hidden}"
        )

        # Nyalakan Lapis 1 (Tenant) -> HARUS muncul di publik TANPA cost_price / tenant_id
        sc, mkt_settings = owner_a.request(
            "PATCH",
            "/api/v1/tenant/marketplace-settings",
            {
                "is_public_marketplace": True,
                "store_city": "Blitar",
                "store_whatsapp": "08123400001",
            },
        )
        assert sc == 200 and mkt_settings["is_public_marketplace"] is True

        sc, pub_list_ok = anon.request("GET", f"/api/public/marketplace/items?q=Kohaku&city=Blitar")
        assert sc == 200 and any(i["public_id"] == koi_id for i in pub_list_ok["items"]), (
            f"Item tidak muncul saat kedua lapis ON: {pub_list_ok}"
        )

        sc, pub_detail_ok = anon.request("GET", f"/api/public/marketplace/items/{koi_id}")
        assert sc == 200, f"Detail publik gagal: {sc} {pub_detail_ok}"
        for forbidden_key in ("cost_price", "tenant_id", "branch_id", "pond_id", "id"):
            assert forbidden_key not in pub_detail_ok, (
                f"Field privat '{forbidden_key}' bocor ke JSON publik!"
            )
        print("[PASS] 3. Privasi 2 Lapis akurat & 0 kebocoran cost_price/tenant_id di API publik")

        # 6. Anti-IDOR antar tenant
        owner_b = ApiClient(BASE_URL)
        sc, _ = owner_b.request(
            "POST",
            "/api/auth/login",
            {"identifier": owner_b_id, "password": vendor_pass},
            send_csrf=False,
        )
        assert sc == 200

        for method, path, payload in [
            ("GET", f"/api/v1/koi/{koi_id}", None),
            ("PUT", f"/api/v1/koi/{koi_id}", {"name": "Dibajak"}),
            ("DELETE", f"/api/v1/koi/{koi_id}", None),
            ("PATCH", f"/api/v1/koi/{koi_id}/toggle-online", {"is_listed_online": False}),
            ("DELETE", f"/api/v1/koi/{koi_id}/media/{media_1['id']}", None),
        ]:
            sc, b = owner_b.request(method, path, payload)
            assert sc in (403, 404), f"Anti-IDOR bocor di {method} {path}: {sc} {b}"
        print("[PASS] 4. Anti-IDOR lintas tenant pada Katalog Koi & Media ditolak 404/403")

    finally:
        for tid in created_tenant_ids:
            upload_dir = KOI_UPLOADS_DIR / tid
            if upload_dir.exists():
                shutil.rmtree(upload_dir, ignore_errors=True)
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
    print("SEMUA VERIFIKASI TASK_03B LULUS 100%.")
