"""Verifikasi TASK_124: filter rentang tanggal kustom di Laporan Praktis.

Seed langsung (SQLite sekali jalan): POS + pemasukan + pengeluaran + tagihan
di hari ini/kemarin/2 hari lalu/10 hari lalu pada dua tenant. Diuji lewat
service build_practical_finance_report dan HTTP:
- rentang kustom [H-2, H-1] memfilter revenue/expense/details/chart persis,
- periode today lama tidak berubah (regresi),
- validasi aman: terbalik / hanya satu tanggal / custom tanpa tanggal /
  >366 hari -> HTTP 422, service ValueError,
- ekspor PDF ikut memakai rentang kustom,
- isolasi tenant_id ketat.
"""

import sys
import tempfile
import uuid
from datetime import date, datetime, time, timedelta, timezone
from decimal import Decimal
from pathlib import Path
from typing import Dict

from dotenv import load_dotenv
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import Session, sessionmaker

BACKEND_DIR = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(BACKEND_DIR))
load_dotenv(BACKEND_DIR / ".env")

import app.core.database as db_mod  # noqa: E402
import app.core.init_db as init_db_mod  # noqa: E402
from app.main import app  # noqa: E402
from app.models.branch import Branch  # noqa: E402
from app.models.core_operations import (  # noqa: E402
    OperationalExpense,
    OperationalIncome,
    SalesTransaction,
)
from app.models.customer_invoice import CustomerInvoice, CustomerInvoicePayment  # noqa: E402
from app.models.customer_recurring import Customer  # noqa: E402
from app.models.tenant import Tenant  # noqa: E402
from app.models.user import User  # noqa: E402
from app.services.practical_finance_service import (  # noqa: E402
    WIB_TZ,
    build_practical_finance_report,
)
from app.services.security_utils import hash_password  # noqa: E402

D = Decimal


def _dec(value) -> Decimal:
    return Decimal(str(value))


def _login(client: TestClient, identifier: str, pin: str) -> Dict[str, str]:
    res = client.post("/api/v1/auth/login", json={"identifier": identifier, "pin": pin})
    assert res.status_code == 200, "Login gagal (%s): %s %s" % (identifier, res.status_code, res.text)
    csrf = client.cookies.get("XSRF-TOKEN") or ""
    assert csrf, "Cookie XSRF-TOKEN tidak ditemukan."
    return {"X-CSRF-Token": csrf}


def _sale_dt(day: date) -> datetime:
    return (
        datetime.combine(day, time(10, 0), tzinfo=WIB_TZ)
        .astimezone(timezone.utc)
        .replace(tzinfo=None)
    )


def _seed_tenant(db: Session, tag: str, suffix: str) -> Dict[str, object]:
    now_utc = datetime.now(timezone.utc)
    tenant = Tenant(
        name="Outlet Uji 124 %s" % suffix,
        slug="uji-124-%s-%s" % (suffix, tag),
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
        tenant_id=tenant.public_id,
        name="Cabang Utama Uji 124",
        is_main=True,
        is_active=True,
    )
    db.add(branch)
    db.flush()
    pin_hash = hash_password("191333")
    owner = User(
        public_id=str(uuid.uuid4()),
        tenant_id=tenant.public_id,
        branch_id=branch.public_id,
        full_name="Owner Uji 124",
        identifier="owner-%s-124-%s@niatra.local" % (suffix, tag),
        email="owner-%s-124-%s@niatra.local" % (suffix, tag),
        password_hash=pin_hash,
        pin_hash=pin_hash,
        role="owner",
        is_active=True,
    )
    db.add(owner)
    db.flush()
    return {"tenant": tenant, "branch": branch, "owner": owner}


def _add_sale(db, tenant_id, branch_id, day, invoice_no, amount, hpp, client_req):
    db.add(
        SalesTransaction(
            tenant_id=tenant_id,
            branch_id=branch_id,
            client_request_id=client_req,
            invoice_number=invoice_no,
            sale_date=_sale_dt(day),
            customer_name="Umum",
            subtotal_sales=D(amount),
            dpp_amount=D(amount),
            grand_total=D(amount),
            total_hpp=D(hpp),
            paid_amount=D(amount),
            remaining_debt=D("0.00"),
            transaction_kind="sale",
            payment_status="paid",
        )
    )


