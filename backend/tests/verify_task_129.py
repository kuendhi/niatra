"""Verifikasi TASK_129: cache ringkasan per tenant, indeks audit, kompresi JSON.

Seed SQLite dua tenant. Diuji:
- build_owner_dashboard_summary kedua = objek cache yang sama (hit),
- commit mutasi OperationalIncome menginvalidasi tenant terkait saja
  (tenant lain tetap cache hit; nilai Decimal berubah persis),
- kunci cache menyertakan can_view_cost (varian 0 dan 1 terpisah),
- indeks ix_audit_logs_created_at ada, bisa di-drop & dibuat ulang idempoten
  lewat _ensure_phase129_audit_log_created_index,
- GET activity-log dengan Accept-Encoding: gzip menghasilkan Content-Encoding gzip
  dengan security headers tetap terpasang; tanpa header tidak terkompresi.
"""

import sys
import tempfile
import uuid
from datetime import datetime, timedelta, timezone
from decimal import Decimal
from pathlib import Path
from typing import Dict

from dotenv import load_dotenv
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, inspect, text
from sqlalchemy.orm import sessionmaker

BACKEND_DIR = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(BACKEND_DIR))
load_dotenv(BACKEND_DIR / ".env")

import app.core.database as db_mod  # noqa: E402
import app.core.init_db as init_db_mod  # noqa: E402
from app.main import app  # noqa: E402
from app.models.audit_log import AuditLog  # noqa: E402
from app.models.branch import Branch  # noqa: E402
from app.models.core_operations import OperationalIncome, SalesTransaction  # noqa: E402
from app.models.tenant import Tenant  # noqa: E402
from app.models.user import User  # noqa: E402
import app.services.dashboard_service as dash_mod  # noqa: E402
from app.services.security_utils import hash_password  # noqa: E402

D = Decimal


def _dec(value) -> Decimal:
    return Decimal(str(value))


def _login(client: TestClient, identifier: str, pin: str) -> Dict[str, str]:
    res = client.post("/api/v1/auth/login", json={"identifier": identifier, "pin": pin})
    assert res.status_code == 200, "Login gagal (%s): %s %s" % (identifier, res.status_code, res.text)
    return {"X-CSRF-Token": client.cookies.get("XSRF-TOKEN") or ""}


def _sale_dt(day):
    from datetime import time

    return (
        datetime.combine(day, time(10, 0), tzinfo=dash_mod.WIB_TZ)
        .astimezone(timezone.utc)
        .replace(tzinfo=None)
    )


