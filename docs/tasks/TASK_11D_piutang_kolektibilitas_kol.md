# TASK_11D — Tracking Piutang/Sisa Hutang Pelanggan, Jatuh Tempo, Sistem Kolektibilitas (KOL 1–5) & Peringatan Beranimasi saat Transaksi

## [Scope]
- `backend/app/core/init_db.py`: Audit & migrasi idempoten `_ensure_phase11d_columns()` memastikan kolom `paid_amount`, `remaining_debt`, `due_date`, & `payment_status` pada `sales_transactions`.
- `backend/app/controllers/pos_controller.py`: Pastikan transaksi lunas menyetel `remaining_debt = 0.00`, `payment_status = 'paid'`, serta tempo/DP menghitung `remaining_debt = max(grand_total - paid_amount, 0)` secara akurat `Decimal(18,2)` dan fallback `due_date` WIB default +7 hari bila kosong saat masih ada sisa hutang.
- `backend/app/services/customer_credit_service.py`: Engine kolektibilitas terpusat (`evaluate_customer_credit_status` & `evaluate_tenant_customers_credit`) menghitung `total_orders`, `total_spent`, `total_paid`, `total_debt`, `unpaid_orders_count`, `nearest_due_date`, `max_overdue_days`, serta klasifikasi `KOL_5`, `KOL_4`, `KOL_3`, `KOL_2`, `KOL_1`, `OVERDUE_SOFT`, `ACTIVE_DEBT`, `RECOMMENDED`, & `NEW` berbasis tanggal WIB hari ini (`Decimal`).
- `backend/app/schemas/customer_recurring_schema.py` & `backend/app/controllers/customer_controller.py`: Sertakan metrik kredit, jatuh tempo, status KOL pada `GET /api/v1/customers/suggestions`, `GET /api/v1/customers` (+ filter `has_debt`, `overdue_only`, `recommended_only`), dan `GET /api/v1/customers/{public_id}` (termasuk `unpaid_pos_sales` / catatan kredit pada riwayat nota).
- `frontend/src/index.css`: Keyframes animasi ringan `niatraAlertPulse` & `niatraShimmer` dengan dukungan `prefers-reduced-motion`.
- `frontend/src/components/CustomerCreditBanner.tsx`: Komponen banner & badge status KOL 1–5 / `RECOMMENDED` beranimasi sesuai Tema Biru Kolam Ikan.
- `frontend/src/components/SmartCustomerNameInput.tsx`: Pil status KOL/Rekomendasi di dalam dropdown Smart Search & deteksi otomatis kecocokan member existing saat mengetik nama.
- `frontend/src/pages/customers/{CustomersPage.tsx,CustomerDetailPage.tsx}`: Filter chip (`Semua`, `Ada Hutang/DP`, `Tunggakan (KOL 1–5)`, `Direkomendasikan`, `Perlu Dilengkapi`), kartu sisa hutang & jatuh tempo, ringkasan 5 metrik kredit, dan daftar nota belum lunas vs lunas.
- `frontend/src/pages/{PosCashierPage.tsx,wizard/SaleWizardPage.tsx}` & `frontend/src/services/customerService.ts`: Banner peringatan beranimasi instan saat transaksi di POS Kasir & Wizard Jual Koi + refresh cache saran pelanggan setelah jualan.
- `backend/tests/verify_task_11d.py`: Uji otonom `TestClient(app)` untuk DP, simulasi KOL 1/2/5, pelanggan lancar `RECOMMENDED`, & isolasi tenant.

## [Verifikasi & Deploy]
- `python app/core/init_db.py` (2x), Python 3.9 AST check, `verify_task_11d.py`, `verify_task_11c.py`, `verify_task_11b.py`, `verify_task_11a.py`, `npx tsc --noEmit`, `npm run build`, update `docs/PROGRESS.md`, & `git push origin main`.
