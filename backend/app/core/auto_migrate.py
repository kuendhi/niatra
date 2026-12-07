import logging
import os
import threading

from sqlalchemy import text

from app.core.config import get_settings
from app.core.database import engine
from app.core.init_db import init_db
from app.services.superadmin_sync_service import sync_superadmin_on_startup

logger = logging.getLogger("niatra.auto_migrate")
if not logger.handlers:
    _handler = logging.StreamHandler()
    _handler.setFormatter(logging.Formatter("%(levelname)s: %(message)s"))
    logger.addHandler(_handler)
    logger.setLevel(logging.INFO)
    logger.propagate = False

STARTUP_LOCK_NAME = "niatra_startup_migrate"
STARTUP_LOCK_TIMEOUT = 10

_startup_lock = threading.Lock()
_startup_executed = False


def _is_auto_migrate_enabled() -> bool:
    env_raw = os.getenv("AUTO_MIGRATE_ON_STARTUP")
    if env_raw is not None:
        return env_raw.strip().lower() not in {"false", "0", "no", "off"}
    return bool(get_settings().AUTO_MIGRATE_ON_STARTUP)


def run_safe_startup_migration(*, force: bool = False) -> None:
    """Jalankan migrasi & seeder idempoten dengan MySQL Advisory Lock agar aman di multi-worker."""
    global _startup_executed

    if not _is_auto_migrate_enabled():
        sync_superadmin_on_startup()
        logger.info("[Niatra Auto-Migrate] AUTO_MIGRATE_ON_STARTUP=false, migrasi panjang dilewati (superadmin tetap disinkronkan).")
        return

    with _startup_lock:
        if _startup_executed and not force:
            return

        sync_superadmin_on_startup()

        acquired = False
        try:
            with engine.connect() as conn:
                try:
                    lock_val = conn.execute(
                        text("SELECT GET_LOCK(:lock_name, :timeout)"),
                        {"lock_name": STARTUP_LOCK_NAME, "timeout": STARTUP_LOCK_TIMEOUT},
                    ).scalar_one_or_none()
                    acquired = lock_val == 1

                    if not acquired:
                        logger.warning(
                            "[Niatra Auto-Migrate] Advisory lock '%s' sedang dipakai worker lain; migrasi dilewati.",
                            STARTUP_LOCK_NAME,
                        )
                        sync_superadmin_on_startup()
                        _startup_executed = True
                        return

                    logger.info(
                        "[Niatra Auto-Migrate] Lock '%s' diperoleh. Menjalankan migrasi idempoten...",
                        STARTUP_LOCK_NAME,
                    )
                    init_db()
                    _startup_executed = True
                    logger.info(
                        "[Niatra Auto-Migrate] Migrasi startup selesai sukses & lock dilepas."
                    )
                finally:
                    if acquired:
                        try:
                            conn.execute(
                                text("SELECT RELEASE_LOCK(:lock_name)"),
                                {"lock_name": STARTUP_LOCK_NAME},
                            )
                        except Exception as rel_exc:
                            logger.warning(
                                "[Niatra Auto-Migrate] Gagal melepas lock '%s': %s",
                                STARTUP_LOCK_NAME,
                                rel_exc,
                            )
        except Exception as exc:
            logger.exception(
                "[Niatra Auto-Migrate] Error saat migrasi startup (aplikasi tetap berjalan): %s",
                exc,
            )
