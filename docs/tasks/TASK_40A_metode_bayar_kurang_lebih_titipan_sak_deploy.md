# TASK_40A — Metode Pembayaran Tagihan (QRIS, Tunai, Transfer, Lainnya) + Antisipasi Kurang Bayar & Kelebihan/Titipan Bayar (SAK) + Auto-Deploy

## [Scope]
- `backend/app/services/accounting_service.py`
- `backend/app/models/customer_invoice.py`
- `backend/app/models/customer_recurring.py`
- `backend/app/models/__init__.py`
- `backend/app/core/init_db.py`
- `backend/app/schemas/invoice_schema.py`
- `backend/app/services/invoice_service.py`
- `backend/app/controllers/invoice_controller.py`
- `backend/tests/verify_task_40a.py`
- `frontend/src/services/invoiceService.ts`
- `frontend/src/pages/finance/CustomerInvoicesPage.tsx`
- `frontend/src/components/invoices/InvoiceA4PrintModal.tsx`
- `frontend/src/components/dashboard/DashboardInvoiceSection.tsx`
- `docs/PROGRESS.md`

## [Check & Balance]
- Sebelumnya `InvoicePaymentMethod` hanya `cash`, `transfer`, `qris`, dan pembayaran di atas sisa tagihan ditolak `HTTP 400`.
- COA `2104` (`Titipan / Uang Muka Pelanggan`, `liability`, `credit`) ditambahkan idempoten via `ensure_tenant_coa()` tanpa mengubah akun existing.
- Semua perhitungan memakai `Decimal(18,2)` dan seluruh `.py` mematuhi sintaks strict Python 3.9.

## [Implementasi]
1. **Metode Pembayaran Lengkap (`QRIS`, `Tunai`, `Transfer`, `Lainnya`):**
   - Tambah `other` dan `payment_method_label` opsional pada skema, model `customer_invoice_payments`, `customer_invoices`, dan UI tombol pilihan cepat di modal pembayaran tagihan.
   - Mapping COA SAK: `transfer` / `qris` / rekening tujuan -> `1102` (`Bank / QRIS`), `cash` / `other` tanpa rekening -> `1101` (`Kas`).
2. **Kurang Bayar (Sebagian) & Kelebihan Bayar / Titipan (SAK):**
   - Kurang bayar (`0 < bayar < sisa`): berstatus `partial`, mengurangi `remaining_amount` presisi, jurnal seimbang `Debit 1101/1102 == Kredit 1103`.
   - Kelebihan bayar (`bayar > sisa`): melunasi tagihan (`status = 'paid'`, `remaining_amount = 0.00`), mencatat selisih sebagai `overpaid_amount` + menambah `customers.deposit_balance`, serta menjurnal seimbang `Debit 1101/1102 == Kredit 1103 + Kredit 2104 (Titipan / Uang Muka Pelanggan)` sehingga Neraca seimbang dan Laba Rugi tidak menggelembung.
3. **UI Ramah Petani & Cetak/WA:**
   - Preview langsung status bayar sebagian, bayar pas, atau kelebihan/titipan saat mengetik nominal, riwayat pembayaran di panel kuitansi terbuka, serta tampilan cara bayar & titipan pada A4/Thermal/WA.

## [Verifikasi Lokal]
- AST Python 3.9 strict (`0` pelanggaran), `verify_task_40a.py`, `verify_task_20a.py`, & `verify_task_36a.py` lulus 100%.
- `npx tsc --noEmit` & `npm run build` di `frontend/` lulus (`MAP_COUNT=0`, `dist/version.json` terbarui).

## [Deploy]
- Update `docs/PROGRESS.md` dan push ke `origin main`.
