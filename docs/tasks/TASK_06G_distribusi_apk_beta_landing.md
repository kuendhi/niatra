# TASK_06G — Distribusi APK Android Beta (`niatra.apk`) & Penawaran Instalasi Otomatis di Landing Page

## [Scope]
- `frontend/public/downloads/niatra.apk` (salinan build debug/beta terbaru dari project Android Niatra)
- `frontend/public/.htaccess` (MIME type `.apk` & pengecualian rewrite `/downloads/`)
- `.gitignore` (pastikan `frontend/public/downloads/*.apk` ikut terlacak Git untuk auto-deploy)
- `frontend/src/utils/androidBridge.ts` (`isRunningInsideNiatraApp`, `isBrowserVisitor`, `getBrowserPlatformInfo`)
- `frontend/src/pages/HomePage.tsx` (Banner & tombol unduh APK Beta khusus pengunjung browser, tersembunyi mutlak di dalam aplikasi Android Hybrid)
- `docs/PROGRESS.md`

## [Check & Balance]
- Fitur login `/login`, rute aplikasi `/app/*`, API `/niatra/api/*`, dan seluruh jembatan `NiatraBridge` (printer thermal & OfflineSyncQueue) tidak boleh rusak.
- Pengunjung yang mengakses dari dalam WebView Android (`isAndroidHybridApp() === true` atau `User-Agent` mengandung `NiatraAndroidHybrid`) DILARANG melihat banner, popup, atau tombol unduh APK sama sekali.
- Warna patuh 100% Tema Biru Kolam Ikan (`#0A6EBD`, `#063A5E`, `#2EC5E6`, `#E6F4FB`, `#FFFFFF`, `#0B2A3F`) dan font `Barlow`.

## [Implementasi]
1. Salin `niatra.apk` ke `frontend/public/downloads/niatra.apk` dan cek ukuran file valid (`> 1 MB` & `< 95 MB`).
2. Tambahkan `AddType application/vnd.android.package-archive .apk` dan `RewriteRule ^downloads(/|$) - [L]` di `frontend/public/.htaccess`.
3. Tambahkan helper `isRunningInsideNiatraApp()`, `isBrowserVisitor()`, dan `getBrowserPlatformInfo()` di `frontend/src/utils/androidBridge.ts`.
4. Perbarui `frontend/src/pages/HomePage.tsx` untuk menampilkan kartu penawaran **Versi Beta** APK Android hanya saat `isBrowserVisitor()` bernilai `true`, disertai tombol unduh `44px`, tombol `Lanjut via Browser` (disimpan di `sessionStorage`), tautan cadangan ringkas `Unduh APK Beta`, serta panduan izin Chrome 1 baris.

## [Verifikasi Lokal]
- `tsc --noEmit` & `npm run build` lulus tanpa error dan tanpa `.map` di `frontend/dist/`.
- `frontend/dist/downloads/niatra.apk` dan `frontend/dist/.htaccess` hadir.
- Verifikasi di `vite` / browser: URL `/niatra/downloads/niatra.apk` merespons HTTP `200`, banner tampil rapi di `375x812` & `1280x800`, dismiss ke `sessionStorage` menyisakan tautan cadangan `Unduh APK Beta`, dan saat `window.NiatraBridge = { isAndroidHybrid: () => true }` dimock lalu reload, seluruh UI unduh APK hilang 100%.

## [Deploy]
- Commit dan `git push origin main` untuk memicu auto-deploy ke `nuhago.id/niatra`.
