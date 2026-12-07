import os
import sys
import uuid
from pathlib import Path
from typing import List, Optional

from dotenv import load_dotenv
from fastapi.testclient import TestClient
from sqlalchemy import delete, func, or_, select

BACKEND_DIR = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(BACKEND_DIR))
load_dotenv(BACKEND_DIR / ".env")

from app.core.auto_migrate import run_safe_startup_migration  # noqa: E402
from app.core.database import SessionLocal  # noqa: E402
from app.core.init_db import init_db  # noqa: E402
from app.main import app  # noqa: E402
from app.models.audit_log import AuditLog  # noqa: E402
from app.models.refresh_token import RefreshToken  # noqa: E402
from app.models.user import User  # noqa: E402
from app.services.security_utils import hash_password, verify_password  # noqa: E402
from app.services.superadmin_sync_service import (  # noqa: E402
    LEGACY_SUPERADMIN_IDENTIFIER,
    OFFICIAL_SUPERADMIN_IDENTIFIER,
    SUPERADMIN_SYNC_AUDIT_ACTION,
    is_superadmin_sync_needed,
)

TARGET_PIN = "191333"
WRONG_PIN = "123456"
WRONG_PIN_2 = "654321"


def main() -> None:
    print("== Verify TASK_56B: Sinkronisasi Otomatis Superadmin (Startup & Online Fail-Safe) ==")

    # 1. Pastikan nol PIN plain-text di seluruh file backend terkait
    for rel_path in (
        "app/services/superadmin_sync_service.py",
        "app/core/init_db.py",
        "app/core/auto_migrate.py",
        "app/controllers/auth_controller.py",
    ):
        src = (BACKEND_DIR / rel_path).read_text(encoding="utf-8")
        assert TARGET_PIN not in src, f"PIN plain-text dilarang muncul di {rel_path}"
    print("[PASS] Zero plain-text PIN in backend services & controllers")

    init_db()
    temp_user_ids: List[int] = []
    saved_official_id: Optional[int] = None
    saved_env_auto = os.environ.get("AUTO_MIGRATE_ON_STARTUP")

    try:
        # 2. Simulasikan DB produksi existing:
        #    Hanya ada superadmin@niatra.local ber-PIN lama & AUTO_MIGRATE_ON_STARTUP=false
        with SessionLocal() as db:
            cur_official = db.execute(
                select(User).where(func.lower(User.identifier) == OFFICIAL_SUPERADMIN_IDENTIFIER)
            ).scalar_one_or_none()
            if cur_official is not None:
                saved_official_id = cur_official.id
                db.execute(
                    delete(AuditLog).where(
                        AuditLog.action == SUPERADMIN_SYNC_AUDIT_ACTION,
                        AuditLog.user_id == cur_official.id,
                    )
                )
                cur_official.identifier = LEGACY_SUPERADMIN_IDENTIFIER
                cur_official.email = LEGACY_SUPERADMIN_IDENTIFIER
                cur_official.pin_hash = hash_password(WRONG_PIN)
                cur_official.password_hash = cur_official.pin_hash
                db.commit()

        os.environ["AUTO_MIGRATE_ON_STARTUP"] = "false"
        run_safe_startup_migration(force=True)

        with SessionLocal() as db:
            official = db.execute(
                select(User).where(func.lower(User.identifier) == OFFICIAL_SUPERADMIN_IDENTIFIER)
            ).scalar_one_or_none()
            assert official is not None, "run_safe_startup_migration harus memigrasi superadmin walau AUTO_MIGRATE_ON_STARTUP=false"
            assert official.role == "superadmin" and official.is_active is True
            assert verify_password(official.pin_hash or "", TARGET_PIN) is True
            assert is_superadmin_sync_needed(db) is False
        print("[PASS] Scenario A: Startup sync runs even when AUTO_MIGRATE_ON_STARTUP=false")

        # 3. Simulasikan skenario Worker belum sinkron saat request login masuk pertama kali:
        #    - superadmin@nuha.go.id punya hash lama & belum bertanda TASK_56B
        #    - sekaligus ada akun ganda superadmin@niatra.local aktif
        with SessionLocal() as db:
            official = db.execute(
                select(User).where(func.lower(User.identifier) == OFFICIAL_SUPERADMIN_IDENTIFIER)
            ).scalar_one()
            db.execute(
                delete(AuditLog).where(
                    AuditLog.action == SUPERADMIN_SYNC_AUDIT_ACTION,
                    AuditLog.user_id == official.id,
                )
            )
            old_h = hash_password(WRONG_PIN)
            official.pin_hash = old_h
            official.password_hash = old_h

            dup = User(
                tenant_id=None,
                branch_id=None,
                full_name="Duplicate Legacy Superadmin",
                identifier=LEGACY_SUPERADMIN_IDENTIFIER,
                email=LEGACY_SUPERADMIN_IDENTIFIER,
                password_hash=old_h,
                pin_hash=old_h,
                role="superadmin",
                is_active=True,
            )
            db.add(dup)
            db.commit()
            db.refresh(dup)
            temp_user_ids.append(dup.id)
            assert is_superadmin_sync_needed(db) is True

        # Login memakai /api/v1/auth/login -> memicu fail-safe sinkronisasi otomatis & langsung sukses
        with TestClient(app) as client:
            r_login = client.post(
                "/api/v1/auth/login",
                json={"identifier": OFFICIAL_SUPERADMIN_IDENTIFIER, "pin": TARGET_PIN},
            )
            assert r_login.status_code == 200, r_login.text
            assert r_login.json()["identifier"] == OFFICIAL_SUPERADMIN_IDENTIFIER
            assert r_login.json()["role"] == "superadmin"

            # Legacy account ditolak (401) & tidak lagi aktif sebagai superadmin ganda
            r_legacy = client.post(
                "/api/v1/auth/login",
                json={"identifier": LEGACY_SUPERADMIN_IDENTIFIER, "pin": WRONG_PIN},
            )
            assert r_legacy.status_code == 401, r_legacy.text

            # PIN salah pada akun resmi tetap ditolak (401)
            r_wrong = client.post(
                "/api/auth/login",
                json={"identifier": OFFICIAL_SUPERADMIN_IDENTIFIER, "pin": WRONG_PIN_2},
            )
            assert r_wrong.status_code == 401, r_wrong.text

        with SessionLocal() as db:
            assert is_superadmin_sync_needed(db) is False
            leftover = (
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
            assert len(leftover) == 0, f"Akun legacy masih tersisa: {leftover}"
        print("[PASS] Scenario B: Login fail-safe syncs PIN & retires legacy duplicate immediately")

        # 4. Pastikan bila PIN superadmin sengaja diubah nanti secara sah, idempotensi tidak menimpa perubahan manual
        custom_pin = "246810"
        with SessionLocal() as db:
            official = db.execute(
                select(User).where(func.lower(User.identifier) == OFFICIAL_SUPERADMIN_IDENTIFIER)
            ).scalar_one()
            official.pin_hash = hash_password(custom_pin)
            official.password_hash = official.pin_hash
            db.commit()

        init_db()
        with SessionLocal() as db:
            official = db.execute(
                select(User).where(func.lower(User.identifier) == OFFICIAL_SUPERADMIN_IDENTIFIER)
            ).scalar_one()
            assert verify_password(official.pin_hash or "", custom_pin) is True, (
                "Perubahan PIN manual sah setelah TASK_56B tidak boleh tertimpa!"
            )
            # Kembalikan ke hash resmi 191333 setelah cek idempotensi
            db.execute(
                delete(AuditLog).where(
                    AuditLog.action == SUPERADMIN_SYNC_AUDIT_ACTION,
                    AuditLog.user_id == official.id,
                )
            )
            db.commit()
        init_db()
        with SessionLocal() as db:
            official = db.execute(
                select(User).where(func.lower(User.identifier) == OFFICIAL_SUPERADMIN_IDENTIFIER)
            ).scalar_one()
            assert verify_password(official.pin_hash or "", TARGET_PIN) is True
        print("[PASS] Idempotency & future manual PIN protection verified")
        print("\nALL TASK_56B CHECKS PASSED!")
    finally:
        if saved_env_auto is None:
            os.environ.pop("AUTO_MIGRATE_ON_STARTUP", None)
        else:
            os.environ["AUTO_MIGRATE_ON_STARTUP"] = saved_env_auto

        with SessionLocal() as db:
            for tid in temp_user_ids:
                db.execute(delete(RefreshToken).where(RefreshToken.user_id == tid))
                db.execute(delete(AuditLog).where(AuditLog.user_id == tid))
                db.execute(delete(User).where(User.id == tid))
            if saved_official_id is not None:
                sa = db.execute(select(User).where(User.id == saved_official_id)).scalar_one_or_none()
                if sa is not None and sa.identifier != OFFICIAL_SUPERADMIN_IDENTIFIER:
                    sa.identifier = OFFICIAL_SUPERADMIN_IDENTIFIER
                    sa.email = OFFICIAL_SUPERADMIN_IDENTIFIER
                    sa.is_active = True
                    sa.role = "superadmin"
            db.commit()
        init_db()


if __name__ == "__main__":
    _unused = uuid.uuid4()
    main()
