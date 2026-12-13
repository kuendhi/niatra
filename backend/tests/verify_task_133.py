"""Verifikasi TASK_133: default tanggal WIB, generator rutin pagi WIB, RBAC staf.

SQLite sekali jalan. Simulasi pukul 03:00 WIB (UTC masih kemarin 20:00):
- wib_today() mengubah jam UTC itu menjadi tanggal WIB hari ini,
- process_due_recurring_invoices (tagihan pelanggan rutin) tetap menerbitkan
  tagihan jatuh tempo hari ini WIB dengan total Decimal persis,
- generate_due_recurring_invoices (keuangan rutin) menerbitkan invoice hari
  ini WIB, idempoten pada panggilan kedua,
- isolasi: template tenant-2 tidak ikut terbit saat tenant-1 diproses,
- HTTP: owner dapat owner-summary; staf tanpa izin finance_sak.view ditolak 403.
"""

import sys
import tempfile
import uuid
from datetime import datetime, time, timedelta, timezone
from decimal import Decimal
from pathlib import Path
from typing import Dict

from dotenv import load_dotenv
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, func, select
from sqlalchemy.orm import sessionmaker

BACKEND_DIR = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(BACKEND_DIR))
load_dotenv(BACKEND_DIR / ".env")

import app.core.database as db_mod  # noqa: E402
import app.core.init_db as init_db_mod  # noqa: E402
from app.main import app  # noqa: E402
from app.models.branch import Branch  # noqa: E402
from app.models.customer_invoice import CustomerInvoice, CustomerInvoiceItem  # noqa: E402
from app.models.customer_recurring import Customer, RecurringInvoice, RecurringSchedule  # noqa: E402
from app.models.tenant import Tenant  # noqa: E402
from app.models.user import User  # noqa: E402
import app.services.invoice_service as inv_mod  # noqa: E402
import app.services.recurring_service as rec_mod  # noqa: E402
from app.services.security_utils import hash_password, wib_today  # noqa: E402

D = Decimal
WIB = timezone(timedelta(hours=7))


def _login(client: TestClient, identifier: str, pin: str) -> Dict[str, str]:
    res = client.post("/api/v1/auth/login", json={"identifier": identifier, "pin": pin})
    assert res.status_code == 200, "Login gagal (%s): %s %s" % (identifier, res.status_code, res.text)
    return {"X-CSRF-Token": client.cookies.get("XSRF-TOKEN") or ""}


