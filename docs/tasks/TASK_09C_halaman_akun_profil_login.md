# TASK_09C — Halaman Akun & Profil Login (Foto WebP, Email, No. HP/WA & Custom Password)

## [Scope]
- `backend/app/models/user.py` — Tambah kolom `email` (`VARCHAR(150)`), `phone` (`VARCHAR(30)`), dan `avatar_url` (`VARCHAR(255)`).
- `backend/app/core/init_db.py` — Tambah `_ensure_phase9c_columns()` idempoten (`email`, `phone`, `avatar_url`, index, & backfill email awal).
- `backend/app/services/security_utils.py` — Helper normalisasi No. HP/WA Indonesia (`08`/`+62`/`62`) & variasi pencocokan login.
- `backend/app/services/media_service.py` — Tambah `AVATAR_UPLOADS_DIR` + `validate_and_save_avatar_webp()` (`512x512`, WebP `< 150 KB`, maks 5 MB input) & perbaikan hapus file ber-prefix `/uploads/`.
- `backend/app/schemas/auth_schema.py` & `backend/app/schemas/account_schema.py` — Field `email`, `phone`, `avatar_url` pada `UserProfileResponse` serta skema `PUT /profile`, `POST /avatar`, & `PUT /password`.
- `backend/app/controllers/auth_controller.py` — Return `email`, `phone`, `avatar_url` di `/me` & dukung login via Email atau No. HP/WA (normalisasi `08`/`+62`/`62`).
- `backend/app/controllers/account_controller.py` & `backend/app/main.py` — Endpoint `/api/v1/account/{profile,avatar,password}` anti-IDOR, verifikasi `current_password`, & Audit Log.
- `backend/tests/verify_task_09c.py` — Uji API lengkap (profil, avatar WebP, password baru, login ulang, & anti-konflik akun).
- `frontend/src/types/niatra.ts`, `frontend/src/services/accountService.ts` — Kontrak & service API akun personal.
- `frontend/src/pages/AccountProfilePage.tsx`, `frontend/src/App.tsx`, `frontend/src/components/AppShell.tsx`, `frontend/src/components/MobileBottomNavModal.tsx`, `frontend/src/pages/settings/SettingsHubPage.tsx` — Halaman `/app/account` & tautan avatar header / sidebar / mobile grid / hub pengaturan.

## [Check & Balance]
- Fitur login, Remember Me (`TASK_09B`), RBAC, Profil Farm (`/app/settings/profile`), dan endpoint existing tetap utuh tanpa regresi.
- Semua file `.py` mematuhi Python 3.9 strict (`Optional`, `List`, `Dict`, `Union`, `Set`).

## [Implementasi]
1. Model `User`, migrasi idempoten, normalisasi No. HP/WA, dan helper avatar WebP `512x512 < 150 KB`.
2. Endpoint `/api/v1/account/*`, dukungan login email/HP di `auth_controller.py`, & register router di `main.py`.
3. Halaman penuh `/app/account` (Foto Profil, Identitas Login, Custom Password) & avatar klik-langsung di header/navigasi sesuai Tema Biru Kolam & `Barlow`.

## [Verifikasi Lokal]
- Cek sintaks Python 3.9 strict & jalankan `init_db.py` 2x idempoten.
- Jalankan `verify_task_09c.py`, `verify_task_02.py`, & `verify_task_09b.py`.
- Jalankan `tsc --noEmit` + `npm run build` (`sourcemap: false`, 0 `.map`).
- Uji browser lokal `360x800` & `1280x800` pada `/app/account` + avatar header + login ulang kredensial baru.

## [Deploy]
- Update `docs/PROGRESS.md`, lalu `git add .`, `git commit`, dan `git push origin main`.
