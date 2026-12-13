# TASK_128_KURANGI_PREWARM_DUPLIKASI_DASHBOARD — Throttle Pre-Warm Login & Dedupe Request Dashboard

## [Scope]
- `frontend/src/utils/localOfflineStore.ts`: `warmTenantOfflineCache(profile, options?)` — penundaan idle pasca-login + antrean job factory maks 2 paralel.
- `frontend/src/stores/authStore.tsx`: 3 titik pasca-login/profile memakai `{ deferUntilIdle: true }` (sinkron manual di `syncStore`/`SyncQueuePage` tetap langsung & ditunggu).
- `frontend/src/services/dashboardService.ts`: dedupe in-flight + pakai ulang cache segar <45 detik pada `getDashboardOwnerSummary(branch, { forceRefresh })`.
- `frontend/src/services/customerService.ts`: dedupe in-flight + pakai ulang cache segar <45 detik (halaman 1, tanpa q/cabang) pada `getCustomerReceivables(params, { forceRefresh })`.
- Pemanggil: `DashboardPage.tsx` (`forceRefresh: silent` — mount awal boleh reuse, Segarkan/event/sync-event/wizard/invoice-mutated selalu force), `OldestReceivablesCard.tsx` (sama), `CustomerReceivablesPage.tsx` (reload event & tombol muat ulang force; filter/paginasi normal).

## [Check & Balance]
- Temuan audit TASK_126 dikonfirmasi di kode: pre-warm lama membuat hingga 11 `apiRequest` sekaligus (`jobs.push(apiRequest(...))` langsung dieksekusi) dan dashboard memanggil ulang `owner-summary` + `receivables` yang baru saja di-pre-warm.
- Daftar endpoint pre-warm, kunci cache, dan isi cache **tidak berubah** — hanya waktu mulai (idle/max 3 dtk), konkurensi (2), dan pemakaian ulang hasil segar. Jalur offline murni (tanpa jaringan) tidak disentuh.
- Pengaman anti-basi: reuse cache hanya bila berumur <45 detik; semua jalur sesudah perubahan data (tombol Segarkan, event online/sync, mutasi wizard/kuitansi/pelanggan, tombol muat ulang halaman piutang) memakai `forceRefresh: true`. Reuse receivables dibatasi halaman 1 tanpa kata kunci/cabang agar paginasi & filter server tetap benar.
- Tidak ada perubahan backend `.py`; aturan Python 3.9/Decimal tidak terpicu. Isolasi tenant tidak berubah (kunci cache tetap per tenant).

## [Verifikasi Lokal]
- [x] `npm run build` di `frontend/`: `tsc -b && vite build` lulus 100%, `MAP_COUNT=0` (`sourcemap: false` tetap dari TASK_127), `dist/version.json` baru.
- [x] Grep verifikasi: `Promise.allSettled(jobs)` lama = 0 (diganti runner maks 2); defer aktif di 3 titik authStore; sinkron manual tetap `await warmTenantOfflineCache(...)` langsung di syncStore/SyncQueuePage; `forceRefresh` terhubung di DashboardPage, OldestReceivablesCard, CustomerReceivablesPage.
- [x] Tidak ada daemon `uvicorn`/`vite` tertinggal (port 8000/5173 bebas; tidak ada dev server yang dijalankan).

## [Deploy]
- `git add .` → commit `perf(dashboard-requests): throttle post-login offline pre-warm and deduplicate initial dashboard API calls (TASK_128)` → `git push origin main` (GitHub Actions auto-deploy ke cPanel).
