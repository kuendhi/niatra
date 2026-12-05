import http.cookiejar
import io
import json
import os
import random
import sys
import urllib.error
import urllib.request
import uuid
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

from dotenv import load_dotenv
from PIL import Image, ImageDraw
from sqlalchemy import delete, inspect, select

BASE_DIR = Path(__file__).resolve().parents[1]
if str(BASE_DIR) not in sys.path:
    sys.path.insert(0, str(BASE_DIR))

load_dotenv(BASE_DIR / ".env")

from app.core.database import SessionLocal, engine  # noqa: E402
from app.models import (  # noqa: E402
    AuditLog,
    Branch,
    ChartOfAccount,
    InventoryMovement,
    JournalEntry,
    JournalLine,
    OperationalExpense,
    OperationalIncome,
    PaymentAccount,
    PondWarehouse,
    RefreshToken,
    SalesItem,
    SalesTransaction,
    Tenant,
    TenantAddon,
    TenantRole,
    TenantRolePermission,
    TenantSetting,
    User,
)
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
            with self.opener.open(req, timeout=25) as resp:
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
        body = b"".join(
            [
                f"--{boundary}\r\n".encode("utf-8"),
                (
                    f'Content-Disposition: form-data; name="file"; filename="{filename}"\r\n'
                    f"Content-Type: {content_type}\r\n\r\n"
                ).encode("utf-8"),
                content,
                f"\r\n--{boundary}--\r\n".encode("utf-8"),
            ]
        )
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
            with self.opener.open(req, timeout=25) as resp:
                raw = resp.read().decode("utf-8")
                return resp.status, (json.loads(raw) if raw else None)
        except urllib.error.HTTPError as err:
            raw = err.read().decode("utf-8")
            try:
                return err.code, json.loads(raw)
            except Exception:
                return err.code, raw


def _make_large_png(width: int = 1800, height: int = 1400) -> bytes:
    """Bangkitkan gambar PNG berdetail kompleks (> 500 KB) untuk uji kompresi server <= 200 KB."""
    img = Image.frombytes("RGB", (width, height), os.urandom(width * height * 3))
    buf = io.BytesIO()
    img.save(buf, format="PNG")
    return buf.getvalue()


def _cleanup_tenant(tenant_public_id: str) -> None:
    if not tenant_public_id:
        return
    with SessionLocal() as db:
        uids = (
            db.execute(select(User.id).where(User.tenant_id == tenant_public_id))
            .scalars()
            .all()
        )
        if uids:
            db.execute(delete(RefreshToken).where(RefreshToken.user_id.in_(uids)))
        db.execute(delete(AuditLog).where(AuditLog.tenant_id == tenant_public_id))
        db.execute(
            delete(InventoryMovement).where(InventoryMovement.tenant_id == tenant_public_id)
        )
        db.execute(
            delete(OperationalExpense).where(OperationalExpense.tenant_id == tenant_public_id)
        )
        db.execute(
            delete(OperationalIncome).where(OperationalIncome.tenant_id == tenant_public_id)
        )
        db.execute(delete(SalesItem).where(SalesItem.tenant_id == tenant_public_id))
        db.execute(
            delete(SalesTransaction).where(SalesTransaction.tenant_id == tenant_public_id)
        )
        db.execute(delete(JournalLine).where(JournalLine.tenant_id == tenant_public_id))
        db.execute(delete(JournalEntry).where(JournalEntry.tenant_id == tenant_public_id))
        db.execute(delete(PaymentAccount).where(PaymentAccount.tenant_id == tenant_public_id))
        db.execute(delete(ChartOfAccount).where(ChartOfAccount.tenant_id == tenant_public_id))
        db.execute(delete(TenantSetting).where(TenantSetting.tenant_id == tenant_public_id))
        db.execute(delete(PondWarehouse).where(PondWarehouse.tenant_id == tenant_public_id))
        db.execute(
            delete(TenantRolePermission).where(
                TenantRolePermission.tenant_id == tenant_public_id
            )
        )
        db.execute(delete(TenantRole).where(TenantRole.tenant_id == tenant_public_id))
        db.execute(delete(TenantAddon).where(TenantAddon.tenant_id == tenant_public_id))
        db.execute(delete(User).where(User.tenant_id == tenant_public_id))
        db.execute(delete(Branch).where(Branch.tenant_id == tenant_public_id))
        db.execute(delete(Tenant).where(Tenant.public_id == tenant_public_id))
        db.commit()


