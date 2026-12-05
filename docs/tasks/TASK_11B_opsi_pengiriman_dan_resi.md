# TASK_11B — Opsi Pengiriman Penjualan (Toggle, Penanggung Ongkir/Packing, Estimasi Hari & Tanggal Kirim–Sampai, Lampiran Resi <= 200 KB)

## [Scope]
- `backend/app/models/core_operations.py`: Tambah 7 kolom pengiriman pada `SalesTransaction` (`has_shipping`, `shipping_payer`, `packing_payer`, `estimated_shipping_days`, `shipping_date`, `estimated_arrival_date`, `shipping_receipt_url`).
- `backend/app/core/init_db.py`: Tambah migrasi idempoten `_ensure_phase11b_columns()`.
- `backend/app/schemas/pos_schema.py`: Validasi `ShippingPayer` (`buyer`/`vendor`), `estimated_shipping_days` (`0..365`), `estimated_arrival_date >= shipping_date`, sanitasi `shipping_receipt_url`, serta kembalikan field pengiriman di `PosSaleResponse`.
- `backend/app/services/accounting_service.py`: Update `post_pos_sale_journal` untuk membedakan ongkir/packing ditanggung pembeli (penambah tagihan/DPP & `2103`/`4102`) vs ditanggung vendor (tidak menambah tagihan pembeli, catat beban SAK `6105`/`6104` kredit Kas/Bank seimbang).
- `backend/app/controllers/pos_controller.py`: Normalisasi toggle `has_shipping` (tetap kompatibel dengan caller API lama bila fee > 0 tanpa key `has_shipping`), tanggal WIB default hari ini, sinkronisasi `estimated_shipping_days <-> estimated_arrival_date`, tolak `estimated_arrival_date < shipping_date` (HTTP 422), dan kembalikan 7 field di `_to_sale_response`.
- `frontend/src/services/posService.ts`: Perbarui interface & builder offline untuk 7 field pengiriman + hitungan `buyer` vs `vendor`.
- `frontend/src/components/SaleShippingSection.tsx`: Komponen reusable Tema Biru Kolam Ikan untuk Kasir POS & Wizard Jual Koi (toggle `Tidak Ada Pengiriman` default vs `Ada Pengiriman`, nominal + toggle penanggung `Ditanggung Pembeli`/`Ditanggung Vendor / Outlet`, estimasi hari <-> tanggal sampai dengan guard `min`, lampiran resi `TransactionImagePicker` <= 200 KB WebP).
- `frontend/src/pages/PosCashierPage.tsx`, `frontend/src/pages/wizard/SaleWizardPage.tsx`, `frontend/src/components/pos/ReceiptPreviewModal.tsx`: Integrasi `SaleShippingSection`, ringkasan tagihan/info ongkir vendor, dan pratinjau resi pada modal struk & riwayat nota.
- `backend/tests/verify_task_11b.py`: Uji otonom via `TestClient(app)` mencakup 6 skenario utama pengiriman, SAK balance, validasi tanggal, upload resi, dan isolasi tenant.

## [Check & Balance]
- Mempertahankan kompatibilitas caller lama (`verify_task_05b.py`, `verify_task_09g.py`, `verify_task_11a.py`).
- Tidak mengubah fungsi `TransactionImagePicker` dan `RupiahInput` yang dipakai halaman lain.
- Semua tipe `.py` wajib Python 3.9 (`Optional[...]`, `List[...]`, `Dict[...]`), uang `Decimal(18,2)`.

## [Implementasi]
1. Model & migrasi DB `sales_transactions` idempoten (`_ensure_phase11b_columns()`).
2. Schema Pydantic + controller `POST /api/v1/pos/sales` + Auto-Journal SAK seimbang.
3. Frontend `SaleShippingSection.tsx`, `posService.ts`, `PosCashierPage.tsx`, `SaleWizardPage.tsx`, `ReceiptPreviewModal.tsx`.

## [Verifikasi Lokal]
- `python app/core/init_db.py` (2x idempoten)
- AST check Python 3.9 syntax (`X | Y`)
- `python tests/verify_task_11b.py`, `python tests/verify_task_11a.py`, `python tests/verify_task_05b.py`, `python tests/verify_task_09g.py`
- `npx tsc --noEmit` & `npm run build` (`0` `.map`, `dist/version.json`)

## [Deploy]
- Update `docs/PROGRESS.md`, `git add .`, commit, dan `git push origin main`.
