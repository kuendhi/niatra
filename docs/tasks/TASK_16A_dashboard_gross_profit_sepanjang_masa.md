# TASK_16A — Ubah Kartu "Untung Hari Ini" dari Omset Menjadi Gross Profit / Rugi Bersih Hari Ini + Tampilkan Gross Profit / Rugi Sepanjang Masa di Dashboard

## [Scope]
- `backend/app/schemas/dashboard_schema.py` — Penambahan field `today_cogs_total`, `today_gross_revenue_total`, `today_gross_profit`, `today_gross_status`, `all_time_revenue_total`, `all_time_cogs_total`, `all_time_gross_profit`, & `all_time_gross_status` (`Decimal(18,2)` & status `"profit" | "loss" | "breakeven"`).
- `backend/app/services/dashboard_service.py` — Perhitungan **Gross Profit / Rugi Kotor Hari Ini** (`today_gross_profit`: pendapatan kotor hari ini minus total HPP item terjual hari ini, default HPP `0.00` aman jika item tanpa catatan HPP) dan **Gross Profit / Rugi Kotor Sepanjang Masa** (`all_time_gross_profit`) terisolasi `tenant_id` (+ scope cabang opsional).
- `frontend/src/services/dashboardService.ts` — Pembaruan interface `DashboardOwnerSummaryDto` untuk field Gross Profit / Rugi Hari Ini & Sepanjang Masa.
- `frontend/src/pages/DashboardPage.tsx` — Penggantian nilai utama kartu Untung/Rugi di Dashboard menjadi **Untung/Rugi Kotor Hari Ini** (`today_gross_profit`, bukan omzet) lengkap dengan info omzet & HPP terpisah, serta penambahan kolom **Untung/Rugi Kotor Sepanjang Masa** (`all_time_gross_profit`) dengan Tema Biru Kolam & `CardLoadingSkeleton`.
- `backend/tests/verify_task_16a.py` [NEW] — Skrip uji otonom presisi `Decimal`, perbedaan omzet vs gross profit hari ini, akumulasi sepanjang masa, status minus (`loss`), & isolasi antar tenant.
- `docs/PROGRESS.md` — Update status selesai `TASK_16A`.

## [Check & Balance]
- `today_net_result`, `today_net_status`, `today_transactions_total`, `today_cash_inflow`, `DailyWizardCard`, dan `AiRecapDashboardCard` tetap terjaga tanpa regresi (`verify_task_12a.py` tetap lulus).

## [Implementasi]
1. Hitung pendapatan & HPP hari ini (WIB) serta akumulasi sepanjang masa pada `build_owner_dashboard_summary` berbasis `Decimal(18,2)` dan klasifikasi status (`profit`/`loss`/`breakeven`).
2. Perbarui kartu status utama di `DashboardPage.tsx` menampilkan **Untung/Rugi Kotor Hari Ini** di sisi kiri dan **Untung/Rugi Kotor Sepanjang Masa** di sisi kanan secara responsif di HP maupun PC, beserta selisih arus harian dan tombol `Lihat Laba Rugi ->` (`min-h-[44px]`).

## [Verifikasi Lokal]
- AST check Python 3.9 strict & `py_compile`.
- `tests/verify_task_16a.py` + regresi `tests/verify_task_12a.py`.
- `tsc -b && vite build` (`MAP_COUNT=0`, `dist/version.json`) & nol daemon aktif.

## [Deploy]
- Commit & push ke `origin/main` untuk auto-deploy ke Shared Hosting.
