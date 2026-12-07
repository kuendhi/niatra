import sys
import uuid
from decimal import Decimal
from pathlib import Path
from typing import Dict, List

from dotenv import load_dotenv
from fastapi.testclient import TestClient
from sqlalchemy import delete, select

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
    print("== Verify TASK_59A: Manajemen Paket & Fitur/Add-On Superadmin ==")
    init_db()
    init_db()

    suffix = uuid.uuid4().hex[:6]
    custom_plan_code = f"KOI_PRO_{suffix.upper()}"
    custom_addon_code = f"addon_uji_{suffix}"
    owner_identifier = f"owner59a_{suffix}@farm.local"
    created_tenant_ids: List[str] = []

    try:
        with TestClient(app) as sa_client, TestClient(app) as owner_client:
            # 1. Login Superadmin
            r_sa_login = sa_client.post(
                "/api/v1/auth/login",
                json={"identifier": "superadmin@nuha.go.id", "pin": "191333"},
            )
            assert r_sa_login.status_code == 200, r_sa_login.text

            # 2. Buat tenant uji sementara & login sebagai Owner untuk uji RBAC
            r_tenant = sa_client.post(
                "/api/superadmin/tenants",
                headers=_csrf_headers(sa_client),
                json={
                    "farm_name": f"Koi Uji 59A {suffix}",
                    "main_branch_name": "Cabang Utama",
                    "owner_name": "Petani Uji 59A",
                    "owner_identifier": owner_identifier,
                    "owner_pin": "123456",
                    "subscription_plan": "BASIC",
                    "duration_days": 30,
                },
            )
            assert r_tenant.status_code == 201, r_tenant.text
            tenant_public_id = r_tenant.json()["public_id"]
            created_tenant_ids.append(tenant_public_id)

            r_owner_login = owner_client.post(
                "/api/v1/auth/login",
                json={"identifier": owner_identifier, "pin": "123456"},
            )
            assert r_owner_login.status_code == 200, r_owner_login.text

            # 3. Pastikan non-superadmin (owner) ditolak mengakses endpoint paket Superadmin
            r_forbid_1 = owner_client.post(
                "/api/superadmin/packages",
                headers=_csrf_headers(owner_client),
                json={
                    "plan_code": custom_plan_code,
                    "name": "Paket Ilegal",
                    "monthly_price": "100000.00",
                    "yearly_price": "1000000.00",
                },
            )
            assert r_forbid_1.status_code == 403, f"Harusnya 403, dapat {r_forbid_1.status_code}"

            r_forbid_2 = owner_client.put(
                "/api/superadmin/packages/BASIC",
                headers=_csrf_headers(owner_client),
                json={"name": "Bypass"},
            )
            assert r_forbid_2.status_code == 403, f"Harusnya 403, dapat {r_forbid_2.status_code}"

            r_forbid_3 = owner_client.post(
                "/api/superadmin/addons-catalog",
                headers=_csrf_headers(owner_client),
                json={
                    "addon_code": custom_addon_code,
                    "name": "Ilegal Addon",
                    "monthly_price": "50000.00",
                },
            )
            assert r_forbid_3.status_code == 403, f"Harusnya 403, dapat {r_forbid_3.status_code}"
            print("[PASS] Proteksi RBAC non-superadmin ditolak (403 Forbidden)")

            # 4. Superadmin tambah item katalog fitur/add-on baru dengan Decimal(18,2)
            r_add_cat = sa_client.post(
                "/api/superadmin/addons-catalog",
                headers=_csrf_headers(sa_client),
                json={
                    "addon_code": custom_addon_code,
                    "name": "Lelang Ikan Koi Terpadu",
                    "category": "marketplace",
                    "availability_status": "rencana_addon",
                    "is_core": False,
                    "runtime_addon_code": "public_marketplace",
                    "monthly_price": "45000.75",
                    "summary": "Lelang koi mingguan untuk kolektor.",
                    "description": "Modul rencana lelang koi online terhubung etalase.",
                    "sort_order": 135,
                    "is_active": True,
                },
            )
            assert r_add_cat.status_code == 201, r_add_cat.text
            cat_json = r_add_cat.json()
            assert Decimal(str(cat_json["monthly_price"])) == Decimal("45000.75")

            # Edit item katalog
            r_edit_cat = sa_client.patch(
                f"/api/superadmin/addons-catalog/{custom_addon_code}",
                headers=_csrf_headers(sa_client),
                json={
                    "name": "Lelang & Kontes Koi",
                    "availability_status": "tersedia",
                    "monthly_price": "55000.25",
                },
            )
            assert r_edit_cat.status_code == 200, r_edit_cat.text
            assert r_edit_cat.json()["name"] == "Lelang & Kontes Koi"
            assert r_edit_cat.json()["availability_status"] == "tersedia"
            assert Decimal(str(r_edit_cat.json()["monthly_price"])) == Decimal("55000.25")
            print("[PASS] Buat & ubah item katalog fitur/add-on + Decimal(18,2)")

            # 5. Superadmin buat Paket Baru beserta fitur & add-on terpilih
            r_create_pkg = sa_client.post(
                "/api/superadmin/packages",
                headers=_csrf_headers(sa_client),
                json={
                    "plan_code": custom_plan_code,
                    "name": "Paket Koi Sultan 59A",
                    "badge_label": "Spesial Kolektor",
                    "description": "Paket uji custom lengkap untuk kolam, aset, SDM & lelang.",
                    "monthly_price": "249500.50",
                    "yearly_price": "2495000.00",
                    "default_max_branches": 4,
                    "inherits_core": True,
                    "is_recommended": True,
                    "is_active": True,
                    "sort_order": 45,
                    "features": [
                        {"addon_code": "pond_management", "note": "Kelola kolam aktif"},
                        {"addon_code": "employee_payroll", "note": "Rencana absensi & gaji"},
                        {"addon_code": "fixed_asset_management"},
                        {"addon_code": "fish_keeping"},
                        {"addon_code": "fish_cultivation"},
                        {"addon_code": "palawija_cultivation"},
                        {"addon_code": custom_addon_code},
                    ],
                },
            )
            assert r_create_pkg.status_code == 201, r_create_pkg.text
            created_pkg = r_create_pkg.json()
            assert created_pkg["plan_code"] == custom_plan_code
            assert Decimal(str(created_pkg["monthly_price"])) == Decimal("249500.50")
            assert Decimal(str(created_pkg["yearly_price"])) == Decimal("2495000.00")
            created_feat_codes = {f["addon_code"] for f in created_pkg["features"]}
            assert {"core_erp", "finance_sak_reports", "team_rbac", "pond_management", "employee_payroll", custom_addon_code}.issubset(created_feat_codes)

            # 6. Superadmin edit Paket Baru (ubah harga, tambah ai_assistant, hapus palawija_cultivation)
            r_put_pkg = sa_client.put(
                f"/api/superadmin/packages/{custom_plan_code}",
                headers=_csrf_headers(sa_client),
                json={
                    "name": "Paket Koi Sultan Revisi",
                    "monthly_price": "255000.75",
                    "yearly_price": "2550000.00",
                    "default_max_branches": 4,
                    "inherits_core": True,
                    "is_recommended": False,
                    "is_active": True,
                    "features": [
                        {"addon_code": "pond_management"},
                        {"addon_code": "ai_assistant"},
                        {"addon_code": "fixed_asset_management"},
                        {"addon_code": "fish_keeping"},
                        {"addon_code": custom_addon_code},
                    ],
                },
            )
            assert r_put_pkg.status_code == 200, r_put_pkg.text
            edited_pkg = r_put_pkg.json()
            assert edited_pkg["name"] == "Paket Koi Sultan Revisi"
            assert Decimal(str(edited_pkg["monthly_price"])) == Decimal("255000.75")
            edited_codes = {f["addon_code"] for f in edited_pkg["features"]}
            assert "ai_assistant" in edited_codes
            assert "palawija_cultivation" not in edited_codes

            # Pastikan init_db() berikutnya tidak menimpa hasil edit Superadmin
            init_db()
            with SessionLocal() as db:
                db_pkg = db.scalar(
                    select(SubscriptionPlan).where(SubscriptionPlan.plan_code == custom_plan_code)
                )
                assert db_pkg is not None
                assert db_pkg.name == "Paket Koi Sultan Revisi"
                assert db_pkg.monthly_price == Decimal("255000.75")

            # 7. Nonaktifkan paket -> tersembunyi dari /api/v1/packages, tetap terlihat di /api/superadmin/packages, gagal diterapkan
            r_off = sa_client.patch(
                f"/api/superadmin/packages/{custom_plan_code}",
                headers=_csrf_headers(sa_client),
                json={"is_active": False},
            )
            assert r_off.status_code == 200, r_off.text
            assert r_off.json()["is_active"] is False

            r_owner_list = owner_client.get("/api/v1/packages")
            assert r_owner_list.status_code == 200, r_owner_list.text
            owner_plan_codes = {p["plan_code"] for p in r_owner_list.json()["plans"]}
            assert custom_plan_code not in owner_plan_codes

            r_sa_list = sa_client.get("/api/superadmin/packages")
            assert r_sa_list.status_code == 200, r_sa_list.text
            sa_plan_codes = {p["plan_code"] for p in r_sa_list.json()["plans"]}
            assert custom_plan_code in sa_plan_codes

            r_apply_off = sa_client.post(
                f"/api/superadmin/tenants/{tenant_public_id}/apply-package",
                headers=_csrf_headers(sa_client),
                json={"plan_code": custom_plan_code},
            )
            assert r_apply_off.status_code == 400, r_apply_off.text

            # 8. Aktifkan kembali paket -> terapkan ke vendor uji & cek runtime addons dinamis
            r_on = sa_client.patch(
                f"/api/superadmin/packages/{custom_plan_code}",
                headers=_csrf_headers(sa_client),
                json={"is_active": True},
            )
            assert r_on.status_code == 200, r_on.text
            assert r_on.json()["is_active"] is True

            r_apply_on = sa_client.post(
                f"/api/superadmin/tenants/{tenant_public_id}/apply-package",
                headers=_csrf_headers(sa_client),
                json={"plan_code": custom_plan_code},
            )
            assert r_apply_on.status_code == 200, r_apply_on.text
            applied = r_apply_on.json()
            assert applied["current_plan_code"] == custom_plan_code
            assert applied["effective_max_branches"] == 1
            addon_map = {a["addon_code"]: a["is_enabled"] for a in applied["addons"]}
            assert addon_map["multi_branch"] is False
            assert addon_map["pond_management"] is True
            assert addon_map["ai_assistant"] is True
            assert addon_map["public_marketplace"] is True

            # Aktifkan fitur multi_branch pada paket lalu terapkan lagi -> cabang menjadi 4
            r_add_mb = sa_client.patch(
                f"/api/superadmin/packages/{custom_plan_code}",
                headers=_csrf_headers(sa_client),
                json={
                    "features": [
                        {"addon_code": "multi_branch"},
                        {"addon_code": "pond_management"},
                        {"addon_code": "ai_assistant"},
                        {"addon_code": custom_addon_code},
                    ]
                },
            )
            assert r_add_mb.status_code == 200, r_add_mb.text

            r_apply_mb = sa_client.post(
                f"/api/superadmin/tenants/{tenant_public_id}/apply-package",
                headers=_csrf_headers(sa_client),
                json={"plan_code": custom_plan_code},
            )
            assert r_apply_mb.status_code == 200, r_apply_mb.text
            applied_mb = r_apply_mb.json()
            assert applied_mb["effective_max_branches"] == 4
            assert {a["addon_code"]: a["is_enabled"] for a in applied_mb["addons"]}["multi_branch"] is True
            print("[PASS] Buat/Edit/Toggle Aktif paket + penerapan dinamis ke tenant & presisi Decimal(18,2)")

            # 9. Verifikasi AuditLog tersimpan
            with SessionLocal() as db:
                actions = {
                    row.action
                    for row in db.scalars(
                        select(AuditLog).where(
                            AuditLog.action.in_(
                                [
                                    "SUPERADMIN_CREATE_PACKAGE",
                                    "SUPERADMIN_UPDATE_PACKAGE",
                                    "SUPERADMIN_CREATE_ADDON_CATALOG",
                                    "SUPERADMIN_UPDATE_ADDON_CATALOG",
                                ]
                            )
                        )
                    ).all()
                }
                assert "SUPERADMIN_CREATE_PACKAGE" in actions
                assert "SUPERADMIN_UPDATE_PACKAGE" in actions
                assert "SUPERADMIN_CREATE_ADDON_CATALOG" in actions
                assert "SUPERADMIN_UPDATE_ADDON_CATALOG" in actions
            print("[PASS] AuditLog paket & katalog add-on tercatat lengkap")

    finally:
        with SessionLocal() as db:
            if created_tenant_ids:
                db.execute(delete(Tenant).where(Tenant.public_id.in_(created_tenant_ids)))
            db.execute(
                delete(SubscriptionPlan).where(
                    SubscriptionPlan.plan_code == custom_plan_code
                )
            )
            db.execute(
                delete(AddonCatalogItem).where(
                    AddonCatalogItem.addon_code == custom_addon_code
                )
            )
            db.execute(
                delete(AuditLog).where(
                    AuditLog.action.in_(
                        [
                            "SUPERADMIN_CREATE_PACKAGE",
                            "SUPERADMIN_UPDATE_PACKAGE",
                            "SUPERADMIN_CREATE_ADDON_CATALOG",
                            "SUPERADMIN_UPDATE_ADDON_CATALOG",
                            "SUPERADMIN_APPLY_PACKAGE",
                        ]
                    ),
                    AuditLog.tenant_id.is_(None),
                )
            )
            db.commit()

    print("== SEMUA UJI TASK_59A LULUS 100% ==")


if __name__ == "__main__":
    main()
