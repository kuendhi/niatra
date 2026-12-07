# TASK_74A — Halaman Terpusat Superadmin: Switch Mode per Vendor & Outlet + Manajemen Add-On (Aktif & Rencana)

## [Scope]
- Backend (`backend/app/`):
  - `models/branch.py` & `core/init_db.py`: kolom opsional `branches.business_mode` (migrasi idempoten `_ensure_phase74a_branch_business_mode_column()`) sehingga setiap outlet/cabang dapat memiliki override mode usaha khusus atau fallback otomatis ke mode vendor (`NULL`).
  - `services/business_mode_service.py` & `services/entitlement_service.py`: helper `validate_optional_branch_business_mode` & `resolve_effective_business_mode(tenant_mode, branch_mode)` serta dukungan `branch_business_mode` pada `get_active_addons_summary`.
  - `schemas/branch_schema.py`, `controllers/branch_controller.py`, `schemas/auth_schema.py`, & `controllers/auth_controller.py`: ekspos `business_mode` & `effective_business_mode` pada cabang serta `vendor_business_mode`, `branch_business_mode`, & effective `tenant.business_mode` + `active_addons` di `/auth/login`, `/auth/me`, dan `/auth/refresh`.
  - `schemas/superadmin_schema.py` & `controllers/superadmin_controller.py`: sertakan daftar `branches` terstruktur (`uses_vendor_default`, `effective_business_mode`) pada `SuperAdminTenantResponse`, serta endpoint terisolasi `GET /api/superadmin/tenants/{public_id}/branches` & `PUT/PATCH /api/superadmin/tenants/{public_id}/branches/{branch_public_id}/business-mode` (RBAC `superadmin`, CSRF, Audit Log `SUPERADMIN_UPDATE_BRANCH_BUSINESS_MODE`, dan penjagaan `Branch.tenant_id == tenant.public_id`).
- Frontend (`frontend/src/`):
  - `types/niatra.ts`, `App.tsx`, `components/AppShell.tsx`, `components/MobileBottomNavModal.tsx`, & `pages/SuperAdminPage.tsx`: tipe `SuperAdminBranchItem`, rute terproteksi `/superadmin/mode-addons`, serta tautan di navigasi & hero dashboard Superadmin.
  - `pages/SuperAdminModeAddonsPage.tsx`: halaman terpusat **Mode Usaha Vendor/Outlet & Add-On** (Tema Biru Kolam Ikan, kartu vendor terlipat ramah HP, tombol `min-h-[44px]`):
    - Switch mode per **vendor** dan per **outlet/cabang** (mendukung `Ikut Mode Vendor` / fallback otomatis maupun mode khusus tiap outlet).
    - Pemisahan tegas antara **Add-On Tersedia & Aktif** (dengan toggle aktif/nonaktif per vendor, kuota cabang, serta kunci otomatis bila tidak cocok dengan mode usaha aktif) dan **Rencana Add-On Ke Depan** (`rencana_addon`, terlipat & diberi label *Dalam Pengembangan*).

## [Check & Balance]
- Seluruh fitur inti (POS, Wizard, Anti-Rugi 2%, Kuitansi, Perkiraan Harga, Piutang/KOL, Rekap AI, Stock Opname, Laporan Keuangan SAK, & isolasi `tenant_id`) tidak terganggu.

## [Verifikasi Lokal]
- AST Python 3.9 (`PY39_UNION_BAD=0 []`) & `py_compile`: Lulus.
- `backend/tests/verify_task_74a.py`: Lulus 100%.
- Frontend `npm run build` (`tsc -b && vite build`): `BUILD_EXIT=0`, `MAP_COUNT=0`, `dist/version.json` terbarui.
- Nol daemon latar belakang berjalan.
