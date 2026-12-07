# TASK_69A — Sinkronisasi Status Aktif/Nonaktif Add-On dengan Mode Usaha + Uji Regresi Alur Inti

## [Scope]
- Backend (`backend/app/`):
  - `services/business_mode_service.py`: kebijakan `BUSINESS_MODE_HIDDEN_ADDONS`, `BUSINESS_MODE_RECOMMENDED_ADDONS`, `is_addon_allowed_for_business_mode`, & `sync_addons_with_business_mode` (tanpa menghapus baris atau riwayat `expires_at` / `max_branches`).
  - `services/entitlement_service.py`: penegakan mode usaha di `is_addon_enabled` dan `get_active_addons_summary`.
  - `services/addon_registry_service.py`: penyaringan modul bridge (`pond_cultivation`, `land_orchard`) sesuai `business_mode` tenant di `get_active_bridge_modules`.
  - `services/package_catalog_service.py`: panggilan `sync_addons_with_business_mode` di akhir `apply_package_to_tenant`.
  - `schemas/rbac_addons_schema.py` & `controllers/rbac_addons_controller.py`: penambahan `business_mode` dan `is_relevant_for_mode`, penyelarasan `MODULE_DEFINITIONS` RBAC dengan mode usaha, koersi aman add-on non-relevan di `_update_tenant_addons_impl`, serta penjagaan `expires_at` via `model_fields_set`.
  - `controllers/superadmin_controller.py`: sinkronisasi otomatis add-on saat pembuatan vendor (`create_vendor_tenant`), pembaruan vendor (`update_vendor_subscription`), dan perubahan mode usaha (`_handle_update_business_mode`) lengkap dengan audit trail.
  - `tests/verify_task_69a.py`: uji menyeluruh sinkronisasi add-on lintas mode (`koi_farm`, `nila_farm`, `palawija_farm`, `grocery_store`), pelestarian `expires_at`, ketelitian `Decimal(18,2)`, isolasi `tenant_id` & RBAC, Anti-Rugi 2% HTTP 422, POS Sales, Stock Opname, Perkiraan Harga, Tagihan + Quick Pay, Piutang, AI Recap status, serta PDF A4 SAK dengan tanda tangan basah.
- Frontend (`frontend/src/`):
  - `types/niatra.ts`: tipe `business_mode` pada `TenantAddonsSummary` & `is_relevant_for_mode` pada `TenantAddonItem`/`AddonCatalogItem`.
  - `utils/access.ts`: guard `checkHasAddon` menyelaraskan akses add-on dengan `isModuleVisibleForBusinessMode`.
  - `pages/SuperAdminPage.tsx`: indikator `Mode Usaha Aktif` & lencana status otomatis di modal **Paket & Add-On** (menonaktifkan toggle add-on yang otomatis off di mode usaha terpilih).

## [Check & Balance]
- Seluruh tabel existing (`tenants`, `tenant_addons`, `sales_transactions`, `customer_invoices`, `journal_entries`, dll.) tidak diubah skemanya.
- Riwayat langganan add-on (`expires_at`, `max_branches`, baris `TenantAddon`) tetap terjaga penuh saat mode usaha berpindah.
- Nominal uang tetap `Decimal(18,2)` tanpa `float`; isolasi `tenant_id` dan proteksi RBAC/CSRF/Audit tetap utuh.

## [Verifikasi Lokal]
- AST Python 3.9 (`PY39_UNION_BAD=0 []`) & `py_compile`: Lulus.
- `backend/tests/verify_task_69a.py`: Lulus 100%.
- Frontend `npm run build` (`tsc -b && vite build`): `BUILD_EXIT=0`, `MAP_COUNT=0`, `dist/version.json` ada.
- Nol daemon latar belakang berjalan.

## [Deploy]
- Commit & push ke `origin/main` untuk auto-deploy GitHub Actions.
