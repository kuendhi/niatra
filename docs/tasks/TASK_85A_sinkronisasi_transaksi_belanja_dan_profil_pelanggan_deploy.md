# TASK_85A — Audit & Sinkronisasi Jumlah Transaksi, Total Belanja & Profil Lengkap Pelanggan dengan Data Transaksi & Keuangan + Auto-Deploy

## [Scope]
- Backend Services, Schemas & Controllers:
  - `backend/app/services/customer_credit_service.py` — Memperbarui `evaluate_customers_credit_bulk` & `evaluate_customer_credit_status` dengan helper bersama `_build_credit_metrics` & `normalize_phone_digits` agar jumlah transaksi (`total_orders`), total belanja (`total_spent`), sudah dibayar (`total_paid`), sisa piutang (`total_debt`), jatuh tempo, dan status kolektibilitas KOL 1–5 seluruh pelanggan pada `tenant_id` aktif tersinkronisasi dari 4 sumber transaksi sah tanpa duplikasi:
    1. Penjualan POS / Wizard (`sales_transactions`, termasuk nota lama dengan `customer_id IS NULL` yang cocok via digit WA/nama non-umum, sambil tetap mengecualikan `Pelanggan Umum`).
    2. Tagihan & Kuitansi Pelanggan (`customer_invoices`, non-cancelled).
    3. Tagihan Pemasukan Rutin (`recurring_invoices`, `invoice_type='income'`, `status!='cancelled'`).
    4. Pemasukan Operasional Jasa/Lainnya (`operational_incomes`, non-modal `3101`, `payer_name` non-umum cocok).
  - `backend/app/schemas/customer_recurring_schema.py` — Menambahkan `CustomerInvoicePaymentBrief`, `CustomerInvoiceHistoryItem`, `CustomerOperationalIncomeItem`, serta memperluas `CustomerSummaryStats` & `CustomerDetailResponse` secara *backward-compatible*.
  - `backend/app/controllers/customer_controller.py` — Menghubungkan `GET /api/v1/customers/{public_id}` (`get_customer_detail`) agar turut memuat `customer_invoices` (beserta riwayat pembayaran) dan `operational_incomes`, menyelaraskan pencocokan `SalesTransaction` tanpa `customer_id`, serta menggunakan metrik agregasi terpadu untuk `summary` dan `customer` dengan isolasi `tenant_id` & presisi `Decimal(18,2)`.
- Frontend Services & Pages:
  - `frontend/src/services/customerService.ts` — Memperbarui tipe `CustomerDetailDto`, `CustomerInvoiceHistoryDto`, `CustomerOperationalIncomeDto`, dan fallback offline.
  - `frontend/src/pages/customers/CustomerDetailPage.tsx` — Menghubungkan profil lengkap pelanggan dengan seksi baru **Tagihan & Kuitansi Pelanggan** (`customer-invoices-section`, lengkap status lunas/cicilan/belum lunas, ringkasan item, & chip metode pembayaran) dan **Riwayat Pemasukan Jasa & Lainnya** (`customer-incomes-section`), serta memperjelas ringkasan kartu `Total Transaksi` (gabungan POS, Tagihan, & Rutin).
  - `frontend/src/pages/customers/CustomersPage.tsx` — Menjaga kesesuaian area sentuh tombol daftar pelanggan (`min-h-[44px]`).
- Testing & Verifikasi:
  - `backend/tests/verify_task_85a.py`

## [Check & Balance]
- Seluruh alur POS, `get_customer_receivables_overview` (`/api/v1/customers/receivables`), Kuitansi, Invoice, Pembukuan SAK, RBAC, serta isolasi `tenant_id` tetap utuh dan konsisten.
- Semua file Python mematuhi Python 3.9 strict (`Optional[...]`, `List[...]`, `Dict[...]`, tanpa `X | None`) dan `Decimal(18,2)` (`ROUND_HALF_UP`, nol `float`).

## [Verifikasi Lokal]
- `PY39_UNION_BAD=0 []` & `py_compile` -> OK
- `venv\Scripts\python.exe tests\verify_task_85a.py` -> `VERIFY_TASK_85A_OK` (daftar pelanggan `5 transaksi · Rp1.200.000,75`, profil lengkap sinkron POS+Tagihan+Rutin+Pemasukan, modal `3101` & walk-in terpisah, isolasi `tenant_id` 404/0 transaksi).
- Regresi `verify_task_78a.py` & `verify_task_83a.py` -> Lulus 100%.
- `npm run build` (`tsc -b && vite build`) di `frontend/` -> `BUILD_EXIT=0`, `MAP_COUNT=0`, `HAS_VERSION_JSON=True`.

## [Deploy]
- `git add .`
- `git commit -m "fix(customers): sync transaction count, total spend, and customer profile financial data (TASK_85A)"`
- `git push origin main`
