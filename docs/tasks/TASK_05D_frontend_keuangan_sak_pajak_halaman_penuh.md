# TASK_05D — Frontend Keuangan, Laporan SAK & Pajak (1 Fitur = 1 Halaman Penuh) & Auto-Deploy

## [Scope]
- Kunci aturan permanen **Arsitektur Halaman Penuh (Page-First, Anti Tab/Modal Berlebihan)** di [GEMINI.md](file:///f:/xampp/htdocs/niatra/GEMINI.md).
- Buat layanan API Keuangan & Laporan SAK + ekspor CSV di [frontend/src/services/financeService.ts](file:///f:/xampp/htdocs/niatra/frontend/src/services/financeService.ts) dan header bersama ultra-compact di [frontend/src/components/finance/FinancePageHeader.tsx](file:///f:/xampp/htdocs/niatra/frontend/src/components/finance/FinancePageHeader.tsx).
- Buat 10 halaman independen (tanpa tab menumpuk & tanpa modal untuk form utama) di `frontend/src/pages/finance/`:
  1. `FinanceHubPage.tsx` (`/app/finance`)
  2. `ProfitLossPage.tsx` (`/app/finance/profit-loss`)
  3. `BalanceSheetPage.tsx` (`/app/finance/balance-sheet`)
  4. `CashFlowPage.tsx` (`/app/finance/cash-flow`)
  5. `GeneralLedgerPage.tsx` (`/app/finance/general-ledger`)
  6. `ReceivablesPage.tsx` (`/app/finance/receivables`)
  7. `ReceivablePayPage.tsx` (`/app/finance/receivables/:publicId/pay`)
  8. `ExpensesPage.tsx` (`/app/finance/expenses`)
  9. `ExpenseCreatePage.tsx` (`/app/finance/expenses/new`)
  10. `TaxReportPage.tsx` (`/app/finance/tax`)
- Perbarui navigasi Sidebar PC (grup **Keuangan & SAK**), Bottom Nav HP (tombol **Keuangan** -> `/app/finance`), rute di [frontend/src/App.tsx](file:///f:/xampp/htdocs/niatra/frontend/src/App.tsx), dan 4 kartu statistik riil + 2 tombol pintas di [frontend/src/pages/DashboardPage.tsx](file:///f:/xampp/htdocs/niatra/frontend/src/pages/DashboardPage.tsx).

## [Check & Balance]
- Gunakan seluruh endpoint TASK_05B (`/api/v1/finance/*` dan `/api/v1/reports/*`).
- Lindungi setiap halaman dengan `canAccess("finance_sak", "view")` / `canAccess("finance_sak", "create_edit")` / `canAccess("tax_report", "view")` serta `can_view_cost` pada Laba Bersih di Dashboard.
- Patuhi Tema Biru Kolam Ikan (`docs/THEME_BIRU_KOLAM.md`), font `Barlow`, kepadatan HP (`padding: 8px`, `gap: 6px`), nominal uang `font-weight: 800`, sukses `#0A6EBD`.

## [Implementasi]
1. Tambahkan aturan Page-First pada `GEMINI.md`.
2. Buat `financeService.ts` dan `FinancePageHeader.tsx`.
3. Implementasikan seluruh 10 halaman independen di `frontend/src/pages/finance/`.
4. Perbarui `App.tsx`, `AppShell.tsx`, dan `DashboardPage.tsx`.

## [Verifikasi Lokal]
- Jalankan `tsc --noEmit` & `npm run build` di `frontend/` (pastikan 0 error TS dan 0 sourcemap).
- Uji langsung di browser pada `375px` (HP) dan `1280px` (PC): akses langsung & refresh rute `/app/finance/*`, lunasi piutang lewat `/app/finance/receivables/:publicId/pay`, catat biaya & setor Titipan Ongkir (`2103`) lewat `/app/finance/expenses/new`, cek `Neraca Seimbang`, Laba Rugi, Arus Kas, Buku Besar, Laporan Pajak, Dashboard statistik riil, serta tombol Unduh CSV.
- Perbarui `docs/PROGRESS.md`.

## [Deploy]
- Jalankan `git status`, verifikasi `.env` tidak ikut ter-track, lalu commit `feat(niatra): split finance sak, tax, receivables & expenses into dedicated pages and auto-deploy (TASK_05D)` dan `git push origin main`.
