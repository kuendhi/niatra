# TASK_129_OPTIMASI_QUERY_CACHE_JSON_INDEX — Cache Ringkasan Per Tenant, Indeks audit_logs.created_at & Kompresi JSON

## [Scope]
- `backend/app/services/dashboard_service.py`: cache TTL singkat `owner-summary` per tenant (+ cabang, `can_view_cost`, tanggal patokan) dengan invalidasi otomatis pasca-commit.
- `backend/app/models/audit_log.py` + `backend/app/core/init_db.py`: indeks `ix_audit_logs_created_at` (model + migrasi idempoten fase 129).
- `backend/app/middlewares/security.py`: `GZipMiddleware` (min 1024 byte, level 6).
- Test: `backend/tests/verify_task_129.py` (baru). Docs: file ini + `docs/PROGRESS.md`. **Tidak ada perubahan frontend** pada task ini.

## [Check & Balance]
- Temuan audit TASK_126 dikonfirmasi: `owner-summary` menghitung analytics `days="all"` + semua tagihan tenant pada setiap panggilan dan tidak ada cache server sama sekali. Cache baru membungkus hasil akhir fungsi yang sama — angka, masking HPP per `can_view_cost`, dan respons lama identik saat cache miss.
- Privasi/isolasi: kunci cache selalu memuat `tenant_id` (prefix invalidasi per tenant), cabang, flag `can_view_cost`, dan tanggal; tidak ada data yang dibagikan antartenant atau antarperan.
- Kesegaran: TTL hanya **20 detik** sebagai penyangga antar-worker Passenger; dalam satu proses, setiap commit mutasi model terkait (`SalesTransaction`, `OperationalIncome/Expense`, `ReceivablePayment`, `TaxRecord`, `CustomerInvoice(+Payment)`, `RecurringInvoice/Schedule`) menginvalidasi tenant terkait lewat event sesi SQLAlchemy `after_flush → after_commit` (rollback membersihkan antrean), sehingga transaksi/perubahan yang baru saja dicatat pengguna selalu terlihat pada request berikutnya di worker yang sama.

## [Implementasi]
1. `dashboard_service.py`: fungsi lama diganti nama menjadi `_build_owner_dashboard_summary_uncached`; wrapper publik `build_owner_dashboard_summary` memeriksa cache thread-safe (dict + lock) sebelum menghitung ulang; `invalidate_owner_summary_cache(tenant_id)` menghapus semua varian kunci tenant tersebut.
2. Indeks: `created_at` pada `AuditLog` kini `index=True` (DB baru), dan `_ensure_phase129_audit_log_created_index()` membuat `ix_audit_logs_created_at` secara idempoten pada DB existing saat auto-migrate startup (terdaftar di `run_migrations()`).
3. `security.py`: `GZipMiddleware` ditambahkan di `configure_security` setelah security-headers — mengompresi respons >1 KB hanya bila client mengirim `Accept-Encoding: gzip`; header keamanan tetap terpasang pada respons terkompresi.

## [Verifikasi Lokal]
- [x] `backend/tests/verify_task_129.py` (seed SQLite): panggilan kedua `owner-summary` = cache hit objek yang sama; commit pemasukan baru menginvalidasi tenant terkait (angka berubah persis `120000.00 → 125000.00`) tanpa menyentuh cache tenant lain; kunci varian `can_view_cost` 0/1 terpisah; indeks ada, drop → fungsi fase 129 membuat ulang & idempoten saat dipanggil dua kali; HTTP activity-log dengan gzip → `Content-Encoding: gzip` + CSP/X-Frame tetap ada, tanpa dukungan gzip → tidak terkompresi. Hasil: `VERIFY_TASK_129=ALL_PASS DB_MODE=sqlite`.
- [x] Regresi: `verify_task_123.py` dan `verify_task_125.py` tetap `ALL_PASS` (semantik dashboard & log aktivitas tidak berubah).
- [x] Fungsi fase 129 juga dijalankan sekali jalan terhadap MySQL lokal XAMPP: `ix_audit_logs_created_at present: True`, pemanggilan kedua tanpa error.
- [x] Union-type Python 3.10+ pada file `.py` yang diubah/ditambah = 0 (`py_compile` lulus); tidak ada daemon `uvicorn`/`vite` (port 8000/5173 bebas). Build frontend tidak dijalankan karena tidak ada perubahan frontend pada task ini (CI tetap me-rebuild seperti biasa).

## [Deploy]
- `git add .` → commit `perf(backend-query-cache): add tenant-scoped summary cache, audit_logs.created_at index, and JSON compression (TASK_129)` → `git push origin main` (GitHub Actions auto-deploy; indeks produksi dibuat auto-migrate startup).
