# TASK_54B — Perbaikan Akses & Baca File Gambar QRIS di Android WebView pada Pengaturan Pembayaran QRIS & Bank Transfer

## [Scope]
- `frontend/src/utils/qrisUpload.ts`
- `frontend/src/pages/settings/SettingsPaymentPage.tsx`
- `frontend/src/pages/settings/SettingsProfilePage.tsx`
- `frontend/src/components/settings/PaymentCashSettingsTab.tsx`
- `frontend/src/components/settings/ProfileSettingsTab.tsx`
- `backend/app/services/media_service.py`
- `backend/tests/verify_task_54a.py`

## [Check & Balance]
- Workspace `F:\xampp\htdocs\niatra` tidak menyimpan proyek Android Kotlin (`.kt`); aplikasi web berkomunikasi melalui kontrak `<input type="file">` WebView standar dan jembatan JS `androidBridge.ts`.
- Temuan diagnosa penyebab error *"Perangkat menolak akses baca file gambar. Pastikan foto QRIS sudah tersimpan di memori HP."*:
  1. `materializeFileBlob()` sebelumnya mewajibkan `file.arrayBuffer()` / `FileReader.readAsArrayBuffer(file)` berhasil sebelum mencoba dekode `<canvas>` atau mengunggah langsung via `FormData`. Pada sejumlah Android WebView (`content://` provider dari galeri/file manager tertentu), pembacaan byte JS (`FileReader`) ditolak sementara dekode `<img>`/`createImageBitmap` atau stream `FormData` native Chromium masih bisa berjalan.
  2. Keempat handler QRIS (`SettingsPaymentPage.tsx`, `SettingsProfilePage.tsx`, `PaymentCashSettingsTab.tsx`, `ProfileSettingsTab.tsx`) mengosongkan `event.target.value = ''` secara sinkron *sebelum* proses baca file asinkron berjalan, yang pada beberapa engine WebView memutus handle `File` yang baru dipilih.
  3. Atribut `accept` disempurnakan ke `image/png,image/jpeg,image/webp,image/*` agar tidak memblokir galeri/penyimpanan lokal HP.

## [Implementasi]
1. **Mitigasi Non-Blocking Read & Fallback Lengkap (`qrisUpload.ts`):**
   - Ubah pembacaan byte (`arrayBuffer` / `FileReader` / `Response(file)` / `slice`) menjadi non-fatal; jika gagal, lanjut ke dekode `createImageBitmap(file)` / `URL.createObjectURL(file)` (`<img>` + `<canvas>` latar putih `#FFFFFF` + WebP/JPEG/PNG), dan jika dekode juga gagal tetap coba unggah stream `FormData` langsung ke `POST /api/v1/settings/qris`.
   - Pertahankan fallback JSON Base64 ke `POST /api/v1/settings/qris/fallback` (termasuk pengenalan MIME dari magic bytes bila `file.type` kosong dari WebView Android).
   - Tampilkan pesan bahasa Indonesia ramah petani yang jelas & memandu solusi (pastikan gambar tersimpan di memori/galeri HP & izin foto/penyimpanan aplikasi aktif) tanpa mengunci percobaan ulang.
2. **Pemilih File Ramah Android (`SettingsPaymentPage`, `SettingsProfilePage`, `PaymentCashSettingsTab`, `ProfileSettingsTab`):**
   - Gunakan `accept="image/png,image/jpeg,image/webp,image/*"` pada seluruh `<input type="file">` QRIS.
   - Pindahkan reset `inputEl.value = ''` ke blok `finally` setelah proses unggah selesai.
   - Pertahankan area sentuh tombol `min-h-[44px]` & Tema Biru Kolam.
3. **Backend Resilience (`media_service.py`):**
   - Terima header `data:image/mpo` dan `data:application/octet-stream` pada `save_qris_base64` (tetap divalidasi ketat via magic bytes Pillow + penolakan HTML/SVG/PDF & re-encode WebP berlatar putih `<= 200 KB`).
   - Pastikan Python 3.9 strict (`Optional[...]`, tanpa `|`), JWT + CSRF, RBAC, dan isolasi `tenant_id`.

## [Verifikasi Lokal]
- `py_compile` & AST Python 3.9 check pada file backend termodifikasi (`0` pelanggaran).
- Tambah kasus uji `application/octet-stream` + spoof check pada `backend/tests/verify_task_54a.py` dan jalankan bersama `verify_task_51a.py` & `verify_task_53a.py`.
- `npm run build` di `frontend/` (`tsc -b && vite build`, `MAP_COUNT=0`, `dist/version.json`).

## [Deploy]
- Update `docs/PROGRESS.md`, `git add .`, `git commit`, `git push origin main`.
