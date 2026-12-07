# TASK_63A — Simpan Kuitansi PDF A4 ke File HP di Aplikasi Android Kotlin & Audit/Permintaan Izin Perangkat (GPS, Kamera, Galeri, Mic, dll.) + Auto-Deploy

> Catatan Audit Workspace: Source code proyek Android Kotlin (`MainActivity.kt`, `AndroidManifest.xml`, `build.gradle`) berada di repositori native terpisah dan tidak berada di `F:\xampp\htdocs\niatra`. Perbaikan menyeluruh dikerjakan pada lapisan backend header, generator PDF A4/A5 klien, `androidBridge.ts`, komponen cetak, serta alur permintaan izin & panduan perangkat di repositori web/API.

## [Scope]
- `backend/app/middlewares/security.py` — Mengubah header `Permissions-Policy` dari `camera=(), geolocation=(), microphone=()` (yang memblokir total izin WebView/Chrome) menjadi `camera=(self), geolocation=(self), microphone=(self)`.
- `frontend/src/utils/a4ReceiptPdfBuilder.ts` — Pembangkit file biner `%PDF-1.4` murni di sisi klien (A4 `595.28 x 841.89 pt` & A5 Landscape `595.28 x 419.53 pt`) untuk Kuitansi Pelanggan, Perkiraan Harga, Tagihan Tetap, Nota Penjualan POS, & Resi Pengiriman.
- `frontend/src/utils/androidBridge.ts` — Peningkatan `dispatchPdfToAndroidOrBrowser` + `savePdfDocumentWithFeedback` (kirim biner PDF ke `NiatraBridge.saveOrOpenPdfBase64` / fallback URL & download Blob) serta helper audit & permintaan izin perangkat (`gps`, `camera`, `microphone`, `gallery_storage`).
- `frontend/src/components/invoices/InvoiceA4PrintModal.tsx`, `frontend/src/components/invoices/PriceEstimatePrintModal.tsx`, `frontend/src/pages/finance/InvoiceA4Page.tsx`, `frontend/src/components/ReceiptA4ModernPrint.tsx`, `frontend/src/components/ShippingLabelA5Print.tsx` — Mengganti tombol cetak yang sebelumnya memanggil `window.print()` (no-op di WebView Android) menjadi simpan/unduh file `%PDF-1.4` nyata ke HP + notifikasi nama file & tombol cetak langsung khusus browser PC.
- `frontend/src/components/DevicePermissionsCard.tsx`, `frontend/src/pages/AccountProfilePage.tsx`, `frontend/src/components/GpsAddressCaptureButton.tsx`, `frontend/src/components/VoiceMicButton.tsx`, `frontend/src/components/BarcodeCameraScannerModal.tsx` — Audit status & permintaan izin **GPS, Kamera, Mikrofon, & Galeri/Penyimpanan PDF** beserta panduan aktivasi bahasa Indonesia bila pernah ditolak.
- `docs/PROGRESS.md`

## [Check & Balance]
- Tidak merusak ekspor PDF laporan SAK (`TASK_45A`), printer thermal Bluetooth, QRIS/upload bukti transaksi WebView (`TASK_54B`, `TASK_55A`), maupun kontrak `NiatraBridge` existing.
- Python 3.9 strict & Tema Biru Kolam (`Barlow`, `#0A6EBD`, `#063A5E`, `#2EC5E6`, `#E6F4FB`).

## [Verifikasi Lokal]
- AST Python 3.9 strict (`0` union `|`) & `py_compile` untuk `security.py`.
- `npm run build` di `frontend/` (`tsc -b && vite build`, `MAP_COUNT=0`, `dist/version.json`) & nol daemon latar belakang aktif.

## [Deploy]
- Update `docs/PROGRESS.md`, `git add .`, `git commit -m "feat(android-receipts): save A4 PDF receipts to Android storage and audit/request device permissions including GPS, camera, gallery, and mic (TASK_63A)"`, `git push origin main`.
