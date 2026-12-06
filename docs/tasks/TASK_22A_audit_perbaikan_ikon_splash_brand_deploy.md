# TASK_22A — Audit & Perbaiki Ikon Instalasi Android Kotlin, Splash Screen & Logo Fallback Huruf "N" (Termasuk Welcome/PHP/Web) Memakai `logo_tr_kecil.png` + Auto-Deploy

## [Scope]
- `docs/AUDIT_BRAND_LOGO_22A.md` — Laporan audit menyeluruh Android Kotlin (`app/src/main/...`), distributor `niatra.apk`, kode frontend web (`frontend/src/`), dan pemindaian file PHP/welcome di workspace.
- **Proyek Android Kotlin (`C:\Users\SERVER-MIDA-I\AndroidStudioProjects\niatra`):**
  - Menghapus resource ikon robot bawaan template (`res/drawable/ic_launcher_foreground.xml`, `ic_launcher_background.xml`, & aset sementara `ic_launcher_foreground_logo.png`).
  - Memasang aset resmi `res/drawable/logo_tr_kecil.png`, `res/drawable/niatra_launcher_bg.xml`, `res/drawable/niatra_launcher_fg.png` (`432x432` RGBA aman di zona tengah 64%), serta render `.webp` bersih di `res/mipmap-{mdpi,hdpi,xhdpi,xxhdpi,xxxhdpi}`.
  - Mengarahkan `res/mipmap-anydpi-v26/ic_launcher.xml` & `ic_launcher_round.xml` ke `@drawable/niatra_launcher_bg` + `@drawable/niatra_launcher_fg`.
  - Menambahkan `res/values-v31/themes.xml` (`windowSplashScreenBackground` `@color/blue_deep`, `windowSplashScreenAnimatedIcon` `@drawable/niatra_launcher_fg`, `windowSplashScreenIconBackgroundColor` `@color/white`) agar Android 12–16 system splash window langsung menampilkan logo Niatra.
  - Memastikan `SplashActivity.kt`, `WelcomeActivity.kt`, `MainActivity.kt`, & `NiatraLogoLoader.kt` bersih dari fallback huruf `"N"` serta menaikkan `versionCode = 2` (`versionName = "1.0.1"`) pada `app/build.gradle.kts`.
  - Membangun ulang APK lewat `.\gradlew.bat --no-daemon assembleDebug testDebugUnitTest` dan memverifikasi `OLD_ROBOT_COUNT = 0`.
- **Workspace Web (`f:\xampp\htdocs\niatra`):**
  - Menyalin APK hasil build terbaru ke `frontend/public/downloads/niatra.apk` (`13.943.700` bytes / `13,3 MB`) & menyelaraskan label ukuran APK di `frontend/src/pages/HomePage.tsx`.
  - Pemindaian `.php` & fallback logo `"N"` pada `frontend/src/` memastikan 0 file PHP tertinggal dan seluruh tampilan logo memakai `logo_tr_kecil.png` / `NiatraBrandMark` / `NiatraLogoLoader`.
- `docs/PROGRESS.md`.

## [Verifikasi Lokal]
- Android Kotlin: `.\gradlew.bat --no-daemon assembleDebug testDebugUnitTest` lulus 100%, isi `app-debug.apk` terverifikasi mengandung `niatra_launcher_fg.png`, `logo_tr_kecil.png`, & `mipmap-*` tanpa sisa vektor robot Android (`OLD_ROBOT_COUNT=0`).
- Web Frontend: `npm run build` (`tsc -b && vite build`) lulus 0 error, `MAP_COUNT=0`, `dist/version.json` & `dist/downloads/niatra.apk` tersedia.
- 0 background daemon aktif.

## [Deploy]
- `git add .`, `git commit`, dan `git push origin main`.
