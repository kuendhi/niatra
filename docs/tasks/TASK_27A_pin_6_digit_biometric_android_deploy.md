# TASK_27A — Autentikasi PIN 6 Angka, Login 6 Kotak Auto-Submit & Login Sidik Jari Android Kotlin (Per Owner/Vendor/Outlet) + Auto-Deploy

## 1. [Scope] Target File Baru & Perubahan
- **Backend Models & DB Migration:**
  - `backend/app/models/user.py`: Tambah kolom `pin_hash` (`VARCHAR(255) NULL`) untuk seluruh peran (`superadmin`, `owner`, `branch_admin`, `staff`).
  - `backend/app/models/tenant.py` & `backend/app/models/branch.py`: Tambah kolom `biometric_login_enabled` (`tenants.biometric_login_enabled` `BOOLEAN DEFAULT FALSE` & `branches.biometric_login_enabled` `BOOLEAN NULL` untuk override per outlet/cabang).
  - `backend/app/models/biometric_credential.py` (BARU) & `backend/app/models/__init__.py`: Model `UserBiometricCredential` (`user_biometric_credentials`) yang mengikat `token_hash` SHA-256 ke `(user_id, tenant_id, device_id)`.
  - `backend/app/core/config.py`, `backend/app/services/security_utils.py`, & `backend/app/core/init_db.py`: Helper validasi PIN 6 angka (`^\d{6}$`) serta migrasi idempoten `pin_hash` (Argon2id) untuk seluruh akun existing dan kolom `biometric_login_enabled`.
- **Backend Controllers & Schemas:**
  - `backend/app/schemas/auth_schema.py` & `backend/app/controllers/auth_controller.py`: Login PIN 6 digit pada `/api/auth/login` & `/api/v1/auth/login`, `/change-pin`, `/biometric-status`, `/biometric/register`, & `/biometric-login` (memverifikasi `biometric_login_enabled` milik owner/vendor/outlet + `token_hash` perangkat terikat `tenant_id` + lockout brute-force).
  - `backend/app/schemas/account_schema.py` & `backend/app/controllers/account_controller.py`: `PUT /api/v1/account/pin` (beserta kompatibilitas rute).
  - `backend/app/schemas/settings_schema.py`, `backend/app/controllers/settings_controller.py`, `backend/app/schemas/branch_schema.py`, `backend/app/controllers/branch_controller.py`, `backend/app/schemas/superadmin_schema.py`, `backend/app/controllers/superadmin_controller.py`: Pengaturan saklar `biometric_login_enabled` di Profil Farm & Cabang/Outlet, serta dukungan PIN 6 angka pada pembuatan/reset owner dan anggota tim staf.
- **Frontend (`frontend/`):**
  - `frontend/src/types/niatra.ts`, `frontend/src/stores/authStore.tsx`, `frontend/src/services/accountService.ts`: Dukungan login PIN 6 angka, change PIN, & profil biometrik.
  - `frontend/src/utils/androidBridge.ts` & `frontend/src/utils/localOfflineStore.ts`: Jembatan biometrik sidik jari Android (`BiometricPrompt`) + vault PIN 6 angka ter-hash PBKDF2-HMAC-SHA256.
  - `frontend/src/pages/LoginPage.tsx`: Form login 6 kotak angka PIN (`inputMode="numeric"`, dukung ketik/paste/backspace) dengan **auto-submit otomatis pada digit ke-6**, plus tombol **Masuk dengan Sidik Jari** di Android ketika diaktifkan owner/vendor/outlet.
  - `frontend/src/pages/AccountProfilePage.tsx`, `SettingsProfilePage.tsx`, `SettingsBranchesPage.tsx`, `SettingsTeamPage.tsx`, `SettingsHubPage.tsx`, & `SuperAdminPage.tsx`: Form ubah/atur PIN 6 angka dan saklar pengaturan **Login Sidik Jari** per owner/vendor & per outlet/cabang.
- **Android Kotlin (`C:\Users\SERVER-MIDA-I\AndroidStudioProjects\niatra`):**
  - `gradle/libs.versions.toml`, `app/build.gradle.kts`, `AndroidManifest.xml`: Tambah `androidx.biometric:biometric:1.1.0` & `USE_BIOMETRIC`, ubah `MainActivity` mewarisi `FragmentActivity`.
  - `OfflineAuthVault.kt`, `NiatraBridge.kt`, `MainActivity.kt`: `BiometricPrompt` (`BIOMETRIC_STRONG` / `BIOMETRIC_WEAK`), penyimpanan token biometrik di `EncryptedSharedPreferences` AES-256-GCM terikat `tenant_id`, dan build APK `versionCode = 4`.

## 2. [Check & Balance] Zero-Regression & Keamanan
- Seluruh akun memakai hash Argon2id di database & PBKDF2-HMAC-SHA256 100k iterasi di perangkat (0 plain-text PIN tersimpan).
- Rate limit & lockout 5 percobaan gagal 15 menit tetap aktif, JWT `HttpOnly`, CSRF, & isolasi `tenant_id` tetap utuh.

## 3. [Verifikasi & Deploy]
- Cek Python 3.9 strict AST, jalankan `init_db.py` 2x, jalankan `backend/tests/verify_task_27a.py`, jalankan `.\gradlew.bat --no-daemon assembleDebug testDebugUnitTest` & salin APK ke `frontend/public/downloads/niatra.apk`, jalankan `npm run build` (`MAP_COUNT=0`, `dist/version.json`), perbarui `docs/PROGRESS.md`, dan `git push origin main`.
