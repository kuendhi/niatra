import sys
import uuid
from decimal import Decimal
from pathlib import Path
from typing import Dict, List

from dotenv import load_dotenv
from fastapi.testclient import TestClient
from sqlalchemy import delete, func, select

BACKEND_DIR = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(BACKEND_DIR))
load_dotenv(BACKEND_DIR / ".env")

from app.core.database import SessionLocal  # noqa: E402
from app.core.init_db import init_db  # noqa: E402
from app.main import app  # noqa: E402
from app.models.audit_log import AuditLog  # noqa: E402
from app.models.tenant import Tenant  # noqa: E402
from app.models.tenant_entitlement import (  # noqa: E402
    AddonCatalogItem,
    SubscriptionPlan,
)


def _csrf_headers(client: TestClient) -> Dict[str, str]:
    token = client.cookies.get("XSRF-TOKEN") or ""
    return {"X-CSRF-Token": token}


def main() -> None:
    print("== Verify TASK_57A: Katalog Fitur/Add-On & Paket Default Vendor ==")

    # 1. Jalankan init_db 2x -> wajib idempoten & seed 3 paket + 12 katalog add-on
    init_db()
    init_db()

    with SessionLocal() as db:
        plans = db.execute(
            select(SubscriptionPlan).order_by(SubscriptionPlan.sort_order)
        ).scalars().all()
        plan_codes = [p.plan_code for p in plans]
        assert plan_codes == ["BASIC", "BISNIS", "TANI_BUDIDAYA"], f"Plans salah: {plan_codes}"

        catalog = db.execute(
            select(AddonCatalogItem).order_by(AddonCatalogItem.sort_order)
        ).scalars().all()
        catalog_map = {item.addon_code: item for item in catalog}
        assert len(catalog) == 12, f"Jumlah katalog add-on seharusnya 12, dapat {len(catalog)}"

        expected_ready = {
            "core_erp",
            "finance_sak_reports",
            "team_rbac",
            "multi_branch",
            "pond_management",
            "public_marketplace",
            "ai_assistant",
        }
        expected_planned = {
            "employee_payroll",
            "fixed_asset_management",
            "fish_keeping",
            "fish_cultivation",
            "palawija_cultivation",
        }
        ready_codes = {
            c.addon_code for c in catalog if c.availability_status == "tersedia"
        }
        planned_codes = {
            c.addon_code for c in catalog if c.availability_status == "rencana_addon"
        }
        assert ready_codes == expected_ready, f"Mismatch tersedia: {ready_codes}"
        assert planned_codes == expected_planned, f"Mismatch rencana: {planned_codes}"

        # Verifikasi pewarisan fitur Core & harga Decimal(18,2)
        for p in plans:
            assert p.inherits_core is True
            assert isinstance(p.monthly_price, Decimal)
            f_codes = {f.addon_code for f in p.features}
            assert {"core_erp", "finance_sak_reports", "team_rbac"}.issubset(
                f_codes
            ), f"Paket {p.plan_code} tidak mewarisi seluruh fitur core: {f_codes}"

        plan_prices = {p.plan_code: p.monthly_price for p in plans}
        assert plan_prices["BASIC"] == Decimal("99000.00")
        assert plan_prices["BISNIS"] == Decimal("199000.00")
        assert plan_prices["TANI_BUDIDAYA"] == Decimal("299000.00")
    print("[PASS] Database seed idempoten 2x + pewarisan fitur Core + harga Decimal(18,2)")

    created_tenant_public_ids: List[str] = []
    try:
        # 2. Uji Superadmin endpoints: GET /api/superadmin/packages & apply-package
        with TestClient(app) as sa_client:
            r_login = sa_client.post(
                "/api/v1/auth/login",
                json={"identifier": "superadmin@nuha.go.id", "pin": "191333"},
            )
            assert r_login.status_code == 200, r_login.text

            r_pkg = sa_client.get("/api/superadmin/packages")
            assert r_pkg.status_code == 200, r_pkg.text
            pkg_json = r_pkg.json()
            assert len(pkg_json["plans"]) == 3
            assert len(pkg_json["catalog_addons"]) == 12
            assert str(pkg_json["plans"][0]["monthly_price"]) in ("99000.00", "99000")

            # Buat Vendor A paket BISNIS (tanpa override max_branches -> otomatis 3)
            suffix_a = uuid.uuid4().hex[:8]
            owner_a_id = f"owner57a_{suffix_a}@farm.local"
            r_create_a = sa_client.post(
                "/api/superadmin/tenants",
                headers=_csrf_headers(sa_client),
                json={
                    "farm_name": f"Koi Bisnis {suffix_a}",
                    "main_branch_name": "Kolam Utama",
                    "owner_name": "Petani A",
                    "owner_identifier": owner_a_id,
                    "owner_pin": "123456",
                    "subscription_plan": "BISNIS",
                    "duration_days": 30,
                },
            )
            assert r_create_a.status_code == 201, r_create_a.text
            pub_a = r_create_a.json()["public_id"]
            created_tenant_public_ids.append(pub_a)
            assert r_create_a.json()["subscription_plan"] == "BISNIS"
            assert r_create_a.json()["max_branches"] == 3

            # Buat Vendor B paket BASIC (untuk uji isolasi tenant)
            suffix_b = uuid.uuid4().hex[:8]
            owner_b_id = f"owner57b_{suffix_b}@farm.local"
            r_create_b = sa_client.post(
                "/api/superadmin/tenants",
                headers=_csrf_headers(sa_client),
                json={
                    "farm_name": f"Koi Basic {suffix_b}",
                    "main_branch_name": "Kolam B",
                    "owner_name": "Petani B",
                    "owner_identifier": owner_b_id,
                    "owner_pin": "123456",
                    "subscription_plan": "BASIC",
                    "duration_days": 30,
                },
            )
            assert r_create_b.status_code == 201, r_create_b.text
            pub_b = r_create_b.json()["public_id"]
            created_tenant_public_ids.append(pub_b)

            # Terapkan paket TANI_BUDIDAYA ke Vendor A -> pond_management aktif, 5 cabang
            r_apply_pro = sa_client.post(
                f"/api/superadmin/tenants/{pub_a}/apply-package",
                headers=_csrf_headers(sa_client),
                json={"plan_code": "TANI_BUDIDAYA"},
            )
            assert r_apply_pro.status_code == 200, r_apply_pro.text
            pro_data = r_apply_pro.json()
            assert pro_data["current_plan_code"] == "TANI_BUDIDAYA"
            assert pro_data["effective_max_branches"] == 5
            pro_active = {
                a["addon_code"] for a in pro_data["addons"] if a["is_effectively_active"]
            }
            assert {
                "core_erp",
                "multi_branch",
                "pond_management",
                "public_marketplace",
                "ai_assistant",
            }.issubset(pro_active), f"Add-on TANI_BUDIDAYA tidak lengkap: {pro_active}"

            # Terapkan kembali ke BASIC -> kembali 1 cabang & hanya core_erp aktif
            r_apply_basic = sa_client.post(
                f"/api/superadmin/tenants/{pub_a}/apply-package",
                headers=_csrf_headers(sa_client),
                json={"plan_code": "BASIC"},
            )
            assert r_apply_basic.status_code == 200, r_apply_basic.text
            basic_data = r_apply_basic.json()
            assert basic_data["current_plan_code"] == "BASIC"
            assert basic_data["effective_max_branches"] == 1
            basic_active = {
                a["addon_code"] for a in basic_data["addons"] if a["is_effectively_active"]
            }
            assert basic_active == {"core_erp"}, f"BASIC harus hanya core_erp: {basic_active}"
        print("[PASS] Superadmin create vendor + apply-package BASIC/BISNIS/TANI_BUDIDAYA")

        # 3. Uji RBAC & Isolasi Tenant Owner
        with TestClient(app) as owner_client:
            r_owner_login = owner_client.post(
                "/api/v1/auth/login",
                json={"identifier": owner_a_id, "pin": "123456"},
            )
            assert r_owner_login.status_code == 200, r_owner_login.text

            r_own_addons = owner_client.get("/api/v1/settings/addons")
            assert r_own_addons.status_code == 200, r_own_addons.text
            own_json = r_own_addons.json()
            assert own_json["tenant_public_id"] == pub_a
            assert own_json["current_plan_code"] == "BASIC"
            assert len(own_json["available_plans"]) == 3
            assert len(own_json["catalog_addons"]) == 12

            r_public_pkg = owner_client.get("/api/v1/packages")
            assert r_public_pkg.status_code == 200, r_public_pkg.text
            assert len(r_public_pkg.json()["plans"]) == 3

            # Owner dilarang mengintip tenant B (Anti-IDOR) & dilarang akses endpoint Superadmin
            r_idor = owner_client.get(f"/api/v1/settings/addons?tenant_id={pub_b}")
            assert (
                r_idor.status_code in (403, 404)
                or r_idor.json().get("tenant_public_id") == pub_a
            ), f"IDOR guard gagal: {r_idor.status_code} {r_idor.text}"
            if r_idor.status_code == 200:
                assert r_idor.json().get("tenant_public_id") != pub_b

            r_sa_pkg_denied = owner_client.get("/api/superadmin/packages")
            assert r_sa_pkg_denied.status_code == 403, r_sa_pkg_denied.status_code

            r_sa_apply_denied = owner_client.post(
                f"/api/superadmin/tenants/{pub_a}/apply-package",
                headers=_csrf_headers(owner_client),
                json={"plan_code": "TANI_BUDIDAYA"},
            )
            assert r_sa_apply_denied.status_code == 403, r_sa_apply_denied.status_code
        print("[PASS] RBAC Owner & Anti-IDOR isolasi tenant lulus 100%")

    finally:
        if created_tenant_public_ids:
            with SessionLocal() as db:
                for pub_id in created_tenant_public_ids:
                    db.execute(
                        delete(AuditLog).where(AuditLog.tenant_id == pub_id)
                    )
                    db.execute(
                        delete(Tenant).where(Tenant.public_id == pub_id)
                    )
                db.commit()

    print("== SEMUA TEST TASK_57A LULUS 100% ==")


if __name__ == "__main__":
    main()
