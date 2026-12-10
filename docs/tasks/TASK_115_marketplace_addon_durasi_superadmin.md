# TASK_115 — Akses Cepat Add-On, Grid Kartu Ala Marketplace (Harga Per Bulan Termurah) & Pop-Up Durasi Dari Skema Super Admin

## [Scope]
- Backend:
  - `backend/app/services/addon_store_service.py` (hitung `effective_monthly_price` `Decimal(18,2)` `ROUND_HALF_UP`, muat juga aturan durasi `custom` dari `RentalPricingRule` Super Admin, serta sertakan `lowest_monthly_price`, `lowest_monthly_duration_label`, & `max_discount_amount`)
  - `backend/app/schemas/rbac_addons_schema.py` (tambahkan `effective_monthly_price`, `lowest_monthly_price`, `lowest_monthly_duration_label`, `max_discount_amount`)
  - `backend/tests/verify_task_115.py` (verifikasi skema durasi & diskon Super Admin termasuk custom rule, `lowest_monthly_price` `Decimal(18,2)`, alur transfer -> `waiting_verification` -> ACC Super Admin, serta isolasi `tenant_id`)
- Frontend:
  - `frontend/src/types/niatra.ts` (perluas `AddonDurationOption` & `AddonStoreItem`)
  - `frontend/src/index.css` (kelas animasi halus `.niatra-addon-cta` sesuai Tema Biru Kolam & `prefers-reduced-motion`)
  - `frontend/src/components/AppShell.tsx` (tombol/menu akses cepat `Belanja Add-On` menonjol & animasi halus untuk Owner)
  - `frontend/src/components/MobileBottomNavModal.tsx` (tile cepat `Belanja Add-On` di menu semua aplikasi HP)
  - `frontend/src/pages/DashboardPage.tsx` (tombol cepat `Belanja Add-On` di hero Dashboard Owner)
  - `frontend/src/pages/settings/SettingsAddonsPage.tsx` (halaman marketplace Add-On saja bergrid kartu HP-friendly 2 kolom / PC 3 kolom menampilkan harga termurah per bulan, pop-up `BottomSheetModal` pilihan durasi dari skema Super Admin, keranjang & checkout transfer ke ACC Super Admin)
- Dokumentasi:
  - `docs/PROGRESS.md`

## [Check & Balance]
- Pertahankan rute `/app/settings/addons` & kompatibilitas API `/api/v1/addons/store`, `/api/v1/addons/purchase`, `/api/superadmin/addon-orders/*`.
- Tidak merusak fitur `core_erp`, POS, Wizard, Anti-Rugi 2%, Kuitansi, Piutang/KOL, Rekap AI, Stock Opname, Laporan SAK/Praktis, maupun isolasi `tenant_id`.

## [Implementasi]
1. Perluas `compute_addon_price_for_duration` & `get_outlet_addon_store_catalog` (`addon_store_service.py`) serta `rbac_addons_schema.py` agar setiap opsi durasi (1 bulan, 3 bulan, 6 bulan, 1 tahun, plus aturan `custom` Super Admin) mengembalikan `effective_monthly_price` dan item mengembalikan `lowest_monthly_price` `Decimal(18,2)`.
2. Tambahkan CTA cepat `Belanja Add-On` dengan aksen aqua/biru & animasi `.niatra-addon-cta` di `AppShell.tsx`, `MobileBottomNavModal.tsx`, dan `DashboardPage.tsx`.
3. Rombak `SettingsAddonsPage.tsx` menjadi grid kartu marketplace Add-On saja dengan harga `/ bln` termurah, klik kartu membuka pop-up `BottomSheetModal` berisi seluruh opsi durasi & diskon Super Admin, lalu masuk keranjang & checkout transfer ke antrean verifikasi/ACC Super Admin.

## [Verifikasi Lokal]
- AST check Python 3.9 (`BINOP_OR=0`), jalankan `verify_task_115.py` dan regresi `verify_task_103.py`.
- `npm run build` di `frontend/` (`BUILD_EXIT=0`, `MAP_COUNT=0`, `HAS_VERSION=True`, `DAEMONS=0`).

## [Deploy]
- `git add .`
- `git commit -m "feat(addon-marketplace): add quick access CTA, marketplace card grid with lowest monthly price, and Super Admin duration popup (TASK_115)"`
- `git push origin main`
