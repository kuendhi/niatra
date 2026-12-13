"""Verifikasi TASK_123: rincian per sumber (POS/Wizard/Kuitansi-Tagihan) + rekap gabungan.

Pemetaan sumber berdasarkan tabel sumber data (data historis tidak punya kolom
channel): POS=SalesTransaction non-retur, Wizard=OperationalIncome/Expense harian,
Invoice=CustomerInvoice + RecurringInvoice. Diuji: bucket hari ini, jumlah bucket
== total gabungan (anti-dobel), rekap minggu berjalan Senin WIB-hari ini termasuk
probe Senin dan eksklusi Minggu pekan lalu, isolasi tenant, via service + HTTP.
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
    InventoryMovement,
    OperationalExpense,
    OperationalIncome,
    SalesTransaction,
)
from app.models.customer_invoice import CustomerInvoice, CustomerInvoicePayment  # noqa: E402
from app.models.customer_recurring import (  # noqa: E402
    Customer,
    RecurringInvoice,
    RecurringSchedule,
)
from app.models.pond_warehouse import PondWarehouse  # noqa: E402
from app.models.tenant import Tenant  # noqa: E402
from app.models.user import User  # noqa: E402
from app.services.dashboard_service import WIB_TZ, build_owner_dashboard_summary  # noqa: E402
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


def _seed_tenant(db: Session, tag: str, suffix: str) -> Dict[str, object]:
    now_utc = datetime.now(timezone.utc)
    tenant = Tenant(
        name="Outlet Uji 123 %s" % suffix,
        slug="uji-123-%s-%s" % (suffix, tag),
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
        name="Cabang Utama Uji 123",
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
        full_name="Owner Uji 123",
        identifier="owner-%s-123-%s@niatra.local" % (suffix, tag),
        email="owner-%s-123-%s@niatra.local" % (suffix, tag),
        password_hash=pin_hash,
        pin_hash=pin_hash,
        role="owner",
        is_active=True,
    )
    db.add(owner)
    db.flush()
    return {"tenant": tenant, "branch": branch, "owner": owner}


def _sale_dt(day: date) -> datetime:
    return (
        datetime.combine(day, time(10, 0), tzinfo=WIB_TZ)
        .astimezone(timezone.utc)
        .replace(tzinfo=None)
    )


def _run_suite() -> int:
    db_mod.Base.metadata.create_all(bind=db_mod.engine)

    today_wib = datetime.now(WIB_TZ).date()
    week_start = today_wib - timedelta(days=today_wib.weekday())
    prev_sunday = week_start - timedelta(days=1)
    probe_before_today = week_start < today_wib
    tag = uuid.uuid4().hex[:8]

    with db_mod.SessionLocal() as db:
        t1 = _seed_tenant(db, tag, "t1")
        t2 = _seed_tenant(db, tag, "t2")
        tenant1 = t1["tenant"]
        branch1 = t1["branch"]
        tenant2 = t2["tenant"]
        branch2 = t2["branch"]
        assert isinstance(tenant1, Tenant) and isinstance(branch1, Branch)

        warehouse = PondWarehouse(
            tenant_id=tenant1.public_id,
            branch_id=branch1.public_id,
            name="Gudang Uji 123",
            type="GUDANG",
            is_default_warehouse=True,
        )
        db.add(warehouse)
        customer = Customer(
            tenant_id=tenant1.public_id,
            branch_id=branch1.public_id,
            name="Pelanggan Uji 123",
            normalized_name="pelanggan uji 123",
            whatsapp="081200000123",
            is_active=True,
        )
        db.add(customer)
        db.flush()

        # POS hari ini 1.000.000 (HPP 400.000, dibayar 600.000, sisa 400.000) + retur dikecualikan
        db.add(
            SalesTransaction(
                tenant_id=tenant1.public_id,
                branch_id=branch1.public_id,
                client_request_id="sale-t1-123-%s" % tag,
                invoice_number="POS-T1-123",
                sale_date=_sale_dt(today_wib),
                customer_id=customer.id,
                customer_name="Pelanggan Uji 123",
                subtotal_sales=D("1000000.00"),
                dpp_amount=D("1000000.00"),
                grand_total=D("1000000.00"),
                total_hpp=D("400000.00"),
                paid_amount=D("600000.00"),
                remaining_debt=D("400000.00"),
                transaction_kind="sale",
                payment_status="partial",
            )
        )
        db.add(
            SalesTransaction(
                tenant_id=tenant1.public_id,
                branch_id=branch1.public_id,
                client_request_id="retur-t1-123-%s" % tag,
                invoice_number="POS-T1-RETUR-123",
                sale_date=_sale_dt(today_wib),
                customer_name="Umum",
                subtotal_sales=D("999999.00"),
                dpp_amount=D("999999.00"),
                grand_total=D("999999.00"),
                total_hpp=D("999999.00"),
                paid_amount=D("999999.00"),
                remaining_debt=D("0.00"),
                transaction_kind="return",
                payment_status="paid",
            )
        )
        # POS Minggu pekan lalu 33.000: masuk seri 7 hari, WAJIB keluar dari rekap minggu berjalan
        db.add(
            SalesTransaction(
                tenant_id=tenant1.public_id,
                branch_id=branch1.public_id,
                client_request_id="sale-prevweek-%s" % tag,
                invoice_number="POS-T1-123-PREV",
                sale_date=_sale_dt(prev_sunday),
                customer_name="Umum",
                subtotal_sales=D("33000.00"),
                dpp_amount=D("33000.00"),
                grand_total=D("33000.00"),
                total_hpp=D("10000.00"),
                paid_amount=D("33000.00"),
                remaining_debt=D("0.00"),
                transaction_kind="sale",
                payment_status="paid",
            )
        )
        if probe_before_today:
            # Probe hari Senin minggu berjalan: POS 70.000 (masuk minggu ini, bukan hari ini)
            db.add(
                SalesTransaction(
                    tenant_id=tenant1.public_id,
                    branch_id=branch1.public_id,
                    client_request_id="sale-monday-%s" % tag,
                    invoice_number="POS-T1-123-MON",
                    sale_date=_sale_dt(week_start),
                    customer_name="Umum",
                    subtotal_sales=D("70000.00"),
                    dpp_amount=D("70000.00"),
                    grand_total=D("70000.00"),
                    total_hpp=D("20000.00"),
                    paid_amount=D("70000.00"),
                    remaining_debt=D("0.00"),
                    transaction_kind="sale",
                    payment_status="paid",
                )
            )
            db.add(
                OperationalExpense(
                    tenant_id=tenant1.public_id,
                    branch_id=branch1.public_id,
                    expense_date=week_start,
                    category_account_code="6101",
                    title="Pengeluaran Senin",
                    amount=D("10000.00"),
                )
            )
            db.add(
                CustomerInvoice(
                    tenant_id=tenant1.public_id,
                    branch_id=branch1.public_id,
                    invoice_no="INV-MON-123",
                    customer_id=customer.id,
                    invoice_date=week_start,
                    billing_mode="one_time",
                    total_amount=D("20000.00"),
                    paid_amount=D("0.00"),
                    remaining_amount=D("20000.00"),
                    status="unpaid",
                )
            )

        # Wizard/operasional hari ini: pemasukan 200.000 (modal 3101 dikecualikan),
        # pengeluaran 150.000 (titipan 2103 dikecualikan)
        db.add(
            OperationalIncome(
                tenant_id=tenant1.public_id,
                branch_id=branch1.public_id,
                income_date=today_wib,
                category_account_code="4103",
                title="Jasa kolam hari ini",
                amount=D("200000.00"),
            )
        )
        db.add(
            OperationalIncome(
                tenant_id=tenant1.public_id,
                branch_id=branch1.public_id,
                income_date=today_wib,
                category_account_code="3101",
                title="Tambah modal pemilik",
                amount=D("777777.00"),
            )
        )
        db.add(
            OperationalExpense(
                tenant_id=tenant1.public_id,
                branch_id=branch1.public_id,
                expense_date=today_wib,
                category_account_code="6101",
                title="Pakan hari ini",
                amount=D("150000.00"),
            )
        )
        db.add(
            OperationalExpense(
                tenant_id=tenant1.public_id,
                branch_id=branch1.public_id,
                expense_date=today_wib,
                category_account_code="2103",
                title="Titipan ongkir",
                amount=D("888888.00"),
            )
        )

        # RecurringInvoice keuangan hari ini: pemasukan 300.000, pengeluaran 120.000
        sched_inc = RecurringSchedule(
            tenant_id=tenant1.public_id,
            branch_id=branch1.public_id,
            schedule_type="income",
            title="Sewa kolam rutin",
            category_account_code="4103",
            amount=D("300000.00"),
            billing_cycle="monthly",
            billing_day=1,
            due_days=7,
            start_date=today_wib - timedelta(days=30),
            next_run_date=today_wib,
            is_active=True,
        )
        sched_exp = RecurringSchedule(
            tenant_id=tenant1.public_id,
            branch_id=branch1.public_id,
            schedule_type="expense",
            title="Listrik rutin",
            category_account_code="6101",
            amount=D("120000.00"),
            billing_cycle="monthly",
            billing_day=1,
            due_days=7,
            start_date=today_wib - timedelta(days=30),
            next_run_date=today_wib,
            is_active=True,
        )
        db.add_all([sched_inc, sched_exp])
        db.flush()
        db.add(
            RecurringInvoice(
                tenant_id=tenant1.public_id,
                branch_id=branch1.public_id,
                schedule_id=sched_inc.id,
                invoice_type="income",
                invoice_number="REC-INC-123",
                period_key="2026-123-inc",
                period_label="Bulan ini",
                counterparty_name="Pelanggan Uji 123",
                title="Sewa kolam rutin",
                category_account_code="4103",
                issue_date=today_wib,
                due_date=today_wib + timedelta(days=7),
                subtotal_amount=D("300000.00"),
                grand_total=D("300000.00"),
                status="unpaid",
            )
        )
        db.add(
            RecurringInvoice(
                tenant_id=tenant1.public_id,
                branch_id=branch1.public_id,
                schedule_id=sched_exp.id,
                invoice_type="expense",
                invoice_number="REC-EXP-123",
                period_key="2026-123-exp",
                period_label="Bulan ini",
                counterparty_name="PLN",
                title="Listrik rutin",
                category_account_code="6101",
                issue_date=today_wib,
                due_date=today_wib + timedelta(days=7),
                subtotal_amount=D("120000.00"),
                grand_total=D("120000.00"),
                status="unpaid",
            )
        )

        # Tagihan pelanggan hari ini: sekali bayar lunas 500.000 + rutin 250.000 (dibayar 100.000)
        inv_once = CustomerInvoice(
            tenant_id=tenant1.public_id,
            branch_id=branch1.public_id,
            invoice_no="INV-ONCE-123",
            customer_id=customer.id,
            invoice_date=today_wib,
            billing_mode="one_time",
            total_amount=D("500000.00"),
            paid_amount=D("500000.00"),
            remaining_amount=D("0.00"),
            status="paid",
        )
        inv_recur = CustomerInvoice(
            tenant_id=tenant1.public_id,
            branch_id=branch1.public_id,
            invoice_no="INV-RECUR-123",
            customer_id=customer.id,
            invoice_date=today_wib,
            billing_mode="recurring",
            recurring_frequency="monthly",
            total_amount=D("250000.00"),
            paid_amount=D("100000.00"),
            remaining_amount=D("150000.00"),
            status="partial",
        )
        db.add_all([inv_once, inv_recur])
        db.flush()
        db.add(
            CustomerInvoicePayment(
                tenant_id=tenant1.public_id,
                branch_id=branch1.public_id,
                invoice_id=inv_once.id,
                customer_id=customer.id,
                payment_date=today_wib,
                amount_received=D("500000.00"),
                applied_amount=D("500000.00"),
                payment_method="cash",
            )
        )
        db.add(
            CustomerInvoicePayment(
                tenant_id=tenant1.public_id,
                branch_id=branch1.public_id,
                invoice_id=inv_recur.id,
                customer_id=customer.id,
                payment_date=today_wib,
                amount_received=D("100000.00"),
                applied_amount=D("100000.00"),
                payment_method="cash",
            )
        )
        db.add(
            InventoryMovement(
                tenant_id=tenant1.public_id,
                branch_id=branch1.public_id,
                warehouse_id=warehouse.id,
                item_name="Koi Uji 123",
                movement_type="sale_out",
                qty=1,
                unit_cost=D("40000.00"),
                total_cost=D("40000.00"),
                reference_type="customer_invoice",
                reference_id=inv_recur.public_id,
                source_module="warehouse",
            )
        )

        # Tenant kedua: POS hari ini 5.000 saja (isolasi)
        db.add(
            SalesTransaction(
                tenant_id=tenant2.public_id,
                branch_id=branch2.public_id,
                client_request_id="sale-t2-123-%s" % tag,
                invoice_number="POS-T2-123",
                sale_date=_sale_dt(today_wib),
                customer_name="Umum",
                subtotal_sales=D("5000.00"),
                dpp_amount=D("5000.00"),
                grand_total=D("5000.00"),
                total_hpp=D("1000.00"),
                paid_amount=D("5000.00"),
                remaining_debt=D("0.00"),
                transaction_kind="sale",
                payment_status="paid",
            )
        )
        db.commit()

        t1_public = tenant1.public_id
        t2_public = tenant2.public_id
        owner1_identifier = t1["owner"].identifier  # type: ignore[attr-defined]
        owner2_identifier = t2["owner"].identifier  # type: ignore[attr-defined]

    mon_pos = D("70000.00") if probe_before_today else D("0.00")
    mon_wiz_exp = D("10000.00") if probe_before_today else D("0.00")
    mon_inv = D("20000.00") if probe_before_today else D("0.00")

    with db_mod.SessionLocal() as db:
        s1 = build_owner_dashboard_summary(db, t1_public, reference_date=today_wib)

        # Bucket hari ini per sumber
        assert _dec(s1.today_income_pos) == D("1000000.00"), s1.today_income_pos
        assert _dec(s1.today_income_wizard) == D("200000.00"), s1.today_income_wizard
        assert _dec(s1.today_income_invoice) == D("1050000.00"), s1.today_income_invoice
        assert _dec(s1.today_expense_pos) == D("0.00")
        assert _dec(s1.today_expense_wizard) == D("150000.00"), s1.today_expense_wizard
        assert _dec(s1.today_expense_invoice) == D("120000.00"), s1.today_expense_invoice

        # Anti-dobel: total gabungan hari ini persis TASK_122 dan sama dengan jumlah bucket
        assert _dec(s1.today_income_total) == D("2250000.00")
        assert _dec(s1.today_expense_total) == D("270000.00")
        assert _dec(s1.today_income_pos) + _dec(s1.today_income_wizard) + _dec(s1.today_income_invoice) == _dec(s1.today_income_total)
        assert _dec(s1.today_expense_pos) + _dec(s1.today_expense_wizard) + _dec(s1.today_expense_invoice) == _dec(s1.today_expense_total)
        assert _dec(s1.today_cash_inflow) == D("1400000.00")

        # Rekap minggu berjalan (Senin WIB-hari ini)
        assert s1.week_start_date == week_start, (s1.week_start_date, week_start)
        assert _dec(s1.week_income_pos) == D("1000000.00") + mon_pos, s1.week_income_pos
        assert _dec(s1.week_income_wizard) == D("200000.00"), s1.week_income_wizard
        assert _dec(s1.week_income_invoice) == D("1050000.00") + mon_inv, s1.week_income_invoice
        assert _dec(s1.week_expense_pos) == D("0.00")
        assert _dec(s1.week_expense_wizard) == D("150000.00") + mon_wiz_exp, s1.week_expense_wizard
        assert _dec(s1.week_expense_invoice) == D("120000.00")
        assert _dec(s1.week_income_total) == _dec(s1.week_income_pos) + _dec(s1.week_income_wizard) + _dec(s1.week_income_invoice)
        assert _dec(s1.week_expense_total) == _dec(s1.week_expense_pos) + _dec(s1.week_expense_wizard) + _dec(s1.week_expense_invoice)
        assert _dec(s1.week_income_total) == D("2250000.00") + mon_pos + mon_inv
        assert _dec(s1.week_expense_total) == D("270000.00") + mon_wiz_exp
        # Sisa tagihan: rutin hari ini 150.000 + probe Senin 20.000 bila ada
        assert _dec(s1.invoice_receivables_total) == D("150000.00") + mon_inv

        s2 = build_owner_dashboard_summary(db, t2_public, reference_date=today_wib)
        assert _dec(s2.today_income_pos) == D("5000.00")
        assert _dec(s2.today_income_wizard) == D("0.00")
        assert _dec(s2.today_income_invoice) == D("0.00")
        assert _dec(s2.week_income_total) == D("5000.00")
        assert _dec(s2.week_expense_total) == D("0.00")

    client1 = TestClient(app)
    _login(client1, owner1_identifier, "191333")
    http1 = client1.get("/api/v1/dashboard/owner-summary")
    assert http1.status_code == 200, http1.text
    body1 = http1.json()
    assert _dec(body1["today_income_pos"]) == D("1000000.00")
    assert _dec(body1["today_income_invoice"]) == D("1050000.00")
    assert _dec(body1["today_expense_invoice"]) == D("120000.00")
    assert body1["week_start_date"] == week_start.isoformat()
    assert _dec(body1["week_income_total"]) == D("2250000.00") + mon_pos + mon_inv
    assert _dec(body1["week_expense_total"]) == D("270000.00") + mon_wiz_exp

    client2 = TestClient(app)
    _login(client2, owner2_identifier, "191333")
    http2 = client2.get("/api/v1/dashboard/owner-summary")
    assert http2.status_code == 200, http2.text
    assert _dec(http2.json()["today_income_pos"]) == D("5000.00")
    assert _dec(http2.json()["week_income_total"]) == D("5000.00")

    anon = TestClient(app)
    assert anon.get("/api/v1/dashboard/owner-summary").status_code == 401

    print(
        "VERIFY_TASK_123=ALL_PASS DB_MODE=sqlite WEEK_START=%s PROBE_BEFORE=%s"
        % (week_start.isoformat(), probe_before_today)
    )
    return 0


def main() -> int:
    with tempfile.TemporaryDirectory() as tmpdir:
        db_file = Path(tmpdir) / "test_task_123.sqlite3"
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
