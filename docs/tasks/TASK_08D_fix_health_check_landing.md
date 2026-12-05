# TASK_08D — Fix Status Koneksi Terputus di Landing Page (Health-Check Subpath & Produksi) + Auto-Deploy

## [Scope]
- `backend/app/controllers/health_controller.py` (`/api/v1/health`, `/health`, & `/api/health`, strict Python 3.9 `Dict[str, str]`)
- `backend/app/core/config.py` (`CORS_ORIGINS` mencakup `https://nuhago.id` & localhost XAMPP/Vite)
- `frontend/src/pages/HomePage.tsx` (gunakan `apiRequest('/v1/health')`, timeout `8000ms` + 1x retry `1500ms`, indikator produksi `Sistem Aktif` biru kolam `#0A6EBD`, tanpa string backend lokal)
- `docs/PROGRESS.md`

## [Check & Balance]
- `GET /api/health` tetap memverifikasi `SELECT 1` database MySQL untuk kompatibilitas `verify_task_02.py`.
- Fitur login, penawaran APK Beta (`TASK_06G`), POS, Keuangan SAK, & Invoice A4 (`TASK_08`) tidak boleh rusak.

## [Implementasi]
1. Tambahkan `GET /api/v1/health` dan `GET /health` super ringan (`{"status": "ok", "service": "niatra", "app": "Niatra"}`) di `health_controller.py` sambil mempertahankan `GET /api/health`, serta pastikan typing Python 3.9 `Dict[str, str]`.
2. Perbarui `HomePage.tsx` agar memanggil `/v1/health` melalui `apiRequest` (otomatis menjadi `/niatra/api/v1/health`), memakai `AbortController` `8000ms` + retry otomatis 1x jeda `1500ms`, serta menampilkan badge `Sistem Aktif` (`#0A6EBD`), status memuat tenang *"Menghubungkan layanan..."*, dan pesan ramah *"Layanan sedang disiapkan, coba muat ulang sebentar lagi"* + tombol **Coba Lagi** saat gagal.

## [Verifikasi Lokal & Deploy]
- Cek sintaks Python 3.9 (`py_compile` + 0 `|`), uji `GET /api/v1/health`, `GET /api/health`, dan `GET /health` HTTP `200`.
- `npm run build` bebas error & `sourcemap: false`, cek 0 string `"backend lokal"` maupun `"localhost:8000"` di `frontend/dist/assets/*.js`.
- Uji Landing Page di browser `375px` & `1280px` -> badge `Sistem Aktif` biru kolam tampil, console/network bersih error 404/500, banner APK Beta tetap berjalan normal.
- Update `docs/PROGRESS.md` & `git push origin main`.
