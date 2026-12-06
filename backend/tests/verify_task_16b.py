import re
import sys
import uuid
import zlib
from datetime import datetime, timedelta, timezone
from decimal import Decimal
from pathlib import Path

from fastapi.testclient import TestClient

BACKEND_DIR = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(BACKEND_DIR))

from app.core.database import SessionLocal  # noqa: E402
from app.main import app  # noqa: E402
from app.models.accounting import ChartOfAccount, JournalEntry, JournalLine  # noqa: E402
from tests.verify_task_14a import (  # noqa: E402
    _cleanup_tenant,
    _create_test_tenant,
    _csrf_headers,
)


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


def main() -> None:
    print("== Verify TASK_16B: Laporan Arus Kas Saldo Akhir & Ekspor PDF A4 SAK ==")
    tag = uuid.uuid4().hex[:6]
    t_a = _create_test_tenant(f"16BA{tag}", False)
    t_b = _create_test_tenant(f"16BB{tag}", False)

    wib_now = datetime.now(timezone(timedelta(hours=7)))
    wib_today = wib_now.date()
    old_day = wib_today - timedelta(days=45)

    try:
        c_a = TestClient(app)
        assert (
            c_a.post(
                "/api/auth/login",
                json={"identifier": t_a["owner_ident"], "password": t_a["password"]},
            ).status_code
            == 200
        )
        h_a = _csrf_headers(c_a)

        # 1. Seed 1 jurnal kas lama (45 hari lalu = di luar bulan ini) senilai Rp 1.000.000
        with SessionLocal() as db:
            acc_1101 = (
                db.query(ChartOfAccount)
                .filter(ChartOfAccount.tenant_id == t_a["tenant_id"], ChartOfAccount.code == "1101")
                .one()
            )
            acc_4101 = (
                db.query(ChartOfAccount)
                .filter(ChartOfAccount.tenant_id == t_a["tenant_id"], ChartOfAccount.code == "4101")
                .one()
            )
            old_entry = JournalEntry(
                tenant_id=t_a["tenant_id"],
                branch_id=t_a["branch_id"],
                entry_number=f"JRN-OLD16B-{tag}",
                entry_date=old_day,
                reference_type="pos_sale",
                description="Penjualan Koi Historis 45 Hari Lalu",
                total_debit=Decimal("1000000.00"),
                total_credit=Decimal("1000000.00"),
            )
            db.add(old_entry)
            db.flush()
            db.add_all(
                [
                    JournalLine(
                        journal_entry_id=old_entry.id,
                        tenant_id=t_a["tenant_id"],
                        account_id=acc_1101.id,
                        debit=Decimal("1000000.00"),
                        credit=Decimal("0.00"),
                        memo="Kas masuk historis 16B",
                    ),
                    JournalLine(
                        journal_entry_id=old_entry.id,
                        tenant_id=t_a["tenant_id"],
                        account_id=acc_4101.id,
                        debit=Decimal("0.00"),
                        credit=Decimal("1000000.00"),
                        memo="Pendapatan penjualan historis",
                    ),
                ]
            )
            db.commit()

        # 2. Tambah transaksi hari ini pada Tenant A:
        #    - POS Tunai Rp 500.000 (Operasi Masuk)
        #    - Modal Pemilik 3101 Rp 2.000.000 (Pendanaan Masuk)
        #    - Pengeluaran Pakan 6102 Rp 300.000 (Operasi Keluar)
        r_pos = c_a.post(
            "/api/v1/pos/sales",
            headers=h_a,
            json={
                "client_request_id": f"pos16b-{tag}",
                "customer_name": "Pembeli Arus Kas 16B",
                "payment_method": "cash",
                "paid_amount": "500000.00",
                "items": [
                    {
                        "source_mode": "direct",
                        "item_name": "Showa 16B",
                        "qty": 1,
                        "unit_hpp": "200000.00",
                        "unit_price": "500000.00",
                    }
                ],
            },
        )
        assert r_pos.status_code == 201, r_pos.text

        r_cap = c_a.post(
            "/api/v1/finance/incomes",
            headers=h_a,
            json={
                "client_request_id": f"cap16b-{tag}",
                "income_date": wib_today.isoformat(),
                "category_account_code": "3101",
                "title": "Setoran Modal Awal Koi",
                "amount": "2000000.00",
                "payment_method": "transfer",
            },
        )
        assert r_cap.status_code in (200, 201), r_cap.text

        r_exp = c_a.post(
            "/api/v1/finance/expenses",
            headers=h_a,
            json={
                "client_request_id": f"exp16b-{tag}",
                "expense_date": wib_today.isoformat(),
                "category_account_code": "6102",
                "title": "Beli Pakan Hi-Growth 16B",
                "amount": "300000.00",
                "payment_method": "cash",
            },
        )
        assert r_exp.status_code in (200, 201), r_exp.text

        # 3. Seed transaksi rahasia di Tenant B (untuk cek isolasi mutlak)
        c_b = TestClient(app)
        assert (
            c_b.post(
                "/api/auth/login",
                json={"identifier": t_b["owner_ident"], "password": t_b["password"]},
            ).status_code
            == 200
        )
        r_b_sale = c_b.post(
            "/api/v1/pos/sales",
            headers=_csrf_headers(c_b),
            json={
                "client_request_id": f"pos16bb-{tag}",
                "customer_name": "Rahasia Tenant B",
                "payment_method": "cash",
                "paid_amount": "999000.00",
                "items": [
                    {
                        "source_mode": "direct",
                        "item_name": "Koi Rahasia 16BB",
                        "qty": 1,
                        "unit_hpp": "400000.00",
                        "unit_price": "999000.00",
                    }
                ],
            },
        )
        assert r_b_sale.status_code == 201, r_b_sale.text

        # 4. Uji JSON Cash Flow all_time=true Tenant A (harus gabung data lama + hari ini)
        r_cf = c_a.get("/api/v1/reports/cash-flow?all_time=true")
        assert r_cf.status_code == 200, r_cf.text
        cf = r_cf.json()
        assert cf["is_all_time"] is True
        assert Decimal(cf["opening_balance"]) == Decimal("0.00")
        assert Decimal(cf["total_cash_in"]) == Decimal("3500000.00"), cf
        assert Decimal(cf["total_cash_out"]) == Decimal("300000.00"), cf
        assert Decimal(cf["net_cash_flow"]) == Decimal("3200000.00"), cf
        assert Decimal(cf["closing_balance"]) == Decimal("3200000.00"), cf
        sak = cf["sak_activities"]
        assert Decimal(sak["operating_in"]) == Decimal("1500000.00"), sak
        assert Decimal(sak["operating_out"]) == Decimal("300000.00"), sak
        assert Decimal(sak["financing_in"]) == Decimal("2000000.00"), sak
        print("[PASS] 1. Query Arus Kas all_time + klasifikasi SAK Operasi/Pendanaan Decimal akurat.")

        # 5. Uji endpoint PDF A4 tanpa filter tanggal -> Sepanjang Masa
        r_pdf = c_a.get("/api/v1/finance/cashflow/export-pdf")
        assert r_pdf.status_code == 200, r_pdf.text
        assert r_pdf.headers.get("content-type", "").startswith("application/pdf")
        assert "laporan-arus-kas-a4.pdf" in r_pdf.headers.get("content-disposition", "")
        pdf_bytes = r_pdf.content
        assert pdf_bytes.startswith(b"%PDF-1.4")
        assert b"%%EOF" in pdf_bytes[-64:]
        assert b"/MediaBox [0 0 595.28 841.89]" in pdf_bytes

        decoded_text = _extract_pdf_text_streams(pdf_bytes)
        assert f"Farm Bridge 16BA{tag}".upper() in decoded_text
        assert "LAPORAN ARUS KAS" in decoded_text
        assert "STANDAR AKUNTANSI KEUANGAN (SAK)" in decoded_text
        assert "Semua Data (Sepanjang Masa)" in decoded_text
        assert "SALDO AKHIR KAS & SETARA KAS" in decoded_text
        assert "Rp 3.200.000" in decoded_text
        assert "Penjualan Koi Historis 45 Hari Lalu" in decoded_text
        assert f"16BB{tag}".upper() not in decoded_text
        assert "999.000" not in decoded_text
        print("[PASS] 2. PDF A4 (595.28x841.89) default Sepanjang Masa, Kop Vendor, SAK & isolasi tenant lulus.")

        # 6. Uji filter tanggal hari ini + flow_type=out pada PDF A4
        r_pdf_flt = c_a.get(
            f"/api/v1/finance/cashflow/export-pdf?start_date={wib_today.isoformat()}&end_date={wib_today.isoformat()}&flow_type=out"
        )
        assert r_pdf_flt.status_code == 200, r_pdf_flt.text
        flt_text = _extract_pdf_text_streams(r_pdf_flt.content)
        assert "Beli Pakan Hi-Growth 16B" in flt_text
        assert "Penjualan Koi Historis 45 Hari Lalu" not in flt_text
        assert "-Rp 300.000" in flt_text

        # 7. Uji anti-IDOR branch_public_id lintas tenant -> 404
        r_idor = c_b.get(
            f"/api/v1/finance/cashflow/export-pdf?branch_public_id={t_a['branch_id']}"
        )
        assert r_idor.status_code == 404, r_idor.text
        print("[PASS] 3. Filter tanggal/jenis arus PDF A4 & blokir anti-IDOR cabang lintas tenant lulus.")
        print("SELURUH VERIFIKASI TASK_16B BERHASIL 100%.")
    finally:
        _cleanup_tenant(t_a["tenant_id"])
        _cleanup_tenant(t_b["tenant_id"])


if __name__ == "__main__":
    main()
