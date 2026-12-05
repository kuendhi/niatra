import http.cookiejar
import io
import json
import os
import sys
import urllib.error
import urllib.request
import uuid
from pathlib import Path
from typing import Optional, Tuple

from dotenv import load_dotenv
from PIL import Image, ImageDraw

BASE_DIR = Path(__file__).resolve().parents[1]
if str(BASE_DIR) not in sys.path:
    sys.path.insert(0, str(BASE_DIR))

load_dotenv(BASE_DIR / ".env")

from app.services.media_service import UPLOADS_ROOT, resolve_upload_file  # noqa: E402

BASE_URL = os.getenv("NIATRA_TEST_URL", "http://127.0.0.1:8000")
VITE_URL = os.getenv("NIATRA_VITE_URL", "http://127.0.0.1:5173")


class ApiClient:
    def __init__(self) -> None:
        self.jar = http.cookiejar.CookieJar()
        self.opener = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(self.jar))

    def request_json(
        self, method: str, url: str, payload: Optional[dict] = None, csrf: bool = True
    ) -> Tuple[int, dict]:
        headers = {"Accept": "application/json"}
        data = None
        if payload is not None:
            data = json.dumps(payload).encode("utf-8")
            headers["Content-Type"] = "application/json"
        if csrf and method in {"POST", "PUT", "PATCH", "DELETE"}:
            for c in self.jar:
                if c.name == "XSRF-TOKEN":
                    headers["X-CSRF-Token"] = c.value
        req = urllib.request.Request(url, data=data, headers=headers, method=method)
        with self.opener.open(req, timeout=15) as resp:
            return resp.status, json.loads(resp.read().decode("utf-8"))

    def upload_png(self, url: str, png_bytes: bytes) -> Tuple[int, dict]:
        boundary = f"----NiatraMedia{uuid.uuid4().hex}"
        part_header = (
            f"--{boundary}\r\n"
            f'Content-Disposition: form-data; name="file"; filename="test.png"\r\n'
            f"Content-Type: image/png\r\n\r\n"
        ).encode("utf-8")
        part_footer = f"\r\n--{boundary}--\r\n".encode("utf-8")
        body = part_header + png_bytes + part_footer

        headers = {
            "Accept": "application/json",
            "Content-Type": f"multipart/form-data; boundary={boundary}",
        }
        for c in self.jar:
            if c.name == "XSRF-TOKEN":
                headers["X-CSRF-Token"] = c.value
        req = urllib.request.Request(url, data=body, headers=headers, method="POST")
        with self.opener.open(req, timeout=15) as resp:
            return resp.status, json.loads(resp.read().decode("utf-8"))


def main() -> None:
    img = Image.new("RGB", (320, 320), (10, 110, 189))
    draw = ImageDraw.Draw(img)
    draw.ellipse([48, 48, 272, 272], fill=(46, 197, 230))
    buf = io.BytesIO()
    img.save(buf, format="PNG")
    png_bytes = buf.getvalue()

    client = ApiClient()
    sc, _ = client.request_json(
        "POST",
        f"{BASE_URL}/api/auth/login",
        {
            "identifier": os.environ["DEMO_OWNER_IDENTIFIER"],
            "password": os.environ["DEMO_OWNER_PASSWORD"],
        },
        csrf=False,
    )
    assert sc == 200, f"Login demo gagal: {sc}"

    sc, prof = client.upload_png(f"{BASE_URL}/api/v1/settings/logo", png_bytes)
    assert sc == 200 and prof["logo_path"].startswith("uploads/branding/")
    logo_rel = prof["logo_path"]
    assert resolve_upload_file(logo_rel).is_file()
    assert (UPLOADS_ROOT.parent / logo_rel).is_file()

    sc, pos = client.upload_png(f"{BASE_URL}/api/v1/settings/qris", png_bytes)
    assert sc == 200 and pos["qris_image_path"].startswith("uploads/branding/")
    qris_rel = pos["qris_image_path"]
    assert (UPLOADS_ROOT.parent / qris_rel).is_file()

    sc, me = client.request_json("GET", f"{BASE_URL}/api/auth/me")
    assert sc == 200 and me["tenant"]["logo_url"] == f"/{logo_rel}"

    test_urls = [
        f"{BASE_URL}/api/{logo_rel}",
        f"{BASE_URL}/{logo_rel}",
        f"{VITE_URL}/niatra/api/{logo_rel}",
        f"{VITE_URL}/niatra/api/{qris_rel}",
    ]
    for url in test_urls:
        with urllib.request.urlopen(url, timeout=10) as resp:
            ctype = resp.headers.get("Content-Type", "")
            raw = resp.read()
            assert resp.status == 200, f"Status bukan 200 pada {url}: {resp.status}"
            assert "image/webp" in ctype, f"Content-Type salah pada {url}: {ctype}"
            assert len(raw) > 100

    # Anti path-traversal check
    try:
        urllib.request.urlopen(f"{BASE_URL}/api/uploads/..%2F.env", timeout=5)
        raise AssertionError("Path traversal seharusnya ditolak!")
    except urllib.error.HTTPError as err:
        assert err.code in (400, 404)

    print("ALL TASK_04H MEDIA VERIFICATION CHECKS PASSED:", logo_rel, qris_rel)


if __name__ == "__main__":
    main()
