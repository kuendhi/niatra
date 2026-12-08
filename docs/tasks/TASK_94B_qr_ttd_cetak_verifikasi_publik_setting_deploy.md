# TASK_94B — QR Tanda Tangan di Cetak/PDF, Halaman Verifikasi Publik & Pengaturan Tanda Tangan di Halaman Setting + Auto-Deploy

## [Scope]
- `frontend/src/types/niatra.ts` — Perluasan `SignerInfoDto` (`signature_status`, `missing_signature`, `qr_token`, `qr_verify_url`) serta DTO `SignatureStatusType`, `SignatureStaffStatusItemDto`, `SignatureOverviewResponseDto`, `SignatureQrTokenRequestDto`, `SignatureQrTokenResponseDto`, dan `PublicSignatureVerifyResponseDto`.
- `frontend/src/utils/media.ts` — Pembaruan `resolveEffectiveSigner` untuk mempertahankan status QR terenkripsi & fallback Owner.
- `frontend/src/services/signatureService.ts` — Helper API `getSettingsSignatureOverview`, `issueSignatureQrToken`, `verifyPublicSignatureQr` (publik tanpa login), `resolveSignatureQrUrl`, `resolveSignatureVerifyRelativePath`, dan `ensureSignedQrSigner`.
- `frontend/src/components/A4FormalSignatureBlock.tsx` — Mengganti gambar tanda tangan mentah pada seluruh tampilan cetak A4 dengan QR Verifikasi Tanda Tangan Terenkripsi (`qrcode`), penanda Fallback Owner, serta peringatan `"Tanda Tangan Belum Diatur"` dengan tautan cepat ke Pengaturan bila kosong.
- `frontend/src/utils/a4ReceiptPdfBuilder.ts` — Mengganti raster TTD basah di `drawFormalSignatureSection` dengan QR vektor terenkripsi (`drawVectorQrCode`) + label Fallback Owner / alert TTD belum diatur across seluruh ekspor PDF A4 (kuitansi, perkiraan harga, POS, tagihan rutin, rekap piutang, dan rekap AI).
- `frontend/src/components/{CustomerReceivablePrintables,CustomerTransactionDetailModal,ReceiptA4ModernPrint,AiRecapA4Print}.tsx`, `frontend/src/components/invoices/{InvoiceA4PrintModal,PriceEstimatePrintModal}.tsx`, `frontend/src/pages/finance/InvoiceA4Page.tsx` — Menyertakan `docMeta` terstruktur untuk resolusi token QR otomatis pada seluruh cetakan.
- `frontend/src/components/SignatureQrSettingsCard.tsx`, `frontend/src/pages/settings/{SettingsProfilePage,SettingsTeamPage,SettingsHubPage}.tsx` — Kartu status tanda tangan Owner & Tim, konverter pratinjau TTD menjadi QR terenkripsi (`POST /api/v1/settings/signatures/qr-token`), serta tautan cepat pengujian halaman verifikasi publik.
- `frontend/src/pages/PublicSignatureVerifyPage.tsx` & `frontend/src/App.tsx` — Halaman publik `/verify-signature` tanpa login (Tema Biru Kolam, ramah HP) untuk memeriksa keaslian QR tanda tangan (`resmi`, `sah`, `terenkripsi`, detail penandatangan, usaha/outlet, dokumen, atau peringatan token tidak valid / `missing_signature`).

## [Check & Balance]
- Seluruh alur transaksi Kuitansi, Perkiraan Harga, Kasir POS, Tagihan Rutin, Piutang Pelanggan, Rekap AI, serta input gambar/unggah TTD basah di Setting Profil & Daftar Tim dipertahankan penuh tanpa mengubah kontrak endpoint lama.
- Warna UI dikunci pada **Tema Biru Kolam** (`Barlow`, `#0A6EBD`, `#063A5E`, `#2EC5E6`, `#E6F4FB`, `#FFFFFF`, `#0B2A3F`) tanpa mode gelap/emerald/neon.

## [Implementasi]
1. Menambahkan kontrak tipe & layanan QR tanda tangan di frontend termasuk pemanggilan publik `GET /api/public/signature/verify`.
2. Mengganti tampilan TTD mentah di `A4FormalSignatureBlock` dan `a4ReceiptPdfBuilder.ts` menjadi kode QR terenkripsi atau peringatan bila belum diatur.
3. Memasang `SignatureQrSettingsCard` di `SettingsProfilePage` & `SettingsTeamPage` agar Owner dan admin bisa memantau status TTD tim sekaligus menguji konversi QR.
4. Membuat `PublicSignatureVerifyPage` & mendaftarkan rute publik `/verify-signature` pada `App.tsx`.

## [Verifikasi Lokal]
- `cd F:\xampp\htdocs\niatra\frontend && npm run build` (`tsc -b && vite build`) -> `BUILD_EXIT=0`, `MAP_COUNT=0`, `HAS_VERSION=True`.
- Verifikasi tanpa daemon dev server (`uvicorn`/`vite`) berjalan di latar belakang.

## [Deploy]
- Memperbarui `docs/PROGRESS.md` untuk `TASK_94A` & `TASK_94B` (`SELESAI (Auto-Deploy)`).
- Commit seluruh perubahan `TASK_94A` & `TASK_94B`, lalu jalankan `git push origin main`.
