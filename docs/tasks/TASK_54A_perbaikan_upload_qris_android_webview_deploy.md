# TASK_54A — Diagnosa, Mitigasi & Perbaikan Upload Gambar QRIS di Aplikasi Android (WebView) & Pengaturan Pembayaran QRIS / Bank Transfer

## [Scope]
- **Diagnosa Akar Masalah:**
  1. `<input type="file" accept="image/jpeg,image/png,image/webp" />` membatasi pemilih galeri/screenshot Android WebView (`onShowFileChooser`) dan mengirim `File` mentah `content://` berukuran besar (`> 10 MB`) tanpa buffering memori/kompresi kanvas, sehingga `fetch(FormData)` pada WebView Android rentan gagal baca stream/timeout.
  2. Backend `media_service.py` memakai `ALLOWED_IMAGE_FORMATS = {"JPEG", "PNG", "WEBP"}` yang menolak foto kamera Android berformat `MPO` (JPEG multi-frame valid), membatasi mentah 10 MB & output `< 150 KB` yang terlalu sempit untuk QR high-DPI, serta belum memiliki fallback endpoint base64 tervalidasi saat multipart WebView bermasalah.
  3. `SettingsPaymentPage.tsx` belum menyinkronkan `refreshUser()` pasca-upload QRIS dan tombol sentuhnya masih `min-h-[38px]`.
- **Backend (`Python 3.9` strict):**
  - `backend/app/services/media_service.py`: dukungan aman magic-bytes + Pillow `verify()` untuk `"JPEG"`, `"MPO"`, `"PNG"`, `"WEBP"`, `"BMP"`, `"GIF"`, sanitasi mode warna non-RGB (`16-bit`/`I`/`CMYK`), `validate_and_save_qris_webp()` (maks mentah `20 MB`, hasil WebP tajam `<= 200 KB` per tenant), dan `save_qris_base64()`.
  - `backend/app/schemas/settings_schema.py`: `QrisBase64UploadRequest`.
  - `backend/app/controllers/settings_controller.py`: pembaruan `POST /api/v1/settings/qris`, endpoint fallback aman `POST /api/v1/settings/qris/fallback` (JWT + CSRF + Tenant Guard + RBAC + AuditLog), serta pesan error ramah petani.
- **Frontend:**
  - `frontend/src/utils/qrisUpload.ts`: `uploadQrisImageWithMitigation()` — eager `arrayBuffer`/`FileReader` buffer untuk `content://` URI WebView, `<canvas>` pre-encoding WebP/JPEG tajam `<= 190 KB` (sisi maks `1080px`), kirim ke `/v1/settings/qris` dengan fallback otomatis ke `/v1/settings/qris/fallback`, plus pesan error ramah petani.
  - `frontend/src/pages/settings/SettingsProfilePage.tsx`, `frontend/src/pages/settings/SettingsPaymentPage.tsx`, `frontend/src/components/settings/ProfileSettingsTab.tsx`, & `frontend/src/components/settings/PaymentCashSettingsTab.tsx`: `accept="image/*"`, tombol `min-h-[44px]`, & sinkron `refreshUser()`.

## [Check & Balance]
- Tidak merusak upload Logo Farm, Foto Koi, Avatar Profil, maupun `TransactionImagePicker` existing, serta menjaga keamanan penuh anti-SVG/script/spoof + isolasi `tenant_id`.

## [Verifikasi Lokal]
- Cek Python 3.9 strict (`Optional[...]`, nol union `|`) & `py_compile`.
- Jalankan `backend/tests/verify_task_54a.py` + regresi `verify_task_51a.py` & `verify_task_53a.py`.
- Jalankan `npm run build` di `frontend/` (`tsc -b && vite build`, `MAP_COUNT=0`, `dist/version.json`).

## [Deploy]
- Pastikan 0 daemon aktif, perbarui `docs/PROGRESS.md`, lalu commit & push `origin main`.
