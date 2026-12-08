# TASK_99B — Terapkan Izin Waterfall Bawaan Android di Proyek Kotlin (`C:\Users\SERVER-MIDA-I\AndroidStudioProjects\niatra`) & Build APK + Auto-Deploy

## [Scope]
- Proyek Android Kotlin (`C:\Users\SERVER-MIDA-I\AndroidStudioProjects\niatra`):
  - `app/src/main/AndroidManifest.xml`: menambahkan `READ_MEDIA_VISUAL_USER_SELECTED` (Android 14+ Photo Picker), `WRITE_EXTERNAL_STORAGE` dengan `android:maxSdkVersion="28"` (kompatibilitas Android 7–9), `<uses-feature android:name="android.hardware.microphone" android:required="false" />`, dan query `android.speech.RecognitionService`.
  - `app/src/main/java/com/posyantekdes/niatra/util/OnboardingPrefs.kt`: pelacakan `markPermissionsAsked` & `hasAnyPermissionBeenAsked` agar Kotlin membedakan izin yang belum pernah ditanya (`"prompt"`) dari yang benar-benar terkunci permanen (`"denied"`).
  - `app/src/main/java/com/posyantekdes/niatra/permissions/WaterfallPermissionManager.kt`: mendukung `READ_MEDIA_VISUAL_USER_SELECTED` (`requireAnyOneOnly = true`) pada Android 14+ (`UPSIDE_DOWN_CAKE`) serta mencatat izin yang sudah pernah diluncurkan ke `OnboardingPrefs`.
  - `app/src/main/java/com/posyantekdes/niatra/WelcomeActivity.kt`: auto-start `WaterfallPermissionManager.start()` satu kali saat layar Welcome terbuka sehingga petani langsung disambut dialog izin berurutan tanpa harus mencari tombol terlebih dahulu (tombol tetap tersedia).
  - `app/src/main/java/com/posyantekdes/niatra/bridge/NiatraBridge.kt`: menambahkan `@JavascriptInterface checkPermissionStatus`, `checkAllPermissions`, `requestPermission`, `requestAllPermissions`, `openAppSettings`, dan dispatcher `dispatchPermissionResult` (`window.onNiatraPermissionResult` + `CustomEvent('niatra:permission-result')`).
  - `app/src/main/java/com/posyantekdes/niatra/MainActivity.kt`:
    - Menghubungkan 3 launcher `RequestMultiplePermissions`: `bridgePermissionLauncher` (permintaan satu per satu maupun waterfall berurutan `gps -> camera -> gallery_storage -> microphone -> bluetooth`), `webPermissionLauncher` (`WebChromeClient.onPermissionRequest` untuk `RECORD_AUDIO` / `CAMERA` WebView), dan `webGeoPermissionLauncher` (`WebChromeClient.onGeolocationPermissionsShowPrompt` untuk GPS WebView).
    - Menambahkan cleanup aman di `onDestroy()` agar tidak ada callback WebView menggantung.
- Proyek Web (`F:\xampp\htdocs\niatra`):
  - `frontend/src/utils/androidBridge.ts`: menaikkan timeout tunggu callback native menjadi `20000ms` (tunggal) & `45000ms` (waterfall batch) dan langsung membatalkan waiter bila bridge mengembalikan `"granted"`.
  - `frontend/public/downloads/niatra.apk`: diperbarui dengan hasil build `app-debug.apk` terbaru (`38,217,145` bytes).

## [Check & Balance]
- Tidak mengubah paket/UI Web, endpoint backend SAK/POS/Anti-Rugi 2%, printer thermal Bluetooth, QRIS, maupun alur OfflineSyncQueue.
- Seluruh `uses-permission` Android 10–16 mematuhi batasan Play Store (`maxSdkVersion`, `neverForLocation`, `READ_MEDIA_VISUAL_USER_SELECTED`).

## [Verifikasi Lokal]
- `Set-Location C:\Users\SERVER-MIDA-I\AndroidStudioProjects\niatra; .\gradlew.bat testDebugUnitTest assembleDebug --no-daemon`: `BUILD SUCCESSFUL in 1m 37s` (`GRADLE_EXIT=0`), `app-debug.apk` (`38,217,145` bytes) terbentuk dan seluruh unit test lulus tanpa meninggalkan Gradle daemon.
- `Set-Location F:\xampp\htdocs\niatra\frontend; npm run build`: lulus (`BUILD_EXIT=0`, `MAP_COUNT=0`, `HAS_VERSION=True`).
- `manage_task(list)`: nol background daemon aktif.

## [Deploy]
- Commit dan push ke `origin/main` untuk auto-deploy frontend + APK terbaru ke server.
