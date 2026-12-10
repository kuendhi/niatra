# TASK_116B — Kunci Flag Lama Asisten AI & Catat Suara Pada Tenant Paket Basic Hingga Add-On Dibeli

## [Scope]
- Backend:
  - `backend/app/services/entitlement_service.py` (kunci runtime `is_addon_row_legitimately_active` pada `is_addon_enabled` & `get_active_addons_summary` terhadap flag lama `ai_assistant` di Paket `BASIC` tanpa order/durasi aktif sah, serta helper idempoten `cleanup_legacy_basic_ai_flags` lengkap dengan `AuditLog`)
  - `backend/app/services/addon_store_service.py` (sinkronisasi status `is_effectively_active`/`is_enabled`/`countdown_status` pada katalog toko memakai `get_active_addons_summary`)
  - `backend/app/controllers/rbac_addons_controller.py` (sinkronisasi status `is_enabled` & `countdown_status` untuk flag lama terkunci pada `/api/v1/settings/addons`)
  - `backend/app/core/init_db.py` (`_ensure_phase116_disable_ai_for_basic_plan` memanggil `cleanup_legacy_basic_ai_flags`)
  - `backend/scripts/cleanup_basic_ai_flags_task116b.py` (skrip CLI idempoten pembersihan flag lama `BASIC` + opsi `--dry-run`)
  - `backend/tests/verify_task_116b.py` (uji penguncian runtime flag lama, kedaluwarsa, idempoten cleanup + Audit Log, pembelian + ACC `Decimal(18,2)`, dan isolasi `tenant_id`)
- Frontend:
  - `frontend/src/components/settings/integrations/AiIntegrationsPanel.tsx` & `frontend/src/pages/settings/SettingsProfilePage.tsx` (tampilkan info ramah petani *"Fitur ini perlu add-on aktif dulu sebelum dipakai."* + tautan `min-h-[44px]` ke `/app/settings/addons` saat `!hasAddon('ai_assistant')`)
- Dokumentasi:
  - `docs/PROGRESS.md`

## [Check & Balance]
- Fitur inti Paket `BASIC` (`core_erp`), Paket `BISNIS`, Paket `TANI_BUDIDAYA`, Proposal AI (`proposal`), serta `BASIC` yang membeli/ACC add-on `ai_assistant` tetap berjalan 100% normal.
- Tidak merusak `verify_task_116`, `verify_task_115`, `verify_task_114`, `verify_task_110`, maupun `verify_task_04i`.

## [Implementasi]
1. Tambahkan `has_valid_paid_addon_order`, `is_addon_row_legitimately_active`, dan `cleanup_legacy_basic_ai_flags` di `entitlement_service.py` (Python 3.9 strict & `AuditLog` `BASIC_LEGACY_AI_FLAG_LOCK`).
2. Hubungkan evaluasi runtime ke `is_addon_enabled`, `get_active_addons_summary`, `get_outlet_addon_store_catalog`, dan `_serialize_addons_summary`.
3. Buat skrip CLI `cleanup_basic_ai_flags_task116b.py` dan selaraskan info add-on di `AiIntegrationsPanel.tsx` & `SettingsProfilePage.tsx`.

## [Verifikasi Lokal]
- AST check Python 3.9 (`BINOP_OR=0`), jalankan `verify_task_116b.py` dan regresi `verify_task_116.py`, `verify_task_115.py`, `verify_task_114.py`, `verify_task_110.py`.
- `npm run build` di `frontend/` (`BUILD_EXIT=0`, `MAP_COUNT=0`, `HAS_VERSION=True`, `DAEMONS=0`).

## [Deploy]
- `git add .`
- `git commit -m "fix(basic-lock): lock legacy AI assistant and voice note flags on Basic tenants until add-on is purchased and approved (TASK_116B)"`
- `git push origin main`