def _run_suite() -> int:
    db_mod.Base.metadata.create_all(bind=db_mod.engine)

    today_wib = datetime.now(WIB_TZ).date()
    h1 = today_wib - timedelta(days=1)
    h2 = today_wib - timedelta(days=2)
    h10 = today_wib - timedelta(days=10)
    tag = uuid.uuid4().hex[:8]

    with db_mod.SessionLocal() as db:
        t1 = _seed_tenant(db, tag, "t1")
        t2 = _seed_tenant(db, tag, "t2")
        tenant1 = t1["tenant"]
        branch1 = t1["branch"]
        tenant2 = t2["tenant"]
        branch2 = t2["branch"]
        assert isinstance(tenant1, Tenant) and isinstance(branch1, Branch)

        customer = Customer(
            tenant_id=tenant1.public_id,
            branch_id=branch1.public_id,
            name="Pelanggan Uji 124",
            normalized_name="pelanggan uji 124",
            whatsapp="081200000124",
            is_active=True,
        )
        db.add(customer)
        db.flush()

        _add_sale(db, tenant1.public_id, branch1.public_id, today_wib, "POS-TODAY-124", "100000.00", "40000.00", "sale-today-%s" % tag)
        _add_sale(db, tenant1.public_id, branch1.public_id, h1, "POS-YDAY-124", "50000.00", "20000.00", "sale-yday-%s" % tag)
        _add_sale(db, tenant1.public_id, branch1.public_id, h2, "POS-RANGE-124", "10000.00", "4000.00", "sale-range-%s" % tag)
        _add_sale(db, tenant1.public_id, branch1.public_id, h10, "POS-OLD-124", "777000.00", "300000.00", "sale-old-%s" % tag)

        for day, amount in ((today_wib, "20000.00"), (h1, "30000.00"), (h10, "999000.00")):
            db.add(
                OperationalIncome(
                    tenant_id=tenant1.public_id,
                    branch_id=branch1.public_id,
                    income_date=day,
                    category_account_code="4103",
                    title="Pemasukan uji",
                    amount=D(amount),
                )
            )
        for day, amount in (
            (today_wib, "15000.00"),
            (h1, "7000.00"),
            (h2, "5000.00"),
            (h10, "888000.00"),
        ):
            db.add(
                OperationalExpense(
                    tenant_id=tenant1.public_id,
                    branch_id=branch1.public_id,
                    expense_date=day,
                    category_account_code="6101",
                    title="Pengeluaran uji",
                    amount=D(amount),
                )
            )

        inv_yday = CustomerInvoice(
            tenant_id=tenant1.public_id,
            branch_id=branch1.public_id,
            invoice_no="INV-YDAY-124",
            customer_id=customer.id,
            invoice_date=h1,
            billing_mode="one_time",
            total_amount=D("40000.00"),
            paid_amount=D("40000.00"),
            remaining_amount=D("0.00"),
            status="paid",
        )
        db.add(inv_yday)
        db.flush()
        db.add(
            CustomerInvoicePayment(
                tenant_id=tenant1.public_id,
                branch_id=branch1.public_id,
                invoice_id=inv_yday.id,
                customer_id=customer.id,
                payment_date=h1,
                amount_received=D("40000.00"),
                applied_amount=D("40000.00"),
                payment_method="cash",
            )
        )

        _add_sale(db, tenant2.public_id, branch2.public_id, h1, "POS-T2-124", "12345.00", "5000.00", "sale-t2-%s" % tag)
        db.commit()

        t1_public = tenant1.public_id
        t2_public = tenant2.public_id
        owner1_identifier = t1["owner"].identifier  # type: ignore[attr-defined]
        owner2_identifier = t2["owner"].identifier  # type: ignore[attr-defined]

    range_from = h2.isoformat()
    range_to = h1.isoformat()

    with db_mod.SessionLocal() as db:
        # Rentang kustom [H-2, H-1]: POS 10.000+50.000, tagihan 40.000, pemasukan 30.000
        custom = build_practical_finance_report(
            db, t1_public, period="today", reference_date=today_wib,
            date_from=h2, date_to=h1,
        )
        assert custom.period == "custom", custom.period
        assert custom.start_date == h2 and custom.end_date == h1
        assert "Rentang Pilihan" in custom.period_label, custom.period_label
        assert _dec(custom.revenue_total) == D("130000.00"), custom.revenue_total
        assert _dec(custom.expense_total) == D("12000.00"), custom.expense_total
        chart_dates = [pt.date for pt in custom.chart_series]
        assert chart_dates == [h2, h1], chart_dates
        revenue_card = next(c for c in custom.cards if c.key == "revenue")
        detail_labels = " | ".join(d.label for d in revenue_card.details)
        assert "POS-YDAY-124" in detail_labels, detail_labels
        assert "POS-RANGE-124" in detail_labels, detail_labels
        assert "INV-YDAY-124" in detail_labels, detail_labels
        assert "POS-TODAY-124" not in detail_labels
        assert "POS-OLD-124" not in detail_labels

        # Regresi periode today lama tidak berubah
        today_rep = build_practical_finance_report(
            db, t1_public, period="today", reference_date=today_wib
        )
        assert today_rep.period == "today"
        assert today_rep.start_date == today_wib and today_rep.end_date == today_wib
        assert _dec(today_rep.revenue_total) == D("120000.00"), today_rep.revenue_total
        assert _dec(today_rep.expense_total) == D("15000.00"), today_rep.expense_total

        # Service menolak rentang terbalik secara eksplisit
        raised = False
        try:
            build_practical_finance_report(
                db, t1_public, period="today", date_from=today_wib, date_to=h1
            )
        except ValueError:
            raised = True
        assert raised, "Rentang terbalik wajib ValueError di service"

        # Isolasi tenant: rentang yang sama untuk tenant-2 hanya miliknya
        custom2 = build_practical_finance_report(
            db, t2_public, period="today", date_from=h2, date_to=h1
        )
        assert _dec(custom2.revenue_total) == D("12345.00"), custom2.revenue_total

    # HTTP: endpoint report + validasi 422 + PDF ikut rentang
    client1 = TestClient(app)
    _login(client1, owner1_identifier, "191333")
    http_custom = client1.get(
        "/api/v1/reports/practical?period=custom&date_from=%s&date_to=%s" % (range_from, range_to)
    )
    assert http_custom.status_code == 200, http_custom.text
    body = http_custom.json()
    assert body["period"] == "custom"
    assert body["start_date"] == range_from and body["end_date"] == range_to
    assert _dec(body["revenue_total"]) == D("130000.00"), body["revenue_total"]
    assert _dec(body["expense_total"]) == D("12000.00")

    http_today = client1.get("/api/v1/reports/practical?period=today")
    assert http_today.status_code == 200, http_today.text
    assert _dec(http_today.json()["revenue_total"]) == D("120000.00")

    inv_range = client1.get(
        "/api/v1/reports/practical?period=custom&date_from=%s&date_to=%s"
        % (today_wib.isoformat(), h1.isoformat())
    )
    assert inv_range.status_code == 422, inv_range.text

    only_from = client1.get(
        "/api/v1/reports/practical?period=custom&date_from=%s" % range_from
    )
    assert only_from.status_code == 422, only_from.text

    no_dates = client1.get("/api/v1/reports/practical?period=custom")
    assert no_dates.status_code == 422, no_dates.text

    too_long = client1.get(
        "/api/v1/reports/practical?period=custom&date_from=%s&date_to=%s"
        % ((today_wib - timedelta(days=400)).isoformat(), today_wib.isoformat())
    )
    assert too_long.status_code == 422, too_long.text

    pdf_res = client1.get(
        "/api/v1/reports/practical/export-pdf?period=custom&date_from=%s&date_to=%s"
        % (range_from, range_to)
    )
    assert pdf_res.status_code == 200, pdf_res.text[:500]
    assert pdf_res.headers.get("content-type", "").startswith("application/pdf")
    assert pdf_res.content[:4] == b"%PDF", pdf_res.content[:20]

    pdf_bad = client1.get(
        "/api/v1/reports/practical/export-pdf?period=custom&date_from=%s&date_to=%s"
        % (today_wib.isoformat(), h1.isoformat())
    )
    assert pdf_bad.status_code == 422, pdf_bad.text[:300]

    client2 = TestClient(app)
    _login(client2, owner2_identifier, "191333")
    http2 = client2.get(
        "/api/v1/reports/practical?period=custom&date_from=%s&date_to=%s" % (range_from, range_to)
    )
    assert http2.status_code == 200, http2.text
    assert _dec(http2.json()["revenue_total"]) == D("12345.00")

    anon = TestClient(app)
    assert anon.get("/api/v1/reports/practical").status_code == 401

    print("VERIFY_TASK_124=ALL_PASS DB_MODE=sqlite RANGE=%s..%s" % (range_from, range_to))
    return 0


def main() -> int:
    with tempfile.TemporaryDirectory() as tmpdir:
        db_file = Path(tmpdir) / "test_task_124.sqlite3"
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
