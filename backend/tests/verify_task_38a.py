import sys
import uuid
from pathlib import Path
from typing import Optional

from dotenv import load_dotenv
from fastapi.testclient import TestClient
from sqlalchemy import delete, select

BACKEND_DIR = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(BACKEND_DIR))
load_dotenv(BACKEND_DIR / ".env")

from app.core.config import get_settings  # noqa: E402
from app.core.database import SessionLocal  # noqa: E402
from app.core.init_db import init_db  # noqa: E402
from app.main import app  # noqa: E402
from app.models.audit_log import AuditLog  # noqa: E402
from app.models.refresh_token import RefreshToken  # noqa: E402
from app.models.user import User  # noqa: E402
from app.services.security_utils import hash_password, verify_password  # noqa: E402

TARGET_PIN = "191333"
OLD_WRONG_PIN = "123456"
RANDOM_WRONG_PIN = "987654"


def _cleanup_user(identifier: Optional[str]) -> None:
    if not identifier:
        return
    with SessionLocal() as db:
        usr = db.execute(select(User).where(User.identifier == identifier)).scalar_one_or_none()
        if usr is not None:
            db.execute(delete(RefreshToken).where(RefreshToken.user_id == usr.id))
            db.execute(delete(AuditLog).where(AuditLog.user_id == usr.id))
            db.execute(delete(User).where(User.id == usr.id))
            db.commit()


def _verify_no_plaintext_in_code_and_db(dummy_ident: str, default_ident: Optional[str]) -> None:
    init_db_source = (BACKEND_DIR / "app" / "core" / "init_db.py").read_text(encoding="utf-8")
    assert TARGET_PIN not in init_db_source, "PIN plain-text tidak boleh muncul di init_db.py"

    with SessionLocal() as db:
        for ident in [i for i in (dummy_ident, default_ident) if i]:
            usr = db.execute(select(User).where(User.identifier == ident)).scalar_one_or_none()
            if usr is None:
                continue
            assert usr.pin_hash and usr.pin_hash.startswith("$argon2id$"), "pin_hash harus Argon2id"
            assert TARGET_PIN not in usr.pin_hash
            assert TARGET_PIN not in (usr.password_hash or "")
            audits = (
                db.execute(
                    select(AuditLog).where(
                        AuditLog.user_id == usr.id,
                        AuditLog.action == "superadmin_pin_task38a",
                    )
                )
                .scalars()
                .all()
            )
            assert len(audits) == 1, f"Audit marker harus idempoten 1x untuk {ident}"
            assert TARGET_PIN not in str(audits[0].after_data or {})


def run() -> None:
    print("== Verify TASK_38A: Update PIN Superadmin Idempoten (Baru & Existing) Tanpa Plain-Text ==")
    settings = get_settings()

    # 1. Jalankan init_db 2x untuk akun default existing
    init_db()
    init_db()

    # 2. Pastikan akun superadmin dummy existing dengan PIN lama ter-update otomatis oleh init_db
    dummy_ident = f"super38a_{uuid.uuid4().hex[:6]}@niatra.test"
    try:
        old_hash = hash_password(OLD_WRONG_PIN)
        with SessionLocal() as db:
            db.add(
                User(
                    tenant_id=None,
                    branch_id=None,
                    full_name="Dummy Superadmin 38A",
                    identifier=dummy_ident,
                    password_hash=old_hash,
                    pin_hash=old_hash,
                    role="superadmin",
                    is_active=True,
                )
            )
            db.commit()

        # Migrasi ulang idempoten 2x berturut-turut
        init_db()
        init_db()

        with SessionLocal() as db:
            dummy_user = db.execute(select(User).where(User.identifier == dummy_ident)).scalar_one()
            assert dummy_user.pin_hash is not None
            assert verify_password(dummy_user.pin_hash, TARGET_PIN) is True
            assert verify_password(dummy_user.pin_hash, OLD_WRONG_PIN) is False

            if settings.SUPERADMIN_IDENTIFIER:
                default_sa = db.execute(
                    select(User).where(User.identifier == settings.SUPERADMIN_IDENTIFIER)
                ).scalar_one_or_none()
                if default_sa is not None:
                    assert default_sa.pin_hash is not None
                    assert verify_password(default_sa.pin_hash, TARGET_PIN) is True
                    assert verify_password(default_sa.pin_hash, OLD_WRONG_PIN) is False

        _verify_no_plaintext_in_code_and_db(dummy_ident, settings.SUPERADMIN_IDENTIFIER)

        # 3. Verifikasi via endpoint login resmi
        with TestClient(app) as client:
            for ident in [i for i in (dummy_ident, settings.SUPERADMIN_IDENTIFIER) if i]:
                bad_old = client.post(
                    "/api/v1/auth/login",
                    json={"identifier": ident, "pin": OLD_WRONG_PIN},
                )
                assert bad_old.status_code == 401, bad_old.text

                bad_rand = client.post(
                    "/api/v1/auth/login",
                    json={"identifier": ident, "pin": RANDOM_WRONG_PIN},
                )
                assert bad_rand.status_code == 401, bad_rand.text

                ok_res = client.post(
                    "/api/v1/auth/login",
                    json={"identifier": ident, "pin": TARGET_PIN},
                )
                assert ok_res.status_code == 200, ok_res.text
                assert ok_res.json()["role"] == "superadmin"

        print("SEMUA UJI TASK_38A (PIN SUPERADMIN BARU & EXISTING, IDEMPOTEN, & ZERO PLAIN-TEXT) LULUS!")
    finally:
        _cleanup_user(dummy_ident)


if __name__ == "__main__":
    run()
