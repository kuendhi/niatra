# TASK_81A — Backend Belanja Add-On & Durasi di Pengaturan Outlet + Hitung Mundur Mulai Hari Bayar

## [Scope]
- `backend/app/models/tenant_entitlement.py` (`TenantAddon.started_at`, `AddonPurchaseOrder`)
- `backend/app/models/__init__.py`
- `backend/app/core/init_db.py` (`_ensure_phase81a_addon_store_columns`)
- `backend/app/services/addon_store_service.py`
- `backend/app/schemas/rbac_addons_schema.py`
- `backend/app/controllers/rbac_addons_controller.py`
- `backend/tests/verify_task_81a.py`
- `docs/PROGRESS.md`

## [Check & Balance]
- Mempertahankan penuh kontrak `GET /api/v1/settings/addons` serta validasi `is_addon_enabled` / `get_active_addons_summary` (`expires_at <= now` otomatis nonaktif) dan fitur `rental_package_service.py` / `billing_lifecycle_service.py`.
- Seluruh nominal (`Decimal(18,2)` + `ROUND_HALF_UP`, menolak `float`), tipe Python 3.9 (`Optional`, `List`, `Dict`, `Tuple`), isolasi `tenant_id` mutlak, serta jejak `AuditLog`.

## [Implementasi]
1. **Model & Migrasi Idempoten (`tenant_entitlement.py`, `init_db.py`):**
   - Menambahkan kolom `started_at` pada `tenant_addons` serta tabel `addon_purchase_orders` lengkap dengan metadata netral kesiapan kanal pembayaran (`billing_channel`, `product_ref`, `external_tx_ref`) tanpa SDK Google Play.
2. **Layanan Belanja & Hitung Mundur (`addon_store_service.py`):**
   - `get_outlet_addon_store_catalog`: menyajikan katalog add-on (`tersedia` vs `rencana_addon`) sesuai `effective_business_mode` outlet (`tenant_id` + `branch_public_id`), opsi durasi/harga `Decimal(18,2)` (`1_month`, `3_months`, `6_months`, `1_year`), & status hitung mundur (`days_remaining`, `countdown_status`).
   - `purchase_outlet_addon` & `confirm_addon_purchase_payment`: idempoten (`client_request_id`), menghitung tarif dari server, dan saat berstatus `paid`/`active` mengaktifkan `TenantAddon` mulai hari bayar (`started_at`, `expires_at`, atau memperpanjang `current_exp + duration_days` bila masih aktif tanpa memotong sisa hari), sekaligus membuka kuota cabang bila membeli `multi_branch`.
3. **Endpoint & Schema (`rbac_addons_schema.py`, `rbac_addons_controller.py`):**
   - `GET /api/v1/settings/addons/store`, `GET /api/v1/settings/addons/orders`, `POST /api/v1/settings/addons/purchase`, `POST /api/v1/settings/addons/orders/{order_public_id}/confirm`, serta field hitung mundur pada `/api/v1/settings/addons`.

## [Verifikasi Lokal]
- `PY39_UNION_BAD=0` (AST check seluruh `.py` di `backend/app` & `backend/tests`).
- `py_compile` lulus pada seluruh file berubah/baru.
- `backend/tests/verify_task_81a.py` -> `VERIFY_TASK_81A_OK`.
- Uji regresi `verify_task_59a.py`, `verify_task_74b.py`, & `verify_task_75a.py` lulus 100%, nol background daemon aktif.
