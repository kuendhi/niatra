# TASK_08A — Backend Core ERP: Pelanggan, Pengeluaran Tetap, Pemasukan Tetap & Auto-Journal SAK

## [Scope]
- `backend/app/models/customer_recurring.py` (`Customer`, `RecurringSchedule`, `RecurringInvoice`)
- `backend/app/models/core_operations.py` (`SalesTransaction.customer_id`)
- `backend/app/models/__init__.py`, `backend/app/core/init_db.py`
- `backend/app/services/accounting_service.py`, `backend/app/services/recurring_service.py`
- `backend/app/schemas/customer_recurring_schema.py`
- `backend/app/controllers/customer_controller.py`, `backend/app/controllers/recurring_controller.py`, `backend/app/controllers/reports_controller.py`
- `backend/app/main.py`
- `backend/tests/verify_task_08a.py`
- `docs/PROGRESS.md`

## [Check & Balance]
- Fitur POS Sales-First, Piutang, Pemasukan/Pengeluaran Harian (`TASK_07`), Pengaturan, & Laporan SAK existing tidak boleh rusak.
- Python 3.9 strict (`Optional`, `List`, `Dict`, `Union`, nol `|`), nominal uang `Decimal(18,2)` / `DECIMAL(18,2)`.
- Isolasi `tenant_id` mutlak dari sesi JWT + CSRF + `require_permission` + Audit Log.

## [Implementasi]
1. Tambahkan tabel `customers`, `recurring_schedules`, `recurring_invoices`, serta kolom opsional `sales_transactions.customer_id` secara idempoten di `init_db.py`.
2. Bangun `generate_due_recurring_invoices()` anti-duplikasi (`uq_rec_inv_schedule_period`) + Auto-Journal akrual SAK (`1103` vs `4103..4109`+`2102` untuk income; `6101..6108` vs `2101` untuk expense) dan jurnal pelunasan (`post_recurring_invoice_payment_journal()`).
3. Bangun API `/api/v1/customers*`, `/api/v1/finance/recurring*`, dan `/api/v1/finance/recurring-invoices*` lengkap dengan endpoint detail Dokumen Invoice A4.

## [Verifikasi Lokal]
- Cek sintaks Python 3.9, jalankan `init_db.py` 2x berurutan.
- Jalankan `backend/tests/verify_task_08a.py` & uji regresi `verify_task_07a.py`.
- Perbarui `docs/PROGRESS.md` (push ditahan sampai `TASK_08C`).
