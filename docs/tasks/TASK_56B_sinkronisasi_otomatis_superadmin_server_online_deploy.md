# TASK_56B — Sinkronisasi Otomatis Akun Superadmin (`superadmin@nuha.go.id` + PIN `191333`) di Database Server Online

## [Scope]
- `backend/app/services/superadmin_sync_service.py` (layanan terisolasi & idempoten sinkronisasi akun `superadmin@nuha.go.id` + hash PIN resmi + penonaktifan duplikat `superadmin@niatra.local` tanpa plain-text)
- `backend/app/core/init_db.py` (memanggil `ensure_superadmin_synced(db)` dengan commit terisolasi sebelum migrasi panjang & berbagi konstanta dari `superadmin_sync_service.py`)
- `backend/app/core/auto_migrate.py` (memastikan `sync_superadmin_on_startup()` berjalan aman pada startup worker meski `AUTO_MIGRATE_ON_STARTUP=false` atau lock worker lain sibuk)
- `backend/app/controllers/auth_controller.py` (fail-safe idempoten pada `POST /login` khusus bila `identifier == superadmin@nuha.go.id` belum tersinkron di DB online, nol query tambahan untuk akun biasa)
- `backend/tests/verify_task_56b.py`

## [Check & Balance]
- Temuan diagnosa akar masalah pasca `TASK_56A`:
  1. `init_db()` sebelumnya menggabungkan `_migrate_superadmin_identity_task56a(db)` di akhir `seed_initial_data(db)` dalam satu transaksi besar dengan migrasi tenant/reconcile SAK (`reconcile_sak_journals_task46a` / `reconcile_tax_records_task46b`), sehingga kegagalan atau rollback/lock-skip di server produksi dapat membatalkan migrasi superadmin.
  2. Jika `AUTO_MIGRATE_ON_STARTUP=false` atau terjadi balapan lock antar-worker CloudLinux Passenger saat boot, `auto_migrate.py` melewati `init_db()`.
- Dilarang menyimpan PIN `191333` plain-text di file `.py`, log, maupun DB. Pertahankan durasi sesi normal `superadmin`, serta kompatibilitas penuh `verify_task_38a.py` (`superadmin_pin_task38a`).

## [Implementasi]
1. Buat `backend/app/services/superadmin_sync_service.py` (`ensure_superadmin_synced(db, create_if_missing=True)` + `sync_superadmin_on_startup()`).
2. Hubungkan di `init_db.py` (commit segera terisolasi), `auto_migrate.py` (startup sync fail-safe), dan `auth_controller.py` `login()` (sinkronisasi 1x otomatis bila akun `superadmin@nuha.go.id` belum ditandai `superadmin_sync_task56b` pada DB existing).
3. Uji simulasi DB existing ter-seed lama (`superadmin@niatra.local` dengan PIN lama, maupun konflik ganda) di `backend/tests/verify_task_56b.py`.

## [Verifikasi Lokal]
- AST Python 3.9 strict + `py_compile`.
- `verify_task_56b.py`, `verify_task_56a.py`, `verify_task_38a.py`, `verify_task_37a.py`.
- `npm run build` di `frontend/` (`tsc -b && vite build`, `MAP_COUNT=0`, `dist/version.json`).

## [Deploy]
- Update `docs/PROGRESS.md`, `git add .`, `git commit`, `git push origin main`.
