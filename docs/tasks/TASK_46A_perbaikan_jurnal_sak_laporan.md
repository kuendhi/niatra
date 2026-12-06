# TASK_46A — Perbaikan Sumber Jurnal SAK (Hapus Kelebihan Rp 50.000 & Koreksi Akun 3102 Gudang Fallback), Buku Besar, Laba Rugi & Neraca

## [Scope]
- Backend Accounting, Invoice, Schema & Migrasi:
  - `backend/app/services/accounting_service.py`
  - `backend/app/services/invoice_service.py`
  - `backend/app/schemas/pos_schema.py`
  - `backend/app/core/init_db.py`
- Backend Laporan SAK & Cetak PDF A4:
  - `backend/app/schemas/finance_schema.py`
  - `backend/app/controllers/reports_controller.py`
  - `backend/app/services/cashflow_pdf_service.py`
  - `backend/app/services/financial_report_pdf_service.py`
- Frontend Layanan, Halaman Laporan & Stok:
  - `frontend/src/services/financeService.ts`
  - `frontend/src/services/posService.ts`
  - `frontend/src/pages/finance/ProfitLossPage.tsx`
  - `frontend/src/pages/finance/BalanceSheetPage.tsx`
  - `frontend/src/pages/finance/GeneralLedgerPage.tsx`
  - `frontend/src/pages/InventoryPage.tsx`
  - `frontend/src/pages/wizard/IncomeWizardPage.tsx`
- Verifikasi & Dokumentasi:
  - `backend/tests/verify_task_46a.py`
  - `docs/PROGRESS.md`

## [Check & Balance]
- Pertahankan seluruh fitur existing: POS Sales-First (`auto_in`/`sale_out` di `inventory_movements`), Wizard Penjualan, Anti-Rugi 2%, Buat Kuitansi & Tagihan, Piutang/KOL, Rekap AI, Stock Opname, isolasi `tenant_id` dari token JWT aktif, dan kompatibilitas Python 3.9 (`Optional`, `List`, `Dict`, `Union`, tanpa `X | None`).
- Pertahankan nama akun COA `4103` (`Pendapatan Jasa & Perawatan`), `4105` (`Pendapatan Penjualan Non-Kasir`), `4109` (`Pendapatan Lain-Lain`), dan `6109` (`Beban Pajak & PPh Final UMKM`) agar kompatibel dengan audit & riwayat existing.
- Jaga agar seluruh nominal tetap `Decimal(18,2)` (`DECIMAL(18,2)` di MySQL, tanpa `float`).

## [Implementasi]
1. **Sumber Jurnal SAK, Anti-Duplikasi & Akun `3102`:**
   - Hapus `3102` dari `STANDARD_SAK_COA` untuk tenant baru dan nonaktifkan `3102` setelah rekonsiliasi.
   - Hentikan posting otomatis `Dr 1104 / Cr 3102` pada `post_pos_sale_journal()` dan `_post_customer_invoice_issue_journal()` (tetap pertahankan `InventoryMovement` `auto_in`/`sale_out` dan jurnal `Dr 5101 HPP / Cr 1104 Persediaan`).
   - Tambahkan penjaga idempotensi (`reference_type` + `reference_id`) di `post_pos_sale_journal()` dan `_post_customer_invoice_issue_journal()`, serta validasi format nomor jurnal `JRN-YYYYMMDD-XXXX` di `create_balanced_journal()`.
   - Update `ManualStockInCreate` menjadi `1101 | 1102 | 2101 | 3101` (default `2101 Utang Usaha`, otomatis normalisasi input legacy `3102` -> `2101`).
   - Tambahkan `reconcile_sak_journals_task46a(db)` idempoten dan jalankan di `init_db.seed_initial_data(db)` untuk membersihkan duplikasi/orphan jurnal tagihan, menghapus pasangan `1104/3102` pada `pos_sale`/`customer_invoice`, mereklasifikasi baris `3102` tersisa ke `2101`, dan menyeragamkan seluruh nomor jurnal non-standar ke `JRN-YYYYMMDD-XXXX`.
2. **Klasifikasi & Cetak A4 Laba Rugi, Neraca & Buku Besar:**
   - Pisahkan `4109 Pendapatan Lain-Lain` ke `other_incomes` (`total_other_income`) setelah Laba/Rugi Usaha, dan `6109 Beban Pajak & PPh Final UMKM` ke `tax_expenses` (`total_tax_expense`) setelah Laba/Rugi Sebelum Pajak.
   - Cantumkan acuan `SAK EMKM / SAK Entitas Privat` di API, web UI, dan kop A4 PDF.
   - Perbaiki estimator lebar huruf Helvetica di `cashflow_pdf_service.py` dan tata letak kop kanan di `financial_report_pdf_service.py` agar judul `LAPORAN LABA RUGI` tidak terpotong.
   - Lebarkan kolom *Tanggal / No. Jurnal* di cetak A4 Buku Besar agar tanggal dan nomor `JRN-YYYYMMDD-XXXX` tampil utuh.
   - Bersihkan `3102` bersaldo nol dari `III. Ekuitas/Modal` Neraca, tata kartu ringkasan atas Neraca (`Total Aset`, `Total Kewajiban`, `Total Ekuitas + Laba`) agar selaras dengan rincian bawah, dan hapus pengulangan kata `SEIMBANG`.
3. **Frontend Tema Biru Kolam:**
   - Perbarui `financeService.ts`, `ProfitLossPage.tsx`, `BalanceSheetPage.tsx`, `GeneralLedgerPage.tsx`, `InventoryPage.tsx`, `posService.ts`, dan `IncomeWizardPage.tsx` dengan Tema Biru Kolam Ikan (`Barlow`, `#0A6EBD`, `#063A5E`, `#2EC5E6`, `#E6F4FB`).

## [Verifikasi Lokal]
- Cek Python 3.9 strict & `py_compile` semua file `.py` yang diubah.
- Jalankan `python -m app.core.init_db` 2x (idempotensi).
- Jalankan `backend/tests/verify_task_46a.py` dan tes regresi (`verify_task_45a.py`, `verify_task_05b.py`, `verify_task_07a.py`, `verify_task_11g.py`, `verify_task_43a.py`).
- Jalankan `npm run build` di `frontend/` dan verifikasi tanpa `.map` & tersedia `dist/version.json`.

## [Deploy]
- Pastikan nol daemon berjalan (`uvicorn`/`vite`), update `docs/PROGRESS.md`, `git status` (`.env` tidak ikut ter-track), `git add .`, `git commit`, dan `git push origin main`.
