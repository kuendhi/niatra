"""Verifikasi TASK_125: log aktivitas per owner akun untuk Super Admin.

Seed SQLite: dua tenant + owner/staff + superadmin, baris audit_logs pada
hari ini/kemarin/2 hari/10 hari/40 hari/80 hari/100 hari lalu (termasuk satu
after_data berisi rahasia palsu). Diuji via HTTP GET /api/superadmin/activity-log:
- filter day (hari ini WIB) / month alias 1m (30 hari) / quarter alias 3m (90 hari),
- urutan terbaru paling atas persis,
- sanitasi password/api_key/token dari before/after,
- RBAC: owner 403, anonim 401; periode invalid 422; tenant tak dikenal 404,
- isolasi tenant lewat filter tenant_public_id + paginasi tanpa tumpang tindih.
"""

import sys
import tempfile
import uuid
from datetime import datetime, time, timedelta, timezone
from pathlib import Path
from typing import Dict, List

from dotenv import load_dotenv
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

BACKEND_DIR = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(BACKEND_DIR))
load_dotenv(BACKEND_DIR / ".env")

import app.core.database as db_mod  # noqa: E402
import app.core.init_db as init_db_mod  # noqa: E402
from app.main import app  # noqa: E402
from app.models.audit_log import AuditLog  # noqa: E402
from app.models.tenant import Tenant  # noqa: E402
from app.models.user import User  # noqa: E402
from app.services.superadmin_activity_service import WIB_TZ  # noqa: E402
from app.services.security_utils import hash_password  # noqa: E402


def _login(client: TestClient, identifier: str, pin: str) -> Dict[str, str]:
    res = client.post("/api/v1/auth/login", json={"identifier": identifier, "pin": pin})
    assert res.status_code == 200, "Login gagal (%s): %s %s" % (identifier, res.status_code, res.text)
    return {"X-CSRF-Token": client.cookies.get("XSRF-TOKEN") or ""}


def _wib_dt(day_offset: int, hour: int) -> datetime:
    today_wib = datetime.now(WIB_TZ).date()
    day = today_wib + timedelta(days=day_offset)
    return datetime.combine(day, time(hour, 0), tzinfo=WIB_TZ).astimezone(timezone.utc)