def _run_suite() -> int:
    db_mod.Base.metadata.create_all(bind=db_mod.engine)
    rec_mod.engine = db_mod.engine

    today_wib = datetime.now(WIB).date()
    fake_utc = (
        datetime.combine(today_wib, time(0, 0), tzinfo=WIB) + timedelta(hours=3)
    ).astimezone(timezone.utc)
    assert fake_utc.date() == today_wib - timedelta(days=1)
    assert wib_today(fake_utc) == today_wib
    assert wib_today(fake_utc - timedelta(hours=4)) == today_wib - timedelta(days=1)

    tag = uuid.uuid4().hex[:8]
    pin_hash = hash_password("191333")
    now_utc = datetime.now(timezone.utc)

    with db_mod.SessionLocal() as db:

        def make_tenant(suffix: str):
            tenant = Tenant(
                name="Usaha Uji 133 %s" % suffix,
                slug="uji-133-%s-%s" % (suffix, tag),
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
                tenant_id=tenant.public_id, name="Cabang Uji 133", is_main=True, is_active=True
            )
            db.add(branch)
            db.flush()
            owner = User(
                public_id=str(uuid.uuid4()),
                tenant_id=tenant.public_id,
                branch_id=branch.public_id,
                full_name="Owner Uji 133 %s" % suffix,
                identifier="owner-%s-133-%s@niatra.local" % (suffix, tag),
                email="owner-%s-133-%s@niatra.local" % (suffix, tag),
                password_hash=pin_hash,
                pin_hash=pin_hash,
                role="owner",
                is_active=True,
            )
            db.add(owner)
            db.flush()
            staff = User(
                public_id=str(uuid.uuid4()),
                tenant_id=tenant.public_id,
                branch_id=branch.public_id,
                full_name="Staff Uji 133 %s" % suffix,
                identifier="staff-%s-133-%s@niatra.local" % (suffix, tag),
                email="staff-%s-133-%s@niatra.local" % (suffix, tag),
                password_hash=pin_hash,
                pin_hash=pin_hash,
                role="staff",
                is_active=True,
            )
            db.add(staff)
            db.flush()
            customer = Customer(
                tenant_id=tenant.public_id,
                branch_id=branch.public_id,
                name="Pelanggan Uji 133 %s" % suffix,
                normalized_name="pelanggan uji 133 %s" % suffix,
                is_active=True,
            )
            db.add(customer)
            db.flush()
            return tenant, branch, owner, staff, customer

        t1, b1, owner1, staff1, cust1 = make_tenant("t1")
        t2, b2, owner2, staff2, cust2 = make_tenant("t2")

        def make_template(tenant, branch, customer, amount: str, no: str):
            tpl = CustomerInvoice(
                tenant_id=tenant.public_id,
                branch_id=branch.public_id,
                invoice_no=no,
                customer_id=customer.id,
                invoice_date=today_wib - timedelta(days=30),
                due_date=today_wib - timedelta(days=23),
                billing_mode="recurring",
                recurring_frequency="monthly",
                next_run_date=today_wib,
                is_recurring_active=True,
                total_amount=D(amount),
                paid_amount=D("0.00"),
                remaining_amount=D(amount),
                status="unpaid",
            )
            db.add(tpl)
            db.flush()
            db.add(
                CustomerInvoiceItem(
                    tenant_id=tenant.public_id,
                    invoice_id=tpl.id,
                    item_name="Jasa Uji 133",
                    item_type="service",
                    qty=D("1.00"),
                    unit="paket",
                    unit_price=D(amount),
                    subtotal=D(amount),
                    stock_action="service_only",
                    source_module="customer_invoice",
                )
            )
            db.flush()
            return tpl

        make_template(t1, b1, cust1, "75000.00", "INV-TPL-T1-133")
        make_template(t2, b2, cust2, "888000.00", "INV-TPL-T2-133")

        schedule = RecurringSchedule(
            tenant_id=t1.public_id,
            branch_id=b1.public_id,
            schedule_type="income",
            customer_id=cust1.id,
            counterparty_name="Pelanggan Uji 133 t1",
            title="Sewa rutin 133",
            category_account_code="4103",
            amount=D("250000.00"),
            apply_tax_if_pkp=False,
            billing_cycle="monthly",
            billing_day=1,
            due_days=7,
            start_date=today_wib - timedelta(days=30),
            next_run_date=today_wib,
            is_active=True,
        )
        db.add(schedule)
        db.commit()

        t1_public = t1.public_id
        t2_public = t2.public_id
        owner1_id = owner1.id
        owner1_identifier = owner1.identifier
        staff1_identifier = staff1.identifier

    orig_inv_utcnow = inv_mod.utcnow
    orig_inv_wib = inv_mod.wib_today
    orig_rec_utcnow = rec_mod.utcnow
    orig_rec_wib = rec_mod.wib_today
    inv_mod.utcnow = lambda: fake_utc  # type: ignore[misc]
    inv_mod.wib_today = lambda: today_wib  # type: ignore[misc]
    rec_mod.utcnow = lambda: fake_utc  # type: ignore[misc]
    rec_mod.wib_today = lambda: today_wib  # type: ignore[misc]
    try:
        # Tagihan pelanggan rutin: jatuh tempo hari ini WIB wajib terbit walau UTC masih kemarin
        with db_mod.SessionLocal() as db:
            owner_row = db.get(User, owner1_id)
            res = inv_mod.process_due_recurring_invoices(
                db, tenant_id=t1_public, current_user=owner_row
            )
            assert res.generated_count == 1, res
            assert res.processed_as_of == today_wib, res.processed_as_of
            child = res.generated_invoices[0]
            assert child.invoice_date.isoformat() == today_wib.isoformat()
            assert Decimal(str(child.total_amount)) == D("75000.00"), child.total_amount

            # Idempoten: panggilan kedua tidak menerbitkan duplikat siklus yang sama
            res2 = inv_mod.process_due_recurring_invoices(
                db, tenant_id=t1_public, current_user=owner_row
            )
            assert res2.generated_count == 0, res2

            # Isolasi: template tenant-2 tidak ikut terbit
            t2_children = db.execute(
                select(func.count())
                .select_from(CustomerInvoice)
                .where(
                    CustomerInvoice.tenant_id == t2_public,
                    CustomerInvoice.parent_recurring_id.is_not(None),
                )
            ).scalar_one()
            assert int(t2_children) == 0

        # Tagihan rutin keuangan: jadwal jatuh tempo hari ini WIB wajib terbit
        with db_mod.SessionLocal() as db:
            created = rec_mod.generate_due_recurring_invoices(db, t1_public, created_by=owner1_id)
            assert len(created) == 1, created
            assert created[0].issue_date == today_wib, created[0].issue_date
            assert Decimal(str(created[0].subtotal_amount)) == D("250000.00")
            assert Decimal(str(created[0].grand_total)) == D("250000.00"), created[0].grand_total
    finally:
        inv_mod.utcnow = orig_inv_utcnow  # type: ignore[misc]
        inv_mod.wib_today = orig_inv_wib  # type: ignore[misc]
        rec_mod.utcnow = orig_rec_utcnow  # type: ignore[misc]
        rec_mod.wib_today = orig_rec_wib  # type: ignore[misc]

    # HTTP: owner lolos, staf tanpa izin keuangan ditolak RBAC dashboard
    owner_client = TestClient(app)
    _login(owner_client, owner1_identifier, "191333")
    dash = owner_client.get("/api/v1/dashboard/owner-summary")
    assert dash.status_code == 200, dash.text
    assert Decimal(str(dash.json()["today_income_total"])) >= D("325000.00"), dash.json()[
        "today_income_total"
    ]

    staff_client = TestClient(app)
    _login(staff_client, staff1_identifier, "191333")
    blocked = staff_client.get("/api/v1/dashboard/owner-summary")
    assert blocked.status_code == 403, blocked.text

    print("VERIFY_TASK_133=ALL_PASS DB_MODE=sqlite WIB_TODAY=%s" % today_wib.isoformat())
    return 0


def main() -> int:
    with tempfile.TemporaryDirectory() as tmpdir:
        db_file = Path(tmpdir) / "test_task_133.sqlite3"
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
        rec_mod.engine = test_engine
        try:
            return _run_suite()
        finally:
            test_engine.dispose()


if __name__ == "__main__":
    raise SystemExit(main())
