import logging
import os
import threading

from typing import Dict, Tuple

from sqlalchemy import inspect, text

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

# Sentinel kelengkapan skema untuk fast-path cold-start (TASK_130): bila semua
# artefak fase migrasi ini sudah ada, worker baru tidak perlu menjalankan ulang
# seluruh rangkaian _ensure_phase* di init_db (cukup sinkron superadmin).
# WAJIB: setiap fase _ensure_phase baru menambahkan artefaknya (tabel/kolom/
# indeks terakhir) ke daftar ini, jika tidak fast-path dapat melewatkannya.
_SENTINEL_TABLES: Tuple[str, ...] = (
    "tenants",
    "users",
    "branches",
    "customers",
    "proposals",
    "stock_opname_sessions",
    "customer_invoices",
    "tenant_addons",
    "ai_daily_recaps",
    "tax_records",
    "master_items",
    "audit_logs",
)
_SENTINEL_COLUMNS: Dict[str, Tuple[str, ...]] = {
    "tenants": ("ai_api_key",),
    "users": ("custom_role_id",),
    "customers": ("normalized_name",),
    "sales_transactions": ("transaction_kind",),
    "sales_items": ("item_bucket",),
}
_SENTINEL_INDEXES: Dict[str, Tuple[str, ...]] = {
    "audit_logs": ("ix_audit_logs_created_at",),
    "sales_transactions": ("ix_sales_transactions_transaction_kind",),
}


def _schema_looks_ready() -> bool:
    """Probe murah kelengkapan skema (baca information_schema saja, tanpa DDL)."""
    try:
        inspector = inspect(engine)
        existing_tables = set(inspector.get_table_names())
        for table_name in _SENTINEL_TABLES:
            if table_name not in existing_tables:
                return False
        for table_name, column_names in _SENTINEL_COLUMNS.items():
            existing_columns = {col["name"] for col in inspector.get_columns(table_name)}
            for column_name in column_names:
                if column_name not in existing_columns:
                    return False
        for table_name, index_names in _SENTINEL_INDEXES.items():
            existing_indexes = {idx["name"] for idx in inspector.get_indexes(table_name)}
            for index_name in index_names:
                if index_name not in existing_indexes:
                    return False
        return True
    except Exception:
        return False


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

        # Fast-path cold-start: skema sudah lengkap -> lewati migrasi penuh
        # (tetap di bawah thread lock proses ini; sinkron superadmin sudah jalan).
        if not force and _schema_looks_ready():
            _startup_executed = True
            logger.info(
                "[Niatra Auto-Migrate] Skema terdeteksi siap (sentinel lengkap); "
                "migrasi penuh dilewati untuk cold-start cepat."
            )
            return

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
