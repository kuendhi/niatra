# TASK_114 — Cek Akses `/superadmin/packages` & `/app/koi` Pada Paket Basic + Perapihan Guard & Anti-Bot

## [Scope]
- Backend:
  - `backend/app/services/package_catalog_service.py` (helper `get_plan_included_runtime_addons`)
  - `backend/app/services/business_mode_service.py` (kunci `sync_addons_with_business_mode` agar Paket `BASIC`/`BISNIS` tidak otomatis menyalakan `pond_management` gratis saat `enable_recommended=True`)
  - `backend/app/middlewares/security.py` (penyelarasan `AntiBotReconMiddleware` & `X-Robots-Tag` untuk `/api` dan `/niatra/api` serta `/superadmin`)
  - `backend/tests/verify_task_114.py` (pengujian lengkap guard `/superadmin/packages`, paket `BASIC` vs `/api/v1/koi`, anti-bypass create-vendor/switch-mode, anti-bot, & isolasi `tenant_id`)
- Frontend:
  - `frontend/src/components/ProtectedRoute.tsx` (dukung `requiredAddon` sebelum halaman dimuat)
  - `frontend/src/App.tsx` (pasang `requiredAddon="pond_management"` pada `/app/koi` & `/app/ponds`)
  - `frontend/src/pages/PondsPage.tsx` (guard `loadData` bila add-on/izin tidak aktif)
  - `frontend/src/pages/SuperAdminPackagesPage.tsx` (defense-in-depth guard `user.role === 'superadmin'`)
  - `frontend/public/robots.txt` (sinkronkan `Disallow` subpath `/niatra/app/`, `/niatra/superadmin/`, `/niatra/api/`)
- Dokumentasi:
  - `docs/ANALISA_KOI_BASIC_ANTIBOT.md`
  - `docs/PROGRESS.md`

## [Check & Balance]
- Fitur `core_erp` (POS, Wizard, Anti-Rugi 2%, Kuitansi, Perkiraan Harga, Piutang/KOL, Stock Opname, Laporan Keuangan SAK/Praktis, Master Barang & Gudang) pada Paket `BASIC` wajib tetap berjalan 100% normal.
- Paket `TANI_BUDIDAYA` dan pemegang add-on `pond_management` berbayar/aktif tetap dapat mengakses `/app/koi`, `/app/ponds`, dan `/api/v1/koi*` sesuai mode usaha & isolasi `tenant_id`.
- Perilaku existing `verify_task_67a`, `verify_task_69a`, `verify_task_71a`, `verify_task_110` wajib tetap lulus.

## [Implementasi]
1. Tambah helper `get_plan_included_runtime_addons(db, plan_code)` pada `package_catalog_service.py` & terapkan pada `sync_addons_with_business_mode` (`business_mode_service.py`) agar add-on rekomendasi (`pond_management`) hanya otomatis aktif jika memang tercakup dalam paket langganan (`TANI_BUDIDAYA`) atau memiliki masa aktif berbayar yang masih berlaku.
2. Selaraskan `AntiBotReconMiddleware` & `SecurityHeadersMiddleware` (`security.py`) untuk mencakup `/api` dan `/niatra/api`, serta lengkapi `robots.txt`.
3. Perkuat `ProtectedRoute.tsx`, `App.tsx`, `PondsPage.tsx`, & `SuperAdminPackagesPage.tsx` dengan pesan bahasa petani ramah HP (`min-height: 44px`, Tema Biru Kolam) tanpa memblokir peran berhak.

## [Verifikasi Lokal]
- AST check Python 3.9 (`BINOP_OR=0`), jalankan `verify_task_114.py`, `verify_task_110.py`, `verify_task_69a.py`, `verify_task_71a.py`, `verify_task_67a.py`.
- `npm run build` di `frontend/` (`BUILD_EXIT=0`, `MAP_COUNT=0`, `HAS_VERSION=True`, `DAEMONS=0`).

## [Deploy]
- `git add .`
- `git commit -m "fix(access-guard): audit and enforce basic package restrictions on /app/koi and protect /superadmin/packages (TASK_114)"`
- `git push origin main`
