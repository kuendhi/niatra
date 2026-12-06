# TASK_23A — Multiple Item (Barang Gudang, Jasa & Lainnya + Keterangan Opsional) di Buat Kuitansi (Dashboard & Halaman Tagihan) + Indikator Bulanan + Auto-Deploy

## [Scope]
- **Backend & Database:**
  - `backend/app/models/customer_invoice.py` & `backend/app/core/init_db.py` — Penambahan kolom opsional `item_notes` (`Text`, nullable) pada tabel `customer_invoice_items` beserta migrasi idempoten di `_ensure_phase20a_tables_and_columns()`.
  - `backend/app/schemas/invoice_schema.py` — Dukungan `item_notes` (`max_length=500`) pada `CustomerInvoiceItemInput` / `CustomerInvoiceItemResponse` dan field indikator bulan berjalan (`month_label`, `unbilled_month_count`, `unbilled_month_amount`, `paid_customers_this_month_count`, `paid_amount_this_month`) pada `CustomerInvoiceSummaryResponse` (`Decimal(18,2)`).
  - `backend/app/services/invoice_service.py` — Penyimpanan `item_notes` di seluruh jalur stok (`deduct_warehouse`, `created_warehouse_asset`, `service_only`) & pewarisan ke anak tagihan rutin otomatis (`process_due_recurring_invoices`), serta kalkulasi akurat indikator bulanan berbasis `Decimal(18,2)` & join `JournalEntry`/`JournalLine`/`ChartOfAccount` (`1101`/`1102`) terisolasi `tenant_id`.
  - `backend/tests/verify_task_23a.py` — Uji otonom Python 3.9 strict syntax, idempotensi `item_notes`, multi-item (2 barang + 1 jasa + 1 lainnya + `item_notes`), pewarisan recurring, akurasi indikator bulanan, & isolasi `tenant_id`.
- **Frontend:**
  - `frontend/src/components/invoices/InvoiceItemsEditor.tsx` — Komponen terpadu editor **multiple item** (Barang Gudang, Jasa, Lainnya), autocomplete stok mulai `>= 2` karakter, **Keterangan Item (Opsional)** + dikte suara `VoiceMicButton`, subtotal per baris, serta tombol `min-h-[44px]`.
  - `frontend/src/components/dashboard/DashboardInvoiceSection.tsx` & `frontend/src/pages/finance/CustomerInvoicesPage.tsx` — Penyelarasan form **Buat Kuitansi** multi-item di Dashboard & `/app/invoices`, tampilan `item_notes` di detail accordion item kuitansi, serta 4 kartu **Indikator Bulan Ini** (`Belum Tertagih Bulan Ini`, `Sudah Membayar Bulan Ini (Orang)`, `Nilai Sudah Dibayar Bulan Ini`, `Total Nilai Belum Membayar`).
  - `frontend/src/services/invoiceService.ts` & `frontend/src/components/invoices/InvoiceA4PrintModal.tsx` — Pencantuman `item_notes` pada cetak A4, printer thermal (`Android` & browser), serta pesan WhatsApp resmi.
- `docs/PROGRESS.md`.

## [Verifikasi Lokal]
- `python app/core/init_db.py` 2x berturut-turut, `python tests/verify_task_23a.py`, dan `python tests/verify_task_20a.py` lulus 100%.
- `npm run build` (`tsc -b && vite build`) lulus 0 error, `MAP_COUNT=0`, `dist/version.json` tersedia.
- 0 background daemon aktif.

## [Deploy]
- `git add .`, `git commit`, dan `git push origin main`.
