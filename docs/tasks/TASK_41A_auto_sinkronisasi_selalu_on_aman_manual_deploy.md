# TASK_41A — Opsi Auto Sinkronisasi Selalu ON (Aman & Terjaga) + Tombol Sinkronisasi Manual di Halaman Data Lokal & Sinkron + Auto-Deploy

## [Scope]
- `frontend/src/utils/localOfflineStore.ts`
- `frontend/src/utils/androidBridge.ts`
- `frontend/src/stores/syncStore.tsx`
- `frontend/src/pages/SyncQueuePage.tsx`
- `docs/PROGRESS.md`

## [Check & Balance]
- `SyncQueuePage.tsx`, `syncStore.tsx`, `localOfflineStore.ts`, `androidBridge.ts`, dan `authStore.tsx` sudah aktif dan dipakai 13 halaman.
- Penambahan field/aksi baru pada `useSyncStatus()` mempertahankan seluruh field existing sehingga zero-regression di seluruh halaman.

## [Implementasi]
1. **Penyimpanan Opsi `Auto Sinkronisasi Selalu ON` & Waktu Terakhir Sinkron (`localOfflineStore.ts`):**
   - Tambah `readAutoSyncAlwaysOn` (bawaan aktif `true` per tenant), `writeAutoSyncAlwaysOn`, `readLastSyncTimestamp`, & `writeLastSyncTimestamp`.
   - `flushBrowserOutbox` mengembalikan ringkasan hasil sinkron dan mencatat `last_sync_at` serta menghindari infinite retry saat gagal.
2. **Orkestrator Auto-Sinkron Aman (`syncStore.tsx` + `androidBridge.ts`):**
   - Tambah event `niatra-outbox-enqueued` saat antrean baru disimpan.
   - Tambah `scheduleSafeAutoSync` dengan **in-flight lock (`syncInFlightRef`)**, **debounce `650ms`**, dan **cooldown `12 detik`** agar tidak pernah memicu request bertumpuk atau infinite loop.
   - Cek koneksi (`!isDeviceOffline()`) serta sesi aktif (`user && !authLoading && !sessionNeedsReauth`) sebelum mengirim; saat offline atau sesi habis, data tetap tersimpan lokal aman lalu dikirim otomatis saat sinyal/sesi pulih.
   - Tambah `syncNow()` untuk tombol **`Sinkronisasi Sekarang`** manual (mengirim antrean + memperbarui cache lokal secara idempoten).
3. **UI Halaman Data Lokal & Sinkron (`SyncQueuePage.tsx`):**
   - Kartu khusus **Auto Sinkronisasi Selalu ON** lengkap dengan tombol saklar `min-h-[44px]` (`ON • Aktif` / `OFF • Manual`), badge status berbahasa sederhana (*Auto Sinkronisasi Aktif*, *Menunggu Koneksi / Tersimpan Lokal*, *Sedang Menyinkronkan...*, *Tersinkronisasi*, *Perlu Masuk Ulang*, *Kendala Sinkronisasi*), info waktu sinkron terakhir, serta tombol **`Sinkronisasi Sekarang`** tetap aktif dan nyaman ditekan kapan saja.

## [Verifikasi Lokal]
- `npx tsc --noEmit` & `npm run build` di `frontend/` lulus 100% (`MAP_COUNT=0`, `dist/version.json` terbarui).
- Pastikan tidak ada daemon `uvicorn`/`vite` berjalan.

## [Deploy]
- Update `docs/PROGRESS.md` dan push ke `origin main`.
