# TASK_11A — Auto-Member Pembeli per Tenant, Smart Search Nama Pembeli & Halaman Data Pelanggan Vendor/Outlet

## [Scope]
- **Backend:**
  - `backend/app/models/customer_recurring.py`: tambah kolom `normalized_name` & index komposit `(tenant_id, normalized_name)` pada model `Customer`.
  - `backend/app/core/init_db.py`: fungsi migrasi idempoten `_ensure_phase11a_columns()` (tambah & backfill `customers.normalized_name` serta index komposit; `sales_transactions.customer_id` sudah terjamin oleh `_ensure_phase8a_columns()`).
  - `backend/app/services/customer_service.py`: helper `normalize_customer_name`, `is_customer_profile_incomplete`, dan `resolve_or_create_tenant_customer` (anti-duplikat per tenant, abaikan nama umum seperti `Pelanggan Umum`, auto-register + Audit Log `customer_auto_registered`).
  - `backend/app/schemas/pos_schema.py` & `backend/app/controllers/pos_controller.py`: integrasi `resolve_or_create_tenant_customer` di `POST /api/v1/pos/sales` dan kembalikan `customer_public_id` opsional.
  - `backend/app/schemas/customer_recurring_schema.py` & `backend/app/controllers/customer_controller.py`: `GET /api/v1/customers/suggestions` (di atas route `{public_id}`), filter `q`/`incomplete_only`, statistik `total_orders`/`total_spent` (`Decimal`), dukungan field `phone`/`whatsapp`, validasi email opsional, anti-duplikat per tenant, audit log `customer_updated`/`customer_deactivated`, & soft-delete aman.
- **Frontend:**
  - `frontend/src/services/{customerService,posService}.ts`: API suggestions + cache `localStorage` per tenant (`niatra_customers_cache_<tenant_id>`) + `customer_public_id` pada POS sale.
  - `frontend/src/components/SmartCustomerNameInput.tsx`: Smart Search nama pembeli (0ms offline-ready, pemicu >= 2 karakter, subteks toko/WA, hint biru kolam member baru).
  - `frontend/src/pages/{PosCashierPage.tsx, wizard/SaleWizardPage.tsx}`: pasang `SmartCustomerNameInput` & refresh cache pasca-simpan.
  - `frontend/src/pages/customers/{CustomersPage,CustomerFormPage,CustomerDetailPage}.tsx`, `AppShell.tsx`, `MobileBottomNavModal.tsx`, `SettingsHubPage.tsx`: label `Data Pelanggan`, filter `Semua` / `Perlu Dilengkapi`, chip `Lengkapi Profil`, pintasan Chat WA, edit profil lengkap langsung di `/app/customers/:publicId` & `/app/customers/:publicId/edit`.
- **Verifikasi & Deploy:**
  - Python 3.9 strict check, `init_db.py` 2x idempoten, `backend/tests/verify_task_11a.py` + `verify_task_08a.py` + `verify_task_09g.py`, `npm run build` (`sourcemap: false`), cleanup daemon, update `docs/PROGRESS.md`, `git push origin main`.
