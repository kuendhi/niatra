# TASK_08C — Invoice & Kuitansi Versi A4 Modern Formal (Pemasukan & Pengeluaran Tetap) & Auto-Deploy

## [Scope]
- `frontend/src/utils/terbilang.ts`
- `frontend/src/pages/finance/InvoiceA4Page.tsx`
- `frontend/src/App.tsx` (`/app/finance/documents/a4/:publicId`)
- `frontend/src/index.css`, `frontend/src/components/AppShell.tsx`, `frontend/src/components/MobileBottomNavModal.tsx` (`@media print` A4 tanpa merusak struk thermal 58mm/80mm)
- `docs/PROGRESS.md`

## [Check & Balance]
- Cetak struk thermal POS (`#niatra-thermal-receipt`), POS Kasir, Pelanggan, Pemasukan/Pengeluaran Harian & Tetap tidak boleh rusak.
- Estetika A4 formal korporat: putih `#FFFFFF`, font `Barlow`, aksen `#063A5E` & `#0A6EBD`, tanpa warna hijau emerald, emas, atau neon.

## [Implementasi]
1. Bangun utilitas `terbilangRupiah(nominal)` yang mengonversi angka hingga miliaran/triliunan ke kalimat formal Bahasa Indonesia.
2. Bangun halaman penuh `/app/finance/documents/a4/:publicId` (`InvoiceA4Page.tsx`) dengan action bar `.no-print` (`Cetak / Simpan PDF A4`, `Kirim ke WhatsApp`, `Catat Pembayaran`), kop usaha + NPWP, badge status & judul dinamis (`INVOICE TAGIHAN` / `KUITANSI & INVOICE` / `BUKTI PENGELUARAN TETAP`), tabel rincian, kotak Terbilang & rekening transfer, stempel digital `LUNAS`, dan 2 kolom pengesahan.
3. Konfigurasi `@media print` A4 (`size: A4 portrait; margin: 12mm; print-color-adjust: exact`) tanpa memengaruhi `#niatra-thermal-receipt`.

## [Verifikasi Lokal & Deploy]
- Uji unit `terbilangRupiah` untuk kasus tepi (`0`, belasan, ratusan, ribuan, jutaan, miliaran).
- `tsc --noEmit` & `npm run build` (`0` `.map`).
- Uji tampilan A4 pada browser lokal (`375px` & `1280px`) untuk mode `unpaid` -> `paid` & `expense`, serta verifikasi `@media print` CSS hanya mencetak `#niatra-a4-document` (1 halaman A4 tanpa Sidebar/Header/Bottom Nav).
- Update `docs/PROGRESS.md`, `git commit`, dan `git push origin main`.
