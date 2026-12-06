# TASK_17A — Audit Menyeluruh Form Keterangan & Alamat, Mic Suara Anti-Echo/Anti-Auto-Stop + Kotlin & Capture GPS

## [Scope]
- `docs/AUDIT_MIC_GPS_17.md` — Peta audit menyeluruh 32 field di `frontend/src/pages/` & `frontend/src/components/` (`22` field catatan/keterangan suara + `10` field alamat GPS beserta 1 referensi tampilan).
- `frontend/src/utils/androidBridge.ts` — Kontrak native Kotlin Android (`Window.NiatraBridge`) untuk `SpeechRecognizer` & GPS Location (`FusedLocationProviderClient` / `Geocoder`) beserta DOM event (`niatra:speech-result`, `niatra:speech-error`, `niatra:speech-state`, `niatra:gps-result`) dan helper callback/promise aman.
- `frontend/src/components/VoiceMicButton.tsx` — Komponen tombol Mic Suara Biru Kolam (`min-h-[44px]`), anti-echo/overlap (`mergeSpokenChunk` + dedup 2,5 detik + seq tracking), anti-auto-stop (~5 detik Chrome pause auto-restart hingga 20 siklus hening), indikator mendengarkan live, & tombol Stop eksplisit.
- `frontend/src/components/GpsAddressCaptureButton.tsx` — Komponen tombol Ambil Alamat GPS (`min-h-[44px]`), prioritas jembatan Android Kotlin + fallback Web `navigator.geolocation` (high/low accuracy) + reverse geocode online opsional non-blocking + penggabungan non-destruktif terhadap teks alamat petani yang sudah diketik.
- `docs/PROGRESS.md` — Pencatatan penyelesaian `TASK_17A` dan daftar file aktif baru.

## [Check & Balance]
- Memeriksa `GEMINI.md`, `docs/THEME_BIRU_KOLAM.md`, `docs/PROGRESS.md`, `backend/app/middlewares/security.py`, `frontend/public/.htaccess`, dan seluruh folder `frontend/src/pages/` & `frontend/src/components/`.
- Mengonfirmasi tidak ada folder native Android Kotlin (`.kt`/`.gradle`) di dalam workspace ini, sehingga integrasi Kotlin dibangun melalui kontrak jembatan aman `Window.NiatraBridge` lengkap dengan fallback penuh browser HP/Chrome/desktop.
- Tidak mengubah form/halaman transaksi existing di luar ruang lingkup `TASK_17A` (pemasangan massal dikerjakan di `TASK_17B.md`).

## [Implementasi]
1. Audit seluruh `<textarea>`, field catatan/keterangan/alasan/deskripsi, dan field alamat ke `docs/AUDIT_MIC_GPS_17.md`.
2. Tambah kontrak & helper Speech + GPS di `frontend/src/utils/androidBridge.ts`.
3. Buat komponen `VoiceMicButton.tsx` & `GpsAddressCaptureButton.tsx` sesuai standar `THEME_BIRU_KOLAM.md` dan `Petani Simple First`.
4. Verifikasi TypeScript & production bundle (`npm run build`, `MAP_COUNT=0`, `dist/version.json`).

## [Verifikasi Lokal]
- `cd f:\xampp\htdocs\niatra\frontend && npm run build` (`tsc -b && vite build`) lulus 0 error.
- Cek `dist/assets/*.map` = `0` dan `dist/version.json` tersedia.
- Pastikan 0 proses daemon latar belakang aktif.
