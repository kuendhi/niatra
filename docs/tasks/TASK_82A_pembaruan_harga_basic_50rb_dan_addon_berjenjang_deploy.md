# TASK_82A — Pembaruan Harga Paket Basic (Mulai Rp50.000/Bln), Tarif Add-On (Rp10.000–Rp50.000/Bln) & Sinkronisasi Lintas Halaman + Auto-Deploy

## [Scope]
- Backend Services & Seeders:
  - `backend/app/services/package_catalog_service.py` — Penyesuaian `DEFAULT_PACKAGES_SEED` (`BASIC` `50000.00`/bln & `500000.00`/thn, `BISNIS` `95000.00`/bln & `950000.00`/thn, `TANI_BUDIDAYA` `125000.00`/bln & `1250000.00`/thn) dan `ADDON_CATALOG_SEED` (`core_erp` `50000.00`, serta seluruh add-on berbayar/rencana berada pada rentang berjenjang `10000.00`–`50000.00`).
  - `backend/app/services/rental_package_service.py` — Penyelarasan `DEFAULT_RENTAL_RULES_SEED` (`grocery_store` 1 bulan `-10000.00`, `koi_farm` 1 tahun `-50000.00`, paket hemat `multi_branch` 3 bulan `80000.00`).
  - `backend/app/services/billing_lifecycle_service.py` — Fallback nominal tagihan paket Basic diperbarui ke `Decimal("50000.00")`.
  - `backend/app/models/__init__.py` & `backend/app/core/init_db.py` — Ekspor `RentalPricingRule`, `TenantBillingPayment`, `VendorRentalContract` dan migrasi idempoten `_ensure_phase82a_tiered_pricing()` untuk menyelaraskan baris DB lama yang masih memakai nilai bawaan lama tanpa menimpa harga kustom Superadmin.
- Frontend Pages:
  - `frontend/src/pages/SuperAdminPackagesPage.tsx` — Nilai default/placeholder & panduan tarif berjenjang (`BASIC` mulai `50000`, add-on `10000`–`50000`).
  - `frontend/src/pages/SuperAdminModeAddonsPage.tsx` — Sinkronisasi fallback/placeholder harga paket & aturan sewa.
  - `frontend/src/pages/SuperAdminDueMonitoringPage.tsx` — Sinkronisasi fallback nominal jatuh tempo (`BASIC` `50000.00`, `BISNIS` `95000.00`, `TANI_BUDIDAYA` `125000.00`).
  - `frontend/src/pages/SettingsAddonsPage.tsx` — Konsisten mengikuti data katalog server (`/api/v1/settings/addons/store`) dengan tampilan Tema Biru Kolam ramah HP (`min-height: 44px–48px`).
- Testing & Verifikasi:
  - `backend/tests/verify_task_82a.py` & penyesuaian `backend/tests/verify_task_81a.py`.

## [Check & Balance]
- Seluruh layanan existing (`addon_store_service`, `entitlement_service`, `accounting_service`, `pos_finance_helpers`) tetap utuh tanpa mengubah kontrak API atau merusak fitur POS, Invoice, Kuitansi, Pembukuan SAK, RBAC, maupun isolasi `tenant_id`.
- Seluruh kalkulasi uang menggunakan `Decimal(18,2)` (`ROUND_HALF_UP`), dilarang `float`, dan tetap mematuhi Python 3.9 strict typing (`Optional[...]`, `List[...]`, `Dict[...]`, `Union[...]`).

## [Implementasi]
1. Memperbarui struktur harga paket (`BASIC` `50000.00`, `BISNIS` `95000.00`, `TANI_BUDIDAYA` `125000.00`) dan tarif add-on berjenjang `10000.00`–`50000.00` di `package_catalog_service.py`.
2. Memperbarui aturan promo/paket default di `rental_package_service.py` dan fallback tagihan di `billing_lifecycle_service.py`.
3. Menambahkan migrasi startup idempoten `_ensure_phase82a_tiered_pricing()` di `init_db.py` serta melengkapi ekspor model di `app/models/__init__.py`.
4. Menyelaraskan teks, placeholder, dan fallback nominal di halaman Superadmin (`SuperAdminPackagesPage.tsx`, `SuperAdminModeAddonsPage.tsx`, `SuperAdminDueMonitoringPage.tsx`).
5. Menyusun `verify_task_82a.py` dan memperbarui `verify_task_81a.py` agar memvalidasi seluruh harga baru, simulasi sewa, jatuh tempo, toko add-on outlet, dan isolasi `tenant_id`.

## [Verifikasi Lokal]
- `venv\Scripts\python.exe` `py39-check` -> `PY39_UNION_BAD=0 []`
- `venv\Scripts\python.exe -m py_compile` -> `OK`
- `venv\Scripts\python.exe tests\verify_task_82a.py` -> `VERIFY_TASK_82A_OK`
- Regresi `verify_task_81a.py`, `verify_task_59a.py`, `verify_task_74b.py`, `verify_task_75a.py` -> Lulus 100%
- `npm run build` (`tsc -b && vite build`) di `frontend/` -> `BUILD_EXIT=0 MAP_COUNT=0 HAS_VERSION_JSON=True`

## [Deploy]
- Jalankan `git status --short` (pastikan `.env` tidak ikut ter-track), lalu `git add .`, `git commit -m "feat(pricing): set basic plan from 50k/mo and tiered add-ons 10k-50k/mo synced across pages (TASK_82A)"`, dan `git push origin main`.
