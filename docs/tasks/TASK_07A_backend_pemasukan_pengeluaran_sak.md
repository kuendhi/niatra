# TASK_07A — Backend Core ERP: Pemasukan & Pengeluaran Lengkap Berbasis SAK

## [Scope]
- `backend/app/models/core_operations.py`, `backend/app/models/__init__.py`, `backend/app/core/init_db.py`
- `backend/app/services/accounting_service.py`
- `backend/app/schemas/finance_schema.py`
- `backend/app/controllers/finance_controller.py`
- `backend/app/controllers/reports_controller.py`
- `backend/tests/verify_task_07a.py`
- `docs/PROGRESS.md`

## [Check & Balance]
- Fitur POS Sales-First, Pelunasan Piutang, Gudang Fallback, Pengaturan, dan laporan SAK existing (`profit-loss`, `balance-sheet`, `cash-flow`, `general-ledger`, `tax-summary`, `export`) tidak boleh rusak.
- Semua file `.py` wajib kompatibel Python 3.9 (`Optional`, `List`, `Dict`, `Union`, nol operator union `|`).
- Semua nominal uang wajib `Decimal(18,2)` / `DECIMAL(18,2)`.
- Isolasi `tenant_id` mutlak dari sesi JWT + CSRF + `require_permission("finance_sak" | "tax_report", ...)` + Audit Log.

## [Implementasi]
1. Perluas `STANDARD_SAK_COA` di `accounting_service.py` dengan `6104..6108` (beban operasional) dan `4103..4105`, `4109` (pendapatan non-POS) secara idempoten.
2. Buat model `OperationalIncome` (`operational_incomes`) lengkap dengan `public_id`, `tenant_id`, `branch_id`, `client_request_id` (unique per tenant), `income_date`, `category_account_code`, `title`, `payer_name`, `amount`, `payment_method`, `payment_account_id`, `notes`, `created_by`, dan sinkronkan di `init_db.py` (`run_migrations()` memanggil `ensure_tenant_coa()` untuk semua tenant).
3. Tambahkan `post_operational_income_journal(...)` serta perluas `post_operational_expense_journal(...)` untuk kode `6101..6108` + `2103`.
4. Tambahkan `GET/POST /api/v1/finance/incomes`, `GET /api/v1/finance/categories`, serta perluas `GET/POST /api/v1/finance/expenses` (`6101..6108`, `2103`, filter tanggal/kategori, `total_amount`, `category_name`).
5. Perbarui `/api/v1/reports/tax-summary` agar `4103..4109` masuk `other_revenue_amount` & omzet kena pajak (dipisahkan dari `3101` Tambahan Modal Pemilik & `2103` Titipan Ongkir), serta tambahkan ekspor CSV `expenses` dan `incomes`.

## [Verifikasi Lokal]
- Cek sintaks Python 3.9 seluruh file `.py` terubah.
- Jalankan `python app/core/init_db.py` 2x berturut-turut untuk menguji idempotensi tabel `operational_incomes` & COA.
- Jalankan `backend/tests/verify_task_07a.py` dan uji regresi `verify_task_05b.py`.
- Update `docs/PROGRESS.md`.

## [Deploy]
- Ditahan sampai `TASK_07B` selesai sesuai instruksi.
