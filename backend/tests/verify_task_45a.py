import re
import sys
import uuid
import zlib
from datetime import datetime, timedelta, timezone
from decimal import Decimal
from pathlib import Path
from typing import Dict

from dotenv import load_dotenv
from fastapi.testclient import TestClient
from sqlalchemy import delete, select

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
    InventoryMovement,
    OperationalExpense,
    OperationalIncome,
    ReceivablePayment,
    SalesItem,
    SalesTransaction,
)
from app.models.customer_invoice import CustomerInvoice, CustomerInvoiceItem  # noqa: E402
from app.models.customer_recurring import Customer, RecurringInvoice, RecurringSchedule  # noqa: E402
from app.models.koi_item import KoiItem  # noqa: E402
from app.models.master_item import MasterItem  # noqa: E402
from app.models.pond_warehouse import PondWarehouse  # noqa: E402
from app.models.refresh_token import RefreshToken  # noqa: E402
from app.models.tenant import Tenant  # noqa: E402
from app.models.tenant_entitlement import (  # noqa: E402
    TenantAddon,
    TenantRole,
    TenantRolePermission,
)
from app.models import TaxRecord  # noqa: E402
from app.models.tenant_setting import TenantSetting  # noqa: E402
from app.models.user import User  # noqa: E402
from app.services.accounting_service import ensure_tenant_coa  # noqa: E402
from app.services.entitlement_service import ensure_default_roles, ensure_tenant_addons  # noqa: E402
from app.services.inventory_service import get_or_create_default_warehouse  # noqa: E402
from app.services.security_utils import hash_password, utcnow  # noqa: E402

_WIB_TZ = timezone(timedelta(hours=7))

ALL_REPORT_TYPES = (
    "profit_loss",
    "balance_sheet",
    "general_ledger",
    "cash_flow",
    "tax_summary",
    "analytics_report",
    "expenses",
    "incomes",
    "receivables",
    "recurring_incomes",
    "recurring_expenses",
)


def _csrf_headers(client: TestClient) -> Dict[str, str]:
    csrf = client.cookies.get("XSRF-TOKEN")
    return {"X-CSRF-Token": csrf} if csrf else {}


def _extract_pdf_text_streams(pdf_bytes: bytes) -> str:
    texts = []
    for match in re.finditer(rb"stream\r?\n(.*?)\r?\nendstream", pdf_bytes, re.DOTALL):
        raw_stream = match.group(1)
        try:
            decompressed = zlib.decompress(raw_stream).decode("latin-1", errors="replace")
        except zlib.error:
            decompressed = raw_stream.decode("latin-1", errors="replace")
        unescaped = (
            decompressed.replace(r"\(", "(")
            .replace(r"\)", ")")
            .replace(r"\\", "\\")
        )
        texts.append(unescaped)
    return "\n".join(texts)


def _cleanup_tenant(tenant_pub: str) -> None:
    if not tenant_pub:
        return
    with SessionLocal() as db:
        uids = db.execute(select(User.id).where(User.tenant_id == tenant_pub)).scalars().all()
        if uids:
            db.execute(delete(RefreshToken).where(RefreshToken.user_id.in_(uids)))
        db.execute(delete(AuditLog).where(AuditLog.tenant_id == tenant_pub))
        db.execute(delete(TaxRecord).where(TaxRecord.tenant_id == tenant_pub))
        db.execute(delete(RecurringInvoice).where(RecurringInvoice.tenant_id == tenant_pub))
        db.execute(delete(RecurringSchedule).where(RecurringSchedule.tenant_id == tenant_pub))
        db.execute(delete(CustomerInvoiceItem).where(CustomerInvoiceItem.tenant_id == tenant_pub))
        db.execute(delete(CustomerInvoice).where(CustomerInvoice.tenant_id == tenant_pub))
        db.execute(delete(ReceivablePayment).where(ReceivablePayment.tenant_id == tenant_pub))
        db.execute(delete(SalesItem).where(SalesItem.tenant_id == tenant_pub))
        db.execute(delete(SalesTransaction).where(SalesTransaction.tenant_id == tenant_pub))
        db.execute(delete(OperationalExpense).where(OperationalExpense.tenant_id == tenant_pub))
        db.execute(delete(OperationalIncome).where(OperationalIncome.tenant_id == tenant_pub))
        db.execute(delete(JournalLine).where(JournalLine.tenant_id == tenant_pub))
        db.execute(delete(JournalEntry).where(JournalEntry.tenant_id == tenant_pub))
        db.execute(delete(InventoryMovement).where(InventoryMovement.tenant_id == tenant_pub))
        db.execute(delete(MasterItem).where(MasterItem.tenant_id == tenant_pub))
        db.execute(delete(KoiItem).where(KoiItem.tenant_id == tenant_pub))
        db.execute(delete(Customer).where(Customer.tenant_id == tenant_pub))
        db.execute(delete(PondWarehouse).where(PondWarehouse.tenant_id == tenant_pub))
        db.execute(delete(TenantSetting).where(TenantSetting.tenant_id == tenant_pub))
        db.execute(delete(TenantRolePermission).where(TenantRolePermission.tenant_id == tenant_pub))
        db.execute(delete(TenantRole).where(TenantRole.tenant_id == tenant_pub))
        db.execute(delete(TenantAddon).where(TenantAddon.tenant_id == tenant_pub))
        db.execute(delete(ChartOfAccount).where(ChartOfAccount.tenant_id == tenant_pub))
        db.execute(delete(User).where(User.tenant_id == tenant_pub))
        db.execute(delete(Branch).where(Branch.tenant_id == tenant_pub))
        db.execute(delete(Tenant).where(Tenant.public_id == tenant_pub))
        db.commit()


