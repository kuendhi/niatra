# TASK_16B — Laporan Arus Kas: Kartu Saldo Akhir Lebih Mencolok & Ekspor PDF Ukuran A4 Berstandar SAK

## [Scope]
- `backend/app/services/cashflow_pdf_service.py` [NEW] — Query terpadu Arus Kas berbasis SAK (`compute_sak_cash_flow`: sepanjang masa atau terfilter tanggal/cabang/jenis arus/akun/pencarian dengan `Decimal(18,2)`) dan generator PDF A4 pure-Python zero-dependency (`generate_cashflow_sak_a4_pdf`: `%PDF-1.4`, `595.28 x 841.89 pt`, Kop Vendor/Outlet, klasifikasi PSAK 2/SAK Operasi/Investasi/Pendanaan, posisi akun `1101`/`1102`, rincian mutasi multi-halaman, & kotak Saldo Akhir mencolok).
- `backend/app/schemas/finance_schema.py` — Penambahan `CashFlowSakActivitySummary` serta `is_all_time`, `period_label`, & `sak_activities` pada `CashFlowResponse`.
- `backend/app/controllers/reports_controller.py` — Penyatuan `/api/v1/reports/cash-flow` dengan parameter `all_time`, `branch_public_id`, `flow_type`, `account_code`, & `q` (tetap kompatibel dengan pemanggilan default bulan ini).
- `backend/app/controllers/finance_controller.py` — Penambahan endpoint `GET /api/v1/finance/cashflow/export-pdf` (`application/pdf`, `Content-Disposition: inline; filename="laporan-arus-kas-a4.pdf"`, Audit Log `CASHFLOW_PDF_EXPORT`, anti-IDOR `tenant_id` & `branch_public_id`).
- `frontend/src/utils/androidBridge.ts` & `frontend/src/services/api.ts` — Kontrak handler PDF Android Kotlin (`saveOrOpenPdfBase64`, `downloadPdfFromUrl`, `openPdfUrl`) dan helper `apiFetchBinaryBlob` + `dispatchPdfToAndroidOrBrowser` (aman untuk preview/download browser PC serta WebView Android tanpa gagal `blob:` URI).
- `frontend/src/services/financeService.ts` — `exportCashFlowPdf()` dan pembaruan `getCashFlow()` untuk filter lengkap + default Sepanjang Masa.
- `frontend/src/components/finance/FinancePageHeader.tsx` & `frontend/src/pages/finance/CashFlowPage.tsx` — Default filter **Semua Data (Sepanjang Masa)**, kartu hero **Saldo Akhir Kas & Bank** mencolok (Biru Kolam gradient `#063A5E` -> `#0A6EBD` / `#2EC5E6`, atau `#DC2626` jika minus), ringkasan singkat Saldo Awal/Masuk/Keluar/Bersih, kartu Aktivitas SAK, filter arus & akun, serta tombol **`Cetak PDF (A4)`** (`min-h-[44px]`).
- `backend/tests/verify_task_16b.py` [NEW] & `docs/PROGRESS.md` — Uji otonom & log selesai `TASK_16B`.

## [Check & Balance]
- Tidak menambah dependensi eksternal Python baru sehingga langsung berjalan di Shared Hosting cPanel (deploy FTP via `.github/workflows/deploy.yml`).
- Tidak mengubah kontrak bawaan `verify_task_05b.py`, `verify_task_07a.py`, `verify_task_08a.py`, maupun `verify_task_16a.py`.

## [Implementasi]
1. Query & klasifikasi SAK (`Operasi`, `Investasi`, `Pendanaan`) di `cashflow_pdf_service.py` mendukung mode sepanjang masa (default halaman & PDF bila tanggal kosong) maupun rentang terfilter.
2. Halaman `CashFlowPage.tsx` menampilkan kartu hero Saldo Akhir yang sangat mencolok dan tombol `Cetak PDF (A4)` yang memanggil endpoint backend asli dan meneruskannya ke browser PC atau bridge Android Kotlin.

## [Verifikasi Lokal]
- Python 3.9 strict AST check & `py_compile`.
- `tests/verify_task_16b.py`, regresi `tests/verify_task_16a.py`, `tests/verify_task_12a.py`, & `tests/verify_task_14a.py`.
- Frontend `tsc -b && vite build` (`MAP_COUNT=0`, `dist/version.json`) & nol daemon aktif.

## [Deploy]
- Commit & push ke `origin/main` untuk auto-deploy ke Shared Hosting.
