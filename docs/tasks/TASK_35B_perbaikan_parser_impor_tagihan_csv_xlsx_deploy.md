# TASK_35B — Perbaikan Parser Impor Tagihan CSV/XLSX (Dukung `unit_price`/`price`/`amount`/`harga`, Abaikan Header & Format Rupiah) + Auto-Deploy

## [Scope]
- `backend/app/services/invoice_import_service.py`:
  - Perbaikan normalisasi deteksi header (`_norm_header_token`): menyamakan spasi/underscore/tanda hubung agar header standar seperti `customer_name`, `item_type`, `item_name`, `item_notes`, `qty`, `unit_price`, `billing_mode`, `recurring_frequency`, `invoice_date`, `due_date`, dan `status` selalu dikenali sebagai baris header dan tidak pernah divalidasi sebagai baris data.
  - Prioritas kolom harga satuan (`unit_price`/`price`/`harga`/`nominal`) atas kolom total (`total`/`amount`) bila keduanya ada, serta dukungan status awal (`unpaid`/`paid`/`lunas`).
  - Parsing nominal `Decimal(18,2)` aman untuk angka desimal (`150000.00`, `100000.00`), format Rupiah (`Rp 150.000`, `Rp 150.000,00`), ribuan koma (`150,000.00`), maupun notasi ilmiah Excel (`1.5E+5`) tanpa `float`.

## [Check & Balance]
- `POST /api/v1/invoices/import`, idempotency `tenant_id`, Jurnal SAK (`1103`/`4103`), dan UI `CustomerInvoicesPage.tsx` tetap terjaga (`Zero-Regression`).

## [Verifikasi Lokal]
- AST check Python 3.9 (`0` pelanggaran `X | Y`).
- Perbarui & jalankan `backend/tests/verify_task_35a.py` mencakup uji **50 baris CSV** berformat persis `customer_name,item_type,item_name,item_notes,qty,unit_price,billing_mode,recurring_frequency,invoice_date,status` (`5 x 150000.00` + `45 x 100000.00` = `5250000.00`), memastikan `error_count == 0`, `imported_count == 50`, dan idempotency 2x unggah `skipped_duplicate_count == 50`.
- `npm run build` di `frontend/` (`MAP_COUNT=0`, `dist/version.json`).

## [Deploy]
- Pastikan 0 daemon aktif, update `docs/PROGRESS.md`, commit `fix(invoices): support unit_price/price/amount aliases, skip header row properly, and parse decimal amounts cleanly in CSV/XLSX import (TASK_35B)`, dan `git push origin main`.
