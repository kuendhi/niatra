# TASK_125_SUPERADMIN_LOG_AKTIVITAS_PER_OWNER — Log Aktivitas Per Owner Akun di Dashboard Super Admin

## [Scope]
- Backend baru: `backend/app/services/superadmin_activity_service.py` (query periode, newest-first, sanitasi, ringkasan manusiawi), schema `SuperAdminActivityLogResponse/ItemResponse` di `backend/app/schemas/superadmin_schema.py`, endpoint `GET /api/superadmin/activity-log` di `backend/app/controllers/superadmin_controller.py`.
- Frontend: client `fetchSuperAdminActivityLog` di `frontend/src/services/superadminPackageService.ts`, panel baru `frontend/src/components/SuperAdminActivityLogPanel.tsx`, dipasang di `frontend/src/pages/SuperAdminPage.tsx` (Dashboard Super Admin, di bawah daftar vendor).
- Test: `backend/tests/verify_task_125.py` (baru). Docs: file ini + `docs/PROGRESS.md`.

## [Check & Balance] — Audit Existing
- Sumber data sudah ada dan lengkap: tabel `audit_logs` immutable (`tenant_id`, `user_id` aktor, `action`, `entity_type`, `before_data`/`after_data` JSON, `ip_address`, `created_at`) dicatat `log_audit()` di seluruh aksi penting (login, POS, invoice, keuangan, pengaturan, tindakan Super Admin). Tidak perlu tabel/pencatatan baru dan tidak ada perubahan perilaku pencatatan lama.
- Endpoint lama Super Admin tidak menyediakan daftar aktivitas: satu-satunya jalur adalah query DB manual. Endpoint baru bersifat aditif (GET, khusus `require_roles("superadmin")`) sehingga kontrak lama tidak berubah.

## [Implementasi]
1. Backend `GET /api/superadmin/activity-log?period=day|today|month|1m|30d|quarter|3m|90d&tenant_public_id=&page=&page_size=`:
   - Periode: `day` = hari ini WIB (mulai 00:00 WIB); `month` = 30 hari bergulir; `quarter` = 90 hari bergulir. Alias dinormalisasi; periode tak dikenal → **422**. `tenant_public_id` tak dikenal → **404**.
   - Urutan wajib `created_at DESC, id DESC` (terbaru paling atas), paginasi stabil `page/page_size` (maks 200) + `total`.
   - Tiap item membawa nama usaha, owner usaha (dari user role `owner` tenant tersebut), aktor + role + `is_owner_actor`, ringkasan satu kalimat Bahasa Indonesia (kamus ±120 kode aksi + fallback manusiawi), dan before/after yang **disanitasi** (kunci password/PIN/api_key/secret/token/credential/jwt dibuang; varian `*_masked` dipertahankan; nominal `Decimal` tampil sebagai string presisi).
2. Frontend panel **Log Aktivitas Per Owner Akun** di Dashboard Super Admin: tombol filter **Per Hari / Per Bulan / Per 3 Bulan** (`min-h-[48px]`), dropdown **Semua Usaha/Owner** berisi nama usaha + owner dari daftar vendor yang sudah dimuat halaman, daftar terbaru-di-atas dengan judul `Nama — Ringkasan aktivitas` + subbaris usaha & waktu WIB, accordion rincian (pelaku, owner, jenis data, IP, data sebelum/sesudah) bertombol `min-h-[48px]`, tombol **Muat Lebih Banyak** dan **Muat Ulang**. Tema Biru Kolam, tanpa mengubah panel vendor/paket existing.

## [Verifikasi Lokal]
- [x] `backend/tests/verify_task_125.py` (seed SQLite 2 tenant + owner/staff/superadmin, log 0/−1/−2/−10/−40/−80/−100 hari + `after_data` berisi rahasia palsu): filter hari/bulan(`1m`)/3-bulan(`quarter`/`3m`) persis (40 & 80 hari masuk quarter, 100 hari keluar), urutan `[a2 03:00, b1 02:00, a1 01:00…]` terbaru dulu, sanitasi membuat password/api_key/refresh_token tidak muncul di respons mentah (varian masked & catatan aman tetap ada), owner item & staff teridentifikasi benar, filter tenant mengisolasi, paginasi 2-per-halaman tanpa tumpang tindih, owner biasa **403**, anonim **401**, periode invalid **422**, tenant tak dikenal **404**. Hasil: `VERIFY_TASK_125=ALL_PASS DB_MODE=sqlite`.
- [x] Regresi: `verify_task_121.py` (endpoint Super Admin lain di controller sama) tetap `ALL_PASS`.
- [x] `npm run build`: `tsc` bersih, `MAP_COUNT=0`, `dist/version.json` baru.
- [x] Union-type Python 3.10+ pada file `.py` yang diubah/ditambah = 0 (`py_compile` lulus); tidak ada daemon `uvicorn`/`vite` (port 8000/5173 bebas).

## [Deploy]
- `git add .` → commit `feat(superadmin-activity-log): add per-owner account activity log in Super Admin dashboard with day, month, and 3-month filters sorted newest first (TASK_125)` → `git push origin main` (GitHub Actions auto-deploy ke cPanel).
