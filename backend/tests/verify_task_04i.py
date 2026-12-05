import http.cookiejar
import json
import os
import sys
import urllib.error
import urllib.request
import uuid
from decimal import Decimal
from pathlib import Path
from typing import Optional, Tuple, Union

from dotenv import load_dotenv
from sqlalchemy import delete, select

BASE_DIR = Path(__file__).resolve().parents[1]
if str(BASE_DIR) not in sys.path:
    sys.path.insert(0, str(BASE_DIR))

load_dotenv(BASE_DIR / ".env")

from app.core.database import SessionLocal  # noqa: E402
from app.models import AuditLog, PondWarehouse, Tenant  # noqa: E402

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
            return err.code, json.loads(raw) if raw else None


def main() -> None:
    sa_identifier = os.environ["SUPERADMIN_IDENTIFIER"]
    sa_password = os.environ["SUPERADMIN_PASSWORD"]

    run_tag = uuid.uuid4().hex[:8]
    owner_a_id = f"rbac_a_{run_tag}@niatra.local"
    owner_b_id = f"rbac_b_{run_tag}@niatra.local"
    seller_a_id = f"seller_a_{run_tag}@niatra.local"
    vendor_pass = "KoiAman123!"
    staff_pass = "SellerKoi123!"
    created_tenant_ids = []

    try:
        # 1. Login SA (1/5)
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
                "farm_name": f"Farm RBAC A {run_tag}",
                "city": "Blitar",
                "phone_wa": "0812300111",
                "main_branch_name": "Cabang Pusat A",
                "owner_name": "Owner A",
                "owner_identifier": owner_a_id,
                "owner_password": vendor_pass,
                "subscription_plan": "BASIC",
                "duration_days": 30,
                "max_branches": 1,
            },
        )
        assert sc == 201 and isinstance(t_a, dict)
        tenant_a_id = t_a["public_id"]
        created_tenant_ids.append(tenant_a_id)

        sc, t_b = sa.request(
            "POST",
            "/api/superadmin/tenants",
            {
                "farm_name": f"Farm RBAC B {run_tag}",
                "city": "Kediri",
                "phone_wa": "0812300222",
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

        # Verify Fallback Warehouse auto-created on main branch
        with SessionLocal() as db:
            fb_wh = db.execute(
                select(PondWarehouse).where(
                    PondWarehouse.tenant_id == tenant_a_id,
                    PondWarehouse.is_default_warehouse.is_(True),
                )
            ).scalar_one_or_none()
            assert fb_wh is not None and fb_wh.type == "GUDANG", "Fallback warehouse gagal terbuat!"

        # 2. Login Owner A (2/5)
        owner_a = ApiClient(BASE_URL)
        sc, _ = owner_a.request(
            "POST",
            "/api/auth/login",
            {"identifier": owner_a_id, "password": vendor_pass},
            send_csrf=False,
        )
        assert sc == 200

        # Check /api/auth/me and /api/v1/auth/me
        for me_path in ("/api/auth/me", "/api/v1/auth/me"):
            sc, me_data = owner_a.request("GET", me_path)
            assert sc == 200 and isinstance(me_data, dict), f"GET {me_path} gagal: {sc}"
            assert "core_erp" in me_data["active_addons"]
            assert "multi_branch" not in me_data["active_addons"]
            assert me_data["effective_max_branches"] == 1
            assert me_data["effective_permissions"]["pos"]["can_view_cost"] is True

        # Add branch without multi_branch addon -> 403
        sc, br_deny = owner_a.request("POST", "/api/branches", {"name": "Cabang Ke-2"})
        assert sc == 403, f"Cabang ke-2 tanpa addon seharusnya ditolak 403, dapat {sc}: {br_deny}"

        # SuperAdmin enables multi_branch & pond_management
        sc, sa_addons = sa.request(
            "PUT",
            f"/api/v1/superadmin/tenants/{tenant_a_id}/addons",
            {
                "addons": [
                    {"addon_code": "multi_branch", "is_enabled": True, "max_branches": 3},
                    {"addon_code": "pond_management", "is_enabled": True},
                ]
            },
        )
        assert sc == 200 and sa_addons["effective_max_branches"] == 3

        sc, own_addons = owner_a.request("GET", "/api/v1/settings/addons")
        assert sc == 200 and own_addons["effective_max_branches"] == 3

        # Now add 2nd branch -> 201
        sc, br_ok = owner_a.request("POST", "/api/branches", {"name": "Cabang Ke-2 Resmi"})
        assert sc == 201, f"Cabang ke-2 setelah addon aktif seharusnya 201, dapat {sc}: {br_ok}"

        # 3. Custom RBAC Roles + Auto-Save + System Owner lock
        sc, rbac_data = owner_a.request("GET", "/api/v1/settings/rbac/roles")
        assert sc == 200 and len(rbac_data["roles"]) == 3
        owner_role = next(r for r in rbac_data["roles"] if r["is_system_owner"])

        sc, _ = owner_a.request("PATCH", f"/api/v1/settings/rbac/roles/{owner_role['public_id']}", {"name": "Hacked"})
        assert sc == 403, "Role Owner terkunci tidak boleh diubah!"
        sc, _ = owner_a.request("DELETE", f"/api/v1/settings/rbac/roles/{owner_role['public_id']}")
        assert sc == 403, "Role Owner terkunci tidak boleh dihapus!"

        sc, custom_role = owner_a.request(
            "POST",
            "/api/v1/settings/rbac/roles",
            {"name": "Seller Kolam", "preset": "seller"},
        )
        assert sc == 201 and custom_role["name"] == "Seller Kolam"
        role_pub = custom_role["public_id"]
        role_int_id = custom_role["id"]

        # Auto-Save PATCH changing pos.can_view & inventory.can_view_cost
        sc, saved_role = owner_a.request(
            "PATCH",
            f"/api/v1/settings/rbac/roles/{role_pub}",
            {
                "permissions": [
                    {"module_code": "pos", "can_view": True, "can_create_edit": True, "can_view_cost": False},
                    {"module_code": "inventory", "can_view": True, "can_view_cost": False},
                ]
            },
        )
        assert sc == 200 and saved_role["saved_at"] is not None
        inv_perm = next(p for p in saved_role["permissions"] if p["module_code"] == "inventory")
        assert inv_perm["can_view"] is True and inv_perm["can_view_cost"] is False

        # Assign custom_role_id to staff
        sc, team_member = owner_a.request(
            "POST",
            "/api/v1/settings/team",
            {
                "full_name": "Seller Kolam Satu",
                "identifier": seller_a_id,
                "password": staff_pass,
                "role": "staff",
                "custom_role_id": role_int_id,
            },
        )
        assert sc == 201 and team_member["custom_role_id"] == role_int_id
        assert team_member["custom_role_name"] == "Seller Kolam"

        # Delete active assigned role -> 409
        sc, _ = owner_a.request("DELETE", f"/api/v1/settings/rbac/roles/{role_pub}")
        assert sc == 409, f"Role aktif terpakai seharusnya ditolak 409, dapat {sc}"

        # 4. Login Seller A (3/5) -> check effective_permissions & RBAC lock
        seller_a = ApiClient(BASE_URL)
        sc, seller_login = seller_a.request(
            "POST",
            "/api/auth/login",
            {"identifier": seller_a_id, "password": staff_pass},
            send_csrf=False,
        )
        assert sc == 200
        assert seller_login["custom_role_id"] == role_int_id
        assert seller_login["effective_permissions"]["pos"]["can_view"] is True
        assert seller_login["effective_permissions"]["inventory"]["can_view_cost"] is False

        sc, _ = seller_a.request("GET", "/api/v1/settings/rbac/roles")
        assert sc == 403, f"Staf tidak boleh akses pengaturan RBAC: dapat {sc}"

        # 5. PKP / Non-PKP & Decimal Tax settings
        sc, pos_pkp = owner_a.request(
            "PUT",
            "/api/v1/settings/pos",
            {
                "is_pkp": True,
                "npwp_number": "01.234.567.8-901.000",
                "tax_enabled": True,
                "tax_percent": "11.00",
                "umkm_final_tax_enabled": False,
                "umkm_final_tax_percent": "0.50",
            },
        )
        assert sc == 200 and pos_pkp["is_pkp"] is True
        assert Decimal(str(pos_pkp["tax_percent"])) == Decimal("11.00")
        assert Decimal(str(pos_pkp["umkm_final_tax_percent"])) == Decimal("0.50")

        sc, pos_nonpkp = owner_a.request(
            "PUT",
            "/api/v1/settings/pos",
            {"is_pkp": False, "tax_enabled": False, "umkm_final_tax_enabled": True},
        )
        assert sc == 200 and pos_nonpkp["is_pkp"] is False and pos_nonpkp["umkm_final_tax_enabled"] is True

        # 6. Anti-IDOR Owner B (4/5)
        owner_b = ApiClient(BASE_URL)
        sc, _ = owner_b.request(
            "POST",
            "/api/auth/login",
            {"identifier": owner_b_id, "password": vendor_pass},
            send_csrf=False,
        )
        assert sc == 200
        sc, _ = owner_b.request("PATCH", f"/api/v1/settings/rbac/roles/{role_pub}", {"name": "IDOR"})
        assert sc == 404, f"Anti-IDOR RBAC gagal: dapat {sc}"
        sc, _ = owner_b.request(
            "POST",
            "/api/v1/settings/team",
            {
                "full_name": "IDOR Staff",
                "identifier": f"idor_{run_tag}@niatra.local",
                "password": staff_pass,
                "role": "staff",
                "custom_role_id": role_int_id,
            },
        )
        assert sc == 404, f"Anti-IDOR custom_role_id antar tenant gagal: dapat {sc}"

        print("ALL TASK_04I VERIFICATION CHECKS PASSED (6/6)")
    finally:
        with SessionLocal() as db:
            for tid in created_tenant_ids:
                db.execute(delete(AuditLog).where(AuditLog.tenant_id == tid))
                db.execute(delete(Tenant).where(Tenant.public_id == tid))
            db.commit()


if __name__ == "__main__":
    main()
