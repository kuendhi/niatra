# TASK_57A — Audit Fitur & Add-On Existing/Terencana + Paket Default Vendor (Basic, Bisnis, Tani/Budidaya & Add-On Lengkap)

## [1] Hasil Audit Fakta Fitur & Add-On Workspace Niatra
### Fitur & Add-On Sudah Tersedia (`tersedia`)
- **Inti Harian (`core_erp`):** Kasir POS & Wizard Penjualan (`pos_controller.py`, `PosCashierPage.tsx`, `SaleWizardPage.tsx` — Anti-Rugi 2%, Barcode/CameraX, Ongkir/Packing, QRIS/Transfer + bukti opsional), Gudang/Kartu Stok/Master Barang & Stock Opname (`inventory_service.py`, `stock_opname_controller.py`), Kuitansi/Perkiraan Harga/Impor CSV (`invoice_controller.py`), Pelanggan/Piutang KOL (`customer_controller.py`), Pengaturan 1 Cabang & Profil/Pembayaran/Backup, serta Mode Offline & Printer Thermal (`SyncQueuePage.tsx`, `androidBridge.ts`).
- **Keuangan SAK & Pajak (`finance_sak_reports`):** Laba Rugi, Neraca, Arus Kas, Buku Besar, Ekspor PDF A4 & CSV, Pajak PKP/UMKM 0,5%, Pemasukan/Pengeluaran Tetap, Analitik (`accounting_service.py`, `reports_controller.py`, `financial_report_pdf_service.py`).
- **Manajemen Staf & RBAC Kustom (`team_rbac`):** Tambah akun staf, PIN 6 angka, & izin akses per halaman termasuk masking HPP (`settings_controller.py`, `rbac_addons_controller.py`, `SettingsTeamPage.tsx`, `SettingsRbacPage.tsx`).
- **Add-On Multi-Cabang (`multi_branch`):** Cabang ke-2 dst. & kontrol cabang (`branch_controller.py`, `BranchesPage.tsx`).
- **Add-On Manajemen Kolam Ikan (`pond_management`):** Daftar kolam/bak & jembatan panen kolam `pond_cultivation` (`pond_controller.py`, `PondsPage.tsx`, `addon_registry_service.py`).
- **Add-On Marketplace Publik (`public_marketplace`):** Etalase 2 lapis + tombol WA (`marketplace_public_controller.py`, `MarketplacePage.tsx`).
- **Add-On Asisten AI (`ai_assistant`):** Analisa AI harian & suara (`ai_recap_controller.py`, `AiRecapLogPage.tsx`).

### Modul Rencana Lanjutan / Segera Hadir (`rencana_addon`)
- **Penggajian & Absensi Karyawan (`employee_payroll`):** Absensi harian, kasbon staf, & slip gaji/lembur ke Beban Gaji `6102` (melengkapi fondasi `team_rbac`).
- **Manajemen Aset & Aset Tetap / Fixed Asset (`fixed_asset_management`):** Inventaris aset tetap (pompa, filter, bak, kendaraan) & penyusutan otomatis ke SAK.
- **Manajemen Keeping Ikan (`fish_keeping`):** Titip rawat/keeping ikan pembeli di kolam farm & tagihan berkala.
- **Manajemen Budidaya Ikan Lanjutan (`fish_cultivation`):** Pemijahan, karantina, FCR pakan, mortalitas, & proyeksi panen (melengkapi fondasi `pond_management` + `pond_cultivation`).
- **Manajemen Budidaya Palawija & Lahan (`palawija_cultivation`):** Blok lahan tanam palawija/hortikultura & panen terhubung jembatan `land_orchard` (`addon_registry_service.py`).

## [Scope]
- `backend/app/models/tenant_entitlement.py`, `backend/app/models/__init__.py`
- `backend/app/services/package_catalog_service.py`, `backend/app/core/init_db.py`
- `backend/app/services/entitlement_service.py`, `backend/app/schemas/rbac_addons_schema.py`, `backend/app/controllers/rbac_addons_controller.py`
- `backend/app/controllers/superadmin_controller.py`
- `backend/tests/verify_task_57a.py`
- `frontend/src/types/niatra.ts`, `frontend/src/pages/settings/SettingsAddonsPage.tsx`, `frontend/src/pages/SuperAdminPage.tsx`

## [Check & Balance]
- `TenantAddon` (`core_erp`, `multi_branch`, `pond_management`, `public_marketplace`, `ai_assistant`) dan RBAC `require_addon` tetap utuh 100% (`zero-regression`).
- Semua harga paket & add-on memakai `DECIMAL(18,2)` / `Decimal` tanpa `float`.

## [Verifikasi Lokal]
- AST Python 3.9 strict + `py_compile`, `app/core/init_db.py` 2x, `verify_task_57a.py`, & `npm run build` (`tsc -b && vite build`, `MAP_COUNT=0`, `dist/version.json`).

## [Deploy]
- Update `docs/PROGRESS.md`, `git add .`, `git commit`, `git push origin main`.
