import re
import sys
import uuid
import zlib
from datetime import datetime, timedelta, timezone
from decimal import Decimal
from pathlib import Path
from typing import Dict, List

from dotenv import load_dotenv
from fastapi.testclient import TestClient
from sqlalchemy import delete, select

BACKEND_DIR = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(BACKEND_DIR))
load_dotenv(BACKEND_DIR / ".env")

from app.core.database import SessionLocal  # noqa: E402
from app.core.init_db import init_db  # noqa: E402
from app.main import app  # noqa: E402
from app.models import TaxRecord  # noqa: E402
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
from app.models.customer_invoice import (  # noqa: E402
    CustomerInvoice,
    CustomerInvoiceItem,
    CustomerInvoicePayment,
)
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
from app.models.tenant_setting import TenantSetting  # noqa: E402
from app.models.user import User  # noqa: E402
from app.services.accounting_service import (  # noqa: E402
    ensure_tenant_coa,
    format_compact_items_summary,
)
from app.services.entitlement_service import ensure_default_roles, ensure_tenant_addons  # noqa: E402
from app.services.inventory_service import get_or_create_default_warehouse  # noqa: E402
from app.services.security_utils import hash_password, utcnow  # noqa: E402

_WIB_TZ = timezone(timedelta(hours=7))


def _csrf_headers(client: TestClient) -> Dict[str, str]:
    csrf = client.cookies.get("XSRF-TOKEN")
    return {"X-CSRF-Token": csrf} if csrf else {}


