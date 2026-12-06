# TASK_46B — Perbaikan Laporan Arus Kas, Laporan Pemasukan, & Laporan Pajak SAK + Auto-Deploy

## [Scope]
- Backend Schema, Service, Model, Migrasi & Controller:
  - `backend/app/schemas/finance_schema.py`
  - `backend/app/services/cashflow_pdf_service.py`
  - `backend/app/models/tenant_setting.py`
  - `backend/app/services/tax_record_service.py`
  - `backend/app/core/init_db.py`
  - `backend/app/controllers/reports_controller.py`
  - `backend/app/services/financial_report_pdf_service.py`
- Frontend Layanan & Halaman Keuangan:
  - `frontend/src/services/financeService.ts`
  - `frontend/src/pages/finance/CashFlowPage.tsx`
  - `frontend/src/pages/finance/IncomesPage.tsx`
  - `frontend/src/pages/finance/TaxReportPage.tsx`
- Verifikasi & Dokumentasi:
  - `backend/tests/verify_task_46b.py`
  - `docs/PROGRESS.md`

## [Check & Balance]
- Pertahankan seluruh fitur existing termasuk `TASK_46A` (rekonsiliasi jurnal, penghentian `3102`, pemisahan `4109` & `6109` Laba Rugi, serta `GET /api/v1/finance/cashflow/export-pdf`).
- Patuhi Python 3.9 strict (`Optional`, `List`, `Dict`, tanpa `X | None`), `Decimal(18,2)`, dan isolasi `tenant_id` dari token JWT aktif.

## [Implementasi]
1. **Laporan Arus Kas (`cashflow_pdf_service.py`, `finance_schema.py`):**
   - Perbarui rentang tanggal transaksi aktual pada `period_label` saat mode `all_time=True`.
   - Hitung `period_net_profit`, `active_receivables_total` (1103), dan `reconciliation_note` (rekonsiliasi Laba Bersih vs Arus Kas Bersih akibat piutang aktif).
   - Perbaiki kop PDF (`LAPORAN ARUS KAS` utuh), perataan kolom *I. Ringkasan Arus Kas Menurut Aktivitas* agar `Kas Masuk` dan `Kas Keluar` tidak tumpang tindih/tertukar, format bersih `Rp 0 + Rp 1.900.000 = Rp 1.900.000`, serta kotak catatan rekonsiliasi Laba vs Kas dan garis footer per halaman.
2. **Laporan Pemasukan (`reports_controller.py`, `financial_report_pdf_service.py`):**
   - Hilangkan kata `Modal` dari subjudul pendapatan (`Pemasukan Non-POS (Jasa, Komisi & Lain-Lain)`), pisahkan modal `3101` saat tampilan semua pemasukan non-POS, jelaskan cakupan filter & perbandingan kas masuk non-POS (termasuk pelunasan tunai tagihan) vs akrual non-POS `4103..4109`, perbaiki teks terpotong `4109 Pendapatan Lain-Lain`, dan cegah duplikasi baris total bawah saat hanya 1 baris.
3. **Laporan Pajak (`tenant_setting.py`, `tax_record_service.py`, `init_db.py`, `reports_controller.py`, `financial_report_pdf_service.py`):**
   - Aktifkan default `umkm_final_tax_enabled = True` (`0.50%`) + `tax_rule_note` eksplisit (aturan PPh Final UMKM PP 23/2018 & PP 55/2022 beserta catatan batas omzet WP OP Rp 500 juta/tahun).
   - Cegah duplikasi `TaxRecord` tumpang tindih pada bulan kalender yang sama di `upsert_tax_record()`, `list_tenant_tax_records()`, dan `reconcile_tax_records_task46b(db)`.
   - Rapikan margin & tata letak blok catatan Titipan Ongkir / aturan pajak sebelum bagian `II. Riwayat Kewajiban & Pembayaran Pajak`.
4. **Frontend Tema Biru Kolam:**
   - Perbarui `financeService.ts`, `CashFlowPage.tsx`, `IncomesPage.tsx`, dan `TaxReportPage.tsx`.

## [Verifikasi Lokal]
- AST & `py_compile` Python 3.9 strict pada seluruh file `.py` yang diubah.
- `python -m app.core.init_db` 2x (idempoten).
- `backend/tests/verify_task_46b.py` + tes regresi (`46a`, `45a`, `44a_audit`, `43a`, `40a`, `35a`).
- `npm run build` di `frontend/` (`MAP_COUNT=0`, `dist/version.json`).

## [Deploy]
- Pastikan nol daemon berjalan (`uvicorn`/`vite`), update `docs/PROGRESS.md`, `git status`, `git add .`, `git commit`, dan `git push origin main`.
