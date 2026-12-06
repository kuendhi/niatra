import sys
import uuid
from pathlib import Path

from fastapi.testclient import TestClient
from sqlalchemy import text

BASE_DIR = Path(__file__).resolve().parent.parent
if str(BASE_DIR) not in sys.path:
    sys.path.insert(0, str(BASE_DIR))

from app.core.config import get_settings
from app.core.database import SessionLocal
from app.core.init_db import _resolve_initial_pin, init_db
from app.main import app


def _cleanup_tenant(tenant_pub: str) -> None:
    with SessionLocal() as db:
        db.execute(text("DELETE FROM user_biometric_credentials WHERE tenant_id = :tid"), {"tid": tenant_pub})
        db.execute(text("DELETE FROM refresh_tokens WHERE tenant_id = :tid"), {"tid": tenant_pub})
        db.execute(text("DELETE FROM audit_logs WHERE tenant_id = :tid"), {"tid": tenant_pub})
        db.execute(
            text("DELETE FROM inventory_movements WHERE tenant_id = :tid"),
            {"tid": tenant_pub},
        )
        db.execute(text("DELETE FROM ponds_warehouses WHERE tenant_id = :tid"), {"tid": tenant_pub})
        db.execute(
            text(
                "DELETE FROM tenant_role_permissions WHERE role_id IN "
                "(SELECT id FROM tenant_roles WHERE tenant_id = :tid)"
            ),
            {"tid": tenant_pub},
        )
        db.execute(text("DELETE FROM tenant_roles WHERE tenant_id = :tid"), {"tid": tenant_pub})
        db.execute(text("DELETE FROM tenant_addons WHERE tenant_id = :tid"), {"tid": tenant_pub})
        db.execute(text("DELETE FROM chart_of_accounts WHERE tenant_id = :tid"), {"tid": tenant_pub})
        db.execute(text("DELETE FROM users WHERE tenant_id = :tid"), {"tid": tenant_pub})
        db.execute(text("DELETE FROM branches WHERE tenant_id = :tid"), {"tid": tenant_pub})
        db.execute(text("DELETE FROM tenants WHERE public_id = :tid"), {"tid": tenant_pub})
        db.commit()


