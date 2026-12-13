"""Verifikasi TASK_130: fast-path cold-start, idempotensi migrasi, rate limit.

SQLite sekali jalan, sinkron superadmin di-monkeypatch agar tidak menyentuh
DB lokal nyata. Diuji:
- _schema_looks_ready() True pada skema lengkap, False setelah indeks sentinel
  di-drop, True lagi setelah _ensure_phase129 (idempoten, dua kali aman),
- run_safe_startup_migration(): fast-path memanggil sync sekali & menandai
  executed (panggilan kedua langsung kembali), force=True melewati fast-path
  ke jalur GET_LOCK lama tanpa melempar error keluar di SQLite,
- isolasi tenant pada owner-summary via HTTP,
- burst normal: 130 request unauth ke endpoint umum tanpa satu pun 429
  (default baru 180/menit), sedangkan endpoint ketat /api/v1/health tetap
  429 setelah 60/menit (limit per-endpoint tidak dilonggarkan).
"""

import sys
import tempfile
import uuid
from datetime import datetime, time, timedelta, timezone
from decimal import Decimal
from pathlib import Path
from typing import Dict, List

from dotenv import load_dotenv
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, inspect, text
from sqlalchemy.orm import sessionmaker

BACKEND_DIR = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(BACKEND_DIR))
load_dotenv(BACKEND_DIR / ".env")

import app.core.database as db_mod  # noqa: E402
import app.core.init_db as init_db_mod  # noqa: E402
import app.core.auto_migrate as auto_mod  # noqa: E402
from app.main import app  # noqa: E402
from app.models.branch import Branch  # noqa: E402
from app.models.core_operations import SalesTransaction  # noqa: E402
from app.models.tenant import Tenant  # noqa: E402
from app.models.user import User  # noqa: E402
from app.services.dashboard_service import WIB_TZ  # noqa: E402
from app.services.security_utils import hash_password  # noqa: E402

D = Decimal


def _dec(value) -> Decimal:
    return Decimal(str(value))


def _login(client: TestClient, identifier: str, pin: str) -> Dict[str, str]:
    res = client.post("/api/v1/auth/login", json={"identifier": identifier, "pin": pin})
    assert res.status_code == 200, "Login gagal (%s): %s %s" % (identifier, res.status_code, res.text)
    return {"X-CSRF-Token": client.cookies.get("XSRF-TOKEN") or ""}


def _sale_dt(day) -> datetime:
    return (
        datetime.combine(day, time(10, 0), tzinfo=WIB_TZ)
        .astimezone(timezone.utc)
        .replace(tzinfo=None)
    )


