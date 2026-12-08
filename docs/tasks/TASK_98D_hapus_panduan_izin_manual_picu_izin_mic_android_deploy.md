# TASK_98D — Hapus Panduan Izin Manual Saat Klik Mic & Picu Izin Mikrofon Bawaan Android Secara Langsung + Auto-Deploy

## [Scope]
- `frontend/src/components/VoiceMicButton.tsx`:
  - Menghapus seluruh teks/instruksi setelan manual HP (`"Izin mikrofon belum dibuka. Aktifkan izin mikrofon di pengaturan HP/browser."`, pesan `Buka Setelan HP...`, serta tombol `"Buka Pengaturan Izin HP"` di bawah pesan error mic).
  - Mengganti pemblokiran pra-cek `ensureDevicePermissionBeforeFeature('microphone')` dengan pemanggilan langsung `requestDevicePermission('microphone')` yang memicu permintaan izin mikrofon bawaan Android (`NiatraBridge.requestPermission('microphone')`) maupun API mikrofon browser (`navigator.mediaDevices.getUserMedia` / `SpeechRecognition`) secara langsung tanpa memblokir terlebih dahulu.
  - Menyederhanakan seluruh error izin ditolak menjadi satu kalimat singkat ramah petani: `"Izin mikrofon belum diizinkan. Izinkan akses mikrofon agar bisa merekam suara."`
- `frontend/src/utils/androidBridge.ts`:
  - Mengubah `PERMISSION_META.microphone.guidance` dari instruksi setelan manual `"Buka Setelan HP -> Aplikasi -> Niatra -> Izin -> aktifkan Mikrofon untuk dikte suara."` menjadi `"Izin mikrofon belum diizinkan. Izinkan akses mikrofon agar bisa merekam suara."`

## [Check & Balance]
- Tidak mengubah kontrak API backend, fitur POS, Wizard Penjualan, Anti-Rugi 2%, tombol bulat merah `MIC` (`TASK_98C`), maupun mekanisme APK Kotlin yang sudah ada (`NiatraBridge` tetap kompatibel penuh tanpa perlu instal ulang APK).

## [Verifikasi Lokal]
- Pengecekan pencarian teks mengonfirmasi nol kemunculan `Buka Pengaturan Izin HP`, `Setelan HP`, atau `ensureDevicePermissionBeforeFeature` pada komponen mic/suara (`VoiceMicButton.tsx`).
- `Set-Location F:\xampp\htdocs\niatra\frontend; npm run build`: lulus (`BUILD_EXIT=0`, `MAP_COUNT=0`, `HAS_VERSION=True`, `492 modules transformed`, built in `7.85s`).

## [Deploy]
- Commit dan push ke `origin/main` untuk auto-deploy ke server via GitHub Actions.
