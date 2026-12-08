import re
import sys
import uuid
import zlib
from datetime import date, datetime, timedelta, timezone
from decimal import Decimal
from pathlib import Path
from typing import Dict, List

from dotenv import load_dotenv
from fastapi.testclient import TestClient
from sqlalchemy import delete, select, text

BACKEND_DIR = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(BACKEND_DIR))
load_dotenv(BACKEND_DIR / ".env")

from app.core.database import SessionLocal  # noqa: E402
from app.core.init_db import init_db  # noqa: E402
from app.main import app  # noqa: E402
from app.models.accounting import ChartOfAccount, JournalEntry, JournalLine  # noqa: E402
from app.models.audit_log import AuditLog  # noqa: E402
from app.models.branch import Branch  # noqa: E402
from app.models.core_operations import (  # noqa: E402
    OperationalExpense,
    ReceivablePayment,
    SalesItem,
    SalesTransaction,
)
from app.models.master_item import MasterItem  # noqa: E402
from app.models.pond_warehouse import PondWarehouse  # noqa: E402
from app.models.refresh_token import RefreshToken  # noqa: E402
from app.models.stock_opname import StockOpnameItem, StockOpnameSession  # noqa: E402
from app.models.tenant import Tenant  # noqa: E402
from app.models.tenant_entitlement import (  # noqa: E402
    TenantAddon,
    TenantRole,
    TenantRolePermission,
)
from app.models.tenant_setting import TenantSetting  # noqa: E402
from app.models.user import User  # noqa: E402
from app.services.accounting_service import ensure_tenant_coa  # noqa: E402
from app.services.entitlement_service import ensure_default_roles, ensure_tenant_addons  # noqa: E402
from app.services.inventory_service import get_or_create_default_warehouse  # noqa: E402
from app.services.master_item_import_service import normalize_item_name  # noqa: E402
from app.services.security_utils import hash_password, utcnow  # noqa: E402

WIB_TZ = timezone(timedelta(hours=7))


def _login_and_csrf(client: TestClient, identifier: str, pin: str) -> Dict[str, str]:
    res = client.post("/api/v1/auth/login", json={"identifier": identifier, "pin": pin})
    assert res.status_code == 200, f"Login gagal ({identifier}): {res.status_code} {res.text}"
    csrf = client.cookies.get("XSRF-TOKEN") or ""
    assert csrf, "Cookie XSRF-TOKEN tidak ditemukan."
    return {"X-CSRF-Token": csrf}


def _extract_pdf_text(pdf_bytes: bytes) -> str:
    chunks: List[str] = []
    for match in re.finditer(rb"stream\r?\n(.*?)\r?\nendstream", pdf_bytes, re.DOTALL):
        raw = match.group(1)
        try:
            decoded = zlib.decompress(raw).decode("latin-1", errors="ignore")
        except zlib.error:
            decoded = raw.decode("latin-1", errors="ignore")
        chunks.append(decoded)
    return "\n".join(chunks)


def _cleanup_tenant(db, tid: str) -> None:
    db.execute(delete(StockOpnameItem).where(StockOpnameItem.tenant_id == tid))
    db.execute(delete(StockOpnameSession).where(StockOpnameSession.tenant_id == tid))
    db.execute(delete(ReceivablePayment).where(ReceivablePayment.tenant_id == tid))
    db.execute(delete(SalesItem).where(SalesItem.tenant_id == tid))
    db.execute(delete(SalesTransaction).where(SalesTransaction.tenant_id == tid))
    db.execute(delete(OperationalExpense).where(OperationalExpense.tenant_id == tid))
    db.execute(text("DELETE FROM inventory_movements WHERE tenant_id = :tid"), {"tid": tid})
    db.execute(delete(MasterItem).where(MasterItem.tenant_id == tid))
    db.execute(delete(JournalLine).where(JournalLine.tenant_id == tid))
    db.execute(delete(JournalEntry).where(JournalEntry.tenant_id == tid))
    db.execute(delete(ChartOfAccount).where(ChartOfAccount.tenant_id == tid))
    db.execute(delete(AuditLog).where(AuditLog.tenant_id == tid))
    uids = db.execute(select(User.id).where(User.tenant_id == tid)).scalars().all()
    if uids:
        db.execute(delete(RefreshToken).where(RefreshToken.user_id.in_(uids)))
    db.execute(delete(TenantSetting).where(TenantSetting.tenant_id == tid))
    db.execute(delete(TenantRolePermission).where(TenantRolePermission.tenant_id == tid))
    db.execute(delete(TenantRole).where(TenantRole.tenant_id == tid))
    db.execute(delete(TenantAddon).where(TenantAddon.tenant_id == tid))
    db.execute(delete(PondWarehouse).where(PondWarehouse.tenant_id == tid))
    db.execute(delete(User).where(User.tenant_id == tid))
    db.execute(delete(Branch).where(Branch.tenant_id == tid))
    db.execute(delete(Tenant).where(Tenant.public_id == tid))


