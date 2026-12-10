# TASK_118 — Hubungkan Pengaturan Marketplace di Halaman Gudang & Profil Dengan Add-On + Tombol Menuju Toko Add-On

## [Scope]
- **Dokumentasi:**
  - `docs/tasks/TASK_118_gate_marketplace_gudang_profil_addon.md`
  - `docs/PROGRESS.md`
- **Backend:**
  - `backend/app/services/entitlement_service.py` — Kunci flag lama `public_marketplace` pada Paket `BASIC` di `is_addon_row_legitimately_active`, selaraskan `ensure_tenant_addons` (`public_marketplace` mengikuti paket aktif bukan flag legacy `is_public_marketplace`), dan tambah `require_active_addon_for_action_or_raise` untuk gerbang fitur/pengaturan add-on (termasuk membedakan pesanan menunggu ACC vs belum dipesan, tetap izinkan `superadmin`).
  - `backend/app/controllers/settings_controller.py`, `backend/app/controllers/tenant_controller.py`, `backend/app/controllers/koi_controller.py` — Tolak (`403`) pengaktifan `is_public_marketplace=True` (atau `toggle-online` ke `True`) bila `public_marketplace` belum aktif, serta pastikan respons status `is_public_marketplace` mencerminkan status efektif (`tenant.is_public_marketplace and public_marketplace aktif`).
  - `backend/app/controllers/pos_controller.py` & `backend/app/controllers/master_item_controller.py` — Perketat `_is_tenant_marketplace_public` dengan `is_addon_enabled(db, tenant_id, "public_marketplace")` dan tolak (`403`) toggle tampil ke marketplace (`PATCH /inventory/movements/{id}/marketplace`, `PATCH /master-items/{id}/marketplace`) saat mengaktifkan tampil ke marketplace tanpa add-on `public_marketplace` aktif.
  - `backend/app/controllers/marketplace_public_controller.py` — Filter endpoint publik agar tidak pernah membocorkan item tenant yang add-on `public_marketplace`-nya nonaktif meskipun sempat punya flag lama `is_public_marketplace=True`.
  - `backend/tests/verify_task_118.py` — Uji lengkap (`sqlite_fallback`/MySQL), `Decimal(18,2)` order & ACC add-on `public_marketplace`, penolakan aktivasi di Gudang & Profil sebelum aktif/ACC, serta isolasi `tenant_id`.
- **Frontend:**
  - `frontend/src/pages/InventoryPage.tsx` — Hubungkan banner & kontrol marketplace di Gudang ke `hasAddon('public_marketplace')`, tampilkan pesan ramah petani + tombol `min-h-[44px]` ke `/app/settings/addons` (`Buka Toko Add-On`), serta nonaktifkan toggle/checkbox marketplace saat add-on belum aktif.
  - `frontend/src/pages/MasterItemsPage.tsx` — Hubungkan banner & toggle marketplace Master Barang ke `hasAddon('public_marketplace')` dengan tombol `min-h-[44px]` ke `/app/settings/addons`.
  - `frontend/src/pages/settings/SettingsProfilePage.tsx`, `frontend/src/components/settings/ProfileSettingsTab.tsx`, & `frontend/src/pages/KoiCatalogPage.tsx` — Hubungkan pengaturan Marketplace Lapis 1 di Profil & Katalog ke `hasAddon('public_marketplace')`, tampilkan pesan & tombol `Buka Toko Add-On` (`min-h-[44px]`), serta cegah pengiriman `is_public_marketplace: true` saat add-on belum aktif.
  - `frontend/src/pages/AccountProfilePage.tsx` — Tambahkan info/tautan ringkas ke Toko Add-On pada item `Etalase Toko Online`.

## [Check & Balance]
- Fitur inti POS, stok masuk (`stock-in`), Master Barang, Wizard Penjualan, Anti-Rugi 2%, Buat Kuitansi, Perkiraan Harga, Piutang/KOL, Stock Opname, Laporan Keuangan/SAK, serta simpan profil umum (`name`, `bank_name`, `biometric_login_enabled`) tetap berjalan tanpa regresi.

## [Implementasi]
1. Terapkan gerbang entitlement `public_marketplace` terpusat pada Python backend (typing Python 3.9 strict).
2. Sinkronkan Gudang, Master Barang, Katalog Koi, dan Profil Usaha/Akun dengan status `public_marketplace` serta CTA `min-h-[44px]` menuju `/app/settings/addons`.

## [Verifikasi Lokal]
- AST check Python 3.9 (`TYPE_BINOP_OR=0`).
- `backend/tests/verify_task_118.py` + regresi `verify_task_117.py`, `verify_task_116b.py`, `verify_task_116.py`, `verify_task_115.py`, `verify_task_114.py`, `verify_task_110.py`.
- `npm run build` di `frontend/` (`BUILD_EXIT=0`, `sourcemap: false`, `dist/version.json` ada, nol daemon).

## [Deploy]
- Update `docs/PROGRESS.md`, verifikasi `.env` tidak ter-track, commit & `git push origin main`.
