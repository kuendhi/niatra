# TASK_103_ADDON_CHECKOUT_SUPERADMIN_ACC — Audit & Penyempurnaan Alur Beli Add-On Tenant & Verifikasi Pembayaran / ACC Super Admin

## [Scope]
- Backend Model, Migrasi, Schema, Service, Controller & Tests:
  - `backend/app/models/tenant_entitlement.py`
  - `backend/app/core/init_db.py`
  - `backend/app/schemas/rbac_addons_schema.py`
  - `backend/app/services/addon_store_service.py`
  - `backend/app/controllers/rbac_addons_controller.py`
  - `backend/app/controllers/superadmin_controller.py`
  - `backend/tests/verify_task_103.py`
- Frontend Types, Services, Pages & Navigasi:
  - `frontend/src/types/niatra.ts`
  - `frontend/src/services/superadminPackageService.ts`
  - `frontend/src/pages/settings/SettingsAddonsPage.tsx`
  - `frontend/src/pages/SuperAdminAddonOrdersPage.tsx`
  - `frontend/src/App.tsx`, `frontend/src/components/AppShell.tsx`, `frontend/src/components/MobileBottomNavModal.tsx`
  - `frontend/src/pages/SuperAdminPage.tsx`, `frontend/src/pages/SuperAdminDueMonitoringPage.tsx`, `frontend/src/pages/SuperAdminModeAddonsPage.tsx`

## [Check & Balance]
- Mempertahankan kompatibilitas regresi alur belanja QRIS / `google_play_ready` (`verify_task_81a.py`), manajemen paket add-on (`verify_task_102.py`), POS, Kasir, SAK, Piutang, dan isolasi `tenant_id`.
- Memastikan seluruh file Python kompatibel dengan Python 3.9 (`Optional`, `List`, `Dict`, `Union`, tanpa operator union `|`) dan seluruh nominal uang/durasi memakai `Decimal(18,2)`.

## [Implementasi]
1. Menambahkan kolom pelacakan tanggal mulai (`requested_start_date`) serta status & catatan verifikasi Super Admin (`verified_at`, `verified_by_user_id`, `verification_notes`) pada `AddonPurchaseOrder` (`tenant_entitlement.py`, migrasi idempoten di `init_db.py` & `addon_store_service.py`).
2. Menyempurnakan alur pembelian add-on sisi *owner*/tenant (`SettingsAddonsPage.tsx`, `addon_store_service.py`, `rbac_addons_controller.py`):
   - Pemilih **Tanggal Mulai Aktif** (`requested_start_date`), **Metode Pembayaran**, **Referensi Transfer / Pengirim** (`external_tx_ref`), dan catatan pembayaran di keranjang checkout maupun tombol **Perpanjang**.
   - Pembayaran manual (`transfer` / `cash`) oleh non-superadmin otomatis diarahkan ke status **`waiting_verification`** sehingga owner tidak dapat menyetujui/mengaktifkan sendiri sebelum dicek Super Admin.
   - Perpanjangan add-on yang masih aktif tetap menyambung masa berlaku dari tanggal kedaluwarsa berjalan.
3. Membangun layanan & endpoint Super Admin untuk penerimaan pesanan, verifikasi transfer, ACC & aktivasi add-on, serta penolakan (`GET /api/superadmin/addon-orders`, `POST /api/superadmin/addon-orders/{public_id}/{verify,approve,reject}`) lengkap dengan guard `require_roles("superadmin")`, `AuditLog`, dan halaman khusus **Pesanan & ACC Add-On Vendor** (`/superadmin/addon-orders` — `SuperAdminAddonOrdersPage.tsx`).

## [Verifikasi Lokal]
- Cek sintaks Python 3.9 AST (`BINOP_OR=0`), jalankan `backend/tests/verify_task_103.py`, regresi `verify_task_81a.py`, dan `verify_task_102.py` pada MariaDB sementara port `3307` dengan pembersihan otomatis.
- Jalankan `npm run build` (`tsc -b && vite build`) di `frontend/` (`sourcemap: false`, `dist/version.json` terbarui).

## [Deploy]
- Perbarui `docs/PROGRESS.md`, pastikan tidak ada background daemon dan `.env` tidak ikut ter-track, lalu commit & `git push origin main`.
