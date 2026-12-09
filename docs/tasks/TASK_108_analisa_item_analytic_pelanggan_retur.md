# TASK_108 — Analisa Alur/Jadwal Item Analytic & Pelanggan, Keterpakaian ke POS/Dashboard, serta Pemisahan Retur vs Non-Retur & Barang Analisa vs Barang Retur

## [Scope]
- `docs/ANALISA_ITEM_ANALYTIC_RETUR.md`
- `backend/app/models/core_operations.py`
- `backend/app/core/init_db.py`
- `backend/app/schemas/pos_schema.py`
- `backend/app/schemas/analytics_schema.py`
- `backend/app/services/finance_analytics_service.py`
- `backend/app/services/customer_credit_service.py`
- `backend/app/services/dashboard_service.py`
- `backend/app/services/accounting_service.py`
- `backend/app/controllers/pos_controller.py`
- `backend/app/controllers/master_item_controller.py`
- `backend/app/controllers/finance_controller.py`
- `backend/tests/verify_task_108.py`
- `frontend/src/services/financeService.ts`
- `frontend/src/components/finance/AnalyticAndReturnBucketsPanel.tsx`
- `frontend/src/pages/finance/AnalyticsReportPage.tsx`
- `frontend/src/pages/wizard/IncomeWizardPage.tsx`
- `frontend/src/pages/finance/IncomeCreatePage.tsx`
- `docs/PROGRESS.md`

## [Check & Balance]
- Mempertahankan penuh kontrak API existing `GET /api/v1/finance/analytics-report`, `POST /api/v1/pos/sales`, `GET /api/v1/pos/sales`, `GET /api/v1/dashboard/owner-summary`, `GET /api/v1/customers/suggestions`, serta fitur POS, Wizard, Anti-Rugi 2%, Kuitansi, Piutang/KOL, Rekap AI, Stock Opname, & SAK.
- Kepatuhan Python 3.9 strict (`Optional[...]`, `List[...]`, `Dict[...]`, `Tuple[...]`; nol `X | None`), `Decimal(18,2)` pada seluruh nominal uang (nol `float`), Auth JWT + RBAC + Audit Log + isolasi `tenant_id` mutlak, serta Tema Biru Kolam (`Barlow`, `#0A6EBD`, `#063A5E`, `#2EC5E6`, `#E6F4FB`, `#FFFFFF`, `#0B2A3F`).

## [Implementasi]
1. **Audit Alur/Jadwal & Keterpakaian (`docs/ANALISA_ITEM_ANALYTIC_RETUR.md`, `IncomeWizardPage.tsx`, `IncomeCreatePage.tsx`):**
   - Mendokumentasikan bahwa Item Analytic & Analisa Pelanggan dihitung *real-time/on-demand* (tanpa cron/scheduler).
   - Melengkapi field pembayar/pelanggan (`payer_name`) di `IncomeWizardPage.tsx` dan `IncomeCreatePage.tsx` dengan `SmartCustomerNameInput` agar pelanggan dari hasil analisa pembeli langsung dapat dipilih saat input pemasukan.
2. **Pemisah Retur vs Bukan Retur & Wadah Terpisah Barang Analisa vs Barang Retur:**
   - Menambahkan kolom `transaction_kind`, `return_reference_sale_id`, `return_reason` pada `SalesTransaction` serta `item_bucket`, `return_reason` pada `SalesItem` (+ migrasi idempoten `_ensure_phase108_sales_return_bucket_columns` di `init_db.py`).
   - Memisahkan perhitungan retur vs bukan retur di `finance_analytics_service.py`, `customer_credit_service.py`, `dashboard_service.py`, `master_item_controller.py`, & `accounting_service.py`, serta menyediakan endpoint retur `POST /api/v1/pos/returns` (`pos_controller.py` + `post_pos_return_journal`).
   - Mengekspos `transaction_filter`, `bucket_summary`, `analytic_items_bucket` (**Barang Analisa**), dan `return_items_bucket` (**Barang Retur**) di `GET /api/v1/finance/analytics-report` & merendernya via komponen modular `AnalyticAndReturnBucketsPanel.tsx` di `AnalyticsReportPage.tsx`.

## [Verifikasi Lokal]
- Cek sintaks Python 3.9 (`BINOP_OR=0`), jalankan `backend/tests/verify_task_108.py` (memverifikasi pemisahan retur vs bukan retur, wadah barang analisa vs barang retur, `Decimal(18,2)`, dan isolasi `tenant_id`) + uji regresi terkait.
- Jalankan `npm run build` di `frontend/` (`BUILD_EXIT=0`, `MAP_COUNT=0`, `HAS_VERSION=True`, `DAEMONS=0`).

## [Deploy]
- Memperbarui `docs/PROGRESS.md` lalu `git add .`, `git commit -m "feat(analytics-return): analyze item analytic & customer flow for POS/dashboard and separate non-return vs return items/buckets (TASK_108)"`, dan `git push origin main`.
