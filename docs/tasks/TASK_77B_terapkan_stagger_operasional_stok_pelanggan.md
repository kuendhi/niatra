# TASK_77B — Terapkan Animasi Kartu Stagger Ringan pada Halaman Operasional, Stok/Budidaya/Ritel & Pelanggan/Piutang

## [Scope]
- Memanfaatkan utilitas `.anim-stagger-card`, `.anim-stagger-group > .anim-stagger-item`, dan `getStaggerStyle` dari `TASK_77A` (`transform: translate3d(0, 12px, 0)` + `opacity`, durasi `350ms`, kurva `cubic-bezier(0.22, 1, 0.36, 1)`, jeda `60ms` cap `8` / maks `480ms`, tampil 1x, `@media (prefers-reduced-motion: no-preference)`) pada:
  - **Stok / Opname / Budidaya / Ritel:** `frontend/src/pages/InventoryPage.tsx`, `frontend/src/pages/inventory/StockOpnamePage.tsx`, `frontend/src/pages/MasterItemsPage.tsx`, `frontend/src/pages/KoiCatalogPage.tsx`, `frontend/src/pages/PondsPage.tsx`, `frontend/src/pages/BranchesPage.tsx`.
  - **Operasional & Pelanggan/Piutang:** `frontend/src/pages/customers/CustomerDetailPage.tsx`, `frontend/src/pages/finance/ExpensesPage.tsx`, `frontend/src/pages/finance/IncomesPage.tsx`, `frontend/src/components/finance/RecurringLedgerBoard.tsx`, `frontend/src/pages/SyncQueuePage.tsx`.

## [Check & Balance]
- Seluruh paginasi, akordion riwayat stock opname, badge belum HPP, tombol aksi `min-h-[44px]`, Tema Biru Kolam Ikan, serta fungsi simpan/bayar/cetak tetap berjalan utuh tanpa layout reflow.

## [Verifikasi Lokal]
- `npm run build` di `frontend/` (`tsc -b && vite build`, `BUILD_EXIT=0`, `MAP_COUNT=0`, `dist/version.json`).
- Nol daemon latar belakang aktif (`uvicorn`/`vite`).
