# TASK_88B — Perombakan Halaman Kartu Stok & Gudang Kompak, Kartu Stok Kritis (<10), Smart Search, Paginasi 20 Item, Cetak Label Barcode (Thermal/USB/Bluetooth) & Cetak PDF Stok + Auto-Deploy

## [Scope]
- `frontend/src/utils/barcodeLabelPrinter.ts` — Utilitas cetak label barcode/QR murni client-side (dialog cetak sistem presisi Thermal / USB `50x30 mm`, `40x20 mm`, `58 mm` dengan vector SVG `Code 128B`/`QR` + cetak langsung printer thermal Bluetooth via Web Bluetooth ESC/POS & Android Hybrid Bridge disertai *auto-fallback* mulus ke cetak sistem saat Bluetooth tidak tersedia).
- `frontend/src/components/inventory/BarcodeLabelPrintModal.tsx` — Modal Bottom-Sheet preview label barcode, pilihan ukuran label, pengatur jumlah salinan (`1–50x`), dan tombol sentuh `>= 44px` untuk **Cetak Thermal / USB** maupun **Cetak Bluetooth**.
- `frontend/src/services/posService.ts` — Penambahan tipe & panggilan `getInventoryStockCards`, `exportInventoryStockCardsPdf`, serta filter pencarian/kelompok/stok kritis/paginasi 20 pada `getInventoryMovements`.
- `frontend/src/pages/InventoryPage.tsx` — Perombakan tampilan halaman Kartu Stok & Gudang berstandar Tema Biru Kolam (`Barlow`): 4 kartu ringkasan pergudangan (**Stok Kritis <10** klik-filter, **Total Jenis Item**, **Stok Habis 0**, **Total Nilai Stok HPP**), **Smart Search** instan + scan kamera, filter **Kelompok Item**, kartu item kompak tanpa ruang kosong (aksi **Tampil** ringkas, **Barcode**, **Isi HPP**, & **Cetak Label** sejajar pada panel bawah), paginasi **20 item/halaman**, dan tombol **Cetak PDF Stok**.
- `docs/PROGRESS.md` — Pembaruan progres rangkaian `TASK_88A–88B`.

## [Check & Balance]
- Mempertahankan penuh Tema Biru Kolam (`#0A6EBD`, `#063A5E`, `#2EC5E6`, `#E6F4FB`, `#FFFFFF`, `#0B2A3F`, font `Barlow`) dan alur stok masuk/opname/pos tanpa regresi.

## [Implementasi & Verifikasi]
- Verifikasi TypeScript & produksi Vite (`npm run build` di `frontend/`), pastikan `sourcemap: false` & `dist/version.json` terbarui.
- Pastikan zero background daemon, perbarui `docs/PROGRESS.md`, dan push ke `origin/main` untuk auto-deploy.
