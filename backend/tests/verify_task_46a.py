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
from sqlalchemy import delete, func, select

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
    JOURNAL_NUMBER_PATTERN,
    ensure_tenant_coa,
    reconcile_sak_journals_task46a,
)
from app.services.entitlement_service import ensure_default_roles, ensure_tenant_addons  # noqa: E402
from app.services.inventory_service import get_or_create_default_warehouse  # noqa: E402
from app.services.security_utils import hash_password, utcnow  # noqa: E402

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
    pin_code = "461246"
    farm_name = f"Farm Uji46A {suffix}"
    with SessionLocal() as db:
        tenant = Tenant(
            name=farm_name,
            slug=f"sak46a-{suffix.lower()}-{uuid.uuid4().hex[:6]}",
            store_slug=f"sak46a-store-{suffix.lower()}-{uuid.uuid4().hex[:6]}",
            phone_wa="081234564646",
            city="Blitar",
            address="Jl. Kolam SAK No. 46",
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
        owner_ident = f"owner46a_{suffix.lower()}_{uuid.uuid4().hex[:5]}@niatra.test"
        pin_hash = hash_password(pin_code)
        owner = User(
            tenant_id=tenant.public_id,
            branch_id=branch.public_id,
            full_name=f"Owner 46A {suffix}",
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
    print("== TASK_46A VERIFICATION: SAK JOURNALS, COA 3102, GL, PL & BS ==")
    init_db()

    tenant_a_pub = ""
    tenant_b_pub = ""
    try:
        ta = _create_tenant("A")
        tb = _create_tenant("B")
        tenant_a_pub = ta["tenant_id"]
        tenant_b_pub = tb["tenant_id"]

        inv_date = utcnow().date()
        date_token = inv_date.strftime("%Y%m%d")

        # 1. Seed 51 tagihan (50 x 100.000 + 1 x 300.000 = 5.300.000) + anomali duplikat Rp 50rb, orphan Rp 50rb, nomor jurnal rusak, & akun 3102
        with SessionLocal() as db:
            coa = ensure_tenant_coa(db, tenant_a_pub)
            # Pastikan akun 3102 legacy ada di DB uji untuk menguji pembersihan & nonaktif
            acc_3102 = coa.get("3102")
            if acc_3102 is None:
                acc_3102 = ChartOfAccount(
                    tenant_id=tenant_a_pub,
                    code="3102",
                    name="Penyesuaian Persediaan (Pengadaan Langsung)",
                    account_type="equity",
                    normal_balance="credit",
                    is_system=True,
                    is_active=True,
                )
                db.add(acc_3102)
                db.flush()
                coa["3102"] = acc_3102

            cust = Customer(
                tenant_id=tenant_a_pub,
                branch_id=ta["branch_id"],
                name="Pelanggan Uji SAK",
                normalized_name="pelanggan uji sak",
            )
            db.add(cust)
            db.flush()

            first_inv_pub = ""
            for idx in range(1, 52):
                amt = Decimal("300000.00") if idx == 51 else Decimal("100000.00")
                inv_pub = str(uuid.uuid4())
                if idx == 1:
                    first_inv_pub = inv_pub
                inv_no = f"TAG-{date_token}-{idx:04d}"
                inv = CustomerInvoice(
                    public_id=inv_pub,
                    tenant_id=tenant_a_pub,
                    branch_id=ta["branch_id"],
                    invoice_no=inv_no,
                    customer_id=cust.id,
                    invoice_date=inv_date,
                    due_date=inv_date + timedelta(days=7),
                    billing_mode="one_time",
                    total_amount=amt,
                    paid_amount=Decimal("0.00"),
                    remaining_amount=amt,
                    status="unpaid",
                    created_by=int(ta["owner_id"]),
                )
                db.add(inv)
                db.flush()

                bad_no = (
                    f"IRN.{date_token}.00"
                    if idx == 1
                    else (f"IDN {date_token}" if idx == 2 else f"JRN-{date_token}-{idx:04d}")
                )
                je = JournalEntry(
                    tenant_id=tenant_a_pub,
                    branch_id=ta["branch_id"],
                    entry_number=bad_no,
                    entry_date=inv_date,
                    reference_type="customer_invoice",
                    reference_id=inv_pub,
                    description=f"Tagihan {inv_no} - {cust.name}",
                    total_debit=amt,
                    total_credit=amt,
                    created_by=int(ta["owner_id"]),
                )
                db.add(je)
                db.flush()
                db.add_all(
                    [
                        JournalLine(
                            tenant_id=tenant_a_pub,
                            journal_entry_id=je.id,
                            account_id=coa["1103"].id,
                            debit=amt,
                            credit=Decimal("0.00"),
                            memo=f"Piutang tagihan {inv_no}",
                        ),
                        JournalLine(
                            tenant_id=tenant_a_pub,
                            journal_entry_id=je.id,
                            account_id=coa["4103"].id,
                            debit=Decimal("0.00"),
                            credit=amt,
                            memo=f"Pendapatan jasa tagihan {inv_no}",
                        ),
                    ]
                )

            # Duplikat jurnal Rp 50.000 pada tagihan ke-1 (reference_id sama)
            dup_je = JournalEntry(
                tenant_id=tenant_a_pub,
                branch_id=ta["branch_id"],
                entry_number=f"JRN-{date_token}-9001",
                entry_date=inv_date,
                reference_type="customer_invoice",
                reference_id=first_inv_pub,
                description="Duplikat Tagihan TAG-0001 +50rb",
                total_debit=Decimal("50000.00"),
                total_credit=Decimal("50000.00"),
            )
            db.add(dup_je)
            db.flush()
            db.add_all(
                [
                    JournalLine(
                        tenant_id=tenant_a_pub,
                        journal_entry_id=dup_je.id,
                        account_id=coa["1103"].id,
                        debit=Decimal("50000.00"),
                        credit=Decimal("0.00"),
                    ),
                    JournalLine(
                        tenant_id=tenant_a_pub,
                        journal_entry_id=dup_je.id,
                        account_id=coa["4103"].id,
                        debit=Decimal("0.00"),
                        credit=Decimal("50000.00"),
                    ),
                ]
            )

            # Orphan jurnal Rp 50.000 (tagihan tidak ada)
            orphan_je = JournalEntry(
                tenant_id=tenant_a_pub,
                branch_id=ta["branch_id"],
                entry_number=f"JRN-{date_token}-9002",
                entry_date=inv_date,
                reference_type="customer_invoice",
                reference_id=str(uuid.uuid4()),
                description="Tagihan Yatim Rp 50.000",
                total_debit=Decimal("50000.00"),
                total_credit=Decimal("50000.00"),
            )
            db.add(orphan_je)
            db.flush()
            db.add_all(
                [
                    JournalLine(
                        tenant_id=tenant_a_pub,
                        journal_entry_id=orphan_je.id,
                        account_id=coa["1103"].id,
                        debit=Decimal("50000.00"),
                        credit=Decimal("0.00"),
                    ),
                    JournalLine(
                        tenant_id=tenant_a_pub,
                        journal_entry_id=orphan_je.id,
                        account_id=coa["4103"].id,
                        debit=Decimal("0.00"),
                        credit=Decimal("50000.00"),
                    ),
                ]
            )

            # Legacy POS sale journal mengandung Dr 1104 / Cr 3102 (Gudang Fallback) -> harus dibersihkan
            legacy_pos_je = JournalEntry(
                tenant_id=tenant_a_pub,
                branch_id=ta["branch_id"],
                entry_number=f"JRN-{date_token}-9003",
                entry_date=inv_date,
                reference_type="pos_sale",
                reference_id=str(uuid.uuid4()),
                description="Penjualan POS Legacy Fallback",
                total_debit=Decimal("1600000.00"),
                total_credit=Decimal("1600000.00"),
            )
            db.add(legacy_pos_je)
            db.flush()
            db.add_all(
                [
                    JournalLine(
                        tenant_id=tenant_a_pub,
                        journal_entry_id=legacy_pos_je.id,
                        account_id=coa["1101"].id,
                        debit=Decimal("1000000.00"),
                        credit=Decimal("0.00"),
                    ),
                    JournalLine(
                        tenant_id=tenant_a_pub,
                        journal_entry_id=legacy_pos_je.id,
                        account_id=coa["4101"].id,
                        debit=Decimal("0.00"),
                        credit=Decimal("1000000.00"),
                    ),
                    JournalLine(
                        tenant_id=tenant_a_pub,
                        journal_entry_id=legacy_pos_je.id,
                        account_id=coa["1104"].id,
                        debit=Decimal("600000.00"),
                        credit=Decimal("0.00"),
                        memo="Pengadaan otomatis Gudang Fallback (LEGACY-POS)",
                    ),
                    JournalLine(
                        tenant_id=tenant_a_pub,
                        journal_entry_id=legacy_pos_je.id,
                        account_id=coa["3102"].id,
                        debit=Decimal("0.00"),
                        credit=Decimal("600000.00"),
                        memo="Penyesuaian persediaan pengadaan langsung (LEGACY-POS)",
                    ),
                ]
            )

            # Jalankan rekonsiliasi 2x (idempoten)
            stats_1 = reconcile_sak_journals_task46a(db)
            stats_2 = reconcile_sak_journals_task46a(db)
            db.commit()

            assert stats_1["duplicates_removed"] >= 1, stats_1
            assert stats_1["orphans_removed"] >= 1, stats_1
            assert stats_1["fallback_3102_cleaned"] >= 1, stats_1
            assert stats_1["entry_numbers_fixed"] >= 2, stats_1
            assert stats_2 == {
                "duplicates_removed": 0,
                "orphans_removed": 0,
                "fallback_3102_cleaned": 0,
                "manual_3102_reclassified": 0,
                "entry_numbers_fixed": 0,
            }, f"Rekonsiliasi harus idempoten penuh pada pemanggilan kedua: {stats_2}"

            # Verifikasi jumlah & total jurnal tagihan persis 51 transaksi = Rp 5.300.000
            inv_cnt, inv_sum = db.execute(
                select(func.count(JournalEntry.id), func.coalesce(func.sum(JournalEntry.total_debit), 0)).where(
                    JournalEntry.tenant_id == tenant_a_pub,
                    JournalEntry.reference_type == "customer_invoice",
                )
            ).one()
            assert int(inv_cnt) == 51, f"Jumlah jurnal tagihan harus 51, aktual {inv_cnt}"
            assert Decimal(str(inv_sum)) == Decimal("5300000.00"), f"Total tagihan harus 5300000.00, aktual {inv_sum}"

            # Verifikasi seluruh entry_number berformat JRN-YYYYMMDD-XXXX dan 3102 bersih
            all_entries = (
                db.execute(select(JournalEntry).where(JournalEntry.tenant_id == tenant_a_pub))
                .scalars()
                .all()
            )
            for je in all_entries:
                assert JOURNAL_NUMBER_PATTERN.match(je.entry_number), f"Format nomor salah: {je.entry_number}"
                assert je.total_debit == je.total_credit

            cnt_3102 = int(
                db.execute(
                    select(func.count(JournalLine.id))
                    .join(ChartOfAccount, ChartOfAccount.id == JournalLine.account_id)
                    .where(JournalLine.tenant_id == tenant_a_pub, ChartOfAccount.code == "3102")
                ).scalar_one()
                or 0
            )
            assert cnt_3102 == 0, f"Baris 3102 harus 0 setelah rekonsiliasi, aktual {cnt_3102}"
            print("[PASS] 1. Rekonsiliasi idempoten: 51 tagihan = Rp 5.300.000, duplikat/orphan bersih, 3102 bersih, format JRN-YYYYMMDD-XXXX seragam.")

        client_a = TestClient(app)
        client_b = TestClient(app)
        for cl, info in ((client_a, ta), (client_b, tb)):
            r_login = cl.post("/api/auth/login", json={"identifier": info["owner_ident"], "password": info["pin"]})
            assert r_login.status_code == 200, r_login.text

        # 2. Tambah transaksi POS Sales-First dengan DP & Piutang Rp 2.400.000 + Titipan Ongkir Rp 200.000
        #    Total Piutang 1103 = 5.300.000 + 2.400.000 = Rp 7.700.000; Total Kewajiban 2103 = Rp 200.000
        r_pos = client_a.post(
            "/api/v1/pos/sales",
            json={
                "client_request_id": str(uuid.uuid4()),
                "customer_name": "Pembeli Tempo SAK",
                "payment_method": "tempo",
                "paid_amount": "500000.00",
                "dp_payment_channel": "cash",
                "discount_amount": "0.00",
                "packing_fee": "0.00",
                "shipping_fee": "200000.00",
                "has_shipping": True,
                "shipping_payer": "buyer",
                "items": [
                    {
                        "source_mode": "direct",
                        "item_name": "Koi Kohaku Super 46A",
                        "qty": 2,
                        "unit_hpp": "400000.00",
                        "unit_price": "1350000.00",
                    }
                ],
            },
            headers=_csrf_headers(client_a),
        )
        assert r_pos.status_code == 201, r_pos.text

        # Pastikan POS baru TIDAK membuat baris 3102 dan hanya membuat 5101/1104
        with SessionLocal() as db:
            cnt_3102_pos = int(
                db.execute(
                    select(func.count(JournalLine.id))
                    .join(ChartOfAccount, ChartOfAccount.id == JournalLine.account_id)
                    .where(JournalLine.tenant_id == tenant_a_pub, ChartOfAccount.code == "3102")
                ).scalar_one()
                or 0
            )
            assert cnt_3102_pos == 0, "POS Sales-First baru dilarang membuat baris akun Ekuitas 3102!"

        # Cek Neraca Fase A sebelum utang usaha manual stock-in
        as_of_str = inv_date.isoformat()
        r_bs_a = client_a.get("/api/v1/reports/balance-sheet", params={"as_of_date": as_of_str})
        assert r_bs_a.status_code == 200, r_bs_a.text
        bs_a = r_bs_a.json()
        assert bs_a["is_balanced"] is True, bs_a
        assert "SAK EMKM" in bs_a["sak_standard"]
        bs_assets_map = {x["account_code"]: Decimal(str(x["amount"])) for x in bs_a["assets"]}
        bs_liab_map = {x["account_code"]: Decimal(str(x["amount"])) for x in bs_a["liabilities"]}
        bs_eq_codes = {x["account_code"] for x in bs_a["equities"]}
        assert bs_assets_map["1103"] == Decimal("7700000.00"), bs_assets_map
        assert bs_liab_map["2103"] == Decimal("200000.00"), bs_liab_map
        assert Decimal(str(bs_a["total_liabilities"])) == Decimal("200000.00"), bs_a
        assert "3102" not in bs_eq_codes, f"3102 tidak boleh tampil di III. Ekuitas/Modal: {bs_eq_codes}"
        print("[PASS] 2. POS baru nol 3102; Neraca menampilkan Piutang 1103=Rp 7.700.000, Titipan Ongkir 2103=Rp 200.000, Ekuitas bersih.")

        # 3. Uji pemisahan 4109 (Pendapatan Lain-Lain Non-Operasional) & 6109 (Beban Pajak UMKM) di Laba Rugi
        r_inc_4109 = client_a.post(
            "/api/v1/finance/incomes",
            json={
                "client_request_id": str(uuid.uuid4()),
                "income_date": as_of_str,
                "category_account_code": "4109",
                "title": "Pendapatan Bunga Bank Non-Ops 46A",
                "amount": "150000.00",
                "payment_method": "transfer",
            },
            headers=_csrf_headers(client_a),
        )
        assert r_inc_4109.status_code == 201, r_inc_4109.text

        # Catat pembayaran pajak UMKM 6109 Rp 50.000 via TaxRecord + endpoint /finance/tax/{id}/pay
        with SessionLocal() as db:
            tr = TaxRecord(
                tenant_id=tenant_a_pub,
                branch_id=ta["branch_id"],
                period_key=f"{as_of_str}_{as_of_str}",
                tax_type="UMKM",
                period_start=inv_date,
                period_end=inv_date,
                due_date=inv_date + timedelta(days=15),
                taxable_turnover=Decimal("10000000.00"),
                tax_due_amount=Decimal("50000.00"),
                is_paid=False,
            )
            db.add(tr)
            db.commit()
            tax_pub = tr.public_id

        r_tax_pay = client_a.post(
            f"/api/v1/finance/tax/{tax_pub}/pay",
            json={
                "client_request_id": str(uuid.uuid4()),
                "paid_at": as_of_str,
                "paid_amount": "50000.00",
                "payment_method": "cash",
                "payment_notes": "Setor PPh Final UMKM uji 46A",
            },
            headers=_csrf_headers(client_a),
        )
        assert r_tax_pay.status_code == 200, r_tax_pay.text

        # Uji stok masuk manual dengan input legacy "3102" otomatis diarahkan ke "2101" Utang Usaha
        r_manual = client_a.post(
            "/api/v1/inventory/stock-in",
            json={
                "item_name": "Pelet Koi Pro 46A",
                "movement_type": "stock_in",
                "qty": 10,
                "unit_cost": "25000.00",
                "credit_account_code": "3102",
            },
            headers=_csrf_headers(client_a),
        )
        assert r_manual.status_code == 201, r_manual.text

        r_pl = client_a.get(
            "/api/v1/reports/profit-loss",
            params={"start_date": as_of_str, "end_date": as_of_str},
        )
        assert r_pl.status_code == 200, r_pl.text
        pl = r_pl.json()
        assert "SAK EMKM" in pl["sak_standard"]
        rev_codes = {x["account_code"] for x in pl["revenues"]}
        exp_codes = {x["account_code"] for x in pl["expenses"]}
        other_codes = {x["account_code"] for x in pl["other_incomes"]}
        tax_codes = {x["account_code"] for x in pl["tax_expenses"]}
        assert "4109" not in rev_codes, f"4109 tidak boleh ada di Pendapatan Usaha: {rev_codes}"
        assert "6109" not in exp_codes, f"6109 tidak boleh ada di Beban Operasional: {exp_codes}"
        assert "4109" in other_codes and Decimal(str(pl["total_other_income"])) == Decimal("150000.00"), pl
        assert "6109" in tax_codes and Decimal(str(pl["total_tax_expense"])) == Decimal("50000.00"), pl
        # Hitungan berjenjang: total_revenue = 5.300.000 (4103) + 1.000.000 (4101 legacy) + 2.700.000 (4101 baru) = 9.000.000
        # total_cogs = 800.000 -> gross_profit = 8.200.000 -> operating_profit = 8.200.000
        # profit_before_tax = 8.350.000 -> net_profit = 8.300.000
        assert Decimal(str(pl["total_revenue"])) == Decimal("9000000.00"), pl
        assert Decimal(str(pl["total_cogs"])) == Decimal("800000.00"), pl
        assert Decimal(str(pl["gross_profit"])) == Decimal("8200000.00"), pl
        assert Decimal(str(pl["operating_profit"])) == Decimal("8200000.00"), pl
        assert Decimal(str(pl["profit_before_tax"])) == Decimal("8350000.00"), pl
        assert Decimal(str(pl["net_profit"])) == Decimal("8300000.00"), pl

        r_bs_b = client_a.get("/api/v1/reports/balance-sheet", params={"as_of_date": as_of_str})
        assert r_bs_b.status_code == 200, r_bs_b.text
        bs_b = r_bs_b.json()
        assert bs_b["is_balanced"] is True, bs_b
        assert Decimal(str(bs_b["current_earnings"])) == Decimal(str(pl["net_profit"])), (bs_b, pl)
        liab_b_map = {x["account_code"]: Decimal(str(x["amount"])) for x in bs_b["liabilities"]}
        assert liab_b_map["2101"] == Decimal("250000.00"), f"Legacy 3102 manual stock-in harus masuk 2101: {liab_b_map}"
        assert "3102" not in {x["account_code"] for x in bs_b["equities"]}
        print("[PASS] 3. Klasifikasi Laba Rugi (4109 & 6109 terpisah), normalisasi 3102->2101, & Neraca seimbang.")

        # 4. Uji Cetak PDF A4 Buku Besar, Laba Rugi & Neraca + isolasi Tenant B
        res_pdf_pl = client_a.get(
            "/api/v1/reports/export-pdf/profit_loss",
            params={"start_date": as_of_str, "end_date": as_of_str},
        )
        assert res_pdf_pl.status_code == 200
        pl_stream = _extract_pdf_text_streams(res_pdf_pl.content)
        assert "LAPORAN LABA RUGI" in pl_stream
        assert "SAK EMKM / SAK Entitas Privat" in pl_stream
        assert "PENDAPATAN / BEBAN LAIN-LAIN" in pl_stream
        assert "LABA / RUGI SEBELUM PAJAK" in pl_stream
        assert "BEBAN PAJAK" in pl_stream
        assert "4103" in pl_stream and "4105" in pl_stream

        res_pdf_bs = client_a.get(
            "/api/v1/reports/export-pdf/balance_sheet",
            params={"as_of_date": as_of_str},
        )
        assert res_pdf_bs.status_code == 200
        bs_stream = _extract_pdf_text_streams(res_pdf_bs.content)
        assert "NERACA KEUANGAN" in bs_stream
        assert "SAK EMKM / SAK Entitas Privat" in bs_stream
        assert "Total Kewajiban" in bs_stream
        assert "Total Ekuitas + Laba" in bs_stream
        assert "3102" not in bs_stream, "3102 tidak boleh muncul pada PDF Neraca!"
        assert bs_stream.count("SEIMBANG") == 1, f"Kata SEIMBANG tidak boleh diulang di PDF Neraca! count={bs_stream.count('SEIMBANG')}"

        res_pdf_gl = client_a.get(
            "/api/v1/reports/export-pdf/general_ledger",
            params={"start_date": as_of_str, "end_date": as_of_str},
        )
        assert res_pdf_gl.status_code == 200
        gl_stream = _extract_pdf_text_streams(res_pdf_gl.content)
        assert "BUKU BESAR SAK" in gl_stream
        assert "SAK EMKM / SAK Entitas Privat" in gl_stream
        assert f"JRN-{date_token}-0051" in gl_stream, "Nomor jurnal penuh JRN-YYYYMMDD-0051 tidak boleh terpotong!"

        # Isolasi Tenant B: Tenant B hanya melihat datanya sendiri (kosong, tidak bocor Tenant A)
        r_gl_b = client_b.get(
            "/api/v1/reports/general-ledger",
            params={"start_date": as_of_str, "end_date": as_of_str},
        )
        assert r_gl_b.status_code == 200
        assert r_gl_b.json()["total"] == 0, "Data Tenant A bocor ke Tenant B!"
        r_pdf_b = client_b.get(
            "/api/v1/reports/export-pdf/general_ledger",
            params={"start_date": as_of_str, "end_date": as_of_str},
        )
        assert r_pdf_b.status_code == 200
        assert ta["farm_name"].upper() not in _extract_pdf_text_streams(r_pdf_b.content)
        print("[PASS] 4. Cetak PDF A4 (judul utuh, 4109/6109 terpisah, kolom JRN utuh, tanpa 3102/SEIMBANG ganda) & isolasi Tenant lulus!")
        print("SEMUA PENGUJIAN TASK_46A LULUS 100%.")
    finally:
        _cleanup_tenant(tenant_a_pub)
        _cleanup_tenant(tenant_b_pub)


if __name__ == "__main__":
    run_test()
