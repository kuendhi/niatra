# TASK_09D — Ubah Password Langsung di Sesi Aktif, Fix Refresh 404 Subpath cPanel & Halaman 404 Modern Beranimasi

## [Scope]
- `backend/app/schemas/account_schema.py` — Jadikan `current_password` opsional pada `AccountPasswordUpdateRequest` & `AccountProfileUpdateRequest`.
- `backend/app/controllers/account_controller.py` — Hapus kewajiban `current_password` di `PUT /api/v1/account/password` & `PUT /api/v1/account/profile` dalam sesi aktif JWT + CSRF, tambah `@limiter.limit("15/minute")` pada ubah password, tetap terbitkan ulang cookie & catat Audit Log.
- `backend/tests/verify_task_09c.py` — Perbarui pengujian agar sesuai alur ubah password & email/WA langsung dalam sesi aktif (verifikasi tanpa `current_password` sukses `200`, tanpa sesi `401`, mismatch `400`, login ulang sukses).
- `frontend/src/services/accountService.ts` & `frontend/src/pages/AccountProfilePage.tsx` — Sederhanakan form ubah password (hanya Sandi Baru & Ulangi Sandi Baru) serta kartu Identitas Login tanpa konfirmasi sandi lama.
- `frontend/public/.htaccess` & `.github/workflows/deploy.yml` — Pastikan SPA fallback `RewriteBase /niatra/` (`RewriteRule ^ index.html [L]`) tanpa mengganggu `/api` & `/downloads`, serta aktifkan `include-hidden-files: true` pada `actions/upload-artifact@v4` agar `.htaccess` ikut ter-deploy ke cPanel.
- `frontend/src/index.css`, `frontend/src/pages/NotFoundPage.tsx`, `frontend/src/App.tsx` — Halaman 404 modern bertema Biru Kolam dengan SVG animasi kolam koi & tap ripple interaktif di `path="*"`.

## [Check & Balance]
- Login, Remember Me (`TASK_09B`), avatar WebP (`TASK_09C`), `/niatra/downloads/niatra.apk`, `/niatra/api/*`, dan halaman ERP lain tetap aman.
- Seluruh file `.py` tetap patuh Python 3.9 strict (`Optional`, `Dict`, `List`, `Tuple`).

## [Implementasi]
1. Backend: longgarkan kewajiban `current_password` hanya saat sudah terautentikasi sesi JWT aktif + CSRF + rate limit + Audit Log.
2. Frontend & Deploy: sederhanakan UI `AccountProfilePage.tsx`, perbaiki `frontend/public/.htaccess` & `include-hidden-files: true` di `deploy.yml`, serta bangun `NotFoundPage.tsx`.
3. Verifikasi lokal lengkap (backend test suites, `vite build` + verifikasi `dist/.htaccess`, & browser E2E F5 refresh + halaman 404 animasi).

## [Verifikasi Lokal]
- AST check Python 3.9 strict + jalankan `verify_task_09c.py`, `verify_task_09b.py`, & `verify_task_02.py`.
- `npm run build` bebas TS error, `MAP_COUNT=0`, & `frontend/dist/.htaccess` terverifikasi ada dengan `RewriteBase /niatra/`.
- Uji browser `360x800` & `1280x800`: ubah password di `/app/account` tanpa sandi lama, tekan `F5` refresh di `/app/account` (tanpa 404), dan buka URL invalid untuk menguji halaman 404 beranimasi + tap ripple.

## [Deploy]
- Update `docs/PROGRESS.md`, lalu `git add .`, `git commit`, dan `git push origin main`.
