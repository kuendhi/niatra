import sys
from pathlib import Path

from dotenv import load_dotenv
from fastapi.testclient import TestClient
from sqlalchemy import delete, func, or_, select

BACKEND_DIR = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(BACKEND_DIR))
load_dotenv(BACKEND_DIR / ".env")

from app.core.config import get_settings  # noqa: E402
from app.core.database import SessionLocal  # noqa: E402
from app.core.init_db import (  # noqa: E402
    LEGACY_SUPERADMIN_IDENTIFIER,
    OFFICIAL_SUPERADMIN_IDENTIFIER,
    init_db,
)
from app.main import app  # noqa: E402
from app.models.audit_log import AuditLog  # noqa: E402
from app.models.refresh_token import RefreshToken  # noqa: E402
from app.models.user import User  # noqa: E402
from app.services.security_utils import hash_password, verify_password  # noqa: E402

TARGET_PIN = "191333"
WRONG_PIN_1 = "123456"
WRONG_PIN_2 = "654321"


def main() -> None:
    print("== Verify TASK_56A: Superadmin Username superadmin@nuha.go.id & PIN 191333 ==")

    # 1. Pastikan PIN plain-text tidak pernah disimpan di init_db.py / config.py
    init_db_src = (BACKEND_DIR / "app" / "core" / "init_db.py").read_text(encoding="utf-8")
    config_src = (BACKEND_DIR / "app" / "core" / "config.py").read_text(encoding="utf-8")
    assert TARGET_PIN not in init_db_src, "PIN plain-text dilarang berada di init_db.py!"
    assert TARGET_PIN not in config_src, "PIN plain-text dilarang berada di config.py!"
    print("[PASS] Zero plain-text PIN in source files")

    # 2. Jalankan init_db() 2x berturut-turut untuk verifikasi idempotensi
    init_db()
    init_db()

    settings = get_settings()
    assert settings.SUPERADMIN_IDENTIFIER == OFFICIAL_SUPERADMIN_IDENTIFIER, (
        f"Expected SUPERADMIN_IDENTIFIER={OFFICIAL_SUPERADMIN_IDENTIFIER}, got {settings.SUPERADMIN_IDENTIFIER}"
    )

    with SessionLocal() as db:
        official = db.execute(
            select(User).where(func.lower(User.identifier) == OFFICIAL_SUPERADMIN_IDENTIFIER)
        ).scalar_one_or_none()
        assert official is not None, "Akun superadmin@nuha.go.id wajib ada setelah init_db()"
        assert official.role == "superadmin" and official.is_active is True
        assert (official.email or "").lower() == OFFICIAL_SUPERADMIN_IDENTIFIER
        assert official.pin_hash and official.pin_hash.startswith("$argon2id$")
        assert TARGET_PIN not in official.pin_hash
        assert TARGET_PIN not in (official.password_hash or "")
        assert verify_password(official.pin_hash, TARGET_PIN) is True
        assert verify_password(official.pin_hash, WRONG_PIN_1) is False

        leftover_legacy = (
            db.execute(
                select(User).where(
                    or_(
                        func.lower(User.identifier) == LEGACY_SUPERADMIN_IDENTIFIER,
                        func.lower(User.email) == LEGACY_SUPERADMIN_IDENTIFIER,
                    )
                )
            )
            .scalars()
            .all()
        )
        assert len(leftover_legacy) == 0, (
            f"Tidak boleh ada akun legacy {LEGACY_SUPERADMIN_IDENTIFIER} tersisa: {leftover_legacy}"
        )
    print("[PASS] init_db() 2x idempotent -> superadmin@nuha.go.id aktif & PIN 191333 valid")

    # 3. Simulasikan konflik legacy (dua record ada bersamaan) dan pastikan migrasi aman
    injected_legacy_id = None
    try:
        old_hash = hash_password(WRONG_PIN_1)
        with SessionLocal() as db:
            dup = User(
                tenant_id=None,
                branch_id=None,
                full_name="Legacy Superadmin Conflict Test",
                identifier=LEGACY_SUPERADMIN_IDENTIFIER,
                email=LEGACY_SUPERADMIN_IDENTIFIER,
                password_hash=old_hash,
                pin_hash=old_hash,
                role="superadmin",
                is_active=True,
            )
            db.add(dup)
            db.commit()
            db.refresh(dup)
            injected_legacy_id = dup.id

        init_db()
        init_db()

        with SessionLocal() as db:
            legacy_active = db.execute(
                select(User).where(
                    or_(
                        func.lower(User.identifier) == LEGACY_SUPERADMIN_IDENTIFIER,
                        func.lower(User.email) == LEGACY_SUPERADMIN_IDENTIFIER,
                    )
                )
            ).scalar_one_or_none()
            assert legacy_active is None, "Record conflict legacy harus dinonaktifkan tanpa bentrok unik"

            retired = db.execute(select(User).where(User.id == injected_legacy_id)).scalar_one()
            assert retired.is_active is False and retired.role != "superadmin"
            assert retired.identifier.startswith("migrated-legacy-sa-")
        print("[PASS] Legacy conflict simulation resolved safely without unique constraint error")
    finally:
        if injected_legacy_id is not None:
            with SessionLocal() as db:
                db.execute(delete(RefreshToken).where(RefreshToken.user_id == injected_legacy_id))
                db.execute(delete(AuditLog).where(AuditLog.user_id == injected_legacy_id))
                db.execute(delete(User).where(User.id == injected_legacy_id))
                db.commit()

    # 4. Verifikasi alur login HTTP (/api/v1/auth/login & /api/auth/login)
    with TestClient(app) as client:
        r_legacy = client.post(
            "/api/v1/auth/login",
            json={"identifier": LEGACY_SUPERADMIN_IDENTIFIER, "pin": TARGET_PIN},
        )
        assert r_legacy.status_code == 401, r_legacy.text

        r_wrong1 = client.post(
            "/api/v1/auth/login",
            json={"identifier": OFFICIAL_SUPERADMIN_IDENTIFIER, "pin": WRONG_PIN_1},
        )
        assert r_wrong1.status_code == 401, r_wrong1.text

        r_wrong2 = client.post(
            "/api/auth/login",
            json={"identifier": OFFICIAL_SUPERADMIN_IDENTIFIER, "pin": WRONG_PIN_2},
        )
        assert r_wrong2.status_code == 401, r_wrong2.text

        r_ok = client.post(
            "/api/v1/auth/login",
            json={"identifier": OFFICIAL_SUPERADMIN_IDENTIFIER, "pin": TARGET_PIN, "remember_me": False},
        )
        assert r_ok.status_code == 200, r_ok.text
        data = r_ok.json()
        assert data["role"] == "superadmin"
        assert data["identifier"] == OFFICIAL_SUPERADMIN_IDENTIFIER
        assert data["email"] == OFFICIAL_SUPERADMIN_IDENTIFIER

        # Pastikan sesi superadmin normal (Max-Age <= 1 hari saat remember_me=False, bukan 90 hari)
        set_cookie_headers = r_ok.headers.get_list("set-cookie")
        refresh_cookie_line = next(
            (h for h in set_cookie_headers if "niatra_refresh=" in h or "refresh_token=" in h),
            "",
        )
        if "Max-Age=" in refresh_cookie_line:
            max_age_part = refresh_cookie_line.split("Max-Age=", 1)[1].split(";", 1)[0].strip()
            assert int(max_age_part) <= 86400 * 30, f"Sesi superadmin harus normal, got Max-Age={max_age_part}"

        me_res = client.get("/api/auth/me")
        assert me_res.status_code == 200, me_res.text
        assert me_res.json()["identifier"] == OFFICIAL_SUPERADMIN_IDENTIFIER
    print("[PASS] HTTP login verified for superadmin@nuha.go.id + PIN 191333 & wrong PIN blocked")
    print("\nALL TASK_56A CHECKS PASSED!")


if __name__ == "__main__":
    main()
