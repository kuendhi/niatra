# TASK_42A — Opsi Aktif/Nonaktif Login Fingerprint di Halaman Akun & Keamanan Login + Indikator Ikon Fingerprint di Halaman Login + Auto-Deploy

## [Scope]
- `frontend/src/utils/fingerprintPreference.ts` (baru)
- `frontend/src/stores/authStore.tsx`
- `frontend/src/pages/AccountProfilePage.tsx`
- `frontend/src/pages/LoginPage.tsx`
- `docs/PROGRESS.md`

## [Check & Balance]
- Sebelumnya status biometrik hanya ada di pengaturan vendor (`SettingsProfilePage.tsx`) dan cabang (`SettingsBranchesPage.tsx`), serta tombol sidik jari di `LoginPage.tsx` disembunyikan total ketika tidak aktif.
- Penambahan preferensi personal per akun di perangkat (`fingerprintPreference.ts`) tetap menghormati keamanan `TASK_27A` (tanpa menyimpan PIN/token mentah), sesi 90 hari `TASK_37A`, dan aturan `superadmin` `TASK_38A`.

## [Implementasi]
1. **Preferensi Fingerprint Per Akun (`fingerprintPreference.ts` & `authStore.tsx`):**
   - Simpan flag non-sensitif `fingerprint_login_enabled` per identifier/email/No. HP di `localStorage` (`niatra_fingerprint_login_pref_v1`) dan sinkronkan ke `syncAndroidBiometricPolicy` bila berjalan di Aplikasi Android Hybrid.
   - `authStore.tsx` membaca preferensi perangkat ini saat `syncBiometricDeviceBinding()` agar opsi nonaktif dari user tidak tertimpa saat login PIN.
2. **Saklar Aktif/Nonaktif di Halaman Akun & Keamanan Login (`AccountProfilePage.tsx`):**
   - Tambah kartu **Login dengan Fingerprint (Sidik Jari)** dengan saklar sentuh nyaman (`min-h-[44px]`), keterangan bahasa sehari-hari, serta sinkronisasi otomatis ke kebijakan biometrik & pendaftaran perangkat Android jika Owner mengaktifkannya.
3. **Indikator Ikon Fingerprint di Halaman Login (`LoginPage.tsx`):**
   - Saat **aktif**: tampilkan tombol ikon fingerprint Biru Kolam jelas (`min-h-[48px]`) yang memicu login sidik jari Android (atau memberi petunjuk ramah saat diakses dari browser).
   - Saat **nonaktif**: tetap tampilkan ikon fingerprint dalam kondisi redup (`opacity-55`) dengan keterangan *Fingerprint nonaktif — atur di menu Akun & Keamanan Login setelah masuk.*

## [Verifikasi Lokal]
- `npx tsc --noEmit` & `npm run build` di `frontend/` lulus 100% (`MAP_COUNT=0`, `dist/version.json` terbarui).
- Pastikan tidak ada daemon `uvicorn`/`vite` berjalan.

## [Deploy]
- Update `docs/PROGRESS.md` dan push ke `origin main`.
