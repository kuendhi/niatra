# TASK_12A — Perombakan Total Dashboard Owner Vendor/Outlet, Pintas Arus Kas, Ringkasan Harian & Grafik

## [Scope]
- **Backend:**
  - `backend/app/schemas/dashboard_schema.py` — Schema Pydantic `DashboardDailySeriesPoint` & `DashboardOwnerSummaryResponse`.
  - `backend/app/services/dashboard_service.py` — Engine agregasi harian WIB `Decimal(18,2)` (`build_owner_dashboard_summary`, `compute_monthly_fixed_obligation`).
  - `backend/app/controllers/dashboard_controller.py` & `backend/app/main.py` — Endpoint `GET /api/v1/dashboard/owner-summary` terisolasi `tenant_id` (+ opsional `branch_public_id` anti-IDOR) & guard RBAC `finance_sak.can_view`.
- **Frontend:**
  - `frontend/src/services/dashboardService.ts` — Klien API `getDashboardOwnerSummary()`.
  - `frontend/src/components/dashboard/DashboardCharts.tsx` — Grafik inline SVG ringan offline (`SevenDayCashflowChart`, `TodayCashVsReceivableChart`) Tema Biru Kolam.
  - `frontend/src/pages/DashboardPage.tsx` — Perombakan total Dashboard Owner: tombol pintas utama `Buka Arus Kas`, aksi cepat harian, kartu status Untung/Rugi/Impas hari ini, 6 kartu metrik harian/piutang/tanggungan bulanan (`Decimal` Rupiah format titik), serta grafik 7 hari & komposisi cash vs piutang.
  - `frontend/src/components/AppShell.tsx` & `frontend/src/components/MobileBottomNavModal.tsx` — Audit & perapian menu tumpang tindih/ganda serta pintasan cepat `Arus Kas`.

## [Check & Balance]
- Nol regresi pada `DailyWizardCard` (`TASK_09A`), `PosCashierPage`, `Anti-Rugi 2%`, `CustomerReceivablesPage` (`TASK_11F`), dan `TaxReportPage` (`TASK_11G`).
- Seluruh kalkulasi uang memakai `Decimal(18,2)` dan batas hari WIB tanpa menyentuh akun `3101` (modal) maupun `2103` (titipan ongkir) sebagai pendapatan/beban operasional.

## [Verifikasi Lokal]
- AST & strict Python 3.9 check (`PY39 STRICT OK`).
- `backend/tests/verify_task_12a.py` + regresi `backend/tests/verify_task_11f.py`.
- `npx tsc --noEmit` & `npm run build` (`MAP_COUNT=0`, `dist/version.json`).

## [Deploy]
- Update `docs/PROGRESS.md`, pastikan tidak ada daemon berjalan, lalu `git push origin main`.