def _extract_pdf_text_lines(pdf_bytes: bytes) -> str:
    lines: List[str] = []
    for match in re.finditer(rb"stream\r?\n(.*?)\r?\nendstream", pdf_bytes, re.DOTALL):
        raw_stream = match.group(1)
        try:
            decompressed = zlib.decompress(raw_stream).decode("latin-1", errors="replace")
        except zlib.error:
            decompressed = raw_stream.decode("latin-1", errors="replace")
        for tj in re.finditer(r"\(((?:\\.|[^\\)])*)\)\s*Tj", decompressed):
            txt = (
                tj.group(1)
                .replace(r"\(", "(")
                .replace(r"\)", ")")
                .replace(r"\\", "\\")
            )
            lines.append(txt)
    return "\n".join(lines)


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
        db.execute(delete(CustomerInvoicePayment).where(CustomerInvoicePayment.tenant_id == tenant_pub))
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
    pin_code = "481248"
    farm_name = f"Farm Item48A {suffix}"
    with SessionLocal() as db:
        tenant = Tenant(
            name=farm_name,
            slug=f"item48a-{suffix.lower()}-{uuid.uuid4().hex[:6]}",
            store_slug=f"item48a-store-{suffix.lower()}-{uuid.uuid4().hex[:6]}",
            phone_wa="081248484848",
            city="Blitar",
            address="Jl. Koi Laporan Lengkap",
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
        owner_ident = f"owner48a_{suffix.lower()}_{uuid.uuid4().hex[:5]}@niatra.test"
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
        ensure_tenant_coa(db, tenant.public_id)
        ensure_tenant_addons(db, tenant)
        get_or_create_default_warehouse(db, tenant.public_id, branch.public_id)
        db.commit()
        return {
            "tenant_id": tenant.public_id,
            "branch_id": branch.public_id,
            "farm_name": farm_name,
            "owner_ident": owner_ident,
            "pin": pin_code,
        }


def run() -> None:
    print("== Verify TASK_48A: Nama Item Kompak di Semua Laporan Penjualan & Keuangan ==")
    # 0. Unit check formatter kompak
    assert format_compact_items_summary([]) is None
    assert format_compact_items_summary(["Pakan Koi 5kg"]) == "Pakan Koi 5kg"
    assert (
        format_compact_items_summary(["Pakan Koi 5kg", "Filter Busa"], max_len=46)
        == "Pakan Koi 5kg, Filter Busa"
    )
    assert (
        format_compact_items_summary(
            ["Koi Kohaku 45cm", "Koi Sanke 40cm", "Filter Biologis Chamber"], max_len=46
        )
        == "Koi Kohaku 45cm (+2 item)"
    )

    init_db()
    tag = uuid.uuid4().hex[:6]
    ta = _create_tenant(f"A{tag}")
    tb = _create_tenant(f"B{tag}")
    today_wib = datetime.now(_WIB_TZ).date()
    start_str = today_wib.replace(day=1).isoformat()
    end_str = today_wib.isoformat()

    try:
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

            # 1. Sale 1: Penjualan POS tunai 1 item
            r_sale1 = client_a.post(
                "/api/v1/pos/sales",
                json={
                    "customer_name": f"Pak Budi 48A {tag}",
                    "customer_whatsapp": "081211114848",
                    "payment_method": "cash",
                    "items": [
                        {
                            "item_name": "Pakan Koi Hi-Silk 5kg",
                            "qty": 2,
                            "unit_price": "150000.00",
                            "unit_cost": "100000.00",
                            "use_existing_stock": False,
                        }
                    ],
                },
                headers=ha,
            )
            assert r_sale1.status_code == 201, r_sale1.text
            sale1 = r_sale1.json()
            assert sale1["items_summary"] == "Pakan Koi Hi-Silk 5kg", sale1

            # 2. Sale 2: Penjualan Wizard tempo 3 item + cicilan piutang
            r_sale2 = client_a.post(
                "/api/v1/pos/sales",
                json={
                    "customer_name": f"Ibu Sari 48A {tag}",
                    "customer_whatsapp": "081222224848",
                    "payment_method": "tempo",
                    "paid_amount": "200000.00",
                    "due_date": (today_wib + timedelta(days=7)).isoformat(),
                    "items": [
                        {
                            "item_name": "Koi Kohaku 45cm",
                            "qty": 1,
                            "unit_price": "400000.00",
                            "unit_cost": "250000.00",
                            "use_existing_stock": False,
                        },
                        {
                            "item_name": "Koi Sanke 40cm",
                            "qty": 1,
                            "unit_price": "300000.00",
                            "unit_cost": "180000.00",
                            "use_existing_stock": False,
                        },
                        {
                            "item_name": "Filter Biologis Chamber",
                            "qty": 1,
                            "unit_price": "300000.00",
                            "unit_cost": "200000.00",
                            "use_existing_stock": False,
                        },
                    ],
                },
                headers=ha,
            )
            assert r_sale2.status_code == 201, r_sale2.text
            sale2 = r_sale2.json()
            assert sale2["items_summary"] == "Koi Kohaku 45cm (+2 item)", sale2

            # Bayar sebagian piutang Sale 2
            r_pay = client_a.post(
                f"/api/v1/finance/receivables/{sale2['public_id']}/pay",
                json={"amount": "150000.00", "payment_method": "transfer"},
                headers=ha,
            )
            assert r_pay.status_code == 201, r_pay.text
            pay_data = r_pay.json()
            assert pay_data["items_summary"] == "Koi Kohaku 45cm (+2 item)", pay_data

            # 3. Simulasikan jurnal historis pre-TASK_48A pada Sale 1 (tanpa teks item di description DB)
            with SessionLocal() as db:
                j1 = db.execute(
                    select(JournalEntry).where(
                        JournalEntry.tenant_id == ta["tenant_id"],
                        JournalEntry.reference_type == "pos_sale",
                        JournalEntry.reference_id == sale1["public_id"],
                    )
                ).scalar_one()
                j1.description = f"Penjualan POS {sale1['invoice_number']} - {sale1['customer_name']}"
                db.commit()

            # 4. POS Riwayat Nota (JSON + search by item)
            r_pos_list = client_a.get("/api/v1/pos/sales?search=Hi-Silk")
            assert r_pos_list.status_code == 200, r_pos_list.text
            pos_list = r_pos_list.json()
            assert pos_list["total"] == 1
            assert pos_list["items"][0]["items_summary"] == "Pakan Koi Hi-Silk 5kg"

            # 5. Arus Kas (JSON + search + PDF A4, termasuk jurnal historis yang sudah di-strip)
            r_cf = client_a.get(
                f"/api/v1/reports/cash-flow?start_date={start_str}&end_date={end_str}"
            )
            assert r_cf.status_code == 200, r_cf.text
            cf_data = r_cf.json()
            cf_summaries = [m.get("items_summary") for m in cf_data["movements"] if m.get("items_summary")]
            assert "Pakan Koi Hi-Silk 5kg" in cf_summaries, cf_data["movements"]
            assert "Koi Kohaku 45cm (+2 item)" in cf_summaries, cf_data["movements"]

            r_cf_q = client_a.get(
                f"/api/v1/reports/cash-flow?start_date={start_str}&end_date={end_str}&q=Hi-Silk"
            )
            assert r_cf_q.status_code == 200
            assert len(r_cf_q.json()["movements"]) == 1

            r_cf_pdf = client_a.get(
                f"/api/v1/reports/export-pdf/cash_flow?start_date={start_str}&end_date={end_str}"
            )
            assert r_cf_pdf.status_code == 200
            cf_pdf_txt = _extract_pdf_text_lines(r_cf_pdf.content)
            assert "Item: Pakan Koi Hi-Silk 5kg" in cf_pdf_txt, cf_pdf_txt
            assert "Item: Koi Kohaku 45cm (+2 item)" in cf_pdf_txt, cf_pdf_txt

            # 6. Buku Besar (JSON + CSV + PDF A4)
            r_gl = client_a.get(
                f"/api/v1/reports/general-ledger?start_date={start_str}&end_date={end_str}"
            )
            assert r_gl.status_code == 200
            gl_items = r_gl.json()["items"]
            gl_summaries = [e.get("items_summary") for e in gl_items if e.get("items_summary")]
            assert "Pakan Koi Hi-Silk 5kg" in gl_summaries
            assert "Koi Kohaku 45cm (+2 item)" in gl_summaries

            r_gl_csv = client_a.get(
                f"/api/v1/reports/export/general_ledger?start_date={start_str}&end_date={end_str}"
            )
            assert r_gl_csv.status_code == 200
            assert "Item Terjual" in r_gl_csv.text
            assert "Pakan Koi Hi-Silk 5kg" in r_gl_csv.text
            assert "Koi Kohaku 45cm (+2 item)" in r_gl_csv.text

            r_gl_pdf = client_a.get(
                f"/api/v1/reports/export-pdf/general_ledger?start_date={start_str}&end_date={end_str}"
            )
            assert r_gl_pdf.status_code == 200
            gl_pdf_txt = _extract_pdf_text_lines(r_gl_pdf.content)
            assert "Item: Pakan Koi Hi-Silk 5kg" in gl_pdf_txt
            assert "Item: Koi Kohaku 45cm (+2 item)" in gl_pdf_txt

            # 7. Piutang (JSON + search + PDF A4)
            r_rec = client_a.get("/api/v1/finance/receivables?search=Kohaku")
            assert r_rec.status_code == 200
            rec_items = r_rec.json()["items"]
            assert len(rec_items) == 1
            assert rec_items[0]["items_summary"] == "Koi Kohaku 45cm (+2 item)"

            r_rec_pdf = client_a.get("/api/v1/reports/export-pdf/receivables")
            assert r_rec_pdf.status_code == 200
            rec_pdf_txt = _extract_pdf_text_lines(r_rec_pdf.content)
            assert "Item: Koi Kohaku 45cm (+2 item)" in rec_pdf_txt, rec_pdf_txt

            # 8. Laba Rugi & Neraca (JSON + PDF A4 + Keseimbangan)
            r_pl = client_a.get(
                f"/api/v1/reports/profit-loss?start_date={start_str}&end_date={end_str}"
            )
            assert r_pl.status_code == 200
            pl_json = r_pl.json()
            rev_4101 = next(x for x in pl_json["revenues"] if x["account_code"] == "4101")
            assert rev_4101["items_summary"] is not None
            assert Decimal(pl_json["total_revenue"]) == Decimal("1300000.00"), pl_json

            r_pl_pdf = client_a.get(
                f"/api/v1/reports/export-pdf/profit_loss?start_date={start_str}&end_date={end_str}"
            )
            assert r_pl_pdf.status_code == 200
            pl_pdf_txt = _extract_pdf_text_lines(r_pl_pdf.content)
            assert "GRAFIK KOMPOSISI LABA RUGI USAHA" in pl_pdf_txt
            assert f"Item: {rev_4101['items_summary']}" in pl_pdf_txt

            r_bs = client_a.get(f"/api/v1/reports/balance-sheet?as_of_date={end_str}")
            assert r_bs.status_code == 200
            bs_json = r_bs.json()
            assert bs_json["is_balanced"] is True, bs_json
            ar_1103 = next(x for x in bs_json["assets"] if x["account_code"] == "1103")
            assert ar_1103["items_summary"] == "Koi Kohaku 45cm (+2 item)", ar_1103

            r_bs_pdf = client_a.get(
                f"/api/v1/reports/export-pdf/balance_sheet?as_of_date={end_str}"
            )
            assert r_bs_pdf.status_code == 200
            bs_pdf_txt = _extract_pdf_text_lines(r_bs_pdf.content)
            assert "NERACA SEIMBANG" in bs_pdf_txt
            assert "Item: Koi Kohaku 45cm (+2 item)" in bs_pdf_txt

            # 9. Ekspor CSV Penjualan POS
            r_sales_csv = client_a.get(
                f"/api/v1/reports/export/sales?start_date={start_str}&end_date={end_str}"
            )
            assert r_sales_csv.status_code == 200
            assert "Item Terjual" in r_sales_csv.text
            assert "Pakan Koi Hi-Silk 5kg" in r_sales_csv.text
            assert "Koi Kohaku 45cm (+2 item)" in r_sales_csv.text

            # 10. Isolasi Ketat tenant_id (Tenant B tidak boleh bocor melihat item Tenant A)
            for url in (
                f"/api/v1/reports/cash-flow?start_date={start_str}&end_date={end_str}",
                f"/api/v1/reports/general-ledger?start_date={start_str}&end_date={end_str}",
                "/api/v1/finance/receivables",
                f"/api/v1/reports/profit-loss?start_date={start_str}&end_date={end_str}",
                f"/api/v1/reports/balance-sheet?as_of_date={end_str}",
                f"/api/v1/reports/export/sales?start_date={start_str}&end_date={end_str}",
                f"/api/v1/reports/export/general_ledger?start_date={start_str}&end_date={end_str}",
            ):
                rb = client_b.get(url)
                assert rb.status_code == 200, (url, rb.text)
                assert "Hi-Silk" not in rb.text, (url, rb.text)
                assert "Koi Kohaku 45cm" not in rb.text, (url, rb.text)

        print("PASSED: verify_task_48a.py (100% pass)")
    finally:
        _cleanup_tenant(ta["tenant_id"])
        _cleanup_tenant(tb["tenant_id"])


if __name__ == "__main__":
    run()
