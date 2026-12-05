# TASK_04K — Otomasi Auto-Migrate Startup (Aman Multi-Worker) & Auto-Restart Passenger via FTP

## [Scope]
File yang dibuat / diubah:
- `backend/app/core/config.py` — Tambah flag `AUTO_MIGRATE_ON_STARTUP: bool = True`.
- `backend/app/core/init_db.py` — Pastikan `init_db()` / `run_migrations()` bersih tanpa `sys.exit()` dan tetap bisa dijalankan manual lewat CLI `if __name__ == "__main__":`.
- `backend/app/core/auto_migrate.py` — Fungsi `run_safe_startup_migration()` memakai MySQL Advisory Lock (`GET_LOCK('niatra_startup_migrate', 10)` / `RELEASE_LOCK(...)` di `finally`), menghormati `AUTO_MIGRATE_ON_STARTUP`, dan aman terhadap crash-loop WSGI.
- `backend/app/main.py` — Jalankan `run_safe_startup_migration()` saat startup aplikasi (lifespan FastAPI + aman bila diimpor oleh `passenger_wsgi.py` / `a2wsgi` yang hanya menjalankan scope HTTP tanpa lifespan ASGI).
- `.github/workflows/deploy.yml` & `.gitignore` — Buat `deploy_package/backend/tmp/restart.txt` berisi UTC timestamp & `github.sha`, pastikan `tmp/restart.txt` ikut terupload FTP untuk auto-restart Passenger, serta kecualikan `backend/tmp/restart.txt` di `.gitignore`.
- `docs/PROGRESS.md` — Tandai `TASK_04K` selesai.

## [Check & Balance]
- Zero-regression pada `/api/health`, `/api/v1/auth/me`, FTP deploy existing, dan CLI `python app/core/init_db.py`.
- Python 3.9 strict (`Optional[...]`, `List[...]`, `Dict[...]`, `Union[...]`).
- Penting untuk `a2wsgi` / Passenger: `a2wsgi.ASGIMiddleware` hanya meneruskan ASGI scope `"http"`, bukan `"lifespan"`, sehingga memanggil `run_safe_startup_migration()` secara aman pada startup (sekali per proses saat modul app siap / lifespan) memastikan auto-migrate berjalan baik di `uvicorn` maupun di `passenger_wsgi.py`!
