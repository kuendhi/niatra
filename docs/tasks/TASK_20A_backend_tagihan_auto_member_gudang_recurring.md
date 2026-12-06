# TASK_20A — Backend Fitur Tagihan Pelanggan (Satu Kali & Rutin Tanpa Cron Job), Auto-Member, Otomatisasi Gudang & Koneksi Laporan Keuangan

## [Scope]
- `backend/app/models/customer_invoice.py` & `backend/app/models/__init__.py` — Model SQLAlchemy `CustomerInvoice` (`customer_invoices`) dan `CustomerInvoiceItem` (`customer_invoice_items`) dengan `NUMERIC(18,2)`, relasi cascade, isolasi `tenant_id`, idempoten `client_request_id`, serta unique guard siklus `(parent_recurring_id, recurring_cycle_date)`.
- `backend/app/core/init_db.py` — Penambahan registrasi model & helper migrasi idempoten `_ensure_phase20a_tables_and_columns()`.
- `backend/app/schemas/invoice_schema.py` — Schema Pydantic Python 3.9 strict (`Optional[...]`, `List[...]`) + validator uang `Decimal` anti-`float`.
- `backend/app/services/invoice_service.py` — Logika bisnis penuh:
  1. Auto-member (`_resolve_or_create_invoice_customer`) berdasarkan `customer_id`, No. WA, atau nama ternormalisasi.
  2. Otomatisasi gudang (`_resolve_warehouse_and_process_item`): potong stok barang existing (`deduct_warehouse`), buat aset gudang baru jika barang belum ada (`created_warehouse_asset`), dan lewati stok fisik untuk jasa (`service_only`).
  3. Pemicu recurring tanpa cron job (`advance_recurring_date`, `process_due_recurring_invoices`) untuk frekuensi `weekly`, `monthly`, `quarterly`, `semi_annual`, `annual`, dan `custom` secara idempoten.
  4. Koneksi jurnal keuangan SAK seimbang (`_post_customer_invoice_issue_journal` & `_post_customer_invoice_payment_journal`) ke Jurnal Umum, Arus Kas, Laba Rugi, Neraca, & Piutang, plus pelunasan otomatis status `'paid'` saat `remaining_amount <= 0` atau `paid_amount >= total_amount`.
- `backend/app/controllers/invoice_controller.py` & `backend/app/main.py` — Router `/api/v1/invoices` (list + filter, summary indikator, process-recurring, detail, create, pay) dengan Auth JWT + CSRF + RBAC (`pos` / `finance_sak`) + Tenant Guard + Audit Log.
- `backend/tests/verify_task_20a.py` & `docs/PROGRESS.md`.

## [Check & Balance]
- Tidak mengubah skema atau endpoint fitur existing POS (`pos_controller.py`), Piutang/KOL, Pemasukan/Pengeluaran Tetap (`recurring_controller.py`), maupun Stock Opname (`stock_opname_controller.py`).
- Memastikan seluruh file `.py` bebas sintaks Python 3.10+ (`X | Y`) agar kompatibel dengan Python 3.9 di server cPanel.

## [Verifikasi Lokal]
- `python app/core/init_db.py` dijalankan 2x berturut-turut tanpa error.
- `verify_task_20a.py`: lulus 100% (sintaks Python 3.9 strict AST check, migrasi idempoten 2x, CSRF 403, auto-member + anti-duplikat WA/nama, potong stok gudang + buat aset gudang baru + jasa, pelunasan bertahap -> `paid`, recurring tanpa cron anti-duplikat, summary `Decimal(18,2)`, sinkron P&L + Arus Kas SAK, serta isolasi lintas tenant).
- Regresi `verify_task_14a.py` & `verify_task_16b.py` lulus 100%.
- 0 daemon background aktif.
