# TASK_13A — Animasi Loading Per-Card di Seluruh Halaman (Shimmer Gelombang Kolam Biru)

## [Scope]
- `frontend/src/index.css` — Menambahkan `@keyframes pondShimmer`, `@keyframes pondRippleDot`, utility class `.pond-shimmer`, `.pond-ripple-dot*`, serta dukungan `@media (prefers-reduced-motion: reduce)`.
- `frontend/src/components/CardLoadingSkeleton.tsx` — Komponen reusable per-card (`CardLoadingSkeleton` varian `'metric' | 'chart' | 'list' | 'detail'` dan `PondRippleIndicator`) bertema Biru Kolam (`Barlow`, `#0A6EBD`, `#2EC5E6`, `#E6F4FB`, `#063A5E`).
- Seluruh halaman di `frontend/src/pages/**` & komponen kartu di `frontend/src/components/**`:
  - Dashboard & AI (`DashboardPage.tsx`, `AiRecapDashboardCard.tsx`, `AiRecapLogPage.tsx`, `ProtectedRoute.tsx`, `HomePage.tsx`)
  - Finance & SAK (`FinanceHubPage.tsx`, `CashFlowPage.tsx`, `ProfitLossPage.tsx`, `BalanceSheetPage.tsx`, `GeneralLedgerPage.tsx`, `ExpensesPage.tsx`, `IncomesPage.tsx`, `ReceivablesPage.tsx`, `ReceivablePayPage.tsx`, `TaxReportPage.tsx`, `AnalyticsReportPage.tsx`, `InvoiceA4Page.tsx`, `RecurringInvoicePayPage.tsx`, `RecurringScheduleFormPage.tsx`, `RecurringLedgerBoard.tsx`)
  - Pelanggan & Piutang (`CustomersPage.tsx`, `CustomerFormPage.tsx`, `CustomerDetailPage.tsx`, `CustomerReceivablesPage.tsx`, `ReceivablesSummaryCards.tsx`)
  - Kasir & Operasional (`PosCashierPage.tsx`, `InventoryPage.tsx`, `KoiCatalogPage.tsx`, `MarketplacePage.tsx`, `PondsPage.tsx`, `BranchesPage.tsx`, `SuperAdminPage.tsx`, `TenantSettingsPage.tsx`)
  - Pengaturan & Integrasi (`SettingsAddonsPage.tsx`, `SettingsBranchesPage.tsx`, `SettingsPaymentPage.tsx`, `SettingsPosTaxPage.tsx`, `SettingsProfilePage.tsx`, `SettingsRbacPage.tsx`, `SettingsShippingPackingPage.tsx`, `SettingsTeamPage.tsx`, `SettingsTemplatesPage.tsx`, `IntegrationShared.tsx`, `Integration{Ai,Email,Payment,Whatsapp}Page.tsx`, serta panel komponen settings terkait).
- `docs/PROGRESS.md` & `docs/tasks/TASK_13A_animasi_loading_per_card.md`.

## [Check & Balance]
- Nol perubahan backend (`backend/`), skema database, maupun kontrak endpoint API.
- Struktur halaman tetap utuh (header, filter, sidebar/bottom-nav, tombol cepat, dan kartu yang sudah siap tetap tampil dan interaktif tanpa layar loading penuh).
- Kondisi kosong/tidak ditemukan (`!loading && !data`) tetap menampilkan pesan akurat (`Data tidak ditemukan` / empty state), tidak tertimpa skeleton.
- Animasi pure CSS berbasis `transform`/`opacity` dan menghormati `prefers-reduced-motion: reduce`.

## [Implementasi]
1. Menambahkan keyframe gelombang air biru kolam (`.pond-shimmer` dan `.pond-ripple-dot`) di `frontend/src/index.css`.
2. Membuat `CardLoadingSkeleton.tsx` dengan varian `metric`, `chart`, `list`, dan `detail` berlabel status petani ramah awam.
3. Mengganti seluruh teks loading polos (`"Memuat..."`, `"Menghitung..."`, `"..."`, dan `animate-pulse`) di semua halaman dan komponen kartu agar tampil per-card.

## [Verifikasi Lokal]
- Scan seluruh `frontend/src/pages/` dan `frontend/src/components/`: nol teks loading polos (`Memuat...` / `Loading...`), nol placeholder `'...'` metrik, dan nol `animate-pulse` yang tersisa.
- `npx tsc --noEmit` di `frontend/` lulus tanpa error.
- `npm run build` di `frontend/` menghasilkan bundle produksi (`dist/`, `sourcemap: false`, `dist/version.json`) tanpa error.
- Dipastikan tidak ada proses daemon dev server aktif dan port `8000`/`5173` bebas.

## [Deploy]
- Commit perubahan & `git push origin main` agar GitHub Actions otomatis menyebarkan pembaruan frontend ke Shared Hosting.