def main() -> int:
    init_db()
    tag = uuid.uuid4().hex[:8]
    owner_a_id = f"own91a-a-{tag}@test.local"
    staff_a_id = f"stf91a-a-{tag}@test.local"
    owner_b_id = f"own91a-b-{tag}@test.local"
    t_a_pub = f"t91aa-{tag}"
    t_b_pub = f"t91ab-{tag}"
    pin_code = "919111"

    ref_day = date(2026, 12, 8)
    early_month_day = date(2026, 12, 3)

    try:
        with SessionLocal() as db:
            now = utcnow()
            t_a = Tenant(
                public_id=t_a_pub,
                name=f"Farm Niatra 91A {tag}",
                slug=f"farm-niatra-91a-{tag}",
                subscription_plan="PRO",
                subscription_status="AKTIF",
                subscription_start_at=now,
                subscription_expires_at=now + timedelta(days=30),
                max_branches=5,
                is_public_marketplace=False,
            )
            t_b = Tenant(
                public_id=t_b_pub,
                name=f"Farm Pembanding 91A {tag}",
                slug=f"farm-b-91a-{tag}",
                subscription_plan="PRO",
                subscription_status="AKTIF",
                subscription_start_at=now,
                subscription_expires_at=now + timedelta(days=30),
                max_branches=5,
                is_public_marketplace=False,
            )
            db.add_all([t_a, t_b])
            db.flush()

            br_a1 = Branch(tenant_id=t_a_pub, name="Outlet Pusat 91A", is_main=True, is_active=True)
            br_b1 = Branch(tenant_id=t_b_pub, name="Outlet B 91A", is_main=True, is_active=True)
            db.add_all([br_a1, br_b1])
            db.flush()

            ensure_tenant_coa(db, t_a_pub)
            ensure_tenant_coa(db, t_b_pub)
            ensure_default_roles(db, t_a_pub)
            ensure_default_roles(db, t_b_pub)
            ensure_tenant_addons(db, t_a)
            ensure_tenant_addons(db, t_b)
            wh_a1 = get_or_create_default_warehouse(db, t_a_pub, br_a1.public_id)
            get_or_create_default_warehouse(db, t_b_pub, br_b1.public_id)

            staff_role = TenantRole(
                tenant_id=t_a_pub,
                name=f"Keuangan Tanpa HPP {tag}",
                slug=f"keuangan-tanpa-hpp-91a-{tag}",
                is_system_owner=False,
                is_active=True,
            )
            db.add(staff_role)
            db.flush()
            db.add(
                TenantRolePermission(
                    tenant_id=t_a_pub,
                    role_id=staff_role.id,
                    module_code="finance_sak",
                    can_view=True,
                    can_create_edit=False,
                    can_delete=False,
                    can_view_cost=False,
                )
            )

            pin_hash = hash_password(pin_code)
            owner_a = User(
                tenant_id=t_a_pub,
                branch_id=br_a1.public_id,
                identifier=owner_a_id,
                email=owner_a_id,
                password_hash=pin_hash,
                pin_hash=pin_hash,
                full_name="Pemilik Farm 91A",
                role="owner",
                is_active=True,
            )
            staff_a = User(
                tenant_id=t_a_pub,
                branch_id=br_a1.public_id,
                identifier=staff_a_id,
                email=staff_a_id,
                password_hash=pin_hash,
                pin_hash=pin_hash,
                full_name="Staf Keuangan 91A",
                role="staff",
                custom_role_id=staff_role.id,
                is_active=True,
            )
            owner_b = User(
                tenant_id=t_b_pub,
                branch_id=br_b1.public_id,
                identifier=owner_b_id,
                email=owner_b_id,
                password_hash=pin_hash,
                pin_hash=pin_hash,
                full_name="Pemilik B 91A",
                role="owner",
                is_active=True,
            )
            db.add_all([owner_a, staff_a, owner_b])
            db.flush()

            # Stok gudang Rp 300.000 (10 unit x Rp 30.000)
            db.add(
                MasterItem(
                    tenant_id=t_a_pub,
                    branch_id=br_a1.public_id,
                    name=f"Pelet Stok 91A {tag}",
                    normalized_name=normalize_item_name(f"Pelet Stok 91A {tag}")[1],
                    category="Pakan",
                    unit_label="sak",
                    default_cost_price=Decimal("30000.00"),
                    default_sell_price=Decimal("45000.00"),
                    default_stock_qty=10,
                    source_tag="manual",
                    is_active=True,
                )
            )

            # Data hari ini (2026-12-08 10:00 WIB -> 03:00 UTC)
            ref_dt_utc = datetime(2026, 12, 8, 3, 0, 0, tzinfo=timezone.utc)
            # 1) Nota Cash Rp 150.000 (HPP 90.000 -> untung kotor +60.000)
            s1 = SalesTransaction(
                tenant_id=t_a_pub,
                branch_id=br_a1.public_id,
                client_request_id=str(uuid.uuid4()),
                invoice_number=f"INV-91A-1-{tag}",
                sale_date=ref_dt_utc,
                customer_name="Pak Budi",
                subtotal_sales=Decimal("150000.00"),
                discount_amount=Decimal("0.00"),
                dpp_amount=Decimal("150000.00"),
                is_pkp_applied=False,
                tax_percent=Decimal("0.00"),
                tax_amount=Decimal("0.00"),
                grand_total=Decimal("150000.00"),
                total_hpp=Decimal("90000.00"),
                payment_method="cash",
                paid_amount=Decimal("150000.00"),
                remaining_debt=Decimal("0.00"),
                payment_status="paid",
            )
            # 2) Nota Tempo Rp 200.000 (DP awal 50.000, lalu bayar hutang 40.000 hari ini -> paid_amount=90.000, remaining=110.000)
            s2 = SalesTransaction(
                tenant_id=t_a_pub,
                branch_id=br_a1.public_id,
                client_request_id=str(uuid.uuid4()),
                invoice_number=f"INV-91A-2-{tag}",
                sale_date=ref_dt_utc,
                customer_name="Bu Sari",
                subtotal_sales=Decimal("200000.00"),
                discount_amount=Decimal("0.00"),
                dpp_amount=Decimal("200000.00"),
                is_pkp_applied=False,
                tax_percent=Decimal("0.00"),
                tax_amount=Decimal("0.00"),
                grand_total=Decimal("200000.00"),
                total_hpp=Decimal("120000.00"),
                payment_method="tempo",
                paid_amount=Decimal("90000.00"),
                remaining_debt=Decimal("110000.00"),
                payment_status="partial",
            )
            db.add_all([s1, s2])
            db.flush()

            db.add_all([
                SalesItem(
                    tenant_id=t_a_pub,
                    sale_id=s1.id,
                    source_mode="direct",
                    warehouse_id=wh_a1.id,
                    item_name="Kohaku A",
                    qty=1,
                    unit_hpp=Decimal("90000.00"),
                    unit_price=Decimal("150000.00"),
                    subtotal_hpp=Decimal("90000.00"),
                    subtotal_price=Decimal("150000.00"),
                ),
                SalesItem(
                    tenant_id=t_a_pub,
                    sale_id=s2.id,
                    source_mode="direct",
                    warehouse_id=wh_a1.id,
                    item_name="Showa B",
                    qty=1,
                    unit_hpp=Decimal("120000.00"),
                    unit_price=Decimal("200000.00"),
                    subtotal_hpp=Decimal("120000.00"),
                    subtotal_price=Decimal("200000.00"),
                ),
                ReceivablePayment(
                    tenant_id=t_a_pub,
                    branch_id=br_a1.public_id,
                    sale_id=s2.id,
                    client_request_id=str(uuid.uuid4()),
                    payment_date=ref_dt_utc + timedelta(hours=2),
                    amount=Decimal("40000.00"),
                    payment_method="cash",
                    notes="Cicilan Bu Sari",
                ),
                OperationalExpense(
                    tenant_id=t_a_pub,
                    branch_id=br_a1.public_id,
                    client_request_id=str(uuid.uuid4()),
                    expense_date=ref_day,
                    category_account_code="6101",
                    title="Beli Pakan Hari Ini",
                    amount=Decimal("35000.00"),
                    payment_method="cash",
                ),
                # Pengeluaran besar awal bulan (3 Des) untuk membuat Bulan Ini menjadi Rugi Rp 315.000
                OperationalExpense(
                    tenant_id=t_a_pub,
                    branch_id=br_a1.public_id,
                    client_request_id=str(uuid.uuid4()),
                    expense_date=early_month_day,
                    category_account_code="6102",
                    title="Sewa Kolam Bulanan",
                    amount=Decimal("400000.00"),
                    payment_method="cash",
                ),
            ])

            opn = StockOpnameSession(
                tenant_id=t_a_pub,
                branch_id=br_a1.public_id,
                source_module="warehouse",
                opname_date=ref_day,
                status="completed",
                notes="Susut pakan lembab",
                total_discrepancy_value=Decimal("-20000.00"),
                has_unrecorded_hpp=False,
                created_by=owner_a.id,
            )
            db.add(opn)
            db.flush()
            db.add(
                StockOpnameItem(
                    tenant_id=t_a_pub,
                    session_id=opn.id,
                    item_name="Pelet Lembab",
                    system_qty=Decimal("10.00"),
                    physical_qty=Decimal("9.00"),
                    diff_qty=Decimal("-1.00"),
                    unit_cost=Decimal("20000.00"),
                    selling_price=Decimal("30000.00"),
                    diff_value=Decimal("-20000.00"),
                    estimated_profit_loss=Decimal("0.00"),
                    hpp_missing=False,
                    reason="susut",
                )
            )
            db.commit()
            br_a1_pub = br_a1.public_id

        with TestClient(app) as client_a, TestClient(app) as client_staff, TestClient(app) as client_b:
            _login_and_csrf(client_a, owner_a_id, pin_code)
            _login_and_csrf(client_staff, staff_a_id, pin_code)
            _login_and_csrf(client_b, owner_b_id, pin_code)

            # 1. Periode Hari Ini (Untung = 350rb - 210rb HPP - 35rb biaya - 20rb opname = Rp 85.000)
            r_today = client_a.get(f"/api/v1/reports/practical?period=today&reference_date={ref_day}")
            assert r_today.status_code == 200, r_today.text
            dt = r_today.json()
            assert dt["period"] == "today"
            assert Decimal(dt["profit_amount"]) == Decimal("85000.00"), dt
            assert Decimal(dt["loss_amount"]) == Decimal("0.00")
            assert Decimal(dt["revenue_total"]) == Decimal("350000.00")
            assert Decimal(dt["expense_total"]) == Decimal("35000.00")
            assert Decimal(dt["cogs_total"]) == Decimal("210000.00")
            assert Decimal(dt["opname_loss_total"]) == Decimal("20000.00")
            assert Decimal(dt["new_debt_total"]) == Decimal("150000.00")
            assert Decimal(dt["debt_paid_total"]) == Decimal("40000.00")
            assert Decimal(dt["total_remaining_debt"]) == Decimal("110000.00")
            assert Decimal(dt["cash_in_period"]) == Decimal("240000.00")
            assert Decimal(dt["cash_out_period"]) == Decimal("35000.00")
            assert Decimal(dt["inventory_value_total"]) == Decimal("300000.00")
            assert len(dt["cards"]) == 9
            assert all(len(c["reason_summary"]) >= 10 for c in dt["cards"])
            assert len(dt["chart_series"]) == 1

            # 2. Periode Bulan Ini (Rugi = 85.000 - 400.000 sewa kolam = -315.000 -> loss = Rp 315.000)
            r_month = client_a.get(f"/api/v1/reports/practical?period=month&reference_date={ref_day}")
            assert r_month.status_code == 200, r_month.text
            dm = r_month.json()
            assert dm["period"] == "month"
            assert Decimal(dm["profit_amount"]) == Decimal("0.00"), dm
            assert Decimal(dm["loss_amount"]) == Decimal("315000.00"), dm
            assert Decimal(dm["expense_total"]) == Decimal("435000.00")
            assert len(dm["chart_series"]) == 8
            loss_card = next(c for c in dm["cards"] if c["key"] == "loss")
            assert "315.000" in loss_card["reason_summary"]

            # 3. PDF Export berbasis Query Penuh + Grafik (Today & Month)
            pdf_today = client_a.get(f"/api/v1/reports/practical/export-pdf?period=today&reference_date={ref_day}")
            assert pdf_today.status_code == 200, pdf_today.text
            assert pdf_today.content.startswith(b"%PDF-")
            assert "niatra-laporan-praktis-today-" in pdf_today.headers.get("content-disposition", "")
            pdf_t_txt = _extract_pdf_text(pdf_today.content)
            assert "LAPORAN KEUANGAN PRAKTIS" in pdf_t_txt
            assert "Grafik Perbandingan" in pdf_t_txt
            assert "Rp 85.000" in pdf_t_txt

            pdf_month = client_a.get(f"/api/v1/reports/practical/export-pdf?period=month&reference_date={ref_day}")
            assert pdf_month.status_code == 200, pdf_month.text
            assert pdf_month.content.startswith(b"%PDF-")
            pdf_m_txt = _extract_pdf_text(pdf_month.content)
            assert "Rp 315.000" in pdf_m_txt
            assert "Sewa Kolam Bulanan" in pdf_m_txt

            # 4. RBAC HPP Guard untuk staff tanpa can_view_cost
            stf_res = client_staff.get(f"/api/v1/reports/practical?period=today&reference_date={ref_day}")
            assert stf_res.status_code == 200, stf_res.text
            stf_json = stf_res.json()
            assert stf_json["can_view_cost"] is False
            assert stf_json["profit_amount"] is None
            assert stf_json["loss_amount"] is None
            assert stf_json["cogs_total"] is None
            assert stf_json["inventory_value_total"] is None

            stf_pdf = client_staff.get(f"/api/v1/reports/practical/export-pdf?period=today&reference_date={ref_day}")
            assert stf_pdf.status_code == 200
            assert "Terproteksi" in _extract_pdf_text(stf_pdf.content)

            # 5. Isolasi Tenant Mutlak (anti-IDOR lintas tenant & cabang)
            cross_json = client_b.get(f"/api/v1/reports/practical?branch_public_id={br_a1_pub}")
            assert cross_json.status_code == 404, f"Harus 404 lintas tenant, dapat {cross_json.status_code}"

            cross_pdf = client_b.get(f"/api/v1/reports/practical/export-pdf?branch_public_id={br_a1_pub}")
            assert cross_pdf.status_code == 404, f"Harus 404 lintas tenant, dapat {cross_pdf.status_code}"

            own_b = client_b.get(f"/api/v1/reports/practical?period=month&reference_date={ref_day}")
            assert own_b.status_code == 200
            assert Decimal(own_b.json()["revenue_total"]) == Decimal("0.00")

            # Audit log tercatat
            with SessionLocal() as db:
                aud = db.execute(
                    select(AuditLog).where(
                        AuditLog.tenant_id == t_a_pub,
                        AuditLog.action == "PRACTICAL_FINANCE_PDF_EXPORT",
                    )
                ).scalars().first()
                assert aud is not None

        print("ALL TASK_91A CHECKS PASSED!")
        return 0
    finally:
        with SessionLocal() as db:
            _cleanup_tenant(db, t_a_pub)
            _cleanup_tenant(db, t_b_pub)
            db.commit()


if __name__ == "__main__":
    raise SystemExit(main())