def _create_tenant(suffix: str) -> Dict[str, str]:
    now = utcnow()
    pin_code = "451245"
    farm_name = f"Farm Laporan45A {suffix}"
    with SessionLocal() as db:
        tenant = Tenant(
            name=farm_name,
            slug=f"pdf45a-{suffix.lower()}-{uuid.uuid4().hex[:6]}",
            store_slug=f"pdf45a-store-{suffix.lower()}-{uuid.uuid4().hex[:6]}",
            phone_wa="081234564545",
            city="Blitar",
            address="Jl. Koi PDF A4",
            subscription_plan="BASIC",
            subscription_status="AKTIF",
            subscription_start_at=now,
            subscription_expires_at=now + timedelta(days=30),
            max_branches=1,
            is_active=True,
        )
        db.add(tenant)
        db.flush()

        branch = Branch(
            tenant_id=tenant.public_id,
            name="Cabang Utama",
            address="Blitar",
            is_main=True,
            is_active=True,
        )
        db.add(branch)
        db.flush()

        ensure_default_roles(db, tenant.public_id)
        owner_ident = f"owner45a_{suffix.lower()}_{uuid.uuid4().hex[:5]}@niatra.test"
        owner = User(
            tenant_id=tenant.public_id,
            branch_id=branch.public_id,
            full_name=f"Owner {suffix}",
            identifier=owner_ident,
            password_hash=hash_password(pin_code),
            pin_hash=hash_password(pin_code),
            role="owner",
            is_active=True,
        )
        db.add(owner)
        coa_map = ensure_tenant_coa(db, tenant.public_id)
        ensure_tenant_addons(db, tenant)
        get_or_create_default_warehouse(db, tenant.public_id, branch.public_id)
        db.commit()
        return {
            "tenant_id": tenant.public_id,
            "branch_id": branch.public_id,
            "farm_name": farm_name,
            "owner_ident": owner_ident,
            "pin": pin_code,
            "acc_cash_id": str(coa_map["1101"].id),
            "acc_exp_id": str(coa_map["6101"].id),
        }


