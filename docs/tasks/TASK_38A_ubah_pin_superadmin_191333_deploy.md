# TASK_38A — Ubah PIN Akun Superadmin Menjadi `191333` (Seed & Akun Existing) + Auto-Deploy

## [Scope]
- `backend/app/core/init_db.py` (`_SUPERADMIN_TASK38A_PIN_HASH`, `_ensure_superadmin_pin_task38a`, & seed superadmin baru)
- `backend/tests/verify_task_38a.py` *(baru)*
- `docs/PROGRESS.md`

## [Check & Balance]
- `backend/app/core/auto_migrate.py`, `backend/app/controllers/auth_controller.py`, `backend/app/controllers/account_controller.py`, dan `.env` tidak dirusak; aturan sesi normal `superadmin` (`TASK_37A`) dan PIN 6 angka (`TASK_27A`) tetap utuh.
- Non-`superadmin` (`owner`, `branch_admin`, `staff`, tenant demo) tidak tersentuh PIN-nya.

## [Implementasi]
- Menyematkan hash Argon2id resmi yang dihasilkan lewat `app.services.security_utils.hash_password` tanpa menaruh PIN plain-text pada kode maupun log (`init_db.py` / `audit_logs`).
- Memperbarui seed awal akun `superadmin` baru (`seed_initial_data`) serta menambahkan helper idempoten `_ensure_superadmin_pin_task38a(db)` untuk memigrasikan seluruh akun `role == 'superadmin'` existing yang belum memiliki penanda audit `superadmin_pin_task38a` agar `pin_hash` & `password_hash` ter-update ke hash PIN baru secara aman dan tidak menimpa perubahan PIN manual di kemudian hari.

## [Verifikasi Lokal]
- AST Python 3.9: `0` pelanggaran sintaks union `|`.
- Jalankan `python app/core/init_db.py` 2x berturut-turut & jalankan `verify_task_38a.py` (uji seed, migrasi akun existing, tolak PIN lama/salah, zero plain-text di kode/DB, dan kompatibilitas durasi sesi normal `superadmin`).
- Jalankan `npm run build` di `frontend/` (`tsc -b && vite build`, `MAP_COUNT=0`, `dist/version.json`).

## [Deploy]
- `git add .` → `git commit -m "feat(auth): set superadmin 6-digit PIN to 191333 idempotently across init_db and existing superadmin accounts (TASK_38A)"` → `git push origin main`.
