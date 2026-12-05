# TASK_04I — Backend Fondasi Paket/Add-On, Custom RBAC Auto-Save & Switch PKP/Non-PKP

## [Scope]
File yang dibuat / diubah:
- `GEMINI.md` — Kunci arsitektur modular layanan (`Core` vs `Add-On`), POS Sales-First + Gudang Fallback, & Custom RBAC Auto-Save.
- `backend/app/models/tenant_entitlement.py` — 3 model baru (`TenantAddon`, `TenantRole`, `TenantRolePermission`).
- `backend/app/models/{user,tenant_setting,pond_warehouse,__init__}.py` — Kolom `users.custom_role_id`, PKP/Non-PKP pada `tenant_settings`, & `ponds_warehouses.is_default_warehouse`.
- `backend/app/core/init_db.py` — Migrasi idempoten MySQL & seeder entitlement `core_erp`, role awal (`Owner`, `Accounting`, `Seller`), & gudang fallback.
- `backend/app/services/inventory_service.py` — Helper `get_or_create_default_warehouse`.
- `backend/app/services/entitlement_service.py` — Resolver `active_addons`, `effective_permissions`, default RBAC presets, & helper entitlement.
- `backend/app/middlewares/auth_guard.py` — Dependencies `require_addon(addon_code)` & `require_permission(module_code, action)`.
- `backend/app/schemas/{auth_schema,settings_schema,rbac_addons_schema}.py` — Skema Python 3.9 (`Decimal`, `Optional`, `List`, `Dict`).
- `backend/app/controllers/{auth_controller,settings_controller,branch_controller,rbac_addons_controller}.py` — Update `/me` + alias `/api/v1/auth/me`, endpoint RBAC Auto-Save, Add-On owner & superadmin, Switch PKP/Non-PKP pada `/pos`, koneksi `custom_role_id` pada `/team`, & guard `multi_branch`.
- `backend/app/main.py` & `backend/tests/verify_task_04i.py` — Mount router & uji komprehensif XAMPP.

## [Check & Balance]
- Zero-regression pada `/api/auth/login`, `/api/auth/me`, `/api/superadmin/*`, `/api/branches`, `/api/v1/settings/*`.
- Python 3.9 strict typing (`Optional[...]`, `List[...]`, `Dict[...]`, `Union[...]`).
- Seluruh nominal pajak (`umkm_final_tax_percent`, `tax_percent`) memakai `Decimal`.
