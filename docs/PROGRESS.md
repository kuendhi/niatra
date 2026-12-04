# PROGRESS.md — Niatra (Check & Balance)

## Status Task
- **TASK_01:** SELESAI (Terkoneksi GitHub) — Setup Pondasi, Keamanan Dasar, XAMPP, & GitHub Auto-Deploy (`https://github.com/kuendhi/niatra.git`).
- **TASK_02:** SELESAI — Auth Bank-Grade, Panel Super Admin (Vendor & Sewa), Multi-Tenant, Cabang, & Kolam/Gudang.
- **TASK_02B:** SELESAI — Penyesuaian `sys.path` pada `backend/app/core/init_db.py` untuk eksekusi langsung di Shared Hosting & lokal.
- **TASK_02C:** SELESAI — Kompatibilitas Python 3.9 (`Optional`/`Union`) pada seluruh kode backend.

## Tabel Database Aktif (`niatra_db`)
- `tenants` — Data farm/vendor, kontrol masa sewa (`subscription_plan`, `subscription_status`, `subscription_start_at`, `subscription_expires_at`, `max_branches`), dan saklar marketplace Lapis 1 (`is_public_marketplace`).
- `branches` — Cabang farm milik tenant (`tenant_id`, `is_main`).
- `ponds_warehouses` — Daftar kolam koi & gudang pakan per cabang (`type`: `KOLAM`/`GUDANG`, `status`: `AKTIF`/`PERBAIKAN`/`NONAKTIF`).
- `users` — Akun user (`superadmin`, `owner`, `branch_admin`, `staff`) dengan sandi Argon2id.
- `refresh_tokens` — Penyimpanan refresh token SHA-256 + `token_family` untuk rotation & deteksi reuse attack.
- `audit_logs` — Jejak audit immutable untuk aksi Super Admin & mutasi tenant.

## Endpoint API Aktif
- `GET /api/health` — Cek kesehatan aplikasi & koneksi database MySQL.
- `POST /api/auth/login` — Login Argon2id + cookie `HttpOnly` + kunci masa sewa (rate-limit 5/menit).
- `POST /api/auth/refresh` — Refresh token rotation + deteksi reuse attack.
- `POST /api/auth/logout` — Revoke token family & hapus cookie sesi.
- `GET /api/auth/me` — Profil user aktif beserta ringkasan masa sewa tenant.
- `GET /api/superadmin/tenants` — Daftar semua vendor & status sewa (`superadmin`).
- `POST /api/superadmin/tenants` — Buat vendor baru + cabang utama + akun owner secara atomik (`superadmin`).
- `PATCH /api/superadmin/tenants/{public_id}` — Perpanjang sewa, suspend/aktifkan, ubah kuota cabang (`superadmin`).
- `POST /api/superadmin/tenants/{public_id}/reset-owner-password` — Reset sandi owner vendor (`superadmin`).
- `GET /api/tenant/settings`, `PATCH /api/tenant/settings` — Pengaturan toko & saklar marketplace Lapis 1 (`owner`).
- `GET /api/branches`, `POST /api/branches`, `PATCH /api/branches/{public_id}`, `DELETE /api/branches/{public_id}` — Manajemen cabang farm sesuai kuota `max_branches`.
- `GET /api/ponds-warehouses`, `POST /api/ponds-warehouses`, `PATCH /api/ponds-warehouses/{public_id}`, `DELETE /api/ponds-warehouses/{public_id}` — Manajemen kolam koi & gudang per cabang.

## Daftar File Aktif
- **Root & CI/CD:** `GEMINI.md`, `.gitignore`, `.github/workflows/deploy.yml`
- **Dokumentasi:** `docs/PROGRESS.md`, `docs/tasks/TASK_01_setup_base_dan_deploy.md`, `docs/tasks/TASK_02_auth_superadmin_tenant_kolam.md`
- **Backend (`backend/`):**
  - `backend/requirements.txt`, `backend/.env.example`, `backend/passenger_wsgi.py`
  - `backend/app/main.py`
  - `backend/app/core/config.py`, `backend/app/core/database.py`, `backend/app/core/init_db.py`
  - `backend/app/models/{tenant,branch,pond_warehouse,user,refresh_token,audit_log}.py`
  - `backend/app/schemas/{auth_schema,superadmin_schema,tenant_schema,branch_schema,pond_schema}.py`
  - `backend/app/middlewares/{security,auth_guard}.py`
  - `backend/app/services/{security_utils,audit_service}.py`
  - `backend/app/controllers/{health,auth,superadmin,tenant,branch,pond}_controller.py`
  - `backend/tests/verify_task_02.py`
- **Frontend (`frontend/src/`):**
  - `main.tsx`, `App.tsx`, `index.css`, `vite-env.d.ts`
  - `utils/securityShield.ts`, `types/niatra.ts`, `services/api.ts`, `stores/authStore.tsx`, `components/ProtectedRoute.tsx`
  - `pages/{HomePage,LoginPage,SuperAdminPage,DashboardPage,TenantSettingsPage,BranchesPage,PondsPage}.tsx`
