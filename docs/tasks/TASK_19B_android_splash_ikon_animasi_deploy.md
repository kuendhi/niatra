# TASK_19B — Terapkan `logo_tr_kecil.png` ke Splash Screen, Seluruh Animasi & Ikon Instalasi Aplikasi Android Kotlin (+ Sinkronisasi Web) + Auto-Deploy

## [Scope]
1. **Proyek Android Kotlin (`C:\Users\SERVER-MIDA-I\AndroidStudioProjects\niatra`):**
   - `app/src/main/res/drawable/logo_tr_kecil.png` (aset logo resmi `1938x785` dari `C:\Users\SERVER-MIDA-I\OneDrive\Design\Website\Niatra\bahan\logo_tr_kecil.png`).
   - `app/src/main/res/drawable/ic_launcher_foreground_logo.png` (`432x432` RGBA aman di zona tengah 62% agar tidak terpotong/gepeng) & `ic_launcher_background.xml` (Biru Kolam `#FFFFFF` + `#E6F4FB`).
   - `app/src/main/res/mipmap-anydpi-v26/ic_launcher.xml` & `ic_launcher_round.xml`, serta `.webp` launcher icon lengkap `mipmap-mdpi` s.d. `mipmap-xxxhdpi` (`ic_launcher.webp`, `ic_launcher_round.webp`).
   - `app/src/main/java/com/posyantekdes/niatra/ui/components/NiatraLogoLoader.kt` (`NiatraBrandLogo` + `NiatraAnimatedLogoLoader`, GPU `graphicsLayer`, Biru Kolam `#063A5E` / `#0A6EBD` / `#2EC5E6`, patuh `ANIMATOR_DURATION_SCALE`).
   - `SplashActivity.kt`, `WelcomeActivity.kt`, dan `MainActivity.kt` (splash screen, onboarding hero logo, overlay loading awal WebView, dan badge banner sync/offline).
2. **Proyek Web Repo (`f:\xampp\htdocs\niatra`):**
   - `frontend/index.html` — Splash pre-hydration murni HTML/CSS Tema Biru Kolam berlogo `logo_tr_kecil.png` + `prefers-reduced-motion: reduce`.
   - `frontend/src/components/TransactionImagePicker.tsx` — Mengganti spinner generik menjadi `<NiatraLogoLoader size="xs" label="Memproses & mengecilkan gambar..." />`.
   - `docs/PROGRESS.md` & `docs/tasks/TASK_19B_android_splash_ikon_animasi_deploy.md`.

## [Check & Balance]
- Tidak menimpa `frontend/public/downloads/niatra.apk` secara sembarangan dengan APK debug/unsigned.
- Tidak mengubah kontrak API backend, skema database, maupun fitur halaman operasional yang sudah berjalan.
- Memastikan seluruh animasi menggunakan transformasi ringan (`graphicsLayer` di Compose, `transform`/`opacity` di CSS) serta menghormati preferensi reduced-motion.

## [Verifikasi Lokal]
- Android Kotlin: `.\gradlew.bat --no-daemon compileDebugKotlin testDebugUnitTest` lulus tanpa daemon tertinggal.
- Frontend Web: `npm run build` (`tsc -b && vite build`), cek `MAP_COUNT=0` & `dist/version.json`.

## [Deploy]
- `git status --short`, `git add .`, `git commit`, dan `git push origin main` pada repo `f:\xampp\htdocs\niatra`.
