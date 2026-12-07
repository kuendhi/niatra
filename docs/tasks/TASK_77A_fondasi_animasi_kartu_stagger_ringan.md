# TASK_77A — Fondasi Animasi Kartu Stagger Ringan (Fade + Geser Tipis) + Penerapan di Dashboard & Halaman Inti

## [Scope]
- **Fondasi CSS & Utilitas Frontend:**
  - `frontend/src/index.css`: menambahkan keyframe `niatraCardStaggerIn` (`opacity: 0 -> 1`, `transform: translate3d(0, 12px, 0) -> translate3d(0, 0, 0)`, durasi `350ms`, kurva `cubic-bezier(0.22, 1, 0.36, 1)`, jeda `60ms * --stagger-index`, `animation-iteration-count: 1`, `animation-fill-mode: backwards`) di dalam `@media (prefers-reduced-motion: no-preference)`, kelas `.anim-stagger-card` serta `.anim-stagger-group > .anim-stagger-item` (cap index `0..8`), serta menonaktifkannya di `@media print`.
  - `frontend/src/utils/staggerAnimation.ts`: konstanta & helper `getStaggerStyle(index, maxCap = 8)` & `getStaggerProps`.
  - `frontend/src/components/StaggerCard.tsx`: komponen pembungkus kartu opsional `<StaggerCard>`.
- **Penerapan Halaman Inti (Tanpa Mengubah Layout, Warna, atau Tombol):**
  - `frontend/src/pages/DashboardPage.tsx`, `frontend/src/components/dashboard/DashboardInvoiceSection.tsx`, `frontend/src/components/dashboard/OldestReceivablesCard.tsx`
  - `frontend/src/pages/PosCashierPage.tsx` (kartu katalog & riwayat nota)
  - `frontend/src/pages/customers/CustomersPage.tsx` (kartu daftar pelanggan)
  - `frontend/src/pages/customers/CustomerReceivablesPage.tsx`, `frontend/src/components/ReceivablesSummaryCards.tsx`, `frontend/src/pages/finance/ReceivablesPage.tsx` (kartu ringkasan & daftar piutang)
  - `frontend/src/pages/finance/CustomerInvoicesPage.tsx`, `frontend/src/components/invoices/GroupedInvoiceListSection.tsx` (indikator & daftar kuitansi)

## [Verifikasi Lokal]
- `npm run build` di `frontend/` (`tsc -b && vite build`, `BUILD_EXIT=0`, `MAP_COUNT=0`, `dist/version.json`).
- Nol daemon latar belakang aktif (`uvicorn`/`vite`).
