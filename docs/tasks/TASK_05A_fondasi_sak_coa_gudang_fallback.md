# TASK_05A — Backend Fondasi Database Paket Utama, COA SAK Otomatis, Gudang Fallback & Auto-Journal Engine

## [Scope]
- Buat model SQLAlchemy Paket Utama (8 tabel baru):
  - [backend/app/models/accounting.py](file:///f:/xampp/htdocs/niatra/backend/app/models/accounting.py): `ChartOfAccount` (`chart_of_accounts`), `JournalEntry` (`journal_entries`), `JournalLine` (`journal_lines`).
  - [backend/app/models/core_operations.py](file:///f:/xampp/htdocs/niatra/backend/app/models/core_operations.py): `InventoryMovement` (`inventory_movements`), `SalesTransaction` (`sales_transactions`), `SalesItem` (`sales_items`), `ReceivablePayment` (`receivable_payments`), `OperationalExpense` (`operational_expenses`).
  - Export 8 model pada [backend/app/models/__init__.py](file:///f:/xampp/htdocs/niatra/backend/app/models/__init__.py).
- Buat seeder 15 akun COA standar SAK dan Auto-Journal SAK Engine di [backend/app/services/accounting_service.py](file:///f:/xampp/htdocs/niatra/backend/app/services/accounting_service.py):
  - `ensure_tenant_coa(db, tenant_id)`
  - `create_balanced_journal(...)`
  - `post_pos_sale_journal(...)` (termasuk Gudang Fallback `auto_in` + `sale_out`, Titipan Ongkir Opsi A ke `2103`, Packing ke `4102`, PPN ke `2102`, dan DP/Tempo ke `1103`)
  - `post_receivable_payment_journal(...)`
  - `post_operational_expense_journal(...)`
- Integrasikan pembuatan tabel + seeder `ensure_tenant_coa()` pada [backend/app/core/init_db.py](file:///f:/xampp/htdocs/niatra/backend/app/core/init_db.py) serta pembuatan tenant baru di [backend/app/controllers/superadmin_controller.py](file:///f:/xampp/htdocs/niatra/backend/app/controllers/superadmin_controller.py).
- Tambahkan script verifikasi [backend/tests/verify_task_05a.py](file:///f:/xampp/htdocs/niatra/backend/tests/verify_task_05a.py).

## [Check & Balance]
- Seluruh tabel existing (`tenants`, `branches`, `ponds_warehouses`, `koi_items`, `tenant_settings`, `payment_accounts`, `users`) tidak diubah kolomnya dan hanya direferensikan dengan tipe FK identik (`tenant_id`/`branch_id` `String(36)` -> `public_id`; `warehouse_id`/`koi_item_id`/`payment_account_id`/`created_by` `Integer` -> `id`).
- Seluruh tipe Python wajib kompatibel dengan Python 3.9 (`Optional[...]`, `List[...]`, `Dict[...]`, `Union[...]`).
- Seluruh nominal uang wajib `Decimal(18,2)` / `DECIMAL(18,2)` (dilarang `float`).

## [Implementasi]
1. Definisikan 8 model SQLAlchemy dengan `tenant_id` terindeks dan `public_id` UUID unik pada tabel transaksi/entitas utama.
2. Implementasikan `ensure_tenant_coa` (15 akun SAK: `1101`–`6103`) dan `create_balanced_journal` dengan validasi keseimbangan `sum(debit) == sum(credit)` berbasis `Decimal`.
3. Implementasikan `post_pos_sale_journal`, `post_receivable_payment_journal`, dan `post_operational_expense_journal` yang terhubung dengan `get_or_create_default_warehouse`.
4. Perbarui `init_db.py` agar mengimpor 8 model baru dan menjalankan `ensure_tenant_coa()` secara idempoten.

## [Verifikasi Lokal]
- Cek sintaks Python 3.9 AST pada semua file baru/terubah.
- Jalankan `python app/core/init_db.py` dua kali berturut-turut secara idempoten.
- Jalankan `python tests/verify_task_05a.py` dan pastikan seluruh asersi COA, POS Direct + PKP + Ongkir + Packing + Tempo, Gudang Fallback `auto_in`/`sale_out`, pelunasan piutang, beban/setor ongkir, serta penolakan jurnal tidak seimbang lulus 100%.
- Perbarui `docs/PROGRESS.md`.

## [Deploy]
- Belum `git push` pada tahap ini (push dilakukan setelah modul Paket Utama lengkap).
