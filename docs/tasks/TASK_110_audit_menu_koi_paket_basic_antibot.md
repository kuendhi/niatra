# TASK_110 — Cek Menu Koi di Paket Basic, Analisa Sisi Anti-Bot & Perapihan Guard

## [Scope]
- `docs/ANALISA_KOI_BASIC_ANTIBOT.md`
- `backend/app/middlewares/security.py`
- `backend/app/controllers/koi_controller.py`
- `backend/tests/verify_task_110.py`
- `frontend/public/robots.txt`
- `frontend/src/components/AppShell.tsx`
- `frontend/src/components/MobileBottomNavModal.tsx`
- `frontend/src/pages/DashboardPage.tsx`
- `frontend/src/pages/KoiCatalogPage.tsx`
- `docs/PROGRESS.md`

## [Check & Balance]
- Menjaga fitur `core_erp` Paket `BASIC` (Kasir POS, Wizard Penjualan, Master Barang `/app/master-items`, Gudang `/app/inventory`, Stock Opname, Keuangan SAK, Kuitansi, Piutang/KOL, & Rekap AI) tetap 100% berfungsi tanpa terpengaruh pembatasan `pond_management`.
- Memastikan akun Paket `TANI_BUDIDAYA`, akun yang membeli Add-On `pond_management` aktif, dan `superadmin` tetap dapat mengakses `/app/koi` dan `/api/v1/koi*` secara penuh dengan isolasi `tenant_id` yang ketat.
- Kepatuhan Python 3.9 strict (`Optional[...]`, `Tuple[...]`, `List[...]`; nol `X | None`), Tema Biru Kolam (`Barlow`, `#0A6EBD`, `#063A5E`, `#2EC5E6`, `#E6F4FB`, `#FFFFFF`, `#0B2A3F`), dan kontrol `min-height: 44px`–`48px`.

## [Implementasi]
1. **Audit & Penyelarasan Guard Paket Basic vs Menu Koi:**
   - Menambahkan `addonCode: 'pond_management'` pada item menu `/app/koi` di `AppShell.tsx`, `hasAddon('pond_management')` di `MobileBottomNavModal.tsx` dan `DashboardPage.tsx` (`showKoiCatalog`).
   - Memasang guard `pondAddonActive = hasAddon('pond_management')` pada `KoiCatalogPage.tsx` dengan `AccessGuardNotice` ramah petani & tautan tombol `min-h-[44px]` ke `/app/settings/addons` sebelum memanggil API `/v1/koi`.
   - Menambahkan `Depends(require_addon("pond_management"))` pada seluruh endpoint `/api/v1/koi*` di `koi_controller.py` (membiarkan `/api/v1/tenant/marketplace-settings` tetap independen).
2. **Audit & Perapihan Sisi Anti-Bot:**
   - Menambahkan `AntiBotReconMiddleware` & header `X-Robots-Tag: noindex, nofollow, noarchive` pada rute `/api` di `backend/app/middlewares/security.py`, serta `frontend/public/robots.txt`.

## [Verifikasi Lokal]
- Cek sintaks Python 3.9 (`BINOP_OR=0`), jalankan `backend/tests/verify_task_110.py` (`VERIFY_TASK_110=ALL_PASS`) + regresi `verify_task_109.py`.
- Jalankan `npm run build` (`tsc -b && vite build`) di `frontend/` (`BUILD_EXIT=0`, `MAP_COUNT=0`, `HAS_VERSION=True`, `DAEMONS=0`).

## [Deploy]
- Memperbarui `docs/PROGRESS.md` lalu `git add .`, `git commit -m "fix(koi-access): audit basic package Koi menu visibility and anti-bot alignment (TASK_110)"`, dan `git push origin main`.
