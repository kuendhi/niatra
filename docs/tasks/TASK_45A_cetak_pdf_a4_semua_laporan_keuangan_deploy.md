# TASK_45A — Ekspor & Cetak PDF A4 Berbasis Query Data Lengkap untuk Semua Laporan Keuangan + Auto-Deploy

## [Scope]
- Backend:
  - `backend/app/services/financial_report_pdf_service.py` *(baru — generator A4 SAK Tema Biru Kolam untuk Laba Rugi, Neraca, Buku Besar, Pajak, Analitik Item & Pelanggan, Pengeluaran, Pemasukan, Piutang, serta Pemasukan/Pengeluaran Tetap lengkap dengan grafik batang vektor)*
  - `backend/app/services/cashflow_pdf_service.py` *(penambahan grafik batang vektor Arus Kas Aktivitas SAK)*
  - `backend/app/services/finance_analytics_service.py` *(parameter `unbounded: bool = False` untuk ekspor semua item tanpa batas 20/halaman)*
  - `backend/app/controllers/reports_controller.py` *(endpoint `GET /api/v1/reports/export-pdf/{report_type}` berproteksi JWT, RBAC `finance_sak`/`tax_report`, Tenant Guard, & Audit Log)*
  - `backend/tests/verify_task_45a.py` *(baru)*
- Frontend:
  - `frontend/src/services/financeService.ts` (`exportFinancialReportPdf`)
  - `frontend/src/components/finance/FinancePageHeader.tsx` (tombol `Cetak PDF (A4)` `min-h-[44px]`)
  - `frontend/src/pages/finance/{BalanceSheetPage,ProfitLossPage,GeneralLedgerPage,TaxReportPage,AnalyticsReportPage,ExpensesPage,IncomesPage,ReceivablesPage}.tsx`
  - `frontend/src/components/finance/RecurringLedgerBoard.tsx`

## [Check & Balance]
- Seluruh fitur existing POS, Wizard Penjualan, Anti-Rugi 2%, Buat Kuitansi, Piutang/KOL, Rekap AI, Stock Opname, endpoint CSV `/api/v1/reports/export/{report_type}`, serta `/api/v1/finance/cashflow/export-pdf` tetap utuh.
- Perhitungan uang di PDF tetap memakai `Decimal(18,2)` murni tanpa `float` aritmatika uang; isolasi `tenant_id` dikunci dari token JWT aktif.

## [Implementasi]
- Setiap laporan mengambil **query data lengkap** sesuai filter aktif (tanpa memotong paginasi layar) ke builder PDF vektor A4 berstandar SAK (`%PDF-1.4`) dengan Kop Usaha, periode/filter, kartu KPI, grafik batang vektor bila tersedia, tabel angka `Decimal(18,2)` rata kanan, pembagian halaman otomatis (`Halaman X dari Y`), dan integrasi bridge Android WebView + preview browser.

## [Verifikasi Lokal]
- AST Python 3.9: `0` pelanggaran union syntax.
- `verify_task_45a.py` lulus (uji 401 unauth, ke-11 `report_type` PDF A4 `%PDF-1.4..%%EOF`, multi-halaman Buku Besar 28+ jurnal, unbounded Analitik 23 item + grafik vektor, zero-regression `cashflow/export-pdf`, & isolasi Tenant B).
- `npm run build` di `frontend/` (`tsc -b && vite build`, `MAP_COUNT=0`, `dist/version.json`) lulus.

## [Deploy]
- `git add .` → `git commit -m "feat(reports): add full-query A4 accounting-standard PDF export/print across all financial reports including charts (TASK_45A)"` → `git push origin main`.
