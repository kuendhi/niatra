# TASK_93A — Perbaikan Logo & QR Code Hilang Saat Ekspor/Cetak PDF di `/app/invoices` + Auto-Deploy

## [Scope]
- `backend/app/middlewares/security.py` & `backend/app/main.py` — Penyesuaian header `Cross-Origin-Resource-Policy: cross-origin` khusus endpoint aset upload publik (`/api/uploads/*` & `/uploads/*`) agar gambar logo & QRIS outlet dapat dimuat oleh `<canvas>` / `fetch()` pembuat PDF lintas origin tanpa terblokir CORP.
- `frontend/src/utils/media.ts` — Mendukung `data:` dan `blob:` pada `resolveMediaUrl` serta menambahkan `preloadImageAsDataUrl` (fetch dengan fallback CORS/credentials -> konversi ke PNG `dataURL` aman canvas).
- `frontend/src/utils/a4ReceiptPdfBuilder.ts` — Perbaikan `loadPdfRasterImage` (memanfaatkan `preloadImageAsDataUrl`, timeout `8000ms`, fallback non-CORS) agar logo outlet & QRIS selalu tertanam di PDF, menambahkan `drawVectorQrCode` (QR Code vektor tajam dari library `qrcode`) di `drawKopHeader` pada `buildCustomerInvoiceA4PdfBlob`, `buildPriceEstimateA4PdfBlob`, `buildPosReceiptA4PdfBlob`, & `buildRecurringInvoiceA4PdfBlob`, serta kotak QRIS/Verifikasi di area bawah kuitansi.
- `frontend/src/components/invoices/InvoiceA4PrintModal.tsx` & `frontend/src/components/invoices/PriceEstimatePrintModal.tsx` — Preload logo sebagai `dataURL` sebelum render/cetak (`window.print()` maupun `Simpan PDF (A4)`) dan konversi QR Code menjadi `dataURL` PNG `<img>` agar tidak hilang saat cetak browser ke PDF.
- `backend/tests/verify_task_93a.py` — Uji terpadu `TestClient` memverifikasi respons WebP & `Cross-Origin-Resource-Policy: cross-origin`, blokir path traversal, penyajian `logo_url`/`qris_image_url`, & isolasi `tenant_id` invoice.

## [Check & Balance]
- Fitur buat/edit/bayar invoice, perkiraan harga, cetak thermal, POS, piutang/KOL, laporan keuangan/SAK, & isolasi `tenant_id` tetap utuh.
- Python 3.9 strict (`PY39_ANNOTATION_UNION_BAD=0`) & 100% Tema Biru Kolam.

## [Implementasi]
1. Izinkan CORP `cross-origin` pada path media `/api/uploads/` dan `/uploads/`.
2. Tambahkan `preloadImageAsDataUrl` & dukungan `data:`/`blob:` di `utils/media.ts`.
3. Perbarui `a4ReceiptPdfBuilder.ts` dengan `drawVectorQrCode` di `drawKopHeader` + `loadPdfRasterImage` tahan-CORS untuk logo & QRIS.
4. Perbarui `InvoiceA4PrintModal.tsx` & `PriceEstimatePrintModal.tsx` untuk mem-preload logo `dataURL` dan QR PNG `dataURL`.

## [Verifikasi Lokal]
- `py39-annotation-check`, `py_compile`, `verify_task_93a.py` (`ALL TASK_93A CHECKS PASSED!`), & `verify_task_92a.py` — **PASS**.
- `npm run build` (`tsc -b && vite build`) di `frontend/` — **PASS** (`BUILD_EXIT=0`, `MAP_COUNT=0`, `HAS_VERSION=True`).
- Nol daemon latar belakang tersisa (`uvicorn`/`vite`).

## [Deploy]
- `git add .`
- `git commit -m "fix(invoices): preserve outlet logo and QR code when exporting or printing invoice PDF (TASK_93A)"`
- `git push origin main`
