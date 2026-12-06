# TASK_21C — Audit & Konsistensi Alur Cetak Invoice A4, Printer Thermal & Kirim WhatsApp pada Fitur "Buat Kuitansi" + Auto-Deploy

## [Scope]
- `frontend/src/components/invoices/InvoiceA4PrintModal.tsx` — Menyelaraskan pratinjau & cetak **Invoice/Kuitansi A4** terhadap pola modern `ReceiptA4ModernPrint.tsx`: header kop lengkap (mematuhi `receipt_show_logo`), badge `KUITANSI / TAGIHAN RESMI`, kotak `No. Kuitansi` + QR SVG berlabel kode, metadata pelanggan & jatuh tempo/rutin, tabel item berstandar Biru Kolam, terbilang, ringkasan Total/Terbayar/Sisa, footer **Keterangan Sah & Hormat Kami**, serta `print-color-adjust: exact`. Menambahkan tombol `Kirim WA`, logo preview thermal (bila aktif), dan banner status printer Bluetooth langsung di dalam modal.
- `frontend/src/services/invoiceService.ts` & `frontend/src/utils/formatters.ts` — Memperkuat normalisasi `normalizeWhatsappNumber` (`+62`/`620`/`08`/`8xx`, minimal 8 digit) serta menyusun `buildInvoiceWhatsappText`, `buildInvoiceWhatsappUrl`, & `buildInvoiceThermalReceiptPayload` dengan format resmi lengkap (nama & kontak vendor/outlet, no. kuitansi, tanggal terbit & jatuh tempo Indonesia, rincian item qty/harga/subtotal, total, terbayar, sisa tagihan, status lunas/belum lunas, & catatan).
- `frontend/src/pages/finance/CustomerInvoicesPage.tsx` — Menyelaraskan jalur **Printer Thermal** via `triggerReceiptPrint` dengan umpan balik ping/printer Android (`ReceiptPreviewModal` parity) & fallback browser/WebView rapi, serta menyertakan kontak outlet (`vendorWhatsapp`) pada tautan `Kirim WA`.
- `docs/PROGRESS.md`.

## [Check & Balance]
- `ReceiptA4ModernPrint.tsx`, POS Kasir, Wizard Penjualan, Anti-Rugi 2%, Piutang/KOL, Rekap AI, Stock Opname, Laporan Keuangan, serta isolasi `tenant_id` tidak diubah/terganggu.

## [Verifikasi Lokal]
- `npm run build` (`tsc -b && vite build`) di `frontend/` lulus 0 error, `MAP_COUNT=0`, `dist/version.json` terbarui.
- 0 background daemon (`uvicorn`/`vite`/`GradleDaemon`) berjalan.

## [Deploy]
- `git add .`, `git commit`, dan `git push origin main`.
