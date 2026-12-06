# TASK_12C — Halaman Baru Laporan Analitik Item & Pelanggan (Terlaris, Paling Menguntungkan, Paginasi 20 Item, Pelanggan Loyal & Bermasalah + Grafik Kartu) di Kelompok Finance

## [Scope]
- **Backend:**
  - `backend/app/schemas/analytics_schema.py` — Schema respons analitik `Decimal(18,2)` (`AnalyticsItemRow`, `PaginatedAnalyticsItems`, `AnalyticsCustomerRow`, `AnalyticsChartSeries`, `FinanceAnalyticsReportResponse`).
  - `backend/app/services/finance_analytics_service.py` — Service `build_finance_analytics_report()` terisolasi `tenant_id` (dan opsional `branch_public_id`): item terlaris, item paling menguntungkan (+ fallback aman `cost_unavailable: true` jika tanpa HPP), paginasi maksimal `20` item/halaman (`KoiItem` + penjualan langsung), pelanggan paling loyal & menguntungkan, pelanggan keuangan terburuk (reusing `compute_credit_from_sales` `KOL_1..5` + `reason_summary`), masking ketat saat `!can_view_cost`, & seri grafik kartu.
  - `backend/app/controllers/finance_controller.py` — Endpoint `GET /api/v1/finance/analytics-report` (`page`, `page_size <= 20`, `q`, `days`, `branch_public_id`).
- **Frontend:**
  - `frontend/src/services/financeService.ts` — Klien API `getFinanceAnalyticsReport()` + tipe DTO.
  - `frontend/src/components/finance/AnalyticsChartCard.tsx` — Grafik kartu SVG inline ringan & offline-ready (`HorizontalBarChartCard`, `AllItemsSummaryChartCard`) Tema Biru Kolam.
  - `frontend/src/pages/finance/AnalyticsReportPage.tsx` & `frontend/src/App.tsx` — Halaman penuh `/app/finance/analytics-report` dengan pencarian, filter periode, paginasi 20 item/halaman, & 5 bagian grafik kartu.
  - `frontend/src/pages/finance/FinanceHubPage.tsx`, `frontend/src/pages/settings/SettingsHubPage.tsx`, `frontend/src/components/AppShell.tsx`, & `frontend/src/components/MobileBottomNavModal.tsx` — Tombol di kelompok Finance + menu & ikon pie analitik baru `Analitik Item & Pelanggan`.

## [Check & Balance]
- Nol regresi pada `POS`, `Wizard`, `Anti-Rugi 2%`, `KOL 1–5`, `Dashboard`, `Rekap AI`, maupun masking HPP `!can_view_cost`.

## [Verifikasi Lokal]
- AST strict Python 3.9 check + `backend/tests/verify_task_12c.py` + regresi `verify_task_12b.py` & `verify_task_11f.py`.
- `npx tsc --noEmit` & `npm run build` (`MAP_COUNT=0`, `dist/version.json`).

## [Deploy]
- Update `docs/PROGRESS.md`, pastikan tidak ada daemon berjalan, lalu `git push origin main`.
