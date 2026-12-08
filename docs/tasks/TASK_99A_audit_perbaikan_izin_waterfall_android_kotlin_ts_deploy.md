# TASK_99A — Audit & Perbaikan Permintaan Izin Waterfall Bawaan Android (Kotlin + TypeScript) + Auto-Deploy

> Catatan Audit Workspace: Source code proyek Android Kotlin (`MainActivity.kt`, `AndroidManifest.xml`, `build.gradle`) berada di repositori native terpisah dan tidak berada di `F:\xampp\htdocs\niatra`. Perbaikan sisi web/TypeScript dikerjakan penuh di repositori ini, sementara temuan & perubahan spesifik untuk proyek Android Kotlin dicatat terstruktur di bawah agar dapat dikompilasi dan diinstal ulang ke APK/AAB.

## [1] Audit & Perubahan Spesifik untuk Proyek Android Kotlin (`AndroidManifest.xml` & `MainActivity.kt`)
1. **`AndroidManifest.xml` (Izin Sesuai SDK & Kebijakan Play Store):**
   - Lokasi/GPS: `ACCESS_FINE_LOCATION` dan `ACCESS_COARSE_LOCATION`.
   - Mikrofon/Suara: `RECORD_AUDIO`.
   - Kamera: `CAMERA`.
   - Galeri/Foto/Penyimpanan (tanpa melanggar scoped storage): `READ_MEDIA_IMAGES` (API 33+), `READ_EXTERNAL_STORAGE` dengan `android:maxSdkVersion="32"`, dan `WRITE_EXTERNAL_STORAGE` dengan `android:maxSdkVersion="28"`.
   - Bluetooth Printer Thermal: `BLUETOOTH_CONNECT` & `BLUETOOTH_SCAN` (`android:usesPermissionFlags="neverForLocation"` untuk API 31+), serta `BLUETOOTH` / `BLUETOOTH_ADMIN` dengan `android:maxSdkVersion="30"`.
   - Tandai `<uses-feature>` opsional (`android:required="false"`) untuk `camera`, `location.gps`, dan `microphone`.
2. **`MainActivity.kt` (Waterfall `RequestMultiplePermissions`, `NiatraBridge`, & `WebChromeClient`):**
   - Gunakan `ActivityResultContracts.RequestMultiplePermissions()` di `MainActivity.kt` untuk menjalankan permintaan izin bawaan Android secara berurutan/sekaligus saat aplikasi pertama kali dibuka maupun ketika `@JavascriptInterface fun requestAllPermissions()` / `requestPermission(key)` dipanggil.
   - Di `NiatraBridge.requestPermission(key)` & `requestAllPermissions()`: jangan langsung mengembalikan `true`/`false` sebelum hasil user selesai; kembalikan `"prompt"` lalu kirim callback hasil lewat `webView.evaluateJavascript("window.onNiatraPermissionResult && window.onNiatraPermissionResult(...)")` (atau `window.dispatchEvent(new CustomEvent('niatra:permission-result', { detail: ... }))`) setelah launcher Android selesai.
   - Di `checkAllPermissions()` / `checkPermissionStatus(key)`: kembalikan `"granted"` jika `PERMISSION_GRANTED`, dan bedakan `"prompt"` (belum pernah ditolak permanen) vs `"denied"` agar JS tidak salah menganggap izin yang belum pernah ditanya sebagai terkunci permanen.
   - Pada `WebChromeClient.onPermissionRequest(request: PermissionRequest)`: petakan `RESOURCE_AUDIO_CAPTURE` ke `Manifest.permission.RECORD_AUDIO` dan `RESOURCE_VIDEO_CAPTURE` ke `Manifest.permission.CAMERA`, minta runtime permission jika belum aktif, lalu panggil `request.grant(request.resources)` atau `request.deny()`.
   - Pada `WebChromeClient.onGeolocationPermissionsShowPrompt`: pastikan `ACCESS_FINE_LOCATION` sudah diminta/aktif sebelum memanggil `callback.invoke(origin, granted, false)`.

## [2] Perbaikan Komponen Izin Perangkat TypeScript (`frontend/src/`)
- `frontend/src/utils/androidBridge.ts`:
  - Memperbaiki bug di `runWaterfallDevicePermissions`: menyertakan item berstatus `'denied'` saat dipicu lewat tombol maupun mode Android hybrid (`includeDenied`), memanggil `window.NiatraBridge.requestAllPermissions()` terlebih dahulu bila tersedia (`preferNativeBatch`), dan baru menjalankan permintaan satu per satu hanya untuk izin yang masih belum aktif.
  - Memperbaiki bug di `requestDevicePermission`: nilai boolean `true` dari `NiatraBridge.requestPermission(key)` kini menunggu callback `onNiatraPermissionResult` / event `'niatra:permission-result'` (tidak langsung dianggap `'granted'` sebelum dialog OS dijawab), dan bila bridge mengembalikan `false` tetap melanjutkan fallback Web/WebView (`navigator.geolocation` / `getUserMedia`) sebelum menyimpulkan `'denied'`.
  - Memperbarui `ensureDevicePermissionBeforeFeature` agar tidak memblokir tombol fitur (GPS, Kamera) hanya karena cache status `'denied'`, serta meringkas `PERMISSION_META.*.guidance` menjadi bahasa Indonesia sehari-hari yang jelas dan ramah petani.
- `frontend/src/components/DevicePermissionWaterfallPrompt.tsx`:
  - Menjalankan waterfall otomatis awal meski status awal di Android APK terbaca `'denied'`, serta selalu menampilkan tombol **`Aktifkan Berurutan`** (`min-h-[44px]`) saat ada izin dengan status `'prompt'` atau `'denied'`.
- `frontend/src/components/DevicePermissionsCard.tsx`:
  - Tombol **`Aktifkan Semua Izin`** (`handleRequestAll`) kini memicu `runWaterfallDevicePermissions({ includeDenied: true, preferNativeBatch: true })` secara nyata untuk semua izin yang belum `'granted'`, dan menyembunyikan tombol **`Buka Setelan`** khusus untuk `microphone` (`TASK_98D`).

## [3] Verifikasi Lokal & Deploy
- `Set-Location F:\xampp\htdocs\niatra\frontend; npm run build`: lulus (`BUILD_EXIT=0`, `MAP_COUNT=0`, `HAS_VERSION=True`, `492 modules transformed`, built in `8.06s`).
- `manage_task(list)`: nol background daemon (`uvicorn`/`vite`) aktif.
- Commit dan push ke `origin/main` untuk auto-deploy frontend ke server online.