def _run_suite() -> int:
    db_mod.Base.metadata.create_all(bind=db_mod.engine)
    auto_mod.engine = db_mod.engine

    today_wib = datetime.now(WIB_TZ).date()
    tag = uuid.uuid4().hex[:8]
    pin_hash = hash_password("191333")
    now_utc = datetime.now(timezone.utc)

    with db_mod.SessionLocal() as db:
        created = {}
        for suffix, amount in (("t1", "100000.00"), ("t2", "7000.00")):
            tenant = Tenant(
                name="Usaha Uji 130 %s" % suffix,
                slug="uji-130-%s-%s" % (suffix, tag),
                subscription_plan="BISNIS",
                subscription_status="AKTIF",
                subscription_start_at=now_utc - timedelta(days=1),
                subscription_expires_at=now_utc + timedelta(days=365),
                business_mode="koi_farm",
                is_active=True,
            )
            db.add(tenant)
            db.flush()
            branch = Branch(
                tenant_id=tenant.public_id, name="Cabang Uji 130", is_main=True, is_active=True
            )
            db.add(branch)
            db.flush()
            owner = User(
                public_id=str(uuid.uuid4()),
                tenant_id=tenant.public_id,
                branch_id=branch.public_id,
                full_name="Owner Uji 130 %s" % suffix,
                identifier="owner-%s-130-%s@niatra.local" % (suffix, tag),
                email="owner-%s-130-%s@niatra.local" % (suffix, tag),
                password_hash=pin_hash,
                pin_hash=pin_hash,
                role="owner",
                is_active=True,
            )
            db.add(owner)
            db.flush()
            db.add(
                SalesTransaction(
                    tenant_id=tenant.public_id,
                    branch_id=branch.public_id,
                    client_request_id="sale-%s-130-%s" % (suffix, tag),
                    invoice_number="POS-%s-130" % suffix.upper(),
                    sale_date=_sale_dt(today_wib),
                    customer_name="Umum",
                    subtotal_sales=D(amount),
                    dpp_amount=D(amount),
                    grand_total=D(amount),
                    total_hpp=D("1000.00"),
                    paid_amount=D(amount),
                    remaining_debt=D("0.00"),
                    transaction_kind="sale",
                    payment_status="paid",
                )
            )
            created[suffix] = (tenant.public_id, owner.identifier)
        db.commit()
        owner1_identifier = created["t1"][1]
        owner2_identifier = created["t2"][1]

    # --- Fast-path sentinel & idempotensi fase indeks ---
    assert auto_mod._schema_looks_ready() is True, "Skema lengkap wajib terdeteksi siap"
    with db_mod.engine.begin() as conn:
        conn.execute(text("DROP INDEX ix_audit_logs_created_at"))
    assert auto_mod._schema_looks_ready() is False, "Sentinel hilang wajib terdeteksi belum siap"
    init_db_mod._ensure_phase129_audit_log_created_index()
    init_db_mod._ensure_phase129_audit_log_created_index()
    assert auto_mod._schema_looks_ready() is True
    idx_names = {idx["name"] for idx in inspect(db_mod.engine).get_indexes("audit_logs")}
    assert "ix_audit_logs_created_at" in idx_names

    # --- run_safe_startup_migration: fast-path, executed flag, force bypass ---
    sync_calls: List[int] = []

    def _fake_sync() -> None:
        sync_calls.append(1)

    original_sync = auto_mod.sync_superadmin_on_startup
    auto_mod.sync_superadmin_on_startup = _fake_sync  # type: ignore[misc]
    try:
        auto_mod._startup_executed = False
        auto_mod.run_safe_startup_migration()
        assert len(sync_calls) == 1, sync_calls
        assert auto_mod._startup_executed is True
        auto_mod.run_safe_startup_migration()
        assert len(sync_calls) == 1, "Panggilan kedua wajib langsung kembali (executed)"
        # force=True melewati fast-path; di SQLite GET_LOCK tidak ada sehingga
        # jalur lama menelan error internal dan tidak melempar keluar.
        auto_mod.run_safe_startup_migration(force=True)
        assert len(sync_calls) == 2, sync_calls
    finally:
        auto_mod.sync_superadmin_on_startup = original_sync  # type: ignore[misc]
        auto_mod._startup_executed = False

    # --- Isolasi tenant via HTTP dashboard ---
    client1 = TestClient(app)
    _login(client1, owner1_identifier, "191333")
    dash1 = client1.get("/api/v1/dashboard/owner-summary")
    assert dash1.status_code == 200, dash1.text
    assert _dec(dash1.json()["today_income_total"]) == D("100000.00"), dash1.json()[
        "today_income_total"
    ]

    client2 = TestClient(app)
    _login(client2, owner2_identifier, "191333")
    dash2 = client2.get("/api/v1/dashboard/owner-summary")
    assert dash2.status_code == 200, dash2.text
    assert _dec(dash2.json()["today_income_total"]) == D("7000.00"), dash2.json()[
        "today_income_total"
    ]

    # --- Rate limit: burst normal endpoint umum tanpa 429 (default 180/menit) ---
    burst_client = TestClient(app)
    statuses: List[int] = []
    for _ in range(130):
        statuses.append(burst_client.get("/api/v1/customers/receivables?status=all").status_code)
    assert all(code == 401 for code in statuses), statuses[:10]

    # --- Rate limit ketat per-endpoint tetap: health 60/menit ---
    health_statuses: List[int] = []
    for _ in range(70):
        health_statuses.append(burst_client.get("/api/v1/health").status_code)
    assert health_statuses[:60] == [200] * 60, health_statuses[:65]
    assert 429 in health_statuses[60:], health_statuses

    print("VERIFY_TASK_130=ALL_PASS DB_MODE=sqlite")
    return 0


def main() -> int:
    with tempfile.TemporaryDirectory() as tmpdir:
        db_file = Path(tmpdir) / "test_task_130.sqlite3"
        test_engine = create_engine(
            "sqlite+pysqlite:///%s" % db_file.as_posix(),
            connect_args={"check_same_thread": False},
        )
        db_mod.engine = test_engine
        db_mod.SessionLocal = sessionmaker(
            autocommit=False, autoflush=False, bind=test_engine
        )
        init_db_mod.engine = test_engine
        init_db_mod.SessionLocal = db_mod.SessionLocal
        auto_mod.engine = test_engine
        try:
            return _run_suite()
        finally:
            test_engine.dispose()


if __name__ == "__main__":
    raise SystemExit(main())
