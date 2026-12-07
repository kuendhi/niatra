# TASK_55A — Upload Bukti Pembayaran Opsional (QRIS & Transfer Bank) di Semua Alur Pembayaran + Simpan Lokal, Auto-Crop & Kompres < 200 KB

## [Scope]
- **Backend:**
  - `backend/app/models/core_operations.py` (`ReceivablePayment.attachment_url`)
  - `backend/app/models/customer_invoice.py` (`CustomerInvoicePayment.attachment_url`)
  - `backend/app/models/customer_recurring.py` (`RecurringInvoice.attachment_url`)
  - `backend/app/core/init_db.py` (`_ensure_phase55a_attachment_columns`)
  - `backend/app/services/media_service.py` (`MAX_TRANSACTION_WEBP_BYTES = 199_680`, `save_transaction_proof_base64_with_size`, dukungan `data:image/mpo` & `data:application/octet-stream` tervalidasi magic bytes)
  - `backend/app/controllers/media_controller.py` (`POST /api/v1/media/transaction-image/fallback` + RBAC `pos`/`finance_sak`/`tax_report`/`invoices`)
  - `backend/app/schemas/finance_schema.py`, `backend/app/controllers/finance_controller.py` (`ReceivablePayment` `attachment_url`)
  - `backend/app/schemas/invoice_schema.py`, `backend/app/services/invoice_service.py` (`CustomerInvoiceCreate`, `CustomerInvoicePayPayload`, `CustomerInvoicePayment`, `CustomerInvoiceResponse` `attachment_url` / `last_payment_attachment_url`)
  - `backend/app/schemas/customer_recurring_schema.py`, `backend/app/controllers/recurring_controller.py` (`RecurringInvoice` `attachment_url`)
  - `backend/app/services/accounting_service.py` (`attachment_url` pada jurnal pelunasan piutang & tagihan tetap)
  - `backend/tests/verify_task_55a.py`
- **Frontend:**
  - `frontend/src/utils/localProofStorage.ts` (simpan salinan lokal di IndexedDB `niatra_local_proofs` + fallback `localStorage` & auto-pruning maks 10 item / 7 hari)
  - `frontend/src/utils/transactionImageUpload.ts` (baca file non-blocking ramah Android WebView, smart auto-crop tepi aman tanpa memotong info penting, kompres `< 200.000` bytes, upload multipart + fallback JSON Base64)
  - `frontend/src/services/mediaService.ts` (`uploadTransactionImageWithMitigation`)
  - `frontend/src/components/TransactionImagePicker.tsx` (tombol dual `Ambil Foto` kamera `capture="environment"` + `Pilih Galeri`, area sentuh `min-h-[44px]`, reset `input.value = ''` di `finally`, badge ukuran `< 200 KB` & tersimpan lokal)
  - `frontend/src/components/PaymentChannelInfoBox.tsx` (tampilkan upload bukti opsional saat metode `qris` atau `transfer`, sembunyikan saat `cash`/lainnya)
  - `frontend/src/pages/PosCashierPage.tsx`, `frontend/src/pages/wizard/SaleWizardPage.tsx`
  - `frontend/src/pages/finance/CustomerInvoicesPage.tsx`, `frontend/src/components/dashboard/DashboardInvoiceSection.tsx`
  - `frontend/src/pages/finance/ReceivablePayPage.tsx`, `frontend/src/pages/finance/RecurringInvoicePayPage.tsx`
  - `frontend/src/services/invoiceService.ts`, `frontend/src/services/financeService.ts`, `frontend/src/services/recurringService.ts`

## [Check & Balance]
- Workspace `F:\xampp\htdocs\niatra` tidak menyimpan proyek Android Kotlin (`.kt`); akses kamera (`capture="environment"`) & galeri (`accept="image/png,image/jpeg,image/webp,image/*"`) berjalan via HTML5/WebView `onShowFileChooser` + mitigasi pembacaan non-blocking `transactionImageUpload.ts` & fallback endpoint Base64.
- Transaksi tanpa bukti pembayaran (kosong / `attachment_url: null`) dan pembayaran `cash`/`tempo` tanpa DP tetap berjalan normal (`zero-regression`).
- Pemasukan/Pengeluaran (`IncomeCreatePage`, `IncomeWizardPage`, `ExpenseCreatePage`, `ExpenseWizardPage`) & Pembayaran Pajak (`TaxReportPage`) sudah memakai `TransactionImagePicker`, sehingga otomatis mewarisi fitur kamera/galeri, simpan lokal, auto-crop aman, & kompres `< 200 KB`.

## [Implementasi]
1. Simpan salinan lokal terkompresi (`localProofStorage.ts`, auto-cleanup maks 10 entri & 7 hari), smart safe edge-trim auto-crop + kompresi `< 200.000` bytes (`transactionImageUpload.ts`), serta tombol dual Kamera & Galeri `min-h-[44px]` ramah HP/WebView di `TransactionImagePicker.tsx`.
2. Tampilkan **Bukti Pembayaran (Opsional)** otomatis di `PaymentChannelInfoBox.tsx` khusus saat metode pembayaran `QRIS` atau `Transfer Bank` (termasuk DP QRIS/Transfer) pada POS, Wizard Penjualan, Buat/Bayar Kuitansi, Kuitansi Cepat Dashboard, Pelunasan Piutang, & Pelunasan Tagihan Tetap.
3. Tambah dukungan `attachment_url` & endpoint fallback aman per `tenant_id` (`Decimal(18,2)`, Python 3.9 strict, magic bytes Pillow, JWT + CSRF + AuditLog).

## [Verifikasi Lokal]
- `py_compile` & AST Python 3.9 check (`0` pelanggaran).
- Jalankan `backend/tests/verify_task_55a.py` + regresi `verify_task_{51a,53a,54a}.py`.
- `npm run build` di `frontend/` (`tsc -b && vite build`, `MAP_COUNT=0`, `dist/version.json`).

## [Deploy]
- Update `docs/PROGRESS.md`, `git add .`, `git commit`, `git push origin main`.
