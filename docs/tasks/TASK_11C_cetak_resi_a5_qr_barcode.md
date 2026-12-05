# TASK_11C — Cetak Resi Pengiriman A5 Landscape (QR & Barcode Nomor Transaksi/Pengiriman) di POS, Wizard & Cetak Ulang di Log Transaksi

## [Scope]
- `backend/app/models/core_operations.py` & `backend/app/core/init_db.py`: Tambah kolom snapshot penerima (`shipping_recipient_name`, `shipping_recipient_phone`, plus guard idempoten `shipping_address`) pada `sales_transactions` melalui `_ensure_phase11c_columns()`.
- `backend/app/schemas/pos_schema.py`, `backend/app/schemas/customer_recurring_schema.py`, `backend/app/controllers/customer_controller.py`, `backend/app/controllers/pos_controller.py`: Tambah `PosVendorInfo`, `invoice_no`/`transaction_code`, snapshot penerima + auto-lengkapi dua arah dengan `customers`, alamat pada `suggestions`, dan pastikan `has_shipping=False` memaksa field tujuan kirim `None`.
- `frontend/package.json` & `frontend/src/utils/barcodeQrSvg.ts`: Generator QR Code & Barcode Code128 SVG murni client-side (offline-ready, tanpa URL eksternal).
- `frontend/src/components/SaleShippingSection.tsx`: Input **No. HP/WA Penerima** & **Alamat Lengkap Tujuan Pengiriman** (tersembunyi saat `Tidak Ada Pengiriman`, auto-fill dari `SmartCustomerNameInput`).
- `frontend/src/components/ShippingLabelA5Print.tsx`: Pratinjau & template cetak A5 Landscape (`210mm x 148mm`, `@page { size: A5 landscape; margin: 6mm; }`) berdesain 2 kolom kontras tinggi lengkap dengan Barcode Code128, QR Code, data Pengirim & Penerima, detail ongkir/packing/tanggal, isi item tanpa HPP.
- `frontend/src/pages/PosCashierPage.tsx`, `frontend/src/pages/wizard/SaleWizardPage.tsx`, `frontend/src/components/pos/ReceiptPreviewModal.tsx`, `frontend/src/pages/customers/CustomerDetailPage.tsx`: Integrasi tombol kondisional **Cetak Resi Pengiriman (A5 Landscape)** (`has_shipping === true`) + akses **Cetak Ulang Kwitansi / Resi / Data Lengkap Transaksi** pada Log/Riwayat Transaksi & Detail Pelanggan.
- `backend/tests/verify_task_11c.py`: Verifikasi otonom backend (`TestClient(app)`).

## [Check & Balance]
- Mempertahankan kompatibilitas seluruh fitur POS, Wizard, Anti-Rugi 2%, Smart Search, Auto-Member `TASK_11A`, Opsi Pengiriman `TASK_11B`, SAK, RBAC `can_view_cost`, & `NiatraBridge`.
- Python 3.9 strict (`Optional[...]`, `List[...]`, `Dict[...]`).

## [Verifikasi & Deploy]
- `python app/core/init_db.py` (2x idempoten), AST check Python 3.9, `verify_task_11c.py`, `verify_task_11a.py`, `verify_task_11b.py`, `npx tsc --noEmit`, `npm run build` (`sourcemap: false`, `0` `.map`, `dist/version.json`), update `docs/PROGRESS.md`, & `git push origin main`.