def _run_suite() -> int:
    db_mod.Base.metadata.create_all(bind=db_mod.engine)
    today_wib = datetime.now(dash_mod.WIB_TZ).date()
    tag = uuid.uuid4().hex[:8]
    pin_hash = hash_password("191333")
    now_utc = datetime.now(timezone.utc)

    with db_mod.SessionLocal() as db:
        def make_tenant(suffix: str):
            tenant = Tenant(
                name="Usaha Uji 129 %s" % suffix,
                slug="uji-129-%s-%s" % (suffix, tag),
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
                tenant_id=tenant.public_id, name="Cabang Uji 129", is_main=True, is_active=True
            )
            db.add(branch)
            db.flush()
            owner = User(
                public_id=str(uuid.uuid4()),
                tenant_id=tenant.public_id,
                branch_id=branch.public_id,
                full_name="Owner Uji 129 %s" % suffix,
                identifier="owner-%s-129-%s@niatra.local" % (suffix, tag),
                email="owner-%s-129-%s@niatra.local" % (suffix, tag),
                password_hash=pin_hash,
                pin_hash=pin_hash,
                role="owner",
                is_active=True,
            )
            db.add(owner)
            db.flush()
            return tenant, branch, owner

        t1, b1, owner1 = make_tenant("t1")
        t2, b2, owner2 = make_tenant("t2")
        sa_user = User(
            public_id=str(uuid.uuid4()),
            tenant_id=None,
            branch_id=None,
            full_name="Super Admin 129",
            identifier="sa-129-%s@niatra.local" % tag,
            email="sa-129-%s@niatra.local" % tag,
            password_hash=pin_hash,
            pin_hash=pin_hash,
            role="superadmin",
            is_active=True,
        )
        db.add(sa_user)
        db.flush()

        db.add(
            SalesTransaction(
                tenant_id=t1.public_id,
                branch_id=b1.public_id,
                client_request_id="sale-t1-129-%s" % tag,
                invoice_number="POS-T1-129",
                sale_date=_sale_dt(today_wib),
                customer_name="Umum",
                subtotal_sales=D("100000.00"),
                dpp_amount=D("100000.00"),
                grand_total=D("100000.00"),
                total_hpp=D("40000.00"),
                paid_amount=D("100000.00"),
                remaining_debt=D("0.00"),
                transaction_kind="sale",
                payment_status="paid",
            )
        )
        db.add(
            OperationalIncome(
                tenant_id=t1.public_id,
                branch_id=b1.public_id,
                income_date=today_wib,
                category_account_code="4103",
                title="Pemasukan awal",
                amount=D("20000.00"),
            )
        )
        db.add(
            SalesTransaction(
                tenant_id=t2.public_id,
                branch_id=b2.public_id,
                client_request_id="sale-t2-129-%s" % tag,
                invoice_number="POS-T2-129",
                sale_date=_sale_dt(today_wib),
                customer_name="Umum",
                subtotal_sales=D("7000.00"),
                dpp_amount=D("7000.00"),
                grand_total=D("7000.00"),
                total_hpp=D("1000.00"),
                paid_amount=D("7000.00"),
                remaining_debt=D("0.00"),
                transaction_kind="sale",
                payment_status="paid",
            )
        )
        for i in range(30):
            db.add(
                AuditLog(
                    tenant_id=t1.public_id,
                    user_id=owner1.id,
                    action="POS_SALE_CREATE",
                    entity_type="sales_transaction",
                    entity_public_id=str(uuid.uuid4()),
                    after_data={"invoice_number": "POS-129-%02d" % i, "note": "x" * 80},
                    ip_address="127.0.0.1",
                    created_at=now_utc - timedelta(minutes=i),
                )
            )
        db.commit()
        t1_public = t1.public_id
        t2_public = t2.public_id
        b1_public = b1.public_id
        b2_public = b2.public_id
        owner1_identifier = owner1.identifier
        sa_identifier = sa_user.identifier

    dash_mod.invalidate_owner_summary_cache(t1_public)
    dash_mod.invalidate_owner_summary_cache(t2_public)

    with db_mod.SessionLocal() as db:
        s1 = dash_mod.build_owner_dashboard_summary(db, t1_public, reference_date=today_wib)
        assert _dec(s1.today_income_total) == D("120000.00"), s1.today_income_total
        s1_again = dash_mod.build_owner_dashboard_summary(db, t1_public, reference_date=today_wib)
        assert s1_again is s1, "Panggilan kedua wajib cache hit (objek sama)"

        # Varian can_view_cost terpisah kuncinya
        s1_nocost = dash_mod.build_owner_dashboard_summary(
            db, t1_public, can_view_cost=False, reference_date=today_wib
        )
        assert s1_nocost is not s1
        keys = list(dash_mod._SUMMARY_CACHE.keys())
        assert any(k.startswith("%s|" % t1_public) and "|1|" in k for k in keys), keys
        assert any(k.startswith("%s|" % t1_public) and "|0|" in k for k in keys), keys

        s2 = dash_mod.build_owner_dashboard_summary(db, t2_public, reference_date=today_wib)
        assert _dec(s2.today_income_total) == D("7000.00"), s2.today_income_total

        # Mutasi tenant-1 ter-commit -> invalidasi otomatis tenant-1 saja
        db.add(
            OperationalIncome(
                tenant_id=t1_public,
                branch_id=b1_public,
                income_date=today_wib,
                category_account_code="4103",
                title="Pemasukan tambahan",
                amount=D("5000.00"),
            )
        )
        db.commit()

        s1_fresh = dash_mod.build_owner_dashboard_summary(db, t1_public, reference_date=today_wib)
        assert s1_fresh is not s1
        assert _dec(s1_fresh.today_income_total) == D("125000.00"), s1_fresh.today_income_total

        s2_again = dash_mod.build_owner_dashboard_summary(db, t2_public, reference_date=today_wib)
        assert s2_again is s2, "Cache tenant-2 tidak boleh terinvalidasi mutasi tenant-1"

        # Mutasi tenant-2 -> tenant-2 segar, tenant-1 tetap hit
        db.add(
            OperationalIncome(
                tenant_id=t2_public,
                branch_id=b2_public,
                income_date=today_wib,
                category_account_code="4103",
                title="Pemasukan t2",
                amount=D("1000.00"),
            )
        )
        db.commit()
        s2_fresh = dash_mod.build_owner_dashboard_summary(db, t2_public, reference_date=today_wib)
        assert _dec(s2_fresh.today_income_total) == D("8000.00"), s2_fresh.today_income_total
        s1_still = dash_mod.build_owner_dashboard_summary(db, t1_public, reference_date=today_wib)
        assert s1_still is s1_fresh

    # Indeks audit_logs.created_at: ada via model, drop lalu migrasi idempoten membuat lagi
    inspector = inspect(db_mod.engine)
    idx_names = {idx["name"] for idx in inspector.get_indexes("audit_logs")}
    assert "ix_audit_logs_created_at" in idx_names, idx_names
    with db_mod.engine.begin() as conn:
        conn.execute(text("DROP INDEX ix_audit_logs_created_at"))
    init_db_mod._ensure_phase129_audit_log_created_index()
    init_db_mod._ensure_phase129_audit_log_created_index()
    idx_names2 = {idx["name"] for idx in inspect(db_mod.engine).get_indexes("audit_logs")}
    assert "ix_audit_logs_created_at" in idx_names2, idx_names2

    # HTTP: dashboard konsisten dengan cache service; gzip JSON + security headers
    owner_client = TestClient(app)
    _login(owner_client, owner1_identifier, "191333")
    http_dash = owner_client.get("/api/v1/dashboard/owner-summary")
    assert http_dash.status_code == 200, http_dash.text
    assert _dec(http_dash.json()["today_income_total"]) == D("125000.00"), http_dash.json()[
        "today_income_total"
    ]

    sa_client = TestClient(app)
    _login(sa_client, sa_identifier, "191333")
    gz = sa_client.get(
        "/api/superadmin/activity-log?period=month&page_size=50",
        headers={"Accept-Encoding": "gzip"},
    )
    assert gz.status_code == 200, gz.text[:300]
    assert gz.headers.get("content-encoding", "").lower() == "gzip", dict(gz.headers)
    assert gz.headers.get("x-frame-options", "").upper() == "DENY"
    assert "default-src" in gz.headers.get("content-security-policy", "")

    plain = sa_client.get(
        "/api/superadmin/activity-log?period=month&page_size=50",
        headers={"Accept-Encoding": "identity"},
    )
    assert plain.status_code == 200
    assert plain.headers.get("content-encoding", "").lower() != "gzip"

    print("VERIFY_TASK_129=ALL_PASS DB_MODE=sqlite")
    return 0


def main() -> int:
    with tempfile.TemporaryDirectory() as tmpdir:
        db_file = Path(tmpdir) / "test_task_129.sqlite3"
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
        try:
            return _run_suite()
        finally:
            test_engine.dispose()


if __name__ == "__main__":
    raise SystemExit(main())
