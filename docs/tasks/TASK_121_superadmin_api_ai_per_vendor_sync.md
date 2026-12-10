# TASK_121 — Input API AI Per Vendor/Outlet di Super Admin Tersinkronisasi Dengan Form Pengaturan AI Vendor

## [Scope]
- `backend/app/services/tenant_ai_sync_service.py` (baru)
- `backend/app/schemas/superadmin_schema.py`
- `backend/app/controllers/superadmin_controller.py`
- `backend/app/controllers/integrations_controller.py`
- `backend/app/controllers/settings_controller.py`
- `backend/tests/verify_task_121.py` (baru)
- `frontend/src/types/niatra.ts`
- `frontend/src/services/superadminPackageService.ts`
- `frontend/src/pages/SuperAdminVendorAiPage.tsx` (baru)
- `frontend/src/pages/SuperAdminPage.tsx`
- `frontend/src/pages/SuperAdminModeAddonsPage.tsx`
- `frontend/src/App.tsx`
- `frontend/src/components/AppShell.tsx`
- `frontend/src/components/MobileBottomNavModal.tsx`
- `docs/PROGRESS.md`

## [Check & Balance]
- Tetap menjaga aturan gate add-on `TASK_116`/`TASK_116B`/`TASK_117`: akun paket `BASIC` tanpa `ai_assistant` aktif tetap mendapat `403` saat mencoba `PUT/TEST` di pengaturan AI dan tetap melihat status terkunci/`is_connected=False` hingga add-on diaktifkan.
- Tidak membocorkan kunci API mentah di response API atau AuditLog, tidak mengubah kontrak API existing POS/SAK/Kuitansi/Proposal, dan menjaga isolasi mutlak `tenant_id`.

## [Implementasi]
1. Membuat `tenant_ai_sync_service.py` untuk sinkronisasi dua arah antara kolom `Tenant` (`ai_api_enabled`, `ai_provider`, `ai_model`, `ai_api_key`) dan tabel `TenantAiProvider`, serta serialisasi status paket/add-on `ai_assistant` milik masing-masing `tenant_id`.
2. Menghubungkan sinkronisasi pada `integrations_controller.py` (`upsert_ai_integration`) dan `settings_controller.py` (`_to_tenant_ai_config_response`, `update_tenant_ai_config`) tanpa merusak gate add-on maupun alur multi-LLM.
3. Menambahkan endpoint khusus `superadmin` (RBAC + CSRF + AuditLog + target `tenant_id`):
   - `GET /api/superadmin/tenants/{public_id}/ai-config`
   - `PUT /api/superadmin/tenants/{public_id}/ai-config`
   - `POST /api/superadmin/tenants/{public_id}/ai-config/test`
4. Membuat halaman penuh khusus Super Admin `SuperAdminVendorAiPage.tsx` (`/superadmin/vendor-ai`) bertema Biru Kolam Ikan lengkap dengan pemilih vendor/outlet, indikator status paket/add-on AI, tombol `Tempel`, tes koneksi, hapus kunci, serta tautan navigasi dari SuperAdmin & menu mobile.

## [Verifikasi Lokal]
- Cek anotasi Python 3.9 (`TYPE_BINOP_OR=0`), jalankan `verify_task_121.py` (dan regresi `verify_task_117.py`, `verify_task_116.py`, `verify_task_116b.py`), lalu jalankan `npm run build` di `F:\xampp\htdocs\niatra\frontend` (`BUILD_EXIT=0`, `MAP_COUNT=0`, `HAS_VERSION=True`, `DAEMONS=0`).

## [Deploy]
- Update `docs/PROGRESS.md`, cek `.env` tidak ter-track, commit & `git push origin main`.
