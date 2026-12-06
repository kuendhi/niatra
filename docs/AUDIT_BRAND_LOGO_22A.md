# AUDIT_BRAND_LOGO_22A — Audit Ikon Launcher Android, Splash Screen & Logo Fallback Huruf "N"

Tanggal Audit: 6 Desember 2026 (`TASK_22A`)

## 1. Penyebab Ikon Aplikasi di HP & APK Masih Tampil Bawaan Android / Huruf "N"
1. **Installer APK (`frontend/public/downloads/niatra.apk`) masih memakai build lama (`05/12/2026 21:39:23`, `13.667.134` bytes, SHA-256 `ae0e3228...`):**
   - Hasil inspeksi arsip ZIP APK menunjukkan `niatra.apk` identik byte-per-byte dengan `app/build/outputs/apk/debug/app-debug.apk` lama sebelum `TASK_19B`, sehingga di dalamnya masih berisi ikon robot Android (`res/drawable/$ic_launcher_foreground__0.xml` + `ic_launcher_foreground.xml`) dan teks/badge fallback `"N"` lama pada Splash/Welcome.
2. **Sisa resource template Android robot di `C:\Users\SERVER-MIDA-I\AndroidStudioProjects\niatra\app\src\main\res\drawable\`:**
   - File bawaan template `ic_launcher_foreground.xml` (ikon robot Android hijau/putih) dan `ic_launcher_background.xml` masih tersimpan di `res/drawable/`.
3. **Konfigurasi Android 12+ System Splash Screen (`res/values-v31/themes.xml`) belum eksplisit:**
   - `Theme.Niatra.Splash` sebelumnya hanya mengatur `android:windowBackground` di `values/themes.xml` tanpa `values-v31/themes.xml` (`android:windowSplashScreenAnimatedIcon`), sehingga OS Android 12–16 dapat menampilkan ikon sistem fallback saat *cold launch* sebelum Compose `SplashActivity` selesai dimuat.
4. **Versi APK Android masih `versionCode = 1`:**
   - Pada HP yang sudah menginstal build lama, `versionCode` dinaikkan ke `2` (`versionName = "1.0.1"`) dan APK dibangun ulang dengan `assembleDebug` agar pembaruan ikon launcher & splash langsung menimpa cache launcher HP.

## 2. Hasil Pemindaian Fallback Logo Huruf "N" (Android Kotlin, Web, & PHP)
- **Android Kotlin (`C:\Users\SERVER-MIDA-I\AndroidStudioProjects\niatra\app\src\main\`):**
  - `SplashActivity.kt`: sudah memakai `NiatraAnimatedLogoLoader` (`R.drawable.logo_tr_kecil`) tanpa huruf `"N"`.
  - `WelcomeActivity.kt`: sudah memakai `NiatraBrandLogo` (`R.drawable.logo_tr_kecil`) pada kartu header selamat datang tanpa huruf `"N"`.
  - `MainActivity.kt`: sudah memakai `NiatraAnimatedLogoLoader` (overlay initial WebView load) & `R.drawable.logo_tr_kecil` (badge banner sinkronisasi/offline).
  - `NiatraLogoLoader.kt`: komponen tunggal gambar `R.drawable.logo_tr_kecil` dengan animasi GPU-friendly `graphicsLayer` Biru Kolam.
- **Web Frontend (`f:\xampp\htdocs\niatra\frontend\`):**
  - `index.html`: favicon, `apple-touch-icon`, dan pre-hydration splash `#niatra-boot-splash` memakai `%BASE_URL%logo_tr_kecil.png`.
  - `HomePage.tsx`, `LoginPage.tsx`, `MarketplacePage.tsx`, `LegalDocumentPage.tsx`, `AppShell.tsx`, `ProtectedRoute.tsx`, `CardLoadingSkeleton.tsx`, & `TransactionImagePicker.tsx`: seluruhnya memakai `NiatraBrandMark` / `NiatraLogoLoader` berbasis `logo-niatra.png` (`logo_tr_kecil.png`). Tidak ditemukan fallback logo huruf `"N"`.
  - Catatan non-logo: inisial avatar user pribadi `getAccountInitials()` di `AppShell.tsx` & `AccountProfilePage.tsx` serta monogram kop vendor per-tenant di `AiRecapA4Print.tsx` adalah inisial nama akun/toko pengguna (bukan logo aplikasi Niatra).
- **File PHP / Template di Workspace (`f:\xampp\htdocs\niatra\`):**
  - Hasil pemindaian rekursif: **0 file `.php`** di dalam repo `f:\xampp\htdocs\niatra\` (seluruh tampilan web disajikan dari Vite SPA `frontend/index.html` + React).
