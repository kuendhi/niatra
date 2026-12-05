# TASK_07B — Frontend Core ERP: Halaman Penuh Pemasukan & Pengeluaran SAK, Offline Sync & Auto-Deploy

## [Scope]
- `frontend/src/utils/androidBridge.ts` (`'operational_income'`)
- `frontend/src/pages/SyncQueuePage.tsx` (`actionTypeLabel` Pemasukan)
- `frontend/src/services/financeService.ts` (`getFinanceCategories`, `getIncomes`, `createIncome` offline sync, perluasan `EXPENSE_CATEGORY_OPTIONS` / `INCOME_CATEGORY_OPTIONS` / `COA_FILTER_OPTIONS` / `ReportExportType`)
- `frontend/src/pages/finance/ExpensesPage.tsx` & `ExpenseCreatePage.tsx` (chip grid cepat 9 kategori + filter + Unduh CSV `expenses`)
- `frontend/src/pages/finance/IncomesPage.tsx` & `IncomeCreatePage.tsx` (2 halaman penuh terpisah khusus Pemasukan Non-POS & Modal `3101`)
- `frontend/src/pages/finance/FinanceHubPage.tsx`, `TaxReportPage.tsx`, `DashboardPage.tsx`
- `frontend/src/App.tsx`, `frontend/src/components/AppShell.tsx`, `frontend/src/components/MobileBottomNavModal.tsx`
- `docs/PROGRESS.md`

## [Check & Balance]
- Fitur POS Sales-First, Laporan SAK existing, Pengaturan, Sidebar PC, Bottom Nav icon-only, & Landing Page APK Beta (`TASK_06G`) tidak boleh rusak.
- Pemasukan wajib berupa **halaman terpisah** (`/app/finance/incomes` dan `/app/finance/incomes/new`), bukan tab di dalam Pengeluaran maupun modal form.
- Tema 100% Biru Kolam Ikan (`Barlow`, `#0A6EBD`, `#063A5E`, `#2EC5E6`, `#E6F4FB`, `#FFFFFF`, `#0B2A3F`; nol hijau emerald/emas/neon/dark mode total).

## [Implementasi]
1. Perbarui `androidBridge.ts`, `SyncQueuePage.tsx`, dan `financeService.ts` dengan endpoint `TASK_07A` + dukungan antrean offline `operational_income`.
2. Tingkatkan `ExpensesPage.tsx` (filter kategori lengkap + ekspor CSV `expenses`) dan `ExpenseCreatePage.tsx` (grid chip kategori cepat 2–3 kolom + dampak SAK 1 baris).
3. Bangun halaman penuh `IncomesPage.tsx` (`/app/finance/incomes`) dan `IncomeCreatePage.tsx` (`/app/finance/incomes/new`).
4. Perbarui `App.tsx`, `FinanceHubPage.tsx`, `AppShell.tsx`, `MobileBottomNavModal.tsx`, `DashboardPage.tsx`, dan `TaxReportPage.tsx`.

## [Verifikasi Lokal]
- `tsc --noEmit` & `npm run build` (`sourcemap: false`, nol `.map`).
- Uji E2E di browser pada XAMPP lokal (HP `360x800` & PC `1280x800`): catat 1 Pengeluaran (`6104` Packing) & 2 Pemasukan (`4103` Jasa & `3101` Modal), verifikasi Laba Rugi, Neraca (`Neraca Seimbang`), Arus Kas, Buku Besar, Laporan Pajak, Modal Grid 5 Kolom Mobile, dan cek tampilan HP `360px` (Barlow, ultra-compact, tanpa hijau/emas).

## [Deploy]
- Update `docs/PROGRESS.md`, lalu `git add .`, `git commit`, dan `git push origin main`.
