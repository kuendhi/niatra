# TASK_01 — Setup Pondasi Niatra, Keamanan Dasar, XAMPP, & GitHub Auto-Deploy

## [Scope]
- **Workspace Lokal:** `F:\xampp\htdocs\niatra`
- **Target URL Produksi:** `https://nuhago.id/niatra` (subdirectory deployment di Shared Hosting)
- **Target File & Direktori:**
  1. `docs/tasks/TASK_01_setup_base_dan_deploy.md` & `docs/PROGRESS.md`
  2. `backend/` (`requirements.txt`, `venv/`, `.env`, `.env.example`, `passenger_wsgi.py`, `app/{core,controllers,services,models,schemas,middlewares}`)
  3. `frontend/` (Vite + React + TypeScript + Tailwind CSS + React Router DOM, `vite.config.ts`, `src/utils/securityShield.ts`, `src/pages/HomePage.tsx`)
  4. `.gitignore` & `.github/workflows/deploy.yml`

## [Check & Balance]
- `GEMINI.md` tetap utuh dan tidak diubah/dihapus.
- Workspace awal hanya berisi `GEMINI.md`.

## [Implementasi]
1. Inisialisasi struktur direktori gaya Laravel/CodeIgniter (`backend/app/...`, `frontend/src/...`, `docs/tasks/`).
2. Setup Backend Python (FastAPI + `a2wsgi` + `passenger_wsgi.py`), virtual environment `backend/venv`, `.env` XAMPP lokal (`niatra_db`), `database.py` (dengan `TenantMixin` wajib `tenant_id` & `UUID` public ID), `middlewares/security.py` (strict security headers, CORS ketat, rate limiter `slowapi`), `controllers/health_controller.py` (`GET /api/health`).
3. Setup Frontend Vite + React + TS + Tailwind CSS dengan `base: '/niatra/'`, `build.sourcemap = false`, minifikasi/obfuscation produksi, `securityShield.ts` (aktif di `PROD`), dan `HomePage.tsx` mobile-first ramah petani koi.
4. Setup `.gitignore`, `.github/workflows/deploy.yml`, dan `git init` + commit lokal pertama.

## [Verifikasi Lokal]
- `GET http://127.0.0.1:8000/api/health` mengembalikan `200 OK` dan `{"app":"Niatra","status":"ok","database":"connected"}`.
- `npm run build` di `frontend/` sukses dengan `0` error TypeScript dan tanpa file `.map` di `dist/`.
- `git status` bersih dan tidak melacak `.env`.
- `docs/PROGRESS.md` diperbarui.

## [Deploy]
- Jangan `git push` sebelum remote URL GitHub diberikan pengguna.
