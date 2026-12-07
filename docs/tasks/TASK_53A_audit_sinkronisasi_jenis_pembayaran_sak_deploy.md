# TASK_53A — Audit Ulang & Sinkronisasi Presisi Jenis Pembayaran di Seluruh Halaman Pembayaran & Pembukuan SAK

## [Scope]
- **Backend:**
  - `backend/app/services/payment_method_service.py`: sumber kebenaran tunggal normalisasi alias jenis pembayaran (`cash`, `transfer`, `qris`, `payment_gateway`, `tempo`, `other`), pemetaan COA SAK (`1101` Kas vs `1102` Bank / QRIS / Payment Gateway), serta label bahasa Indonesia seragam (`Tunai`, `Transfer Bank`, `QRIS`, `Payment Gateway`, `Tempo / DP`, `Lainnya`).
  - `backend/app/models/core_operations.py`, `backend/app/models/customer_recurring.py`, `backend/app/core/init_db.py`: pelebaran kolom `payment_method` (dari narrow `Enum` ke `VARCHAR(30)` secara idempoten melalui `_ensure_phase53a_payment_method_columns()`) agar `payment_gateway` & kode kanonik tersimpan presisi tanpa kehilangan data lama.
  - `backend/app/schemas/{pos,finance,invoice,customer_recurring}_schema.py`: tambah `payment_gateway` & normalisasi alias input pada validator Pydantic sebelum validasi `Literal[...]`.
  - `backend/app/services/{accounting_service,invoice_service,cashflow_pdf_service,financial_report_pdf_service}.py` & `backend/app/controllers/{pos,reports,recurring}_controller.py`: seragamkan pemetaan `1101`/`1102`, deskripsi jurnal/PDF Pemasukan & Pengeluaran (hilangkan `.upper()` mentah), ekspor CSV, serta otomatiskan opsi `payment_gateway` pada POS bootstrap jika gateway aktif tersedia.
- **Frontend:**
  - `frontend/src/utils/paymentMethods.ts`: helper tunggal kanonikalisasi alias & format label jenis pembayaran di seluruh UI/cetak.
  - `frontend/src/services/{financeService,posService,invoiceService}.ts`, `ReceiptPreviewModal.tsx`, `PaymentChannelInfoBox.tsx`: dukung penuh `'payment_gateway'` & label konsisten di semua alur pembayaran (POS, Wizard, Kuitansi, Piutang, Tagihan Tetap, Pemasukan, Pengeluaran, Pajak) maupun seluruh laporan (`CashFlowPage`, `ExpensesPage`, `IncomesPage`, `TaxReportPage`, `InvoiceA4Page`, `CustomerInvoicesPage`).

## [Check & Balance]
- Zero-regression pada POS, Wizard Penjualan, Anti-Rugi 2%, Kuitansi & Perkiraan Harga, Piutang/KOL, Rekap AI, Stock Opname, Laporan Keuangan SAK, `Decimal(18,2)` mutlak, serta isolasi `tenant_id`.

## [Implementasi]
1. Buat `payment_method_service.py` dan migrasikan kolom `payment_method` secara idempoten di `init_db.py`.
2. Hubungkan seluruh schema Pydantic, `accounting_service.py`, `invoice_service.py`, `reports_controller.py`, & generator PDF A4 agar memakai `normalize_payment_method`, `resolve_sak_cash_bank_code`, & `format_payment_method_label`.
3. Sinkronkan `frontend/src/utils/paymentMethods.ts`, `PaymentChannelInfoBox.tsx`, semua form pembayaran, dan semua halaman laporan/cetak.

## [Verifikasi Lokal]
- Cek sintaks Python 3.9 strict (`Optional[...]`, `List[...]`, `Dict[...]`, nol `|`) & `py_compile`.
- Jalankan `backend/tests/verify_task_53a.py` + regresi `verify_task_52a.py`, `verify_task_51a.py`, `verify_task_50a.py`, `verify_task_46b.py`.
- Jalankan `npm run build` di `frontend/` (`tsc -b && vite build`, `MAP_COUNT=0`, `dist/version.json`).

## [Deploy]
- Pastikan 0 daemon aktif, perbarui `docs/PROGRESS.md`, lalu commit & push `origin main`.