def run() -> None:
    settings = get_settings()
    init_db()
    init_db()

    super_pin = _resolve_initial_pin(
        settings.SUPERADMIN_PIN,
        settings.SUPERADMIN_PASSWORD,
        settings.DEFAULT_MIGRATION_PIN,
    )
    demo_pin = _resolve_initial_pin(
        settings.DEMO_OWNER_PIN,
        settings.DEMO_OWNER_PASSWORD,
        settings.DEFAULT_MIGRATION_PIN,
    )

    created_tenants = []
    try:
        with TestClient(app) as client_sa, TestClient(app) as client_demo:
            # 1. Uji penolakan PIN format tidak valid & PIN salah
            bad_fmt = client_sa.post(
                "/api/v1/auth/login",
                json={"identifier": settings.DEMO_OWNER_IDENTIFIER, "pin": "12abc"},
            )
            assert bad_fmt.status_code == 422, bad_fmt.text

            bad_pin = client_sa.post(
                "/api/v1/auth/login",
                json={"identifier": settings.DEMO_OWNER_IDENTIFIER, "pin": "999888"},
            )
            assert bad_pin.status_code == 401, bad_pin.text

            # 2. Uji login 6-angka Super Admin & Demo Owner (termasuk /api/auth/login & /api/v1/auth/login)
            sa_login = client_sa.post(
                "/api/v1/auth/login",
                json={"identifier": settings.SUPERADMIN_IDENTIFIER, "pin": super_pin},
            )
            assert sa_login.status_code == 200, sa_login.text
            assert sa_login.json()["role"] == "superadmin"
            sa_csrf = sa_login.cookies.get("XSRF-TOKEN", "")

            demo_login = client_demo.post(
                "/api/auth/login",
                json={"identifier": settings.DEMO_OWNER_IDENTIFIER, "pin": demo_pin},
            )
            assert demo_login.status_code == 200, demo_login.text
            assert demo_login.json()["role"] == "owner"

            # 3. Superadmin buat 2 Vendor terpisah dengan PIN 6 angka
            suffix_a = uuid.uuid4().hex[:6]
            suffix_b = uuid.uuid4().hex[:6]
            owner_a_id = f"owner.pin.{suffix_a}@niatra.test"
            owner_b_id = f"owner.pin.{suffix_b}@niatra.test"

            ca = client_sa.post(
                "/api/superadmin/tenants",
                json={
                    "farm_name": f"Farm PIN A {suffix_a}",
                    "main_branch_name": "Outlet Pusat A",
                    "owner_name": "Owner A",
                    "owner_identifier": owner_a_id,
                    "owner_pin": "246810",
                },
                headers={"X-CSRF-Token": sa_csrf},
            )
            assert ca.status_code == 201, ca.text
            tenant_a_pub = ca.json()["public_id"]
            created_tenants.append(tenant_a_pub)

            cb = client_sa.post(
                "/api/superadmin/tenants",
                json={
                    "farm_name": f"Farm PIN B {suffix_b}",
                    "main_branch_name": "Outlet Pusat B",
                    "owner_name": "Owner B",
                    "owner_identifier": owner_b_id,
                    "owner_pin": "135791",
                },
                headers={"X-CSRF-Token": sa_csrf},
            )
            assert cb.status_code == 201, cb.text
            tenant_b_pub = cb.json()["public_id"]
            created_tenants.append(tenant_b_pub)

            # 4. Login Owner A dengan PIN 246810 -> cek kebijakan biometrik default False
            with TestClient(app) as client_a, TestClient(app) as client_b, TestClient(app) as client_staff:
                la = client_a.post(
                    "/api/v1/auth/login",
                    json={"identifier": owner_a_id, "pin": "246810"},
                )
                assert la.status_code == 200, la.text
                assert la.json()["biometric_login_enabled"] is False
                csrf_a = la.cookies.get("XSRF-TOKEN", "")

                # Status publik & register biometrik harus ditolak sebelum diaktifkan Owner
                st0 = client_a.post("/api/v1/auth/biometric-status", json={"identifier": owner_a_id})
                assert st0.status_code == 200 and st0.json()["biometric_login_enabled"] is False

                reg0 = client_a.post(
                    "/api/v1/auth/biometric/register",
                    json={"device_id": "niatra-and-device-a1"},
                    headers={"X-CSRF-Token": csrf_a},
                )
                assert reg0.status_code == 403, reg0.text

                # 5. Owner A ubah PIN menjadi 654321
                cp = client_a.post(
                    "/api/v1/auth/change-pin",
                    json={"current_pin": "246810", "new_pin": "654321", "confirm_pin": "654321"},
                    headers={"X-CSRF-Token": csrf_a},
                )
                assert cp.status_code == 200, cp.text

                # PIN lama ditolak, PIN baru berhasil
                la_old = TestClient(app).post(
                    "/api/v1/auth/login", json={"identifier": owner_a_id, "pin": "246810"}
                )
                assert la_old.status_code == 401
                la_new = client_a.post(
                    "/api/v1/auth/login", json={"identifier": owner_a_id, "pin": "654321"}
                )
                assert la_new.status_code == 200
                csrf_a = la_new.cookies.get("XSRF-TOKEN", "")

                # 6. Owner A buat akun Staff A dengan PIN 112233 & aktifkan Sidik Jari di Profil Vendor
                branches_a = client_a.get("/api/branches").json()
                branch_a_pub = branches_a[0]["public_id"]
                staff_id = f"staf.{suffix_a}@niatra.test"
                st_create = client_a.post(
                    "/api/v1/settings/team",
                    json={
                        "full_name": "Staf Kolam A",
                        "identifier": staff_id,
                        "pin": "112233",
                        "role": "staff",
                        "branch_id": branch_a_pub,
                    },
                    headers={"X-CSRF-Token": csrf_a},
                )
                assert st_create.status_code == 201, st_create.text

                enable_bio = client_a.put(
                    "/api/v1/settings/profile",
                    json={"biometric_login_enabled": True},
                    headers={"X-CSRF-Token": csrf_a},
                )
                assert enable_bio.status_code == 200 and enable_bio.json()["biometric_login_enabled"] is True

                # 7. Staff A login PIN -> daftar sidik jari -> login ulang pakai Biometric Token!
                ls = client_staff.post(
                    "/api/v1/auth/login",
                    json={"identifier": staff_id, "pin": "112233"},
                )
                assert ls.status_code == 200 and ls.json()["biometric_login_enabled"] is True
                csrf_staff = ls.cookies.get("XSRF-TOKEN", "")

                reg_staff = client_staff.post(
                    "/api/v1/auth/biometric/register",
                    json={"device_id": "niatra-and-staff-1", "device_label": "HP Staf"},
                    headers={"X-CSRF-Token": csrf_staff},
                )
                assert reg_staff.status_code == 200, reg_staff.text
                bio_token = reg_staff.json()["biometric_token"]

                # Login ulang pakai sidik jari (fresh session client)
                with TestClient(app) as client_staff_bio:
                    bio_login_ok = client_staff_bio.post(
                        "/api/v1/auth/biometric-login",
                        json={
                            "identifier": staff_id,
                            "device_id": "niatra-and-staff-1",
                            "biometric_token": bio_token,
                            "remember_me": True,
                        },
                    )
                    assert bio_login_ok.status_code == 200, bio_login_ok.text
                    assert bio_login_ok.json()["identifier"] == staff_id

                # 8. Owner B (Tenant berbeda) tidak boleh menyentuh cabang Tenant A (IDOR) & token tidak berlaku lintas akun
                lb = client_b.post(
                    "/api/v1/auth/login",
                    json={"identifier": owner_b_id, "pin": "135791"},
                )
                assert lb.status_code == 200
                csrf_b = lb.cookies.get("XSRF-TOKEN", "")
                idor_branch = client_b.patch(
                    f"/api/branches/{branch_a_pub}",
                    json={"biometric_login_enabled": True},
                    headers={"X-CSRF-Token": csrf_b},
                )
                assert idor_branch.status_code == 404, idor_branch.text

                cross_bio = TestClient(app).post(
                    "/api/v1/auth/biometric-login",
                    json={
                        "identifier": owner_b_id,
                        "device_id": "niatra-and-staff-1",
                        "biometric_token": bio_token,
                    },
                )
                assert cross_bio.status_code in (401, 403), cross_bio.text

                # 9. Owner A matikan Sidik Jari khusus di Outlet/Cabang A -> Staff A langsung diblokir 403 saat biometric-login
                branch_off = client_a.patch(
                    f"/api/branches/{branch_a_pub}",
                    json={"biometric_login_enabled": False},
                    headers={"X-CSRF-Token": csrf_a},
                )
                assert branch_off.status_code == 200
                assert branch_off.json()["biometric_login_enabled"] is False

                st_after_off = client_staff.post(
                    "/api/v1/auth/biometric-status", json={"identifier": staff_id}
                )
                assert st_after_off.json()["biometric_login_enabled"] is False

                bio_blocked = TestClient(app).post(
                    "/api/v1/auth/biometric-login",
                    json={
                        "identifier": staff_id,
                        "device_id": "niatra-and-staff-1",
                        "biometric_token": bio_token,
                    },
                )
                assert bio_blocked.status_code == 403, bio_blocked.text

        print("VERIFY_TASK_27A: ALL PIN-6, CHANGE-PIN, BIOMETRIC POLICY (VENDOR & OUTLET), & IDOR CHECKS PASSED!")
    finally:
        for tpub in created_tenants:
            _cleanup_tenant(tpub)


if __name__ == "__main__":
    run()
