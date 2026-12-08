# TASK_92A — Backend Edit Invoice/Tagihan (Hanya Belum Lunas & Belum Ada Pembayaran Sama Sekali) + Sinkronisasi Jurnal SAK, Piutang & Laporan Keuangan

## [Scope]
- `backend/app/schemas/invoice_schema.py` — Penambahan `CustomerInvoiceUpdate` (penolakan otomatis `initial_paid_amount > 0` agar DP/cicilan hanya lewat menu pembayaran) serta field `can_edit` dan `edit_blocked_reason` pada `CustomerInvoiceResponse`.
- `backend/app/services/invoice_service.py` — Fungsi `evaluate_invoice_edit_eligibility`, `_restore_and_clear_invoice_stock_movements`, `_reverse_and_supersede_invoice_journals`, dan `update_customer_invoice` (pembatasan SAK: hanya invoice berstatus `unpaid` & `paid_amount == Decimal("0.00")` tanpa DP/cicilan; transaksi DB atomik pengembalian stok katalog/gudang, jurnal balik seimbang `customer_invoice_reversal` + penandaan `customer_invoice_revised` + jurnal baru `customer_invoice`, pembaruan piutang & `AuditLog` sebelum-sesudah).
- `backend/app/controllers/invoice_controller.py` — Pendaftaran endpoint `PUT /api/v1/invoices/{public_id}` dan `PATCH /api/v1/invoices/{public_id}` berizin RBAC `pos.create_edit` / `finance_sak.create_edit` + isolasi `tenant_id`.
- `backend/tests/verify_task_92a.py` — Uji `TestClient` sekali jalan memverifikasi sukses edit tagihan belum lunas tanpa pembayaran, penolakan `400` untuk tagihan ber-DP/cicilan parsial/lunas, penolakan `422` penyelundupan DP, pemulihan stok `KoiItem`, keseimbangan jurnal pembalik & aktif SAK, konsistensi ke Laba Rugi, Neraca, Laporan Praktis, & Piutang Pelanggan, `AuditLog`, RBAC `403`, dan isolasi lintas tenant `404`.

## [Check & Balance]
- Fitur buat/bayar/impor `CustomerInvoice`, Perkiraan Harga (`price_estimates`), POS, Terima Bayar Cepat, Rekap AI, Stock Opname, & Laporan Keuangan/Praktis tetap berjalan tanpa breaking changes.
- Seluruh file Python memenuhi pengetikan ketat Python 3.9 (`Optional[...]`, `List[...]`, `Dict[...]`, `Tuple[...]`, tanpa `X | Y`) dan `Decimal(18,2)`.

## [Implementasi]
1. Tambahkan validasi eligibilitas SAK (`evaluate_invoice_edit_eligibility`) dan ekspos `can_edit` / `edit_blocked_reason` pada respons invoice.
2. Tambahkan transaksi atomik `update_customer_invoice` yang mengembalikan mutasi stok/katalog lama, membuat jurnal pembalik seimbang untuk jurnal `customer_invoice` lama, memproses item & cabang/pelanggan baru, serta mencatat jurnal SAK baru + `AuditLog` `customer_invoice_updated`.
3. Daftarkan endpoint `PUT` dan `PATCH /api/v1/invoices/{public_id}`.

## [Verifikasi Lokal]
- `py39-annotation-check` (`PY39_ANNOTATION_UNION_BAD=0`) — **PASS**.
- `py_compile` modul & test — **PASS**.
- `venv\Scripts\python.exe tests\verify_task_92a.py` — **PASS** (`ALL TASK_92A CHECKS PASSED!`).
- Regresi `verify_task_61a.py`, `verify_task_86a.py`, & `verify_task_91a.py` — **PASS**.

## [Deploy]
- Backend `TASK_92A` selesai terverifikasi lokal (tanpa perubahan frontend & tanpa `git push` sesuai ruang lingkup task backend).
