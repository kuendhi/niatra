# TASK_86A — Audit & Sinkronisasi Halaman Detail Piutang Pelanggan dengan Data Pelanggan & Keuangan Global Outlet/Vendor + Auto-Deploy

## [Scope]
- Backend Controllers & Schemas:
  - `backend/app/controllers/customer_controller.py` — Menyempurnakan `GET /api/v1/customers/receivables` (`get_customer_receivables_overview`) agar membaca dan menggabungkan seluruh piutang pelanggan pada `tenant_id` aktif (dan filter opsional `branch_id` milik tenant) dari 3 sumber tagihan (`SalesTransaction` termasuk transaksi lama tanpa `customer_id` yang cocok via WA/nama non-umum, `CustomerInvoice`, dan `RecurringInvoice` pemasukan) serta `OperationalIncome` non-modal `3101`, sambil menghitung saldo keuangan global SAK langsung dari buku besar (`JournalEntry` + `JournalLine`: `1101` + `1102` Kas & Bank Global, `1103` Piutang Usaha SAK), total pembayaran masuk global, rincian piutang per sumber (`POS`, `Tagihan/Kuitansi`, `Tagihan Rutin`, `Walk-in`), dan daftar cabang/outlet aktif milik tenant.
  - `backend/app/schemas/customer_recurring_schema.py` — Menambahkan `ReceivableBranchOption`, `CustomerReceivablesGlobalFinancials`, `source_type` pada `CustomerReceivableInvoiceItem`, serta `global_financials` & `available_branches` pada `CustomerReceivablesSummary`.
- Frontend Services & Pages:
  - `frontend/src/services/customerService.ts` — Menambahkan parameter `branch_id` pada `getCustomerReceivables`, beserta tipe `CustomerReceivablesGlobalFinancialsDto` dan `ReceivableBranchOptionDto`.
  - `frontend/src/components/ReceivablesSummaryCards.tsx` — Menambahkan panel Tema Biru Kolam **Sinkronisasi Keuangan Global Outlet / Vendor** (`Kas & Bank Global 1101+1102`, `Piutang Usaha SAK 1103`, `Pembayaran Masuk Global`, `Total Piutang Aktif Outlet`, beserta rincian chip `POS`, `Tagihan/Kuitansi`, `Tagihan Rutin`, & `Walk-in`).
  - `frontend/src/pages/customers/CustomerReceivablesPage.tsx` — Menambahkan pemilih filter outlet (ketika tenant memiliki >1 cabang), badge sumber piutang (`POS` / `Tagihan` / `Rutin`), dan rute tombol **Bayar** sesuai sumber transaksi (`/app/finance/receivables/.../pay`, `/app/finance/invoices`, `/app/finance/recurring-invoices/.../pay`).
- Testing & Verifikasi:
  - `backend/tests/verify_task_86a.py`

## [Check & Balance]
- Seluruh halaman & endpoint existing (`POS`, `CustomerDetailPage`, `CustomersPage`, `ReceivablesPage`, `Reports/Neraca SAK`) tetap utuh dan konsisten 100%.
- Patuh Python 3.9 strict (`Optional[...]`, `List[...]`, `Dict[...]`), `Decimal(18,2)` (`ROUND_HALF_UP`, nol `float`), isolasi `tenant_id` mutlak (tolak `branch_id` lintas tenant dengan HTTP `404`), serta Tema Biru Kolam (`Barlow`, `#0A6EBD`, `#063A5E`, `#2EC5E6`, `#E6F4FB`).

## [Verifikasi Lokal]
- `PY39_UNION_BAD=0 []` & `py_compile` -> OK
- `venv\Scripts\python.exe tests\verify_task_86a.py` -> `VERIFY_TASK_86A_OK` (sinkron POS+Tagihan+unlinked Rp770.000,00 selaras Neraca SAK `1101`/`1102`/`1103`, filter per outlet, tolak `branch_id` lintas tenant `404`, & isolasi `tenant_id` 100%).
- Regresi `verify_task_85a.py` & `verify_task_83a.py` -> Lulus 100%.
- `npm run build` (`tsc -b && vite build`) di `frontend/` -> `BUILD_EXIT=0`, `MAP_COUNT=0`, `HAS_VERSION_JSON=True`.

## [Deploy]
- `git add .`
- `git commit -m "fix(receivables): sync customer receivable detail with customer records and global outlet/vendor financials (TASK_86A)"`
- `git push origin main`
