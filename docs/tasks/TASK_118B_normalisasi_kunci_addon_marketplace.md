# TASK_118B — Normalisasi Kunci Add-On Marketplace / Toko Online Agar Konsisten di Katalog, Backend, Gudang & Profil

## [Scope]
- **Dokumentasi:**
  - `docs/tasks/TASK_118B_normalisasi_kunci_addon_marketplace.md`
  - `docs/PROGRESS.md`
- **Backend:**
  - `backend/app/services/entitlement_service.py` — Tambahkan `ADDON_CODE_ALIASES`, `normalize_addon_code()`, & `get_addon_code_variants()` untuk menyelaraskan seluruh variasi kunci marketplace/toko online (`public_marketplace`, `marketplace`, `marketplace_publik`, `toko_online`, `etalase_online`, `online_store`, dsb.) ke kunci kanonik `public_marketplace` di `is_addon_enabled`, `get_active_addons_summary`, `_get_valid_paid_addon_order_codes`, `get_pending_addon_order_status`, dan `require_active_addon_for_action_or_raise`.
  - `backend/app/services/addon_store_service.py` — Gunakan `normalize_addon_code` pada pencarian katalog saat pembelian (`purchase_outlet_addon`) dan penyelesaian runtime order (`_activate_addon_from_order` / pencarian order).
  - `backend/app/services/package_catalog_service.py` — Gunakan `normalize_addon_code` pada `_resolve_runtime_addons_for_plan` agar alias fitur di paket superadmin tetap terbaca konsisten.
  - `backend/tests/verify_task_118b.py` — Uji normalisasi alias kunci marketplace/toko online (`toko_online`, `marketplace`, `marketplace_publik`, `public-marketplace`), pembelian add-on memakai alias dengan presisi `Decimal(18,2)`, order pending, ACC Super Admin, konsistensi Gudang & Profil, dan isolasi `tenant_id`.
- **Frontend:**
  - `frontend/src/utils/access.ts` — Tambahkan `normalizeAddonCode`, `matchesAddonCode`, dan `MARKETPLACE_ADDON_CODE` serta normalisasi daftar `user.active_addons` di `checkHasAddon`.
  - `frontend/src/pages/InventoryPage.tsx`, `frontend/src/pages/MasterItemsPage.tsx`, `frontend/src/pages/settings/SettingsProfilePage.tsx`, `frontend/src/components/settings/ProfileSettingsTab.tsx`, `frontend/src/pages/KoiCatalogPage.tsx`, `frontend/src/pages/AccountProfilePage.tsx`, & `frontend/src/components/MobileBottomNavModal.tsx` — Gunakan kunci kanonik & `matchesAddonCode` secara konsisten saat memeriksa status add-on marketplace & order pending.

## [Check & Balance]
- Fitur POS, Wizard Penjualan, Anti-Rugi 2%, Buat Kuitansi, Perkiraan Harga, Terima Bayar Cepat, Piutang/KOL, Rekap AI, Stock Opname, Laporan Keuangan/SAK, serta isolasi `tenant_id` tidak boleh mengalami regresi.

## [Implementasi]
1. Terapkan `normalize_addon_code` & `get_addon_code_variants` terpusat pada Python backend (typing Python 3.9 strict).
2. Terapkan `normalizeAddonCode` & `matchesAddonCode` terpusat pada `access.ts` dan seluruh konsumen Gudang/Profil/Akun/Navigasi frontend.

## [Verifikasi Lokal]
- AST check Python 3.9 (`TYPE_BINOP_OR=0`).
- `backend/tests/verify_task_118b.py` + regresi `verify_task_118.py`, `verify_task_117.py`, `verify_task_116b.py`, `verify_task_116.py`, `verify_task_115.py`, `verify_task_114.py`, `verify_task_110.py`.
- `npm run build` di `frontend/` (`BUILD_EXIT=0`, `sourcemap: false`, `dist/version.json` ada, nol daemon).

## [Deploy]
- Update `docs/PROGRESS.md`, verifikasi `.env` tidak ter-track, commit & `git push origin main`.
