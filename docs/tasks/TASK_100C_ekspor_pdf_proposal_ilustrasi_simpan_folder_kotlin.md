# TASK_100C — Ekspor PDF Proposal Profesional & Modern (Data/Narasi AI Tersimpan, Gambar Ilustrasi & Simpan Folder / Android Kotlin)

## `[Scope]`
- **Frontend PDF Generator:** `frontend/src/utils/a4ReceiptPdfBuilder.ts`
  - Menambahkan `drawCircle(...)` pada `MinimalVectorPdfBuilder` untuk rendering ikon/node vektor.
  - Menambahkan `buildProposalA4PdfBlob(proposal, meta)` sebagai generator PDF A4 vektor murni khusus **Proposal & Penawaran** bertema Biru Kolam (`#0A6EBD`, `#063A5E`, `#2EC5E6`, `#EFF8FD`, `#FFFFFF`, `#0B2A3F`):
    - Kop outlet/vendor lengkap dengan logo ter-preload (`drawKopHeader` + `loadPdfLogoRaster`).
    - Hero box judul proposal, penerima (`recipient_company`, `recipient_name`, WhatsApp, outlet), & KPI total penawaran.
    - Kartu **Ilustrasi Solusi & Komposisi Penawaran**: diagram alur vektor 3 langkah (`Kebutuhan Jelas` -> `Paket Terpadu` -> `Hasil Terukur`), bar komposisi nilai **Barang vs Jasa**, dan teks `illustration_summary` hasil edit pengguna.
    - Blok narasi terstruktur **Kenapa**, **Bagaimana**, dan **Apa** (`why_text`, `how_text`, `what_text`), serta kotak **Alasan Rasional & Keuntungan Menerima Tawaran** (`acceptance_reasons`) yang bebas diedit.
    - Tabel rincian barang & jasa (`drawItemsTable`), total investasi & terbilang (`formatRupiah`), dan catatan penutup universal tersanitasi via `sanitizeUniversalFooterNote` (nol catatan spesifik ikan/DOA, nol label tanda tangan yang tidak diminta).
- **Bridge Simpan Folder (Browser & Android Kotlin):**
  - `frontend/src/utils/androidBridge.ts`: Menambahkan `DispatchPdfOptions` (`preferDirectDownload?: boolean`) pada `dispatchPdfToAndroidOrBrowser` & `savePdfDocumentWithFeedback` agar penyimpanan PDF Proposal di browser langsung terunduh ke folder Unduhan perangkat, serta menampilkan pesan lokasi folder yang jelas.
  - `C:\Users\SERVER-MIDA-I\AndroidStudioProjects\niatra\app\src\main\java\com\posyantekdes\niatra\bridge\NiatraBridge.kt`: Menambahkan metode `@JavascriptInterface` `saveOrOpenPdfBase64`, `savePdfBase64`, `savePdfToDownloads`, `saveFileBase64`, `downloadPdfFromUrl`, dan `openPdfUrl` untuk menyimpan PDF langsung ke folder `Download/Niatra/<filename>` (via `MediaStore.Downloads` di Android 10+ dan `Environment.DIRECTORY_DOWNLOADS` + `FileProvider` fallback di Android < 10) disertai toast lokasi simpan.
  - `C:\Users\SERVER-MIDA-I\AndroidStudioProjects\niatra\app\src\main\java\com\posyantekdes\niatra\MainActivity.kt`: Menambahkan `webView.setDownloadListener` untuk menangani unduhan file/PDF URL ke folder `Download/Niatra`.
  - Memperbarui binary `frontend/public/downloads/niatra.apk` dari hasil compile `assembleDebug`.
- **Halaman Editor Proposal:** `frontend/src/pages/proposals/ProposalsPage.tsx`
  - Menambahkan tombol **Ekspor / Simpan PDF** di header halaman (otomatis menyimpan draf kotor/baru sebelum ekspor atau fallback ke snapshot lokal bila offline) dan tombol **Simpan PDF** pada setiap kartu **Daftar Proposal Tersimpan** beserta banner notifikasi lokasi simpan PDF.

## `[Check & Balance]`
- Endpoint & UI `TASK_100A–100B` (`proposalService.ts`, auto-save, AI generator, auto-sync Master & Gudang outlet) tetap berjalan tanpa regresi.
- Generator PDF kuitansi/invoice/rekap/piutang/perkiraan harga yang ada di `a4ReceiptPdfBuilder.ts` tidak berubah perilakunya.
- Tidak menyisipkan teks spesifik ikan/DOA atau label TTD pada PDF Proposal.

## `[Verifikasi Lokal]`
- Android Kotlin (`C:\Users\SERVER-MIDA-I\AndroidStudioProjects\niatra`): `.\gradlew.bat testDebugUnitTest assembleDebug --no-daemon` lulus (`GRADLE_EXIT=0`, `APK_EXISTS=True`, `APK_SIZE=38246717`).
- Frontend (`F:\xampp\htdocs\niatra\frontend`): `npm run build` (`tsc -b && vite build`) lulus (`BUILD_EXIT=0`, `MAP_COUNT=0`, `HAS_VERSION=True`, `DAEMONS=0`).
