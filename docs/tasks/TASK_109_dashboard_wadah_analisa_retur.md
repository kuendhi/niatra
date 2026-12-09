# TASK_109 — Olah & Tonjolkan Wadah Terpisah Barang Analisa dan Barang Retur di Dashboard Utama (Petani-Simple-First)

## [Scope]
- `backend/app/schemas/dashboard_schema.py`
- `backend/app/services/dashboard_service.py`
- `backend/app/controllers/dashboard_controller.py`
- `backend/tests/verify_task_109.py`
- `frontend/src/services/dashboardService.ts`
- `frontend/src/components/dashboard/DashboardAnalyticReturnBucketsCard.tsx`
- `frontend/src/pages/DashboardPage.tsx`
- `frontend/src/pages/PosCashierPage.tsx`
- `frontend/src/pages/finance/IncomeCreatePage.tsx`
- `docs/PROGRESS.md`

## [Check & Balance]
- Mengolah ulang sumber tunggal `build_finance_analytics_report` (`finance_analytics_service.py`) agar tidak ada duplikasi logika agregasi, tetap menjaga pemisahan ketat antara penjualan biasa (*Bukan Retur* -> `analytic_items_bucket`) dan barang retur (*Retur* -> `return_items_bucket`).
- Menjaga backward-compatibility penuh seluruh metrik Dashboard (`today_transactions_*`, `all_time_gross_*`, `last_7_days_series`, `receipt_payments`), isolasi `tenant_id`, RBAC `can_view_cost`, serta Tema Biru Kolam (`Barlow`, `#0A6EBD`, `#063A5E`, `#2EC5E6`, `#E6F4FB`, `#FFFFFF`, `#0B2A3F`).

## [Implementasi]
1. **Backend Dashboard Buckets (`dashboard_schema.py`, `dashboard_service.py`, `dashboard_controller.py`):**
   - Menambahkan `can_view_cost`, `bucket_summary`, `analytic_items_bucket`, dan `return_items_bucket` pada `DashboardOwnerSummaryResponse`.
   - Menghitung dua wadah tersebut melalui `build_finance_analytics_report` di `build_owner_dashboard_summary` dengan `can_view_cost` dari RBAC `finance_sak` pada `dashboard_controller.py`.
2. **Frontend Dashboard Dua Wadah Terpisah Petani-Simple-First:**
   - Memperbarui `DashboardOwnerSummaryDto` di `dashboardService.ts`.
   - Membuat komponen `DashboardAnalyticReturnBucketsCard.tsx` dengan prinsip *titles first* (2 wadah terpisah **Barang Terjual / Analisa** `[Bukan Retur]` dan **Barang Retur** `[Retur]` tampil tenang tertutup secara default; tombol sentuh `min-h-[48px]` untuk membuka daftar detail responsif tanpa tabel sempit).
   - Menambahkan aksi cepat **`Jual di POS`** (`/app/pos?item=...`) dan **`Catat Pemasukan`** (`/app/finance/incomes/new?item=...`) beserta pembacaan query `?item=` di `PosCashierPage.tsx` dan `IncomeCreatePage.tsx`.
   - Memasang `DashboardAnalyticReturnBucketsCard` pada `DashboardPage.tsx`.

## [Verifikasi Lokal]
- Cek sintaks Python 3.9 (`BINOP_OR=0`), jalankan `backend/tests/verify_task_109.py` (`VERIFY_TASK_109=ALL_PASS`) & regresi `verify_task_108.py`.
- Jalankan `npm run build` (`tsc -b && vite build`) di `frontend/` (`BUILD_EXIT=0`, `MAP_COUNT=0`, `HAS_VERSION=True`, `DAEMONS=0`).

## [Deploy]
- Memperbarui `docs/PROGRESS.md` lalu `git add .`, `git commit -m "feat(dashboard): highlight separate Barang Analisa and Barang Retur buckets with petani-simple-first layout (TASK_109)"`, dan `git push origin main`.
