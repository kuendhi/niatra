import http.cookiejar
import json
import os
import sys
import urllib.error
import urllib.request
import uuid
from decimal import Decimal
from pathlib import Path
from typing import Dict, Optional, Tuple, Union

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

    def download_raw(self, path: str) -> Tuple[int, bytes, Dict[str, str]]:
        req = urllib.request.Request(f"{self.base_url}{path}", method="GET")
        try:
            with self.opener.open(req, timeout=15) as resp:
                headers = {k.lower(): v for k, v in resp.headers.items()}
                return resp.status, resp.read(), headers
        except urllib.error.HTTPError as err:
            return err.code, err.read(), {}


def main() -> None:
    sa_identifier = os.environ["SUPERADMIN_IDENTIFIER"]
    sa_password = os.environ["SUPERADMIN_PASSWORD"]

    run_tag = uuid.uuid4().hex[:8]
    owner_a_id = f"op_a_{run_tag}@niatra.local"
    owner_b_id = f"op_b_{run_tag}@niatra.local"
    admin_a_id = f"op_adm_{run_tag}@niatra.local"
    staff_a_id = f"op_stf_{run_tag}@niatra.local"
    vendor_pass = "KoiAman123!"
    team_pass = "TimKoi123!"

    created_tenant_ids = []

    try:
        sa = ApiClient(BASE_URL)
        sc, _ = sa.request(
            "POST",
            "/api/auth/login",
            {"identifier": sa_identifier, "password": sa_password},
            send_csrf=False,
        )
        assert sc == 200, f"Login SA gagal: {sc}"

        sc, t_a = sa.request(
            "POST",
            "/api/superadmin/tenants",
            {
                "farm_name": f"Farm Ops A {run_tag}",
                "city": "Blitar",
                "phone_wa": "0812300011",
                "main_branch_name": "Cabang Pusat A",
                "owner_name": "Owner A",
                "owner_identifier": owner_a_id,
                "owner_password": vendor_pass,
                "subscription_plan": "PRO",
                "duration_days": 30,
                "max_branches": 2,
            },
        )
        assert sc == 201 and isinstance(t_a, dict)
        tenant_a_id = t_a["public_id"]
        created_tenant_ids.append(tenant_a_id)

        sc, t_b = sa.request(
            "POST",
            "/api/superadmin/tenants",
            {
                "farm_name": f"Farm Ops B {run_tag}",
                "city": "Kediri",
                "phone_wa": "0812300022",
                "main_branch_name": "Cabang Pusat B",
                "owner_name": "Owner B",
                "owner_identifier": owner_b_id,
                "owner_password": vendor_pass,
                "subscription_plan": "BASIC",
                "duration_days": 30,
                "max_branches": 1,
            },
        )
        assert sc == 201 and isinstance(t_b, dict)
        tenant_b_id = t_b["public_id"]
        created_tenant_ids.append(tenant_b_id)

        owner_a = ApiClient(BASE_URL)
        sc, _ = owner_a.request("POST", "/api/auth/login", {"identifier": owner_a_id, "password": vendor_pass}, send_csrf=False)
        assert sc == 200

        # Buat branch_admin & staff di Tenant A
        sc, _ = owner_a.request(
            "POST",
            "/api/v1/settings/team",
            {"full_name": "Admin Cabang A", "identifier": admin_a_id, "password": team_pass, "role": "branch_admin"},
        )
        assert sc == 201
        sc, _ = owner_a.request(
            "POST",
            "/api/v1/settings/team",
            {"full_name": "Staf Ops A", "identifier": staff_a_id, "password": team_pass, "role": "staff"},
        )
        assert sc == 201

        # 1. Templates preset & update
        sc, templates = owner_a.request("GET", "/api/v1/settings/operations/templates")
        assert sc == 200 and isinstance(templates, list) and len(templates) == 4
        codes = {t["template_code"] for t in templates}
        assert codes == {"receipt_paid", "debt_reminder", "shipping_info", "order_confirm"}

        sc, upd_tpl = owner_a.request(
            "PUT",
            "/api/v1/settings/operations/templates/receipt_paid",
            {
                "channel": "both",
                "subject": "Nota Resmi {{no_nota}}",
                "body_text": "Terima kasih {{nama_pelanggan}}, total {{total}} lunas!",
                "is_active": True,
            },
        )
        assert sc == 200 and upd_tpl["channel"] == "both"

        # 2. Shipping Rate CRUD & Decimal precision
        sc, ship = owner_a.request(
            "POST",
            "/api/v1/settings/operations/shipping",
            {
                "method_type": "kereta",
                "provider_name": "Kalog Express Koi",
                "region_note": "Pulau Jawa",
                "base_fee": "75000.50",
                "is_active": True,
                "sort_order": 1,
            },
        )
        assert sc == 201 and Decimal(str(ship["base_fee"])) == Decimal("75000.50")
        ship_id = ship["public_id"]

        sc, ship_upd = owner_a.request(
            "PUT",
            f"/api/v1/settings/operations/shipping/{ship_id}",
            {"base_fee": "82500.75", "region_note": "Jawa - Bali"},
        )
        assert sc == 200 and Decimal(str(ship_upd["base_fee"])) == Decimal("82500.75")

        # 3. Packing Fee CRUD & Decimal precision
        sc, pack = owner_a.request(
            "POST",
            "/api/v1/settings/operations/packing",
            {
                "pack_name": "Box Besar + Double Oksigen",
                "capacity_note": "2 ekor 50cm",
                "fee_amount": "35000.25",
                "is_active": True,
                "sort_order": 1,
            },
        )
        assert sc == 201 and Decimal(str(pack["fee_amount"])) == Decimal("35000.25")
        pack_id = pack["public_id"]

        # Tambah cabang + koi (termasuk payload berbahaya formula injection =CMD)
        sc, branches = owner_a.request("GET", "/api/branches")
        main_branch_id = branches[0]["public_id"]
        sc, koi_res = owner_a.request(
            "POST",
            "/api/v1/koi",
            {
                "branch_id": main_branch_id,
                "sku": f"KOI-{run_tag}",
                "name": "=CMD|'/C calc'!A0 Kohaku",
                "variety": "Kohaku",
                "size_cm": "35.5",
                "gender": "female",
                "cost_price": "500000.00",
                "sell_price": "950000.00",
                "stock_qty": 1,
                "status": "available",
                "is_listed_online": False,
            },
        )
        assert sc == 201, f"Tambah koi gagal: {sc} {koi_res}"

        # 4. CSV Export + UTF-8 BOM + Anti-CSV Injection
        for dataset in ("koi", "branches_ponds", "shipping_packing", "transactions"):
            sc, raw_bytes, headers = owner_a.download_raw(f"/api/v1/settings/operations/export/{dataset}")
            assert sc == 200, f"Export {dataset} gagal: {sc}"
            assert raw_bytes.startswith(b"\xef\xbb\xbf"), f"BOM UTF-8 hilang pada {dataset}"
            disp = headers.get("content-disposition", "")
            assert f"niatra_{dataset}_" in disp and ".csv" in disp
            text = raw_bytes.decode("utf-8-sig")
            if dataset == "koi":
                assert "'=CMD|'/C calc'!A0 Kohaku" in text, "Sanitasi anti-CSV Formula Injection gagal!"
            if dataset == "shipping_packing":
                assert "Kalog Express Koi" in text and "Box Besar + Double Oksigen" in text

        # 5. RBAC: staff ditolak semua, branch_admin boleh operasional tapi ditolak export
        staff_a = ApiClient(BASE_URL)
        sc, _ = staff_a.request("POST", "/api/auth/login", {"identifier": staff_a_id, "password": team_pass}, send_csrf=False)
        assert sc == 200
        for p in (
            "/api/v1/settings/operations/templates",
            "/api/v1/settings/operations/shipping",
            "/api/v1/settings/operations/packing",
        ):
            sc, _ = staff_a.request("GET", p)
            assert sc == 403, f"Staff seharusnya 403 pada {p}, dapat {sc}"
        sc, _, _ = staff_a.download_raw("/api/v1/settings/operations/export/koi")
        assert sc == 403

        admin_a = ApiClient(BASE_URL)
        sc, _ = admin_a.request("POST", "/api/auth/login", {"identifier": admin_a_id, "password": team_pass}, send_csrf=False)
        assert sc == 200
        sc, _ = admin_a.request("GET", "/api/v1/settings/operations/shipping")
        assert sc == 200
        sc, _, _ = admin_a.download_raw("/api/v1/settings/operations/export/koi")
        assert sc == 403, f"Branch admin harus ditolak 403 saat backup export, dapat {sc}"

        # 6. Anti-IDOR lintas tenant (Owner B tidak bisa edit/hapus shipping/packing A)
        owner_b = ApiClient(BASE_URL)
        sc, _ = owner_b.request("POST", "/api/auth/login", {"identifier": owner_b_id, "password": vendor_pass}, send_csrf=False)
        assert sc == 200
        sc, _ = owner_b.request("PUT", f"/api/v1/settings/operations/shipping/{ship_id}", {"provider_name": "Bajakan"})
        assert sc == 404
        sc, _ = owner_b.request("DELETE", f"/api/v1/settings/operations/packing/{pack_id}")
        assert sc == 404

        # Hapus via Owner A
        sc, _ = owner_a.request("DELETE", f"/api/v1/settings/operations/shipping/{ship_id}")
        assert sc == 200
        sc, _ = owner_a.request("DELETE", f"/api/v1/settings/operations/packing/{pack_id}")
        assert sc == 200

        with SessionLocal() as db:
            logs = db.execute(
                select(AuditLog).where(
                    AuditLog.tenant_id == tenant_a_id,
                    AuditLog.action.in_(
                        ["MESSAGE_TEMPLATE_UPDATE", "SHIPPING_RATE_CREATE", "PACKING_FEE_CREATE", "BACKUP_CSV_EXPORT"]
                    ),
                )
            ).scalars().all()
            assert len(logs) >= 7, f"Audit logs kurang: {len(logs)}"

        print("ALL TASK_04F VERIFICATION CHECKS PASSED (6/6)")
    finally:
        with SessionLocal() as db:
            for tid in created_tenant_ids:
                db.execute(delete(AuditLog).where(AuditLog.tenant_id == tid))
                db.execute(delete(Tenant).where(Tenant.public_id == tid))
            db.commit()


if __name__ == "__main__":
    main()
