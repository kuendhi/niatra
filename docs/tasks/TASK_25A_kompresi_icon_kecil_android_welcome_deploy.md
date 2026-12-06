# TASK_25A — Kompresi `icon_kecil` (< 100 KB) & Pasang sebagai Ikon Installer Android, Welcome Display Screen, Animasi & Ikon Utama + Auto-Deploy

## 1. [Scope] Target File Baru & Perubahan
- **Kompresi & Aset `icon_kecil` (< 100 KB):**
  - Sumber `C:\Users\SERVER-MIDA-I\OneDrive\Design\Website\Niatra\bahan\icon_kecil.png` (`2752x1536`, `756.830` byte) dibersihkan dari latar putih & watermark pojok kanan bawah, di-crop rapat, disusun persegi `512x512` RGBA, dan dikompresi lossless-palet via Pillow ke **`11.107` byte (`10,8 KB` < 100 KB)**.
  - Disalin ke `frontend/src/assets/icon-kecil.png`, `frontend/public/icon_kecil.png`, serta `C:\Users\SERVER-MIDA-I\AndroidStudioProjects\niatra\app\src\main\res\drawable\icon_kecil.png`.
- **Android Kotlin (`C:\Users\SERVER-MIDA-I\AndroidStudioProjects\niatra`):**
  - `app/src/main/res/drawable/niatra_launcher_fg.png` (`6.672` byte safe-zone foreground untuk Adaptive Icon & Android 12+ `windowSplashScreenAnimatedIcon`) dan seluruh `res/mipmap-{mdpi,hdpi,xhdpi,xxhdpi,xxxhdpi}/ic_launcher*.webp`.
  - `NiatraLogoLoader.kt`: `NiatraBrandLogo` (Welcome Display Screen) dan `NiatraAnimatedLogoLoader` (Splash, MainActivity overlay) memakai `R.drawable.icon_kecil`.
  - `WelcomeActivity.kt`, `MainActivity.kt` (banner badge), dan `app/build.gradle.kts` (`versionCode = 3`, `versionName = "1.0.2"`).
- **Frontend Web (`frontend/`):**
  - `frontend/index.html`: favicon, `apple-touch-icon`, dan pre-hydration `#niatra-boot-splash` memakai `%BASE_URL%icon_kecil.png`.
  - `frontend/src/components/NiatraLogoLoader.tsx`: ekspor `NIATRA_ICON_LOGO`, gunakan `icon-kecil.png` pada `NiatraLogoLoader` (seluruh animasi loading/sync) dan `NiatraBrandMark`.
  - `frontend/src/components/AppShell.tsx`, `HomePage.tsx`, `LoginPage.tsx`, `MarketplacePage.tsx`, `LegalDocumentPage.tsx`: tampilkan `icon-kecil.png` proporsional di welcome display screen, login, header/sidebar, & halaman publik.
  - `frontend/public/downloads/niatra.apk`: APK terbaru hasil build `assembleDebug`.

## 2. [Check & Balance] Zero-Regression
- Tema Biru Kolam (`Barlow`, `#0A6EBD`, `#063A5E`, `#2EC5E6`, `#E6F4FB`, `#FFFFFF`) tetap utuh.
- Alur login online/offline, room database Android, bridge WebView, serta isolasi `tenant_id` tidak diubah.

## 3. [Verifikasi & Deploy]
- Cek ukuran aset `icon_kecil.png` `< 102.400` byte (`11.107` byte = `10,8 KB`).
- Jalankan `.\gradlew.bat --no-daemon assembleDebug testDebugUnitTest` di proyek Android Kotlin & salin APK ke `frontend/public/downloads/niatra.apk`.
- Jalankan `npm run build` di `frontend/` (`tsc -b && vite build`, `MAP_COUNT=0`, `dist/version.json`).
- Perbarui `docs/PROGRESS.md` & push ke `origin main`.
