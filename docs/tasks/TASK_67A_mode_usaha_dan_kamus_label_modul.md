# TASK_67A — Fondasi Mode Usaha per Vendor/Tenant + Kamus Label Menu & Aturan Modul

- **Scope:**
  - `backend/app/services/business_mode_service.py`: Katalog mode usaha (`koi_farm`, `nila_farm`, `palawija_farm`, `grocery_store`, `general`), `normalize_business_mode`, `validate_business_mode`.
  - `backend/app/models/tenant.py` & `backend/app/core/init_db.py`: Kolom `tenants.business_mode` (`VARCHAR(32) NOT NULL DEFAULT 'koi_farm'`) + migrasi idempoten `_ensure_phase67a_business_mode_column()`.
  - `backend/app/schemas/{auth_schema,settings_schema,superadmin_schema}.py` & `backend/app/controllers/{auth_controller,settings_controller,superadmin_controller}.py`: Ekspos `business_mode` di `TenantSummary`, `ProfileSettingsResponse`, `SuperAdminTenantResponse`, endpoint `POST/PATCH /api/superadmin/tenants` & `PUT/PATCH /api/superadmin/tenants/{public_id}/business-mode` (JWT + RBAC `superadmin` + CSRF + Audit Log).
  - `frontend/src/utils/businessModeConfig.ts`: Sumber kamus tunggal `BUSINESS_MODE_CONFIG`, `BUSINESS_MODE_OPTIONS`, `getBusinessMenuLabel`, `getHiddenModulesForBusinessMode`, dan `isModuleVisibleForBusinessMode`.
  - `frontend/src/types/niatra.ts` & `frontend/src/pages/SuperAdminPage.tsx`: Tipe `business_mode` & UI pemilihan Mode Usaha di Dashboard Superadmin (`min-h-[44px]`).
- **Check & Balance:** Vendor lama tetap fallback aman ke `koi_farm`; tidak mengubah alur POS, Keuangan SAK, RBAC, atau isolasi `tenant_id`.
- **Verifikasi:** AST Python 3.9 (`PY39_UNION_BAD=0`), `py_compile`, `backend/tests/verify_task_67a.py`, `npm run build` (`MAP_COUNT=0`, `dist/version.json`).
- **Deploy:** Update `docs/PROGRESS.md`, `git add .`, commit, & `git push origin main`.
