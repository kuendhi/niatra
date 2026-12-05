# TASK_04J — Frontend Custom RBAC Auto-Save, Switch PKP/Non-PKP, Menu Dinamis & Auto-Deploy

## [Scope]
File yang dibuat / diubah:
- `frontend/src/types/niatra.ts` — Kontrak TS (`ModulePermissionSet`, `RbacRoleItem`, `RbacMatrixPayload`, `TenantAddonSummary`, `EffectivePermissionsMap`, `is_pkp`/`npwp_number`/`umkm_final_tax_*`, `custom_role_id`).
- `frontend/src/stores/authStore.tsx` & `frontend/src/utils/access.ts` — Sinkronisasi `active_addons`, `effective_max_branches`, `effective_permissions` dari `/api/v1/auth/me` + helper `hasAddon(addonCode)` & `canAccess(moduleCode, action)` + komponen kartu info akses terkunci.
- `frontend/src/components/AppShell.tsx` & halaman terkait (`BranchesPage.tsx`, `PondsPage.tsx`, `KoiCatalogPage.tsx`) — Menu dinamis Sidebar PC & Bottom Nav HP sesuai `can_view` & add-on aktif, plus kartu ramah petani saat URL terkunci.
- `frontend/src/components/settings/BranchPondSettingsTab.tsx` — Indikator kuota cabang (`1 / 1 Cabang`) & pesan Add-On Multi-Cabang saat tombol `+ Tambah Cabang` nonaktif.
- `frontend/src/components/settings/TeamAccessSettingsTab.tsx` + `RbacAutoSavePanel.tsx` — 2 Sub-Pill (`Daftar Tim` & `Peran & Akses (RBAC)`) dengan optimistic auto-save debounce ~500ms, indikator `Menyimpan...` / `Tersimpan` (biru `#0A6EBD`) / `Gagal • Coba lagi`, kunci `Owner`, & dropdown `custom_role_id`.
- `frontend/src/components/settings/PosReceiptSettingsTab.tsx` — Blok **Status Pajak Usaha (PKP / Non-PKP)** (NPWP & PPN saat PKP ON; Pajak UMKM Final `0.5%` saat PKP OFF) + Live Mini Receipt Preview.
- `frontend/src/components/settings/ProfileSettingsTab.tsx` — Kartu ringkas **Paket & Add-On Vendor** (`GET /api/v1/settings/addons`).
- `frontend/src/pages/SuperAdminPage.tsx` — Tombol & Bottom-Sheet **Paket & Add-On** (`PUT /api/v1/superadmin/tenants/{public_id}/addons`).
- `docs/PROGRESS.md` — Tandai `TASK_04I` dan `TASK_04J` selesai.

## [Verifikasi Lokal & Deploy]
- `npm run build` di `frontend/` -> `0` error TypeScript, `0` `.map`.
- Tes UI di browser (`1280x800` & `375x812`): RBAC Auto-Save (buat role `Seller`, toggle `can_view_cost`, refresh konfirmasi persisten), Switch PKP/Non-PKP, kontrol Add-On SuperAdmin, & zero overflow.
- Update `docs/PROGRESS.md` & push `main`.
