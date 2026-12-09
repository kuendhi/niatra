# TASK_102 — Daftarkan Add-On Proposal di Super Admin Manajemen Paket & Add-On + Toggle Masukkan/Keluarkan Per Paket Penawaran + Auto-Deploy

## [Scope]
- Backend:
  - `backend/app/services/package_catalog_service.py`
  - `backend/app/services/entitlement_service.py`
  - `backend/app/schemas/rbac_addons_schema.py`
  - `backend/app/controllers/proposal_controller.py`
  - `backend/tests/verify_task_102.py`
- Frontend:
  - `frontend/src/utils/businessModeConfig.ts`
  - `frontend/src/pages/SuperAdminPackagesPage.tsx`
  - `frontend/src/components/AppShell.tsx`
  - `frontend/src/components/MobileBottomNavModal.tsx`
  - `frontend/src/pages/finance/CustomerInvoicesPage.tsx`
  - `frontend/src/pages/proposals/ProposalsPage.tsx`
- Dokumentasi: `docs/PROGRESS.md`

## [Check & Balance]
- Memastikan seluruh paket eksisting (`BASIC`, `BISNIS`, `TANI_BUDIDAYA`) beserta add-on aktif (`core_erp`, `multi_branch`, `pond_management`, `public_marketplace`, `ai_assistant`) dan `verify_task_100a`/`100e` tetap berjalan normal tanpa regresi.

## [Implementasi]
1. **Pendaftaran Eksplisit Add-On `proposal` di Katalog & Runtime Entitlement:**
   - Menambahkan entri `proposal` (`Proposal / Penawaran`, status `tersedia`, `runtime_addon_code: "proposal"`, tarif default `Decimal("15000.00")`) ke `ADDON_CATALOG_SEED` & default `BISNIS` / `TANI_BUDIDAYA` pada `package_catalog_service.py`, `ADDON_CATALOG` + `MODULE_DEFINITIONS` + `ensure_tenant_addons` di `entitlement_service.py`, serta `RuntimeAddonCodeType` & `SuperAdminAddonUpdateEntry` di `rbac_addons_schema.py`.
   - Menambahkan sinkronisasi `is_addon_enabled(db, tenant_id, "proposal")` pada `_require_proposal_permission` (`proposal_controller.py`) dan sinkronisasi status `TenantAddon("proposal")` saat `update_subscription_plan` mengubah isi add-on sebuah paket (tanpa memutus add-on berdurasi berbayar).
2. **Toggle Masukkan/Keluarkan Add-On Per Paket di UI Super Admin (`SuperAdminPackagesPage.tsx`):**
   - Menambahkan opsi `proposal` pada `RUNTIME_GUARD_OPTIONS` dan mengganti kotak centang kecil di editor paket menjadi tombol/kartu sentuh besar (`min-h-[44px]`) bertuliskan **`+ Masukkan ke Paket`** / **`Keluarkan dari Paket`** lengkap status `Terpasang di Paket` / `Belum di Paket`.
   - Menyambungkan pengecekan `hasAddon('proposal')` pada navigasi `AppShell.tsx`, `MobileBottomNavModal.tsx`, `CustomerInvoicesPage.tsx`, dan guard ramah pengguna di `ProposalsPage.tsx`.

## [Verifikasi Lokal]
- AST Python 3.9: `0` pelanggaran sintaks PEP 604 `X | Y`.
- Jalankan `verify_task_102.py` serta regresi `verify_task_100e.py` dan `verify_task_100a.py` pada MariaDB sementara (`port=3307`).
- Jalankan `npm run build` di `frontend/` (`sourcemap: false`, `dist/version.json` terbarui, `DAEMONS=0`).

## [Deploy]
- `git add .`
- `git commit -m "feat(superadmin-packages): register Proposal add-on and allow including or excluding it per offer package (TASK_102)"`
- `git push origin main`
