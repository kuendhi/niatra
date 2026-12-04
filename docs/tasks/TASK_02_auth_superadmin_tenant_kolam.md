# TASK_02 — Auth Bank-Grade, Panel Super Admin (Vendor & Sewa), Multi-Tenant, Cabang, & Kolam/Gudang

## [Check & Balance — Zero-Regression]
- File existing diperiksa: `backend/app/core/database.py`, `backend/app/middlewares/security.py`, `backend/app/main.py`, `backend/passenger_wsgi.py`, `backend/app/controllers/health_controller.py`, `frontend/vite.config.ts`, `frontend/src/utils/securityShield.ts`, `frontend/src/App.tsx`, `frontend/src/pages/HomePage.tsx`.
- Kontrak `GET /api/health`, `passenger_wsgi.py`, `base: '/niatra/'`, dan `securityShield.ts` tetap dipertahankan.

## [Scope]
1. Database MySQL (SQLAlchemy & Migrasi Otomatis): `tenants`, `branches`, `ponds_warehouses`, `users`, `refresh_tokens`, `audit_logs`.
2. Autentikasi Bank-Grade (tanpa daftar mandiri publik): Argon2id, JWT 15 menit via cookie `HttpOnly` (`niatra_access`), Refresh Token Rotation 7 hari (`niatra_refresh`), CSRF double-submit (`XSRF-TOKEN` / `X-CSRF-Token`), RBAC (`superadmin`, `owner`, `branch_admin`, `staff`), Rate Limiting, serta kunci otomatis masa sewa.
3. Panel Super Admin (`/superadmin`): buat vendor/tenant + Cabang Utama + Owner secara atomik, atur paket/durasi/status sewa, perpanjang sewa, suspend/aktifkan vendor, reset sandi owner.
4. Panel Vendor/Petani (`/app`): pengaturan toko & saklar marketplace Lapis 1 (`is_public_marketplace`), manajemen cabang (dibatasi kuota `max_branches`), manajemen kolam & gudang (`KOLAM`/`GUDANG`).

## [Implementasi]
1. Model ORM & Seeder idempoten (`backend/app/models/`, `backend/app/core/init_db.py`).
2. Keamanan Auth, CSRF, Rent Lock, Anti-IDOR, & Audit Trail (`backend/app/services/`, `backend/app/middlewares/`).
3. Controller & Schema Pydantic ketat (`auth_controller.py`, `superadmin_controller.py`, `tenant_controller.py`, `branch_controller.py`, `pond_controller.py`).
4. Frontend mobile-first (`api.ts`, `authStore.ts`, `LoginPage.tsx`, `SuperAdminPage.tsx`, `DashboardPage.tsx`, `TenantSettingsPage.tsx`, `BranchesPage.tsx`, `PondsPage.tsx`).

## [Verifikasi Lokal]
- `backend/tests/verify_task_02.py`: uji `/api/health`, login Super Admin, buat Vendor A & B, cek RBAC (`403`), CSRF (`403`), Anti-IDOR (`404`/`403`), Kunci Masa Sewa (`403`), dan Refresh Token Rotation (`401` pada reuse).
- `npm run build` di `frontend/` -> `0` error TypeScript dan `0` file `.map`.

## [Deploy]
- Update `docs/PROGRESS.md`, cek `git status` (`.env`, `venv/`, `node_modules/` aman), commit, dan `git push origin main`.