def _run_suite() -> int:
    db_mod.Base.metadata.create_all(bind=db_mod.engine)
    tag = uuid.uuid4().hex[:8]
    pin_hash = hash_password("191333")
    now_utc = datetime.now(timezone.utc)

    with db_mod.SessionLocal() as db:
        def make_tenant(suffix: str):
            tenant = Tenant(
                name="Usaha Uji 125 %s" % suffix,
                slug="uji-125-%s-%s" % (suffix, tag),
                subscription_plan="BISNIS",
                subscription_status="AKTIF",
                subscription_start_at=now_utc - timedelta(days=1),
                subscription_expires_at=now_utc + timedelta(days=365),
                business_mode="koi_farm",
                is_active=True,
            )
            db.add(tenant)
            db.flush()
            return tenant

        def make_user(full_name, identifier, role, tenant_id):
            user = User(
                public_id=str(uuid.uuid4()),
                tenant_id=tenant_id,
                branch_id=None,
                full_name=full_name,
                identifier=identifier,
                email=identifier,
                password_hash=pin_hash,
                pin_hash=pin_hash,
                role=role,
                is_active=True,
            )
            db.add(user)
            db.flush()
            return user

        t1 = make_tenant("t1")
        t2 = make_tenant("t2")
        owner1 = make_user("Owner Satu 125", "owner1-125-%s@niatra.local" % tag, "owner", t1.public_id)
        staff1 = make_user("Staff Satu 125", "staff1-125-%s@niatra.local" % tag, "staff", t1.public_id)
        owner2 = make_user("Owner Dua 125", "owner2-125-%s@niatra.local" % tag, "owner", t2.public_id)
        superadmin = make_user("Super Admin 125", "sa-125-%s@niatra.local" % tag, "superadmin", None)

        def log(tenant_id, user_id, action, when, after=None):
            row = AuditLog(
                tenant_id=tenant_id,
                user_id=user_id,
                action=action,
                entity_type="test_entity",
                entity_public_id=str(uuid.uuid4()),
                after_data=after,
                ip_address="127.0.0.1",
                created_at=when,
            )
            db.add(row)
            db.flush()
            return row

        a1 = log(t1.public_id, owner1.id, "login_success", _wib_dt(0, 1))
        a2 = log(
            t1.public_id,
            owner1.id,
            "POS_SALE_CREATE",
            _wib_dt(0, 3),
            after={
                "invoice_number": "POS-125",
                "total_amount": "100000.00",
                "api_key": "sk-SECRET123-should-not-leak",
                "password": "dontshow-me",
                "nested": {"refresh_token": "tok-secret", "note": "aman"},
                "api_key_masked": "sk-****1234",
            },
        )
        b1 = log(t2.public_id, owner2.id, "POS_SALE_CREATE", _wib_dt(0, 2))
        a3 = log(t1.public_id, owner1.id, "OPERATIONAL_INCOME_CREATE", _wib_dt(-1, 9))
        a4 = log(t1.public_id, staff1.id, "customer_invoice_paid", _wib_dt(-2, 9))
        a5 = log(t1.public_id, owner1.id, "tax_payment_confirmed", _wib_dt(-10, 9))
        a6 = log(t1.public_id, owner1.id, "POS_SALE_CREATE", _wib_dt(-40, 9))
        a7 = log(t1.public_id, owner1.id, "login_success", _wib_dt(-80, 9))
        a8 = log(t1.public_id, owner1.id, "login_success", _wib_dt(-100, 9))
        db.commit()

        ids = {
            "a1": a1.id, "a2": a2.id, "a3": a3.id, "a4": a4.id,
            "a5": a5.id, "a6": a6.id, "a7": a7.id, "a8": a8.id, "b1": b1.id,
        }
        t1_public = t1.public_id
        sa_identifier = superadmin.identifier
        owner1_identifier = owner1.identifier

    sa = TestClient(app)
    _login(sa, sa_identifier, "191333")

    def get_items(query: str) -> Dict[str, object]:
        res = sa.get("/api/superadmin/activity-log?" + query)
        assert res.status_code == 200, (query, res.text)
        return res.json()

    def item_ids(body: Dict[str, object]) -> List[int]:
        return [int(item["id"]) for item in body["items"]]  # type: ignore[index]

    seeded_ids = set(ids.values())

    def seeded_order(body: Dict[str, object]) -> List[int]:
        return [i for i in item_ids(body) if i in seeded_ids]

    # Per hari (WIB): a2 03:00 > b1 02:00 > a1 01:00, terbaru paling atas.
    # (Login SA di atas ikut tercatat sebagai login_success hari ini, jadi
    # urutan diverifikasi pada baris seed; total tenant-1 persis 2 baris + b1 terpisah.)
    day_body = get_items("period=day&page_size=50")
    assert day_body["period"] == "day"
    assert seeded_order(day_body) == [ids["a2"], ids["b1"], ids["a1"]], seeded_order(day_body)
    day_t1 = get_items("period=day&tenant_public_id=%s" % t1_public)
    assert day_t1["total"] == 2, day_t1["total"]
    assert item_ids(day_t1) == [ids["a2"], ids["a1"]]

    today_alias = get_items("period=today&tenant_public_id=%s" % t1_public)
    assert today_alias["total"] == 2 and today_alias["period"] == "day"

    # Per bulan (alias 1m, 30 hari bergulir): a6 40 hari & a7 80 hari keluar
    month_body = get_items("period=1m&page_size=50")
    assert month_body["period"] == "month"
    assert seeded_order(month_body) == [
        ids["a2"], ids["b1"], ids["a1"], ids["a3"], ids["a4"], ids["a5"],
    ], seeded_order(month_body)
    assert ids["a6"] not in item_ids(month_body) and ids["a7"] not in item_ids(month_body)

    # Per 3 bulan (alias quarter, 90 hari): +a6 +a7, a8 100 hari tetap keluar
    quarter_body = get_items("period=quarter&page_size=50")
    assert quarter_body["period"] == "quarter"
    assert seeded_order(quarter_body) == [
        ids["a2"], ids["b1"], ids["a1"], ids["a3"], ids["a4"], ids["a5"], ids["a6"], ids["a7"],
    ], seeded_order(quarter_body)
    assert ids["a8"] not in item_ids(quarter_body)

    # Detail item: owner/tenant/aktor/staff + ringkasan manusiawi
    by_id = {int(item["id"]): item for item in month_body["items"]}  # type: ignore[arg-type]
    a2_item = by_id[ids["a2"]]
    assert a2_item["tenant_name"] == "Usaha Uji 125 t1"
    assert a2_item["owner_name"] == "Owner Satu 125"
    assert a2_item["is_owner_actor"] is True
    assert "penjualan" in a2_item["summary"].lower(), a2_item["summary"]
    assert a2_item["after_data"]["total_amount"] == "100000.00"
    assert a2_item["after_data"]["nested"]["note"] == "aman"
    assert a2_item["after_data"]["api_key_masked"] == "sk-****1234"
    a4_item = by_id[ids["a4"]]
    assert a4_item["actor_name"] == "Staff Satu 125"
    assert a4_item["actor_role"] == "staff"
    assert a4_item["is_owner_actor"] is False
    assert a4_item["owner_name"] == "Owner Satu 125"

    # Sanitasi rahasia di seluruh respons mentah
    raw = sa.get("/api/superadmin/activity-log?period=month&page_size=50").text
    assert "sk-SECRET123" not in raw
    assert "dontshow-me" not in raw
    assert "tok-secret" not in raw
    assert '"api_key"' not in raw
    assert '"password"' not in raw

    # Filter per tenant (isolasi): bulan tenant-1 saja = 5 item, tanpa b1
    t1_month = get_items("period=month&tenant_public_id=%s" % t1_public)
    assert t1_month["total"] == 5, t1_month["total"]
    assert ids["b1"] not in item_ids(t1_month)
    assert all(i["tenant_public_id"] == t1_public for i in t1_month["items"])  # type: ignore[union-attr]

    # Paginasi stabil tanpa tumpang tindih (quarter tenant-1 = 7 seed, page_size=2)
    p1 = get_items("period=3m&page=1&page_size=2&tenant_public_id=%s" % t1_public)
    p2 = get_items("period=3m&page=2&page_size=2&tenant_public_id=%s" % t1_public)
    assert p1["total"] == 7 and len(p1["items"]) == 2 and len(p2["items"]) == 2  # type: ignore[arg-type]
    assert not (set(item_ids(p1)) & set(item_ids(p2)))
    assert item_ids(p1) == [ids["a2"], ids["a1"]]
    assert item_ids(p2) == [ids["a3"], ids["a4"]]

    # Validasi & RBAC
    assert sa.get("/api/superadmin/activity-log?period=weekly").status_code == 422
    assert sa.get("/api/superadmin/activity-log?tenant_public_id=%s" % uuid.uuid4()).status_code == 404

    owner_client = TestClient(app)
    _login(owner_client, owner1_identifier, "191333")
    assert owner_client.get("/api/superadmin/activity-log?period=day").status_code == 403

    anon = TestClient(app)
    assert anon.get("/api/superadmin/activity-log?period=day").status_code == 401

    print("VERIFY_TASK_125=ALL_PASS DB_MODE=sqlite")
    return 0


def main() -> int:
    with tempfile.TemporaryDirectory() as tmpdir:
        db_file = Path(tmpdir) / "test_task_125.sqlite3"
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
