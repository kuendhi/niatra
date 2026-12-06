# TASK_11E — Aksi Per Transaksi di Halaman Detail Pelanggan (Cetak Detail, Cetak Thermal, Kuitansi A4 Modern + QR Nomor Kuitansi & Kirim Detail via WhatsApp)

## [Scope]
- `backend/app/schemas/customer_recurring_schema.py` & `backend/app/controllers/customer_controller.py`: Perluas `CustomerPosSaleHistoryItem` di `GET /api/v1/customers/{public_id}` dengan `selectinload(SalesTransaction.items)`, `invoice_no`, `transaction_date`, `payment_method`, `subtotal_amount`, `discount_amount`, `shipping_cost`, `packing_cost`, `is_pkp_applied`, `tax_percent`, `tax_amount`, `notes`, `attachment_url`, `items` (tanpa HPP), dan `vendor_info`.
- `frontend/src/services/customerService.ts`: Perbarui interface `CustomerPosSaleHistoryDto` & `CustomerPosSaleItemDto`.
- `frontend/src/components/ReceiptA4ModernPrint.tsx`: Kuitansi Modern A4 (`210mm x 297mm`, `@page { size: A4 portrait; margin: 12mm; }`) + QR Code Nomor Kuitansi client-side SVG offline via `barcodeQrSvg.ts` + rincian item & piutang tanpa HPP.
- `frontend/src/components/CustomerTransactionDetailModal.tsx`: Modal **Cetak Detail** lengkap (item, pembayaran, piutang, pengiriman, catatan, lampiran foto & lightbox) + tombol **Cetak Rincian**.
- `frontend/src/pages/customers/CustomerDetailPage.tsx`: 4 tombol aksi per transaksi (`Cetak Detail`, `Cetak Thermal` via `NiatraBridge`/58-80mm, `Kuitansi A4 + QR`, `Kirim via WA`), plus pertahankan `Resi A5` bila `has_shipping === true`.
- `backend/tests/verify_task_11e.py`: Verifikasi lengkap API detail pelanggan, HPP terproteksi, isolasi tenant, & zero-regression `verify_task_11d.py`.

## [Verifikasi & Deploy]
- AST check Python 3.9, `verify_task_11e.py`, `verify_task_11d.py`, `tsc --noEmit`, `npm run build` (`sourcemap: false`, `0` `.map`, `dist/version.json`), update `docs/PROGRESS.md`, & `git push origin main`.
