# TASK_37A — Footer Satu Baris + Sesi 90 Hari Non-Superadmin + Profil Login Tersimpan (Web & Android)

## [Scope]
- `frontend/src/components/PublicLegalFooter.tsx` (footer 1 baris `Niatra by AI Lab Blitar • Website: www.aplikasi.cv`)
- `backend/app/controllers/auth_controller.py` (`resolve_refresh_days`, `NON_SUPERADMIN_SESSION_DAYS = 90`)
- `frontend/src/utils/savedLoginProfiles.ts` (baru), `frontend/src/utils/androidBridge.ts`, `frontend/src/pages/LoginPage.tsx`
- Android Kotlin `NiatraBridge.kt` (`saveLoginProfiles`/`getLoginProfiles`), `versionCode = 6`, `versionName = "1.0.5"`
- `backend/tests/verify_task_37a.py` (baru)

## [Check & Balance]
- Kontrak `/api/auth/login|refresh|biometric-login|change-pin` tidak berubah; hanya durasi refresh token/cookie.
- Superadmin tetap 1 hari (30 hari bila `remember_me`); non-superadmin selalu 90 hari.
- Offline login vault & biometrik tidak diubah; profil login tidak pernah menyimpan PIN/token.

## [Implementasi]
- Footer: 1 baris rata tengah (`whitespace-nowrap`); tautan legal Play Store hanya di halaman publik (landing/login/marketplace), tidak di dashboard.
- Backend: `resolve_refresh_days(role, remember_me)` dipakai di login, refresh (rotasi), ganti PIN, dan login sidik jari.
- Frontend: riwayat max 5 profil (nama, HP/email, avatar) di `localStorage` + bridge Android; halaman login menampilkan kartu profil (`min-h-[56px]`) → tinggal ketik PIN; tombol `Ganti Akun / Input Akun Lain`, `Pilih Akun Tersimpan`, `Hapus dari HP ini`.

## [Verifikasi Lokal]
- AST Python 3.9: 0 pelanggaran; `verify_task_37a.py` lulus; `npm run build` (`MAP_COUNT=0`, `dist/version.json`); `gradlew assembleDebug` sukses.

## [Deploy]
- `git add .` → `git commit -m "feat(auth-ui): single-line footer across pages, 90-day session for non-superadmin with normal superadmin session, and saved login profile PIN flow (TASK_37A)"` → `git push origin main`.
