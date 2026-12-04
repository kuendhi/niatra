# PROGRESS.md — Niatra (Check & Balance)

## Status Task
- **TASK_01:** SELESAI (Lokal) — Setup Pondasi, Keamanan Dasar, XAMPP, & GitHub Auto-Deploy. *(Menunggu URL repo GitHub untuk `git push` pertama)*

## Tabel Database Aktif (`niatra_db`)
- Database `niatra_db` (`utf8mb4_unicode_ci`) aktif di MySQL XAMPP lokal.
- *(Belum ada tabel bisnis; `TenantMixin` & `TenantScopedRepository` siap di `backend/app/core/database.py`)*

## Endpoint API Aktif
- `GET /api/health` — Cek kesehatan aplikasi dan koneksi database MySQL (`{"app": "Niatra", "status": "ok", "database": "connected"}`).

## Daftar File Aktif
- **Root & CI/CD:**
  - `GEMINI.md`
  - `.gitignore`
  - `.github/workflows/deploy.yml`
- **Dokumentasi:**
  - `docs/PROGRESS.md`
  - `docs/tasks/TASK_01_setup_base_dan_deploy.md`
- **Backend (`backend/`):**
  - `backend/requirements.txt`
  - `backend/.env.example` *(dan `backend/.env` lokal ter-ignore Git)*
  - `backend/passenger_wsgi.py`
  - `backend/app/main.py`
  - `backend/app/core/config.py`
  - `backend/app/core/database.py`
  - `backend/app/middlewares/security.py`
  - `backend/app/controllers/health_controller.py`
- **Frontend (`frontend/`):**
  - `frontend/package.json`
  - `frontend/package-lock.json`
  - `frontend/vite.config.ts`
  - `frontend/tsconfig.json`, `frontend/tsconfig.app.json`, `frontend/tsconfig.node.json`
  - `frontend/index.html`
  - `frontend/src/main.tsx`
  - `frontend/src/App.tsx`
  - `frontend/src/index.css`
  - `frontend/src/vite-env.d.ts`
  - `frontend/src/utils/securityShield.ts`
  - `frontend/src/pages/HomePage.tsx`
