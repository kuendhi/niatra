# TASK_09I — Web Real-Time Cache Sync (`version.json` & `.htaccess`) + Kontrak Login Offline

## [Scope]
- `frontend/vite.config.ts`: plugin `niatra-version-json` (`generateBundle`) untuk menulis `dist/version.json` (`build_id`, `built_at`) pada setiap `npm run build`.
- `frontend/public/.htaccess`: aturan `Cache-Control "no-cache, must-revalidate"` untuk `index.html` & `version.json`, serta `Cache-Control "public, max-age=31536000, immutable"` untuk aset `.js`/`.css` ber-hash di `assets/`, sambil mempertahankan `/api`, `.apk`, dan SPA rewrite `TASK_09D`.
- `frontend/src/utils/androidBridge.ts`: deklarasi `Window.NiatraBridge` dan wrapper aman (`saveAndroidOfflineLoginProfile`, `verifyAndroidOfflineLogin`, `updateAndroidOfflineSessionSnapshot`, `clearAndroidOfflineSessionOnLogout`).
- `frontend/src/stores/authStore.tsx`: snapshot sesi non-sensitif `localStorage` (`niatra_offline_session_snapshot`), pemulihan sesi saat offline / network disconnect (bukan `401`), silent refresh saat event `niatra-network-change` / `online`, serta pembersihan saat logout.
- `frontend/src/pages/LoginPage.tsx`: simpan profil offline via `NiatraBridge` saat login online di Android Hybrid, verifikasi login offline via `NiatraBridge` saat offline / jaringan putus + toast biru kolam, serta banner mikro mode offline Android Hybrid.
- `docs/PROGRESS.md`

## [Check & Balance]
- Nol penyimpanan password di `localStorage` / `sessionStorage`.
- Zero-regression pada Remember Me (`TASK_09B`), 404 & SPA `.htaccess` (`TASK_09D`), `OfflineSyncQueue` (`TASK_06E`), POS, & Keuangan SAK.

## [Verifikasi Lokal]
- `tsc --noEmit` & `npm run build` di `frontend/` (tanpa dev server daemon / Chrome).
- Pastikan `dist/version.json` (`build_id`, `built_at`), `dist/.htaccess` (`no-cache, must-revalidate` & `immutable`), dan `0` file `.map`.
