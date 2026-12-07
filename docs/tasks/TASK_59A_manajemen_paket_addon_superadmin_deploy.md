# TASK_59A — Halaman Manajemen Paket & Fitur/Add-On di Dashboard Superadmin + Auto-Deploy

## [Scope]
- `backend/app/schemas/rbac_addons_schema.py` — Schema validasi ketat Python 3.9 + `Decimal(18,2)` untuk CRUD paket & katalog fitur/add-on.
- `backend/app/services/package_catalog_service.py` — Seed non-destructive, lookup dinamis kode paket kustom, CRUD paket & item katalog fitur/add-on, serta sinkronisasi dinamis `apply_package_to_tenant`.
- `backend/app/controllers/superadmin_controller.py` — Endpoint RBAC `superadmin` + CSRF + Audit Log untuk `POST/PUT/PATCH /api/superadmin/packages` dan `POST/PUT/PATCH /api/superadmin/addons-catalog`, serta perbaikan `GET /api/superadmin/packages` & `POST /api/superadmin/tenants`.
- `backend/tests/verify_task_59a.py` — Uji otonom API & DB sekali jalan (CRUD paket & fitur/add-on, proteksi non-superadmin, presisi `Decimal(18,2)`).
- `frontend/src/types/niatra.ts`, `frontend/src/services/superadminPackageService.ts`
- `frontend/src/pages/SuperAdminPackagesPage.tsx` — Halaman penuh (`/superadmin/packages`) khusus `superadmin` untuk kelola paket & pilih fitur/add-on (`tersedia` vs `rencana_addon`).
- `frontend/src/pages/SuperAdminPage.tsx`, `frontend/src/components/AppShell.tsx`, `frontend/src/App.tsx` — Tautan menu & tombol akses langsung ke `/superadmin/packages`.
- `docs/PROGRESS.md`

## [Check & Balance]
- `TASK_57A` (`BASIC`, `BISNIS`, `TANI_BUDIDAYA`, 12 katalog add-on, `/api/v1/packages`, `/api/v1/settings/addons`, `/api/superadmin/tenants/{public_id}/apply-package`) tetap utuh & lulus uji regresi.
- `TenantAddon` runtime guard (`core_erp`, `multi_branch`, `pond_management`, `public_marketplace`, `ai_assistant`) tetap 100% kompatibel tanpa regresi ke POS, Keuangan SAK, Kuitansi, atau isolasi `tenant_id`.
- Tema Biru Kolam (`Barlow`, `#0A6EBD`, `#063A5E`, `#2EC5E6`, `#E6F4FB`) & sentuhan nyaman HP (`min-height: 44px`).

## [Implementasi]
1. Pastikan `ensure_default_packages_and_addons` hanya menyisipkan seed paket/katalog yang belum ada tanpa menimpa editan Superadmin.
2. Tambahkan endpoint Superadmin buat/edit/aktifkan-nonaktifkan paket serta pilih fitur/add-on (`tersedia` vs `rencana_addon`) dan tambah/edit item katalog add-on.
3. Buat halaman khusus `/superadmin/packages` (`SuperAdminPackagesPage.tsx`) + tautan dari `SuperAdminPage.tsx` dan navigasi `AppShell.tsx` dengan animasi bounce ringan `TASK_58A`.

## [Verifikasi Lokal]
- AST Python 3.9 strict (`0` union `|`), `py_compile`, `backend/tests/verify_task_59a.py` + `verify_task_57a.py`.
- `npm run build` di `frontend/` (`tsc -b && vite build`, `MAP_COUNT=0`, `dist/version.json`).
- Nol background daemon (`uvicorn`/`vite`).

## [Deploy]
- Update `docs/PROGRESS.md`, `git add .`, `git commit -m "feat(superadmin): add page to create and manage vendor plans and included features or add-ons (TASK_59A)"`, `git push origin main`.
