# TASK_66A — Permintaan Izin Perangkat HP Beruntun (Waterfall) + Cek Status di Pengaturan Existing

- **Scope:**
  - `frontend/src/utils/androidBridge.ts`: `WATERFALL_PERMISSION_ORDER`, `runWaterfallDevicePermissions`, callback `onNiatraPermissionResult` native Android WebView, cek `bluetooth` & `gallery_storage` aman, serta pelacakan status onboarding awal (`hasShownInitialPermissionWaterfall` / `markInitialPermissionWaterfallDone`).
  - `frontend/src/components/DevicePermissionWaterfallPrompt.tsx`: Komponen onboarding non-blocking saat aplikasi pertama dimuat (melewati otomatis izin yang sudah aktif, meminta izin beruntun satu per satu GPS -> Kamera -> Galeri -> Mikrofon -> Bluetooth, tombol `Aktifkan Berurutan`, `Buka Setelan HP`, & `Nanti Saja` min-h `44px`).
  - `frontend/src/components/DevicePermissionsCard.tsx`: Ringkasan live status aktif vs belum diizinkan + pemicu ulang berurutan (`runWaterfallDevicePermissions`).
  - `frontend/src/pages/settings/SettingsHubPage.tsx`: Memasang `DevicePermissionsCard` pada halaman Pengaturan existing tanpa menambah rute/halaman baru (tetap ada pula di `AccountProfilePage.tsx`).
  - `frontend/src/App.tsx`: Memasang `<DevicePermissionWaterfallPrompt />`.
- **Check & Balance:** `BarcodeCameraScannerModal.tsx`, `GpsAddressCaptureButton.tsx`, `VoiceMicButton.tsx`, `AccountProfilePage.tsx` tetap memakai kontrak `ensureDevicePermissionBeforeFeature` & `DevicePermissionsCard` tanpa perubahan breaking.
- **Verifikasi:** `npm run build` (`tsc -b && vite build`, `sourcemap: false`, `dist/version.json`) & nol background daemon aktif.
- **Deploy:** Update `docs/PROGRESS.md`, `git add .`, commit, dan `git push origin main`.
