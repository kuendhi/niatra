# TASK_14A — Pondasi Core Add-On, Deteksi Stok Gudang/Hasil Panen saat Input & Koneksi Keuangan SAK

## [Scope]
- Backend Registry & Migrasi Idempoten:
  - `backend/app/services/addon_registry_service.py` (`core`, `warehouse`, `pond_cultivation`, `land_orchard`)
  - `backend/app/models/core_operations.py` & `backend/app/core/init_db.py` (`_ensure_phase14a_columns`: `source_module VARCHAR(40) NULL`, `source_ref_id VARCHAR(64) NULL` pada `sales_items`, `operational_incomes`, `operational_expenses`, `inventory_movements`)
- Backend Stok Lookup & Koneksi Keuangan:
  - `backend/app/services/inventory_service.py` (`compute_warehouse_item_available_qty`, `lookup_tenant_stock_items`, `deduct_existing_stock_for_finance`)
  - `backend/app/services/accounting_service.py` (`post_pos_sale_journal`, `post_operational_expense_journal`, `post_operational_income_journal`)
  - `backend/app/schemas/pos_schema.py` & `backend/app/schemas/finance_schema.py`
  - `backend/app/controllers/rbac_addons_controller.py` (`GET /api/v1/addons/registry`)
  - `backend/app/controllers/pos_controller.py` (`GET /api/v1/inventory/stock-lookup`, `create_pos_sale`, `list_inventory_movements`, `create_manual_stock_in`)
  - `backend/app/controllers/finance_controller.py` (`create_operational_expense`, `create_operational_income`)
- Frontend Deteksi Stok Ramah Petani:
  - `frontend/src/services/addonRegistry.ts`
  - `frontend/src/services/posService.ts` & `frontend/src/services/financeService.ts`
  - `frontend/src/components/SmartItemNameInput.tsx`
  - `frontend/src/pages/PosCashierPage.tsx`, `frontend/src/pages/wizard/SaleWizardPage.tsx`, `frontend/src/pages/finance/ExpenseCreatePage.tsx`, `frontend/src/pages/finance/IncomeCreatePage.tsx`, `frontend/src/pages/wizard/ExpenseWizardPage.tsx`, `frontend/src/pages/wizard/IncomeWizardPage.tsx`
- Uji & Dokumentasi:
  - `backend/tests/verify_task_14a.py`, `docs/PROGRESS.md`, `docs/tasks/TASK_14A_pondasi_core_addon_dan_deteksi_stok.md`

## [Check & Balance]
- Nol perubahan kontrak merusak pada endpoint existing (seluruh field baru bersifat opsional dengan default aman).
- Python 3.9 Strict typing (`Optional`, `List`, `Dict`, `Tuple`), seluruh nominal uang & kuantitas memakai `Decimal(18,2)` / integer presisi.
- Isolasi `tenant_id` mutlak dan masking HPP ketat (`can_view_cost`) diterapkan pada `/api/v1/inventory/stock-lookup`.

## [Implementasi]
1. Menyiapkan registry kontrak jembatan modul (`core`, `warehouse`, `pond_cultivation`, `land_orchard`) dengan `core` & `warehouse` aktif default.
2. Menambah kolom idempoten `source_module` & `source_ref_id` serta mekanisme pengurangan stok gudang/hasil panen yang langsung membentuk Jurnal SAK seimbang (`Debit 5101 / Kredit 1104` atau `Debit 61xx / Kredit 1104`).
3. Menambahkan deteksi stok otomatis pada `SmartItemNameInput.tsx` saat user mengetik nama item dengan 2 tombol simpel: **Ambil dari Gudang / Panen** dan **Catat Item / Transaksi Baru**.

## [Verifikasi Lokal]
- Pengecekan Python 3.9 syntax & `py_compile` tanpa error.
- `python app/core/init_db.py` 2x berturut-turut idempoten.
- `python tests/verify_task_14a.py` dan `python tests/verify_task_12d.py` lulus 100%.
- `npx tsc --noEmit` dan `npm run build` (`sourcemap: false`, `dist/version.json`) lulus.

## [Deploy]
- Commit perubahan & `git push origin main`.
