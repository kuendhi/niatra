# TASK_58C — Animasi Bounce Ringan pada Laporan Keuangan SAK, Stok/Gudang/Operasional & Halaman Lainnya + Auto-Deploy

## [Scope]
- `docs/tasks/TASK_58C_animasi_bounce_keuangan_stok_semua_halaman_deploy.md`
- `frontend/src/index.css` (`@media print` menonaktifkan `.anim-bounce-btn`, `.anim-bounce-card`, `.anim-panel-enter`, `.anim-drawer-sheet`)
- **Keuangan SAK & Komponen:** `FinancePageHeader.tsx`, `SakReconcileAction.tsx`, `RecurringLedgerBoard.tsx`, `AnalyticsChartCard.tsx`, `ReceivablesSummaryCards.tsx`, `FinanceHubPage.tsx`, `ProfitLossPage.tsx`, `BalanceSheetPage.tsx`, `CashFlowPage.tsx`, `GeneralLedgerPage.tsx`, `TaxReportPage.tsx`, `AnalyticsReportPage.tsx`, `ExpensesPage.tsx`, `ExpenseCreatePage.tsx`, `IncomesPage.tsx`, `IncomeCreatePage.tsx`, `RecurringIncomesPage.tsx`, `RecurringExpensesPage.tsx`, `RecurringScheduleFormPage.tsx`, `RecurringInvoicePayPage.tsx`, `InvoiceA4Page.tsx`, `ExpenseWizardPage.tsx`, `IncomeWizardPage.tsx`, `AiRecapDashboardCard.tsx`, `DashboardCharts.tsx`, `AiRecapLogPage.tsx`, `AiRecapA4Print.tsx`, `ReceiptA4ModernPrint.tsx`, `CustomerReceivablePrintables.tsx`, `ShippingLabelA5Print.tsx`, `CustomerTransactionDetailModal.tsx`
- **Stok, Gudang, Kolam, Koi, Pelanggan & SuperAdmin:** `InventoryPage.tsx`, `MasterItemsPage.tsx`, `StockOpnamePage.tsx`, `BranchesPage.tsx`, `PondsPage.tsx`, `KoiCatalogPage.tsx`, `CustomersPage.tsx`, `CustomerFormPage.tsx`, `CustomerDetailPage.tsx`, `SuperAdminPage.tsx`, `AccountProfilePage.tsx`, `SyncQueuePage.tsx`
- **Publik & Pengaturan / Integrasi / Akses:** `HomePage.tsx`, `MarketplacePage.tsx`, `LegalDocumentPage.tsx`, `NotFoundPage.tsx`, `PublicLegalFooter.tsx`, `AccessGuardNotice.tsx`, `TenantSettingsPage.tsx`, `SettingsPageHeader.tsx`, `SettingsBranchesPage.tsx`, `SettingsPosTaxPage.tsx`, `SettingsTeamPage.tsx`, `SettingsRbacPage.tsx`, `SettingsTemplatesPage.tsx`, `SettingsShippingPackingPage.tsx`, `SettingsBackupPage.tsx`, `IntegrationAiPage.tsx`, `IntegrationEmailPage.tsx`, `IntegrationPaymentPage.tsx`, `IntegrationWhatsappPage.tsx`, & panel pengaturan/integrasi/input utilitas bersama
- `docs/PROGRESS.md`

## [Check & Balance]
- Hanya `transform` & `opacity` dari utilitas `TASK_58A`, nol animasi serentak di dalam baris panjang/tabel, nol perubahan kontrak API/SAK `Decimal(18,2)`/`tenant_id`, `@media print` mematikan semua animasi saat cetak A4/PDF/Thermal.

## [Implementasi]
1. Matikan animasi `.anim-bounce-*`, `.anim-panel-enter`, & `.anim-drawer-sheet` pada `@media print` di `index.css`.
2. Terapkan `.anim-bounce-btn`, `.anim-bounce-card`, & `.anim-panel-enter` pada seluruh komponen keuangan/cetak/pengaturan/operasional/stok/kolam/pelanggan/publik/admin.

## [Verifikasi Lokal & Auto-Deploy]
- `npm run build` (`tsc -b && vite build`), `MAP_COUNT=0`, `dist/version.json`, nol daemon aktif.
- Update `docs/PROGRESS.md`, `git add .`, `git commit`, `git push origin main`.