def main() -> None:
    inspector = inspect(engine)
    for tbl in (
        "sales_items",
        "sales_transactions",
        "operational_incomes",
        "operational_expenses",
        "journal_entries",
    ):
        cols = {c["name"] for c in inspector.get_columns(tbl)}
        assert "attachment_url" in cols, f"Kolom attachment_url belum terbentuk di {tbl}"
    print("[PASS] 1. Kolom attachment_url terbentuk idempoten pada 5 tabel transaksi & jurnal")

    sa_identifier = os.environ["SUPERADMIN_IDENTIFIER"]
    sa_password = os.environ["SUPERADMIN_PASSWORD"]
    tag = uuid.uuid4().hex[:8]
    owner_identifier = f"owner-09f-{tag}@niatra.local"
    owner_pass = "KoiNiatra#2026"

    tenant_id = ""
    uploaded_urls: List[str] = []

    try:
        sa = ApiClient(BASE_URL)
        code, res = sa.request(
            "POST",
            "/api/auth/login",
            {"identifier": sa_identifier, "password": sa_password},
            send_csrf=False,
        )
        assert code == 200, f"Login SA gagal: {code} {res}"

        code, t_res = sa.request(
            "POST",
            "/api/superadmin/tenants",
            {
                "farm_name": f"Kolam 09F {tag}",
                "phone_wa": "081209090909",
                "city": "Blitar",
                "owner_name": "Pak Budi 09F",
                "owner_identifier": owner_identifier,
                "owner_password": owner_pass,
                "duration_days": 30,
                "max_branches": 1,
            },
        )
        assert code == 201, f"Create tenant gagal: {code} {t_res}"
        tenant_id = t_res["public_id"]

        owner = ApiClient(BASE_URL)
        code, res = owner.request(
            "POST",
            "/api/auth/login",
            {"identifier": owner_identifier, "password": owner_pass},
            send_csrf=False,
        )
        assert code == 200, f"Login Owner gagal: {code} {res}"

        # 2. Upload file non-gambar -> ditolak 400
        code, fake_res = owner.upload_file(
            "/api/v1/media/transaction-image",
            "nota_palsu.jpg",
            b"BUKAN_GAMBAR_ASLI_XYZ",
            "image/jpeg",
        )
        assert code == 400, f"File palsu harus ditolak 400, dapat {code}: {fake_res}"

        # 3. Upload PNG besar (> 500 KB) -> WebP <= 200 KB
        big_png = _make_large_png(1800, 1400)
        assert len(big_png) > 200 * 1024, f"Sample PNG kurang besar: {len(big_png)}"
        code, up_res = owner.upload_file(
            "/api/v1/media/transaction-image",
            "koi_besar.png",
            big_png,
            "image/png",
        )
        assert code == 200, f"Upload transaction-image gagal: {code} {up_res}"
        att_url = up_res["attachment_url"]
        uploaded_urls.append(att_url)
        assert att_url.startswith("/uploads/transactions/") and att_url.endswith(".webp")
        assert up_res["size_bytes"] <= 200 * 1024, f"Ukuran hasil > 200 KB: {up_res}"

        code_img, img_bytes, _ = owner.request_raw("GET", f"/api{att_url}")
        assert code_img == 200 and len(img_bytes) <= 200 * 1024
        with Image.open(io.BytesIO(img_bytes)) as im:
            assert im.format == "WEBP"
            assert max(im.width, im.height) <= 1280
        print("[PASS] 2. POST /api/v1/media/transaction-image kompres ke WebP <= 200 KB & tolak file palsu")

        # 4. Reject external attachment_url (SSRF/XSS prevention)
        code_bad, bad_res = owner.request(
            "POST",
            "/api/v1/finance/expenses",
            {
                "category_account_code": "6102",
                "title": "Test External URL",
                "amount": "50000.00",
                "payment_method": "cash",
                "attachment_url": "https://evil.example.com/steal.png",
            },
        )
        assert code_bad == 422, f"URL eksternal harus ditolak 422, dapat {code_bad}: {bad_res}"

        # 5. Simpan POS Sale, Pemasukan, dan Pengeluaran dengan attachment_url internal valid
        code, sale_res = owner.request(
            "POST",
            "/api/v1/pos/sales",
            {
                "customer_name": "Pelanggan Gambar 09F",
                "shipping_fee": "0.00",
                "packing_fee": "0.00",
                "discount_amount": "0.00",
                "payment_method": "cash",
                "items": [
                    {
                        "source_mode": "direct",
                        "item_name": "Kohaku Foto 09F",
                        "qty": 1,
                        "unit_hpp": "150000.00",
                        "unit_price": "350000.00",
                        "attachment_url": att_url,
                    }
                ],
            },
        )
        assert code == 201, f"POS sale gagal: {code} {sale_res}"
        assert sale_res["attachment_url"] == att_url
        assert sale_res["items"][0]["attachment_url"] == att_url

        code, inc_res = owner.request(
            "POST",
            "/api/v1/finance/incomes",
            {
                "category_account_code": "4103",
                "title": "Jasa Rawat Bukti Foto",
                "amount": "200000.00",
                "payment_method": "cash",
                "attachment_url": att_url,
            },
        )
        assert code == 201 and inc_res["attachment_url"] == att_url, f"Income gagal: {code} {inc_res}"

        code, exp_res = owner.request(
            "POST",
            "/api/v1/finance/expenses",
            {
                "category_account_code": "6102",
                "title": "Beli Pakan Bukti Nota",
                "amount": "100000.00",
                "payment_method": "cash",
                "attachment_url": att_url,
            },
        )
        assert code == 201 and exp_res["attachment_url"] == att_url, f"Expense gagal: {code} {exp_res}"

        # 6. Verifikasi attachment_url muncul di semua endpoint riwayat & Buku Besar / Arus Kas
        code, sales_list = owner.request("GET", "/api/v1/pos/sales")
        assert code == 200 and sales_list["items"][0]["attachment_url"] == att_url

        code, sale_det = owner.request("GET", f"/api/v1/pos/sales/{sale_res['public_id']}")
        assert code == 200 and sale_det["items"][0]["attachment_url"] == att_url

        code, inc_list = owner.request("GET", "/api/v1/finance/incomes")
        assert code == 200 and inc_list["items"][0]["attachment_url"] == att_url

        code, exp_list = owner.request("GET", "/api/v1/finance/expenses")
        assert code == 200 and exp_list["items"][0]["attachment_url"] == att_url

        code, gl = owner.request("GET", "/api/v1/reports/general-ledger")
        assert code == 200 and gl["total"] == 3
        assert all(entry["attachment_url"] == att_url for entry in gl["items"]), (
            f"attachment_url belum tersebar ke semua jurnal Buku Besar: {gl['items']}"
        )

        code, cf = owner.request("GET", "/api/v1/reports/cash-flow")
        assert code == 200 and len(cf["movements"]) == 3
        assert all(m["attachment_url"] == att_url for m in cf["movements"]), (
            f"attachment_url belum muncul di Arus Kas: {cf['movements']}"
        )
        print("[PASS] 3. attachment_url tersimpan & tampil di POS, Incomes, Expenses, General Ledger, & Cash Flow")

    finally:
        for u in uploaded_urls:
            delete_uploaded_media_file(u)
        _cleanup_tenant(tenant_id)


if __name__ == "__main__":
    main()
    print("SEMUA VERIFIKASI TASK_09F LULUS 100%.")
