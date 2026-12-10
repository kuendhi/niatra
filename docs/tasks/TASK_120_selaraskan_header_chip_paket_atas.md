# TASK_120 — Selaraskan & Rapikan Tampilan Chip Paket Aktif dan Elemen Bagian Atas

## [Scope]
- `frontend/src/components/ActivePackageChip.tsx`
- `frontend/src/components/AppShell.tsx`
- `frontend/src/components/MobileBottomNavModal.tsx`
- `frontend/src/pages/DashboardPage.tsx`
- `docs/PROGRESS.md`

## [Check & Balance]
- Fitur inti POS, Wizard Penjualan, Anti-Rugi 2%, Buat Kuitansi, Perkiraan Harga, Terima Bayar Cepat, Piutang/KOL, Rekap AI, Stock Opname, Laporan Keuangan/SAK, serta isolasi `tenant_id` (`superadmin` tetap `tenant=null`, `owner` tetap terhubung ke `/app/settings/addons`) tidak boleh berubah perilaku atau rusak.
- Tema Biru Kolam Ikan (`Barlow`, `#0A6EBD`, `#063A5E`, `#2EC5E6`, `#E6F4FB`, `#FFFFFF`, `#0B2A3F`) dan area sentuh minimum `min-h-[44px]` tetap dipatuhi.

## [Implementasi]
1. Menyeragamkan tinggi (`h-[44px]` / `min-h-[44px]`), sudut (`rounded-[12px]`), padding, dan tata letak label dua baris ringkas pada `ActivePackageChip` (`mobile-header`, `sidebar`, `hero`, `drawer`) agar proporsional dan tidak memaksa melebar atau terpotong janggal di layar HP sempit.
2. Menyelaraskan seluruh elemen kanan *header* HP di `AppShell.tsx` (status koneksi/sync, chip paket aktif, avatar akun `44x44`, dan tombol Keluar) ke satu baris setinggi `44px` dengan proporsi seimbang sehingga judul usaha tetap terbaca lega; menyelaraskan radius kartu profil dan chip paket di sidebar desktop.
3. Menyelaraskan *header drawer* `MobileBottomNavModal.tsx` serta baris status/paket/masa sewa dan grid simetris tombol aksi cepat di bagian atas `DashboardPage.tsx` (2 kolom di HP, 3 kolom di layar lebih lebar, ikon seragam di semua tombol).

## [Verifikasi Lokal]
- `npm run build` di `F:\xampp\htdocs\niatra\frontend` (`BUILD_EXIT=0`, `MAP_COUNT=0`, `dist/version.json` tersedia, nol background daemon).

## [Deploy]
- Update `docs/PROGRESS.md`, pastikan `.env` tidak ikut ter-track, lalu commit dan `git push origin main`.
