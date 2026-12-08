# TASK_95A — Tampilkan Logo Header di Ekspor PDF & Hapus Kalimat "TTD owner Volbeck" + Auto-Deploy

## [Scope]
- `frontend/src/utils/media.ts` — Mengekspor aset logo cadangan lokal `NIATRA_FALLBACK_LOGO_SRC` (`../assets/icon-kecil.png`), mencegah prefix ganda `/niatra/api` pada `resolveMediaUrl` untuk URL lokal/bundel Vite, menambahkan fallback jalur `/api/uploads/` <-> `/uploads/` di `fetchMediaBlob`, serta `await img.decode()` sebelum `canvas.toDataURL` di `preloadImageAsDataUrl`.
- `frontend/src/utils/a4ReceiptPdfBuilder.ts` — Memperkeras `loadPdfRasterImage` (anti-canvas taint cross-origin + `await img.decode()`), memperluas `loadPdfLogoRaster` dengan fallback otomatis ke `NIATRA_FALLBACK_LOGO_SRC` bila logo outlet/tenant kosong atau gagal dimuat agar logo header selalu ter-embed di PDF, serta menghapus teks `"TTD Owner (Fallback)"` menjadi `"Tanda Tangan Digital Terenkripsi · Scan QR"`.
- `frontend/src/components/invoices/{InvoiceA4PrintModal,PriceEstimatePrintModal}.tsx` — Menggunakan fallback `NIATRA_FALLBACK_LOGO_SRC` saat logo outlet/tenant kosong agar pratinjau cetak & ekspor PDF selalu konsisten memuat logo header.
- `frontend/src/components/A4FormalSignatureBlock.tsx`, `frontend/src/components/SignatureQrSettingsCard.tsx`, `frontend/src/pages/PublicSignatureVerifyPage.tsx`, `frontend/src/pages/settings/SettingsTeamPage.tsx`, `backend/app/services/signature_verification_service.py` — Menghapus seluruh varian label `"TTD Owner ..."` / `"Fallback Owner"` pada tampilan cetak, PDF, halaman verifikasi publik, dan Setting tanpa mengubah tata letak QR maupun fallback pengesahan.

## [Check & Balance]
- Blok QR Tanda Tangan Terenkripsi (`TASK_94A`–`94B`), verifikasi publik `/verify-signature`, konverter QR di Pengaturan, serta seluruh fitur POS, Kuitansi, Perkiraan Harga, Piutang, SAK, dan isolasi `tenant_id` tetap utuh.

## [Implementasi]
1. Memastikan gambar logo header pada seluruh utilitas PDF A4/A5 dan modal `/app/invoices` selalu terkonversi ke `dataURL` / raster aman CORS dan memiliki fallback aset lokal yang valid.
2. Menghapus teks/label `"TTD Owner ..."` / `"Fallback Owner"` pada komponen cetak/PDF/tanda tangan frontend dan catatan verifikasi backend.

## [Verifikasi Lokal]
- `python -m py_compile app/services/signature_verification_service.py` & `tests/verify_task_94a.py` -> `ALL TASK_94A CHECKS PASSED!`.
- Pengecekan Python 3.9 annotation (`|`) pada `signature_verification_service.py`.
- `npm run build` di `frontend/` -> `BUILD_EXIT=0`, `MAP_COUNT=0`, `HAS_VERSION=True`.
- Nol background daemon (`uvicorn`/`vite`).

## [Deploy]
- Memperbarui `docs/PROGRESS.md` (`TASK_95A` `SELESAI (Auto-Deploy)`).
- Commit seluruh perubahan `TASK_95A` & `git push origin main`.
