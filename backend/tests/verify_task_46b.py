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
from app.services.accounting_service import ensure_tenant_coa  # noqa: E402
from app.services.entitlement_service import ensure_default_roles, ensure_tenant_addons  # noqa: E402
from app.services.inventory_service import get_or_create_default_warehouse  # noqa: E402
from app.services.security_utils import hash_password, utcnow  # noqa: E402
from app.services.tax_record_service import reconcile_tax_records_task46b  # noqa: E402

_WIB_TZ = timezone(timedelta(hours=7))


def _csrf_headers(client: TestClient) -> Dict[str, str]:
    csrf = client.cookies.get("XSRF-TOKEN")
    return {"X-CSRF-Token": csrf} if csrf else {}


def _extract_pdf_text_streams(pdf_bytes: bytes) -> str:
    texts: List[str] = []
    for match in re.finditer(rb"stream\r?\n(.*?)\r?\nendstream", pdf_bytes, re.DOTALL):
        raw_stream = match.group(1)
        try:
            decompressed = zlib.decompress(raw_stream).decode("latin-1", errors="replace")
        except zlib.error:
            decompressed = raw_stream.decode("latin-1", errors="replace")
        for tj_match in re.finditer(r"\(((?:\\.|[^\\)])*)\)\s*Tj", decompressed):
            token = (
                tj_match.group(1)
                .replace(r"\(", "(")
                .replace(r"\)", ")")
                .replace(r"\\", "\\")
            )
            texts.append(token)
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
    pin_code = "462246"
    farm_name = f"Farm Uji46B {suffix}"
    with SessionLocal() as db:
        tenant = Tenant(
            name=farm_name,
            slug=f"sak46b-{suffix.lower()}-{uuid.uuid4().hex[:6]}",
            store_slug=f"sak46b-store-{suffix.lower()}-{uuid.uuid4().hex[:6]}",
            phone_wa="081234564647",
            city="Blitar",
            address="Jl. Kolam SAK No. 46B",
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
        owner_ident = f"owner46b_{suffix.lower()}_{uuid.uuid4().hex[:5]}@niatra.test"
        pin_hash = hash_password(pin_code)
        owner = User(
            tenant_id=tenant.public_id,
            branch_id=branch.public_id,
            full_name=f"Owner 46B {suffix}",
            identifier=owner_ident,
            email=owner_ident,
            password_hash=pin_hash,
            pin_hash=pin_hash,
            role="owner",
            is_active=True,
        )
        db.add(owner)
        db.flush()

        ensure_tenant_addons(db, tenant)
        ensure_tenant_coa(db, tenant.public_id)
        get_or_create_default_warehouse(db, tenant.public_id, branch.public_id)
        db.commit()
        return {
            "tenant_id": tenant.public_id,
            "branch_id": branch.public_id,
            "owner_ident": owner_ident,
            "owner_id": str(owner.id),
            "pin": pin_code,
            "farm_name": farm_name,
        }


def run_test() -> None:
    print("== TASK_46B VERIFICATION: ARUS KAS, PEMASUKAN, & PAJAK UMKM 0.50% ==")
    init_db()

    tenant_a_pub = ""
    tenant_b_pub = ""
    try:
        ta = _create_tenant("A")
        tb = _create_tenant("B")
        tenant_a_pub = ta["tenant_id"]
        tenant_b_pub = tb["tenant_id"]

        client_a = TestClient(app)
        client_b = TestClient(app)
        for cl, info in ((client_a, ta), (client_b, tb)):
            r_login = cl.post(
                "/api/auth/login",
                json={"identifier": info["owner_ident"], "password": info["pin"]},
            )
            assert r_login.status_code == 200, r_login.text

        tx_day = date(2026, 12, 6)
        tx_day_str = tx_day.isoformat()
        month_start_str = "2026-12-01"
        day_7_str = "2026-12-07"

        # 1. Seed skenario audit lengkap pada Tenant A:
        #    - Tagihan PAK OPEK (100rb, lunas tunai) & PAK PURBO (100rb, lunas tunai) -> Rp 200.000 kas masuk
        #    - Tagihan piutang belum lunas (5.100.000) -> 1103 Piutang Usaha
        #    - POS Sales (4.000.000 omzet + 200.000 Titipan Ongkir 2103: dibayar 1.600.000, sisa piutang 2.600.000)
        #    - Pemasukan Non-POS 4109 Komisi Rp 200.000 tunai
        #    - Pengeluaran operasional 6101 Rp 100.000 tunai
        #    Total kas masuk = 200.000 + 1.600.000 + 200.000 = Rp 2.000.000; kas keluar = Rp 100.000; bersih = Rp 1.900.000.
        #    Total DPP = 4.000.000 (POS) + 5.300.000 (4103 tagihan) + 200.000 (4109) = Rp 9.500.000; Titipan Ongkir = Rp 200.000.
        for cname in ("PAK OPEK", "PAK PURBO"):
            r_inv = client_a.post(
                "/api/v1/invoices",
                json={
                    "client_request_id": str(uuid.uuid4()),
                    "customer_name": cname,
                    "billing_mode": "one_time",
                    "invoice_date": tx_day_str,
                    "due_date": "2026-12-16",
                    "initial_paid_amount": "100000.00",
                    "payment_method": "cash",
                    "items": [
                        {
                            "item_type": "service",
                            "item_name": f"Layanan Kolam {cname}",
                            "qty": "1",
                            "unit_price": "100000.00",
                        }
                    ],
                },
                headers=_csrf_headers(client_a),
            )
            assert r_inv.status_code == 201, r_inv.text

        r_inv_unpaid = client_a.post(
            "/api/v1/invoices",
            json={
                "client_request_id": str(uuid.uuid4()),
                "customer_name": "PELANGGAN PIUTANG",
                "billing_mode": "one_time",
                "invoice_date": tx_day_str,
                "due_date": "2026-12-20",
                "initial_paid_amount": "0.00",
                "payment_method": "cash",
                "items": [
                    {
                        "item_type": "service",
                        "item_name": "Jasa Perawatan Tahunan",
                        "qty": "1",
                        "unit_price": "5100000.00",
                    }
                ],
            },
            headers=_csrf_headers(client_a),
        )
        assert r_inv_unpaid.status_code == 201, r_inv_unpaid.text

        r_pos = client_a.post(
            "/api/v1/pos/sales",
            json={
                "client_request_id": str(uuid.uuid4()),
                "customer_name": "Pembeli POS 46B",
                "sale_date": "2026-12-06T09:00:00+07:00",
                "payment_method": "tempo",
                "paid_amount": "1600000.00",
                "dp_payment_channel": "cash",
                "discount_amount": "0.00",
                "packing_fee": "0.00",
                "shipping_fee": "200000.00",
                "has_shipping": True,
                "shipping_payer": "buyer",
                "items": [
                    {
                        "source_mode": "direct",
                        "item_name": "Koi Showa Grade A",
                        "qty": 2,
                        "unit_hpp": "1000000.00",
                        "unit_price": "2000000.00",
                    }
                ],
            },
            headers=_csrf_headers(client_a),
        )
        assert r_pos.status_code == 201, r_pos.text

        r_inc = client_a.post(
            "/api/v1/finance/incomes",
            json={
                "client_request_id": str(uuid.uuid4()),
                "income_date": tx_day_str,
                "category_account_code": "4109",
                "title": "Komisi Lelang Ikan Koi",
                "payer_name": "Bursa Koi Blitar",
                "amount": "200000.00",
                "payment_method": "cash",
            },
            headers=_csrf_headers(client_a),
        )
        assert r_inc.status_code == 201, r_inc.text

        r_exp = client_a.post(
            "/api/v1/finance/expenses",
            json={
                "client_request_id": str(uuid.uuid4()),
                "expense_date": tx_day_str,
                "category_account_code": "6101",
                "title": "Beli Garam Ikan & Oksigen",
                "amount": "100000.00",
                "payment_method": "cash",
            },
            headers=_csrf_headers(client_a),
        )
        assert r_exp.status_code == 201, r_exp.text

        # Uji juga Arus Kas JSON + PDF A4
        r_cf = client_a.get("/api/v1/reports/cash-flow", params={"all_time": "true"})
        assert r_cf.status_code == 200, r_cf.text
        cf = r_cf.json()
        assert Decimal(str(cf["total_cash_in"])) == Decimal("2000000.00"), cf
        assert Decimal(str(cf["total_cash_out"])) == Decimal("100000.00"), cf
        assert Decimal(str(cf["net_cash_flow"])) == Decimal("1900000.00"), cf
        assert Decimal(str(cf["closing_balance"])) == Decimal("1900000.00"), cf
        sak_act = cf["sak_activities"]
        assert Decimal(str(sak_act["operating_in"])) == Decimal("2000000.00"), sak_act
        assert Decimal(str(sak_act["operating_out"])) == Decimal("100000.00"), sak_act
        assert Decimal(str(sak_act["operating_net"])) == Decimal("1900000.00"), sak_act
        assert "6 Desember 2026" in cf["period_label"], cf["period_label"]
        assert "Laba Bersih SAK" in (cf["reconciliation_note"] or ""), cf
        assert "Piutang Usaha aktif (1103)" in (cf["reconciliation_note"] or ""), cf

        r_cf_pdf = client_a.get("/api/v1/reports/export-pdf/cash_flow", params={"all_time": "true"})
        assert r_cf_pdf.status_code == 200
        cf_stream = _extract_pdf_text_streams(r_cf_pdf.content)
        cf_flat = " ".join(cf_stream.split())
        assert "LAPORAN ARUS KAS" in cf_stream
        assert "Rp 0 + Rp 1.900.000 = Rp 1.900.000" in cf_stream, cf_stream
        assert "Rp 0 + (" not in cf_stream
        assert "Rp 2.000.000" in cf_stream
        assert "Rp 100.000" in cf_stream
        assert "Piutang Usaha aktif (1103)" in cf_flat, cf_flat
        print("[PASS] 1. Arus Kas (Rp 2.000.000 masuk, Rp 100.000 keluar, rekonsiliasi saldo & Laba vs Kas, judul & rentang tanggal utuh) lulus.")

        # 2. Uji Laporan Pemasukan PDF A4 (tanpa kata Modal di subjudul, tanpa Lain-La terpotong, tanpa duplikat total saat 1 baris)
        r_inc_pdf = client_a.get(
            "/api/v1/reports/export-pdf/incomes",
            params={"start_date": month_start_str, "end_date": day_7_str},
        )
        assert r_inc_pdf.status_code == 200
        inc_stream = _extract_pdf_text_streams(r_inc_pdf.content)
        assert "Pemasukan Jasa, Lelang & Modal" not in inc_stream
        assert "Pemasukan Non-POS (Jasa, Komisi & Lain-Lain)" in inc_stream
        assert "4109 Pendapatan Lain-Lain" in inc_stream, inc_stream
        assert "Lain-La)" not in inc_stream and "Lain-La " not in inc_stream
        assert "Pelunasan tunai/transfer Tagihan Pelanggan" in inc_stream
        assert "TOTAL PEMASUKAN NON-POS PERIODE INI" not in inc_stream, "Jangan duplikasi baris total saat hanya 1 item!"
        print("[PASS] 2. Laporan Pemasukan PDF A4 (cakupan jelas, tanpa kata Modal, 4109 Pendapatan Lain-Lain utuh, nol total ganda) lulus.")

        # 3. Uji Laporan Pajak: Default UMKM 0.50% (Rp 9.500.000 x 0.50% = Rp 47.500), Titipan Ongkir terpisah, & anti-duplikat bulan sama
        r_tax_6 = client_a.get(
            "/api/v1/reports/tax-summary",
            params={"start_date": month_start_str, "end_date": tx_day_str},
        )
        assert r_tax_6.status_code == 200, r_tax_6.text
        t6 = r_tax_6.json()
        assert Decimal(str(t6["total_taxable_turnover"])) == Decimal("9500000.00"), t6
        assert Decimal(str(t6["total_shipping_passthrough"])) == Decimal("200000.00"), t6
        assert Decimal(str(t6["estimated_umkm_final_tax"])) == Decimal("47500.00"), t6
        assert "0.50%" in t6["tax_rule_note"] and "500.000.000" in t6["tax_rule_note"], t6

        # Query ulang rentang tumpang tindih 2026-12-01..2026-12-07 -> riwayat wajib tetap 1 baris (tidak dobel!)
        r_tax_7 = client_a.get(
            "/api/v1/reports/tax-summary",
            params={"start_date": month_start_str, "end_date": day_7_str},
        )
        assert r_tax_7.status_code == 200, r_tax_7.text
        t7 = r_tax_7.json()
        assert len(t7["tax_history"]) == 1, f"Tidak boleh ada 2 periode tumpang tindih di bulan sama: {t7['tax_history']}"
        assert Decimal(str(t7["tax_history"][0]["tax_due_amount"])) == Decimal("47500.00"), t7["tax_history"]

        # Uji reconcile_tax_records_task46b pada duplikasi historis & tax_due_amount=0.00
        with SessionLocal() as db:
            ts = db.execute(
                select(TenantSetting).where(TenantSetting.tenant_id == tenant_a_pub)
            ).scalar_one()
            ts.umkm_final_tax_enabled = False
            db.add(
                TaxRecord(
                    tenant_id=tenant_a_pub,
                    branch_id=ta["branch_id"],
                    period_key="2026-12-01_2026-12-05",
                    tax_type="UMKM",
                    period_start=date(2026, 12, 1),
                    period_end=date(2026, 12, 5),
                    due_date=date(2027, 1, 15),
                    taxable_turnover=Decimal("9500000.00"),
                    tax_due_amount=Decimal("0.00"),
                    is_paid=False,
                )
            )
            existing_dec = db.execute(
                select(TaxRecord).where(
                    TaxRecord.tenant_id == tenant_a_pub,
                    TaxRecord.period_key == "2026-12-01_2026-12-07",
                )
            ).scalar_one()
            existing_dec.tax_due_amount = Decimal("0.00")
            db.commit()

            st_1 = reconcile_tax_records_task46b(db)
            st_2 = reconcile_tax_records_task46b(db)
            db.commit()
            assert st_1["settings_umkm_enabled"] == 1, st_1
            assert st_1["overlapping_records_removed"] == 1, st_1
            assert st_1["umkm_due_recomputed"] == 1, st_1
            assert st_2 == {
                "settings_umkm_enabled": 0,
                "overlapping_records_removed": 0,
                "umkm_due_recomputed": 0,
            }, st_2

        r_tax_pdf = client_a.get(
            "/api/v1/reports/export-pdf/tax_summary",
            params={"start_date": month_start_str, "end_date": day_7_str},
        )
        assert r_tax_pdf.status_code == 200
        tax_stream = _extract_pdf_text_streams(r_tax_pdf.content)
        assert "Rp 9.500.000" in tax_stream
        assert "Rp 47.500" in tax_stream
        assert "Rp 200.000" in tax_stream
        assert "II. RIWAYAT KEWAJIBAN & PEMBAYARAN PAJAK (1 PERIODE)" in tax_stream, tax_stream
        print("[PASS] 3. Laporan Pajak UMKM 0.50% (Rp 47.500), catatan aturan pajak + Titipan Ongkir rapi, & anti-duplikasi periode lulus.")

        # 4. Isolasi Tenant B
        r_b_cf = client_b.get("/api/v1/reports/cash-flow", params={"all_time": "true"})
        assert r_b_cf.status_code == 200
        assert Decimal(str(r_b_cf.json()["total_cash_in"])) == Decimal("0.00")
        r_b_pdf = client_b.get("/api/v1/reports/export-pdf/cash_flow", params={"all_time": "true"})
        assert ta["farm_name"].upper() not in _extract_pdf_text_streams(r_b_pdf.content)
        print("[PASS] 4. Isolasi tenant_id & keamanan PDF lulus.")
        print("SEMUA PENGUJIAN TASK_46B LULUS 100%.")
    finally:
        _cleanup_tenant(tenant_a_pub)
        _cleanup_tenant(tenant_b_pub)


if __name__ == "__main__":
    run_test()
