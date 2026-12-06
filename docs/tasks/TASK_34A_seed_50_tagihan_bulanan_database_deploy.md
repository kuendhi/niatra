# TASK_34A — Input Langsung Data Tagihan/Invoice Bulanan (5 Anggota Rp 150.000 & 45 Anggota Wifi 5Mb Rp 100.000) ke Database + Auto-Deploy

## [Scope]
- `backend/scripts/seed_monthly_invoices_task34a.py` *(baru)*:
  - Script CLI Python 3.9 strict & `Decimal(18,2)` untuk memasukkan tepat 50 data tagihan bulanan rutin (`5` anggota `Rp 150.000` = `Rp 750.000` dan `45` anggota paket jasa `Wifi 5Mb` `Rp 100.000` = `Rp 4.500.000`, total `Rp 5.250.000`) menggunakan service resmi `create_customer_invoice()`.
  - Mendukung `--tenant-id`, `--invoice-date`, `--due-days`, dan `--dry-run`; bila `--tenant-id` kosong, memilih tenant aktif utama/pertama (`Tenant.id.asc()`).
  - Idempoten berlapis: cek duplikat `(tenant_id, customer.normalized_name, invoice_date, total_amount)` dan `client_request_id` deterministik sehingga aman dijalankan berulang tanpa menggandakan tagihan maupun jurnal SAK.

## [Check & Balance]
- `backend/app/services/invoice_service.py` & `backend/app/controllers/invoice_controller.py`: dipakai langsung tanpa diubah (`create_customer_invoice`, `CustomerInvoiceCreate`, `CustomerInvoiceItemInput`, `Decimal(18,2)`, auto-member `customers`, & Jurnal SAK `1103`/`4103`).

## [Verifikasi Lokal]
- Cek sintaks AST Python 3.9 (`0` pelanggaran `X | Y`).
- Jalankan `seed_monthly_invoices_task34a.py` **2x berturut-turut** terhadap MySQL lokal:
  - Run #1: `inserted == 50`, total nominal `5250000.00`.
  - Run #2: `inserted == 0`, `skipped == 50`, total tagihan `TASK_34A` di DB tetap tepat `50` (`Rp 5.250.000`) dan jurnal SAK seimbang.
- Jalankan `npm run build` di `frontend/` (`sourcemap: false`, `dist/version.json`).

## [Deploy]
- Pastikan 0 daemon aktif, update `docs/PROGRESS.md`, commit `feat(invoices): seed 50 monthly member and Wifi 5Mb invoices idempotently into database (TASK_34A)`, dan `git push origin main`.