def run() -> None:
    print("== Verify TASK_45A: Ekspor PDF A4 Semua Laporan Keuangan, Query Penuh, Grafik & Isolasi Tenant ==")
    init_db()
    tag = uuid.uuid4().hex[:6]
    ta = _create_tenant(f"A{tag}")
    tb = _create_tenant(f"B{tag}")
    today_wib = datetime.now(_WIB_TZ).date()
    start_str = today_wib.replace(day=1).isoformat()
    end_str = today_wib.isoformat()

    try:
        with TestClient(app) as client_unauth:
            r_unauth = client_unauth.get("/api/v1/reports/export-pdf/balance_sheet")
            assert r_unauth.status_code == 401, r_unauth.text

        with TestClient(app) as client_a, TestClient(app) as client_b:
            la = client_a.post(
                "/api/v1/auth/login",
                json={"identifier": ta["owner_ident"], "pin": ta["pin"]},
            )
            assert la.status_code == 200, la.text
            ha = _csrf_headers(client_a)

            lb = client_b.post(
                "/api/v1/auth/login",
                json={"identifier": tb["owner_ident"], "pin": tb["pin"]},
            )
            assert lb.status_code == 200, lb.text

            # 1. Seed 23 item POS berbeda (> 20 paginasi analytics) + piutang tempo
            pos_items = [
                {
                    "item_name": f"Ikan Koi Item45A-{i:02d}",
                    "qty": 1,
                    "unit_price": "20000.00",
                    "unit_cost": "10000.00",
                    "use_existing_stock": False,
                }
                for i in range(1, 24)
            ]
            r_sale = client_a.post(
                "/api/v1/pos/sales",
                json={
                    "customer_name": f"Pak Hartono 45A {tag}",
                    "customer_whatsapp": "081299994545",
                    "payment_method": "tempo",
                    "paid_amount": "100000.00",
                    "due_date": (today_wib + timedelta(days=7)).isoformat(),
                    "items": pos_items,
                },
                headers=ha,
            )
            assert r_sale.status_code == 201, r_sale.text

            # 2. Seed pengeluaran & pemasukan operasional
            r_exp = client_a.post(
                "/api/v1/finance/expenses",
                json={
                    "expense_date": end_str,
                    "category_account_code": "6101",
                    "title": f"Beli Pelet Kolam 45A {tag}",
                    "amount": "120000.00",
                    "payment_method": "cash",
                },
                headers=ha,
            )
            assert r_exp.status_code == 201, r_exp.text

            r_inc = client_a.post(
                "/api/v1/finance/incomes",
                json={
                    "income_date": end_str,
                    "category_account_code": "4103",
                    "title": f"Jasa Servis Kolam 45A {tag}",
                    "payer_name": "Pak Budi Blitar",
                    "amount": "250000.00",
                    "payment_method": "transfer",
                },
                headers=ha,
            )
            assert r_inc.status_code == 201, r_inc.text

            # 3. Seed jadwal & tagihan rutin (income & expense)
            r_custs = client_a.get("/api/v1/customers")
            assert r_custs.status_code == 200, r_custs.text
            cust_pub_id = r_custs.json()["items"][0]["public_id"]

            for stype, prefix_lbl in (("income", "Sewa Kolam 45A"), ("expense", "Listrik Kolam 45A")):
                sch_payload = {
                    "schedule_type": stype,
                    "counterparty_name": "Mitra Koi 45A",
                    "title": f"{prefix_lbl} {tag}",
                    "category_account_code": "4104" if stype == "income" else "6103",
                    "amount": "150000.00",
                    "billing_cycle": "monthly",
                    "billing_day": 1,
                    "due_days": 7,
                    "start_date": start_str,
                    "next_run_date": start_str,
                }
                if stype == "income":
                    sch_payload["customer_public_id"] = cust_pub_id
                r_sch = client_a.post(
                    "/api/v1/finance/recurring",
                    json=sch_payload,
                    headers=ha,
                )
                assert r_sch.status_code == 201, r_sch.text
                sch_pub = r_sch.json()["public_id"]
                r_gen = client_a.post(
                    f"/api/v1/finance/recurring/{sch_pub}/generate-now",
                    headers=ha,
                )
                assert r_gen.status_code in (200, 201), r_gen.text

            # 4. Tambahkan 28 jurnal tambahan di Buku Besar (> 25 batas paginasi) untuk uji multi-halaman penuh
            with SessionLocal() as db:
                for j_idx in range(1, 29):
                    je = JournalEntry(
                        tenant_id=ta["tenant_id"],
                        branch_id=ta["branch_id"],
                        entry_number=f"JRN-45A-{tag}-{j_idx:03d}",
                        entry_date=today_wib,
                        reference_type="manual_test_45a",
                        reference_id=f"ref45a-{j_idx}",
                        description=f"Mutasi Uji Penuh 45A Ke-{j_idx}",
                        total_debit=Decimal("10000.00"),
                        total_credit=Decimal("10000.00"),
                    )
                    db.add(je)
                    db.flush()
                    db.add_all(
                        [
                            JournalLine(
                                tenant_id=ta["tenant_id"],
                                journal_entry_id=je.id,
                                account_id=int(ta["acc_exp_id"]),
                                debit=Decimal("10000.00"),
                                credit=Decimal("0.00"),
                            ),
                            JournalLine(
                                tenant_id=ta["tenant_id"],
                                journal_entry_id=je.id,
                                account_id=int(ta["acc_cash_id"]),
                                debit=Decimal("0.00"),
                                credit=Decimal("10000.00"),
                            ),
                        ]
                    )
                db.commit()

            # 5. Uji semua 11 jenis ekspor PDF A4 di Tenant A
            for rtype in ALL_REPORT_TYPES:
                res = client_a.get(
                    f"/api/v1/reports/export-pdf/{rtype}",
                    params={"start_date": start_str, "end_date": end_str, "as_of_date": end_str},
                )
                assert res.status_code == 200, f"{rtype} failed: {res.status_code} {res.text}"
                assert res.headers.get("content-type", "").startswith("application/pdf"), rtype
                assert res.content.startswith(b"%PDF-1.4"), f"{rtype} missing %PDF-1.4 header"
                assert res.content.rstrip().endswith(b"%%EOF"), f"{rtype} missing %%EOF"
                streams = _extract_pdf_text_streams(res.content)
                assert ta["farm_name"].upper() in streams, f"{rtype} missing vendor header"

                if rtype == "general_ledger":
                    assert "Mutasi Uji Penuh 45A Ke-1" in streams
                    assert "Mutasi Uji Penuh 45A Ke-28" in streams
                    assert "Halaman 2 dari" in streams, "Buku Besar 28+ baris harus multi-halaman penuh"

                if rtype == "analytics_report":
                    assert "GRAFIK 1: ITEM PALING LARIS" in streams
                    assert "Ikan Koi Item45A-23" in streams, "Analitik PDF wajib unbounded (> 20 item)"

                if rtype == "profit_loss":
                    assert "GRAFIK KOMPOSISI LABA RUGI USAHA" in streams

                if rtype == "balance_sheet":
                    assert "GRAFIK KOMPOSISI NERACA KEUANGAN" in streams
                    assert "NERACA SEIMBANG" in streams

                if rtype == "tax_summary":
                    assert "GRAFIK KOMPONEN OMZET" in streams

                if rtype == "cash_flow":
                    assert "GRAFIK PERBANDINGAN ARUS KAS AKTIVITAS SAK" in streams

            # 5b. Zero-regression pada endpoint legacy GET /api/v1/finance/cashflow/export-pdf
            res_cf_leg = client_a.get(
                "/api/v1/finance/cashflow/export-pdf",
                params={"start_date": start_str, "end_date": end_str},
            )
            assert res_cf_leg.status_code == 200, res_cf_leg.text
            assert res_cf_leg.content.startswith(b"%PDF-1.4")
            cf_leg_streams = _extract_pdf_text_streams(res_cf_leg.content)
            assert "GRAFIK PERBANDINGAN ARUS KAS AKTIVITAS SAK" in cf_leg_streams

            # 6. Uji Isolasi Tenant B (nol kebocoran data Tenant A di semua 11 jenis PDF)
            for rtype in ALL_REPORT_TYPES:
                res_b = client_b.get(
                    f"/api/v1/reports/export-pdf/{rtype}",
                    params={"start_date": start_str, "end_date": end_str, "as_of_date": end_str},
                )
                assert res_b.status_code == 200, f"Tenant B {rtype}: {res_b.status_code}"
                assert res_b.content.startswith(b"%PDF-1.4")
                streams_b = _extract_pdf_text_streams(res_b.content)
                assert tb["farm_name"].upper() in streams_b, f"Missing tenant B name in {rtype}"
                assert f"Pak Hartono 45A {tag}" not in streams_b
                assert f"Beli Pelet Kolam 45A {tag}" not in streams_b
                assert f"Jasa Servis Kolam 45A {tag}" not in streams_b
                assert ta["farm_name"].upper() not in streams_b

        print("SEMUA UJI TASK_45A (11 LAPORAN PDF A4, QUERY PENUH, GRAFIK SAK & ISOLASI TENANT) LULUS!")
    finally:
        _cleanup_tenant(ta["tenant_id"])
        _cleanup_tenant(tb["tenant_id"])


if __name__ == "__main__":
    run()
