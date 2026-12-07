# TASK_56A — Ubah Username Superadmin Menjadi `superadmin@nuha.go.id` & Gunakan PIN `191333`

## [Scope]
- `backend/app/core/init_db.py` (`OFFICIAL_SUPERADMIN_IDENTIFIER`, `LEGACY_SUPERADMIN_IDENTIFIER`, `_migrate_superadmin_identity_task56a`, `seed_initial_data`, `_ensure_superadmin_pin_task38a`)
- `backend/app/core/config.py` (default `SUPERADMIN_IDENTIFIER`)
- `backend/.env.example` (update `SUPERADMIN_IDENTIFIER=superadmin@nuha.go.id`)
- `frontend/src/pages/LoginPage.tsx` (pastikan label & placeholder ramah email `superadmin@nuha.go.id` & istilah PIN 6 angka tanpa istilah Password/Kata Sandi)
- `backend/tests/verify_task_56a.py`

## [Check & Balance]
- `TASK_38A` sudah memasang `_SUPERADMIN_TASK38A_PIN_HASH` (Argon2id resmi tanpa plain-text PIN di kode maupun DB).
- `auth_controller.py` sudah mendukung login via `identifier` / `email` + `pin` 6 angka, menjaga durasi sesi normal khusus `superadmin` (`resolve_refresh_days`), serta rate-limiting + lockout + audit log.
- Dilarang memecah `verify_task_38a.py` (`dummy_ident` `super38a_*` berhak diuji tanpa terhapus/terubah paksa ke `superadmin@nuha.go.id`) maupun merusak alur profil tersimpan (`savedLoginProfiles.ts`) & fingerprint (`TASK_42A`).

## [Implementasi]
1. Tambah konstanta `OFFICIAL_SUPERADMIN_IDENTIFIER = "superadmin@nuha.go.id"` dan `LEGACY_SUPERADMIN_IDENTIFIER = "superadmin@niatra.local"` di `init_db.py`.
2. Tambah `_migrate_superadmin_identity_task56a(db, settings)` sebelum `_ensure_superadmin_pin_task38a`:
   - Mempromosikan record `superadmin@niatra.local` (atau akun `superadmin` non-test utama existing) menjadi `superadmin@nuha.go.id` bila `superadmin@nuha.go.id` belum ada.
   - Memastikan record `superadmin@nuha.go.id` berstatus `role='superadmin'`, `is_active=True`, `email='superadmin@nuha.go.id'`, serta memakai `_SUPERADMIN_TASK38A_PIN_HASH` (migrasi satu kali tercatat idempoten pada `AuditLog` `superadmin_migrated_task56a` tanpa plain-text PIN).
   - Menangani potensi bentrok unik jika `superadmin@niatra.local` dan `superadmin@nuha.go.id` keduanya ada: menonaktifkan record lama (`is_active=False`, `role='staff'`, `identifier='migrated-legacy-sa-<id>@invalid.local'`, `email=None`, hapus `RefreshToken`).
3. Update `seed_initial_data(db)` agar langsung men-seed `superadmin@nuha.go.id` dengan `_SUPERADMIN_TASK38A_PIN_HASH`.
4. Periksa `LoginPage.tsx` dan `backend/.env.example` agar konsisten dengan login Email/No. HP + PIN 6 angka.

## [Verifikasi Lokal]
- Cek Python 3.9 strict (AST & `py_compile`), nol plain-text `191333` di `init_db.py` / `AuditLog` / hash DB.
- Jalankan `python backend/app/core/init_db.py` 2x berturut-turut.
- Jalankan `verify_task_56a.py` + `verify_task_38a.py` + `verify_task_27a.py`.
- Jalankan `npm run build` di `frontend/` (`tsc -b && vite build`, `MAP_COUNT=0`, `dist/version.json`).

## [Deploy]
- Update `docs/PROGRESS.md`, `git add .`, `git commit`, `git push origin main`.
