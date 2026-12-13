# TASK_130_COLD_START_AUTO_MIGRATE_RATE_LIMIT — Fast-Path Cold-Start & Rate Limit Burst Aman

## [Scope]
- `backend/app/core/auto_migrate.py`: probe sentinel kelengkapan skema `_schema_looks_ready()` + fast-path di `run_safe_startup_migration()`.
- `backend/app/core/config.py` + `backend/.env.example`: `RATE_LIMIT_DEFAULT` default `60/minute` → `180/minute`.
- `docs/LAPORAN_AUDIT_LOADING_ONLINE.md`: bagian tindak lanjut TASK_130 + checklist panel cPanel.
- Test: `backend/tests/verify_task_130.py` (baru) + entri `docs/PROGRESS.md`. Tanpa perubahan frontend.

## [Check & Balance]
- Jalur lama migrasi **tidak diubah perilakunya** bila skema belum lengkap: lock thread proses → `GET_LOCK` MySQL (timeout 10 dtk) → `init_db()` penuh → lepas lock; bila lock tidak diperoleh, perilaku lama (log + lewati, aplikasi tetap jalan) dipertahankan. `force=True` tetap melewati fast-path.
- Sinkron Super Admin (`sync_superadmin_on_startup`) tetap dijalankan **sebelum** keputusan fast-path, persis seperti sebelumnya — fast-path hanya melewatkan rangkaian `_ensure_phase*` yang terbukti sudah lengkap.
- Sentinel adalah daftar artefak fase terbaru yang wajib diperbarui setiap fase baru ditambahkan (komentar penanda di `auto_migrate.py`): 12 tabel, 5 kolom (`tenants.ai_api_key`, `users.custom_role_id`, `customers.normalized_name`, `sales_transactions.transaction_kind`, `sales_items.item_bucket`), 2 indeks (`ix_audit_logs_created_at`, `ix_sales_transactions_transaction_kind`). DB baru/kosong selalu gagal sentinel → migrasi penuh. Probe gagal-apa-pun (exception) → fallback migrasi penuh (aman).
- Rate limit: hanya default umum yang dinaikkan. Limit per-endpoint yang sudah ada **tidak diubah** (auth 15–60/mnt + lockout brute-force 5×/15 mnt, voice AI 30/mnt, rekonsiliasi SAK 10/mnt, health & marketplace publik 60/mnt), anti-bot & security headers tetap. Catatan: bila `.env` server produksi mengeset `RATE_LIMIT_DEFAULT` sendiri, nilai server itulah yang berlaku karena deploy tidak menimpa `.env` — poin cek dicatat di laporan audit.

## [Verifikasi Lokal]
- [x] `backend/tests/verify_task_130.py` (SQLite, sync di-monkeypatch agar DB lokal asli tidak tersentuh): sentinel True pada skema lengkap → False setelah `ix_audit_logs_created_at` di-drop → True lagi setelah fase 129 (idempoten 2×); `run_safe_startup_migration()` fast-path memanggil sync tepat 1× dan panggilan kedua langsung kembali, `force=True` melewati fast-path ke jalur GET_LOCK lama tanpa melempar error; isolasi tenant `owner-summary` via HTTP (`100000.00` vs `7000.00`); burst 130 request unauth endpoint umum semuanya 401 **tanpa 429**; `/api/v1/health` tetap 200×60 lalu **429** (batas ketat per-endpoint tidak dilonggarkan). Hasil: `VERIFY_TASK_130=ALL_PASS DB_MODE=sqlite`.
- [x] Regresi: `verify_task_129.py` tetap `ALL_PASS`.
- [x] Union-type Python 3.10+ pada file `.py` yang diubah/ditambah = 0 (`py_compile` lulus); tidak ada daemon `uvicorn`/`vite` (port 8000/5173 bebas). Build frontend tidak dijalankan karena tidak ada perubahan frontend (CI tetap me-rebuild).

## [Deploy]
- `git add .` → commit `perf(startup-ratelimit): streamline worker cold-start migration guard and tune burst rate limit safely (TASK_130)` → `git push origin main` (GitHub Actions auto-deploy; worker pertama pasca-deploy tetap bermigrasi bila skema berubah, worker berikutnya memakai fast-path).
