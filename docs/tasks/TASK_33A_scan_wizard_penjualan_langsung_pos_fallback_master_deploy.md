# TASK_33A — Scan Barcode/QR Langsung di Wizard Input Penjualan Langsung & Halaman POS (Tanpa Ambil Gudang) + Fallback Master Item 2 Karakter + Auto-Deploy

## [Scope]
- `frontend/src/components/RupiahInput.tsx`: Tambah dukungan prop opsional `inputRef` untuk fokus kursor programatis ke kolom harga saat hasil scan berharga kosong.
- `frontend/src/pages/wizard/SaleWizardPage.tsx`:
  - Tambah tombol scan kamera (`BarcodeCameraScannerModal`), lookup barcode/QR langsung pada `SmartItemNameInput` (via Enter / scan scanner USB / kamera / Android ML Kit), serta toggle/indikator mode langsung tanpa potong stok gudang (`useExistingStock: false`).
  - Saat barcode/QR cocok dengan 1 item: langsung mengisi nama item, harga jual default (`unitPrice`), dan HPP (bila diizinkan RBAC), lalu mengarahkan & menyeleksi kursor ke input Harga (jika `0`) atau input Jumlah (`qty`) pada baris aktif; re-scan barcode yang sama menambah `qty + 1`.
  - Tambah chip pintasan keyboard ramah petani & bisa diklik/tap (`Alt+S • Cari`, `Alt+B • Scan Kamera`, `Enter di Qty -> ke Search`) tanpa mengganggu pengetikan angka `0–9`.
  - Saat barcode/QR belum terdata (`matches.length === 0`): tampilkan tanda peringatan jelas + tombol aksi cepat untuk mengarahkan kursor ke pencarian `Smart Search` (ketik minimal 2 karakter mengambil data dari `/api/v1/master-items/lookup`), termasuk handler `onSelectMasterItem` agar langsung mengisi harga & jumlah tanpa potong gudang.
  - Saat `duplicate_barcode: true` (`matches.length > 1`): tampilkan modal pemilih item ringkas untuk baris terkait.
- `frontend/src/pages/PosCashierPage.tsx`:
  - Tambah saklar/pill ringan pada `Input Langsung`: `Tanpa Potong Gudang` (aktif default pada penjualan langsung agar tidak membebani/mengurangi stok gudang) vs `Ambil Stok Gudang`.
  - Saat barcode/QR belum terdata: tampilkan tanda/kartu peringatan ramah petani yang mengarahkan kasir untuk mengetik minimal 2 karakter pada pencarian nama item untuk mengambil data dari Master Barang, lengkap dengan tombol fokus cepat ke `Smart Search`.
  - Pastikan item hasil scan langsung atau pilihan duplikat pada mode `Tanpa Potong Gudang` masuk tanpa `use_existing_stock` dan memfokuskan kursor ke input `Qty` (atau input Harga jika harga default masih `0`).

## [Check & Balance]
- `backend/app/services/barcode_service.py` & `backend/app/controllers/pos_controller.py`: tidak diubah (`GET /api/v1/pos/barcode-lookup` & `/api/v1/master-items/lookup` sudah mendukung penuh, isolasi `tenant_id` & RBAC `can_view_cost` utuh).
- `Anti-Rugi >= 2%`, format `RupiahInput`, cetak struk thermal/WA, & `SaleShippingSection`: tidak berubah / zero-regression.

## [Verifikasi Lokal]
- Jalankan `npm run build` di `frontend/` (`tsc -b && vite build`), pastikan `sourcemap: false` (`MAP_COUNT=0`), `dist/version.json` terbarui, dan 0 background daemon berjalan.

## [Deploy]
- Update `docs/PROGRESS.md`, pastikan `.env` aman, commit `feat(pos-wizard): enable direct barcode/QR scan on direct sales wizard and POS without warehouse deduction with 2-char master item fallback (TASK_33A)`, dan `git push origin main`.
