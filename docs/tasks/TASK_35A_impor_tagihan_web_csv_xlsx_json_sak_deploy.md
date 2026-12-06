# TASK_35A — Impor Data Tagihan / Invoice Langsung dari Halaman Web (`/app/invoices`) Tanpa SSH + Auto-Deploy

## [Scope]
### 1. Backend (Python 3.9 Strict, `Decimal(18,2)`, Tenant Isolation, CSRF + JWT)
- `backend/app/schemas/invoice_schema.py`: Tambah `CustomerInvoiceImportRowError` & `CustomerInvoiceImportResponse`.
- `backend/app/services/invoice_import_service.py` *(baru)*:
  - Parser aman bebas dependensi berat untuk `.csv` (UTF-8 BOM / `;` atau `,`), `.xlsx` (header ZIP `b"PK"`, streaming via `iter_xlsx_rows` dari `master_item_import_service.py`), dan `.json` (array objek atau `{items/rows}`).
  - Validasi ukuran maksimal 5 MB dan batas 2.000 baris per upload.
  - Mendukung mapping kolom fleksibel (`nama`, `paket_item`, `nominal`, `qty`, `satuan`, `mode`, `frekuensi`, `tanggal`, `jatuh_tempo`, `whatsapp`, `alamat`, `keterangan`).
  - Memanggil `create_customer_invoice()` resmi sehingga setiap baris valid membentuk/mencocokkan member (`customers`), item tagihan (`customer_invoice_items`), status bulanan (`recurring` / `monthly`), serta jurnal SAK seimbang (`1103`/`4103`).
  - Idempoten berlapis per `tenant_id` (`client_request_id` deterministik + pencocokan `(tenant_id, Customer.normalized_name, invoice_date, total_amount)`).
  - Audit Trail ringkas (`customer_invoices_bulk_imported`).
- `backend/app/controllers/invoice_controller.py`: Endpoint `POST /api/v1/invoices/import` dengan `_require_invoice_permission("create_edit")`, `require_user_tenant_id`, dan validasi upload ketat.

### 2. Frontend (`Tema Biru Kolam`, `Barlow`, `min-h-[44px]`)
- `frontend/src/services/invoiceService.ts`: Tambah `CustomerInvoiceImportResultDto` & `importCustomerInvoicesFile(file, options)`.
- `frontend/src/pages/finance/CustomerInvoicesPage.tsx`:
  - Tombol `Impor Tagihan (CSV/Excel)` di header aksi (`/app/invoices`) membuka panel impor ringkas tanpa modal bertumpuk.
  - Tombol `Unduh Contoh CSV` (`template_impor_tagihan_niatra.csv`) & `Salin Contoh`.
  - Pratinjau ringkas hasil impor (`imported_count`, `skipped_duplicate_count`, `error_count`, `total_amount` Rupiah, daftar baris error bila ada) dan auto-refresh daftar serta indikator bulanan.

## [Check & Balance]
- `create_customer_invoice()`, alur pelunasan (`PATCH /api/v1/invoices/{public_id}/pay`), cetak A4/thermal/WA, dan accordion riwayat tagihan tetap utuh 100% (`Zero-Regression`).

## [Verifikasi Lokal]
- AST check Python 3.9 strict (`0` pelanggaran `X | Y`).
- `backend/tests/verify_task_35a.py`: Uji impor CSV, XLSX, & JSON, uji idempotency 2x unggah file yang sama, cek `Decimal(18,2)` & saldo Jurnal SAK (`Debit == Kredit`), cek penolakan file berbahaya/ekstensi salah, dan isolasi lintas `tenant_id`.
- `npm run build` di `frontend/` (`tsc -b && vite build`, `MAP_COUNT=0`, `dist/version.json`).

## [Deploy]
- Pastikan 0 daemon aktif, update `docs/PROGRESS.md`, commit `feat(invoices): enable web UI CSV/XLSX invoice import without SSH with idempotency and SAK journals (TASK_35A)`, dan `git push origin main`.
