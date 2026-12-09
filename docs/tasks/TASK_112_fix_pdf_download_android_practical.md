# TASK_112 — Perbaiki Gagal Download PDF di Halaman /app/finance/practical Pada Aplikasi Android Kotlin

## [Scope]
- `frontend/src/utils/androidBridge.ts`
- `frontend/src/pages/finance/PracticalFinancePage.tsx`
- `C:\Users\SERVER-MIDA-I\AndroidStudioProjects\niatra\app\src\main\java\com\posyantekdes\niatra\bridge\NiatraBridge.kt`
- `frontend/public/downloads/niatra.apk`
- `backend/tests/verify_task_112.py`
- `docs/PROGRESS.md`

## [Check & Balance]
- Mempertahankan seluruh alur ekspor PDF browser (`window.open` / `<a download>`), laporan keuangan SAK, POS, Kuitansi, Proposal, Kartu Stok, & isolasi `tenant_id` backend `/api/v1/reports/practical/export-pdf`.
- Memastikan kompatibilitas ke belakang dengan APK terpasang maupun APK baru (`resolveBase64AndFilename` di Kotlin + pemanggilan 2-arg `(b64, filename)` yang persis di `androidBridge.ts`).

## [Implementasi]
1. **Perbaikan Akar Masalah Argumen Bridge (`androidBridge.ts`):**
   - Menyelaraskan `Window.NiatraBridge` dan `dispatchPdfToAndroidOrBrowser()` agar memanggil `saveOrOpenPdfBase64(b64, filename)`, `savePdfToDownloads(b64, filename)`, `savePdfBase64(b64, filename)` dengan urutan tepat `(base64Data, filename)` 2 argumen (sebelumnya terbalik `(filename, b64, 'application/pdf')` 3 argumen sehingga ditolak `@JavascriptInterface` Kotlin dan jatuh ke `DownloadManager` tanpa cookie -> `"Download gagal"`).
   - Memberikan error bahasa Indonesia yang jelas apabila penyimpanan native gagal alih-alih jatuh ke link `blob:` / URL tanpa auth di WebView.
2. **Penguatan Bridge Simpan PDF & Cookie DownloadManager Kotlin (`NiatraBridge.kt`):**
   - Menambahkan `resolveBase64AndFilename`, sanitasi spasi Base64 + `URL_SAFE` fallback, dan fallback penyimpanan MediaStore `Download/Niatra` -> `Download` -> `filesDir/exports` pada `saveBinaryBase64ToFolder()`.
   - Menyematkan `CookieManager.getInstance().getCookie(...)` dan `User-Agent` pada `enqueueDownloadFromUrl()` (`DownloadManager.Request`) agar unduhan URL terautentikasi tidak ditolak `401`.
3. **Umpan Balik Ramah Petani (`PracticalFinancePage.tsx`):**
   - Memperbarui pesan toast menjadi *"PDF Laporan Praktis berhasil disimpan ke folder Download/Niatra di HP."* saat tersimpan via bridge Android.

## [Verifikasi Lokal]
- Android Kotlin: `.\gradlew.bat testDebugUnitTest assembleDebug --no-daemon` lulus & menyalin APK terbaru ke `frontend/public/downloads/niatra.apk`.
- Backend: `BINOP_OR=0` & `backend/tests/verify_task_112.py` memverifikasi `/api/v1/reports/practical` & `/api/v1/reports/practical/export-pdf` (`%PDF-`, `Decimal(18,2)`, RBAC, isolasi `tenant_id`).
- Frontend: `npm run build` (`BUILD_EXIT=0`, `MAP_COUNT=0`, `HAS_VERSION=True`, `DAEMONS=0`).

## [Deploy]
- Memperbarui `docs/PROGRESS.md` lalu `git add .`, `git commit -m "fix(android-pdf-download): resolve failed PDF download from /app/finance/practical in Android Kotlin WebView (TASK_112)"`, dan `git push origin main`.
