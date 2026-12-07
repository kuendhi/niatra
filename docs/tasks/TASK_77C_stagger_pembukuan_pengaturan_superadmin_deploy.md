# TASK_77C — Terapkan Animasi Kartu Stagger Ringan di Halaman Pembukuan/SAK, Pengaturan & Superadmin + Auto-Deploy

## [Scope]
- Melengkapi penerapan animasi stagger ringan dari `TASK_77A–77B` (`transform: translate3d(0, 12px, 0)` + `opacity`, `350ms`, `cubic-bezier(0.22, 1, 0.36, 1)`, jeda `60ms` cap indeks `8` / maks `480ms`, tampil 1x, `@media (prefers-reduced-motion: no-preference)`) ke seluruh sisa halaman aplikasi:
  - **Pembukuan Keuangan / SAK, AI, & Publik:** `FinanceHubPage.tsx`, `CashFlowPage.tsx` (kartu aktivitas SAK, akun Kas/Bank `1101`/`1102`, & baris mutasi log arus kas terpaginasi), `ProfitLossPage.tsx`, `BalanceSheetPage.tsx`, `GeneralLedgerPage.tsx`, `AnalyticsReportPage.tsx`, `TaxReportPage.tsx`, `AiRecapLogPage.tsx`, `MarketplacePage.tsx`.
  - **Pengaturan & Tim:** `SettingsHubPage.tsx`, `SettingsAddonsPage.tsx`, `TeamAccessSettingsTab.tsx`.
  - **Superadmin:** `SuperAdminPage.tsx`, `SuperAdminPackagesPage.tsx`, `SuperAdminModeAddonsPage.tsx`, `SuperAdminDueMonitoringPage.tsx`.

## [Verifikasi Lokal & Deploy]
- `npm run build` di `frontend/` (`tsc -b && vite build`, `BUILD_EXIT=0`, `MAP_COUNT=0`, `dist/version.json`).
- Nol daemon latar belakang aktif (`uvicorn`/`vite`).
- Commit: `feat(ui): add lightweight staggered card entrance animation across all pages (TASK_77A-77C)` & `git push origin main`.
