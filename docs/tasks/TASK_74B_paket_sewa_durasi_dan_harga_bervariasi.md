# TASK_74B — Paket Sewa, Durasi & Harga Bervariasi (Per Mode, Add-On, Outlet & Vendor) di Superadmin

## [Scope]
- Backend (`backend/app/`):
  - `models/tenant_entitlement.py`: model baru `RentalPricingRule` (`rental_pricing_rules`) & `VendorRentalContract` (`vendor_rental_contracts`) dengan seluruh kolom harga `Numeric(18, 2)` serta relasi terikat `tenant_id`.
  - `services/rental_package_service.py`: katalog durasi fleksibel (`1_month` / 30 hr, `3_months` / 90 hr, `6_months` / 180 hr, `1_year` / 365 hr, `custom`), aturan variasi harga & ketentuan per cakupan (`mode`, `addon`, `outlet`, `vendor`), kalkulasi simulasi `compute_rental_quote` berpresisi `Decimal(18,2)` (`ROUND_HALF_UP`, nol `float`), & penetapan kontrak atomik `assign_vendor_rental_contract` yang memperbarui tanggal sewa, menyinkronkan add-on mode, & mencatat riwayat kontrak.
  - `schemas/superadmin_schema.py` & `controllers/superadmin_controller.py`: endpoint Superadmin `GET/POST/DELETE /api/superadmin/rental-pricing`, `POST /api/superadmin/tenants/{public_id}/rental-quote`, & `GET/POST /api/superadmin/tenants/{public_id}/rental-contracts` terproteksi RBAC `superadmin`, CSRF, validasi anti-float, Audit Log, & isolasi `tenant_id`.
  - `tests/verify_task_74b.py`: pengujian menyeluruh multi-durasi, cakupan `mode`/`addon`/`outlet`/`vendor`, ketelitian `Decimal(18,2)`, penolakan `float` HTTP 422, RBAC `403`, & isolasi lintas `tenant_id` (`404`).
- Frontend (`frontend/src/`):
  - `types/niatra.ts` & `services/superadminPackageService.ts`: DTO & service panggilan API untuk aturan harga sewa, simulasi tarif, dan penetapan kontrak.
  - `pages/SuperAdminModeAddonsPage.tsx`: panel **Paket Sewa, Durasi & Harga Bervariasi** (pilih paket, durasi 1 bln/3 bln/6 bln/1 thn/kustom, cakupan vendor atau outlet, add-on tambahan, harga khusus `RupiahInput`, ketentuan khusus, simulasi rincian tarif otomatis, riwayat kontrak vendor terlipat, & kelola aturan harga per `mode`/`addon`/`outlet`/`vendor`).

## [Check & Balance]
- Seluruh fitur inti POS, Wizard, Anti-Rugi 2%, Kuitansi, Perkiraan Harga, Piutang/KOL, Rekap AI, Stock Opname, Laporan Keuangan SAK, & isolasi `tenant_id` tidak tersentuh.

## [Verifikasi Lokal]
- AST Python 3.9 (`PY39_UNION_BAD=0 []`), `py_compile`, `verify_task_74a.py`, & `verify_task_74b.py`: Lulus 100%.
- Frontend `npm run build` (`tsc -b && vite build`): `BUILD_EXIT=0`, `MAP_COUNT=0`, `dist/version.json` terbarui.
- Nol daemon latar belakang berjalan.

## [Deploy]
- Commit & push ke `origin/main` untuk auto-deploy GitHub Actions.
