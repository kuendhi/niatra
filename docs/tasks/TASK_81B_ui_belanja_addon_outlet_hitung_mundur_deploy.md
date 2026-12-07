# TASK_81B — UI Belanja Add-On & Durasi di Pengaturan Outlet + Hitung Mundur Masa Aktif + Auto-Deploy

## [Scope]
- `frontend/src/types/niatra.ts`
- `frontend/src/services/addonStoreService.ts`
- `frontend/src/pages/settings/SettingsAddonsPage.tsx`
- `frontend/src/pages/settings/SettingsBranchesPage.tsx`
- `docs/PROGRESS.md`

## [Check & Balance]
- Mempertahankan informasi paket utama/default, fitur akordion rincian paket, serta proteksi khusus `owner` pada `/app/settings/addons`.
- Mengikuti Tema Biru Kolam Ikan (`Barlow`, `#0A6EBD`, `#063A5E`, `#2EC5E6`, `#E6F4FB`, `#FFFFFF`, `#0B2A3F`), area sentuh HP minimal `44px–48px`, serta pengiriman nominal string presisi `Decimal(18,2)` (`toExactDecimalString`) ke backend `TASK_81A`.

## [Implementasi]
1. **Service & Tipe Belanja Add-On (`niatra.ts`, `addonStoreService.ts`):**
   - Menambahkan DTO `AddonStoreItem`, `AddonDurationOption`, `AddonPurchaseOrder`, `AddonStoreCatalogResponse`, serta fungsi `getOutletAddonStore`, `listOutletAddonOrders`, `purchaseOutletAddon`, `confirmOutletAddonOrder`, & helper presisi string desimal.
2. **Belanja Add-On Ala Keranjang & Hitung Mundur (`SettingsAddonsPage.tsx`, `SettingsBranchesPage.tsx`):**
   - Menambahkan pemilih outlet (bila > 1 cabang), daftar add-on `Tersedia` beserta opsi durasi sewa (`1 Bulan`, `3 Bulan`, `6 Bulan`, `1 Tahun`) & potongan hemat, tombol **Masuk Keranjang** / **Perpanjang**, ringkasan keranjang & metode bayar (`Transfer` / `QRIS` / `Tunai`), aksi **Bayar & Aktifkan Sekarang** (`paid`) maupun **Simpan Tagihan (Bayar Nanti)** (`pending`) + riwayat konfirmasi 1-ketuk.
   - Menampilkan badge status **Aktif · Sisa X Hari** (atau **Segera Berakhir** saat `<= 7` hari), tanggal mulai bayar, tanggal berakhir, & progress bar hitung mundur, serta memisahkan modul **Rencana · Belum Bisa Dibeli** dengan jelas.
   - Menyediakan tautan cepat **Belanja Add-On** di `SettingsBranchesPage.tsx` saat kuota cabang penuh atau `multi_branch` belum aktif.

## [Verifikasi Lokal]
- `npm run build` di `frontend/` (`tsc -b && vite build`, `BUILD_EXIT=0`, `MAP_COUNT=0`, `dist/version.json` terbarui).
- `PY39_UNION_BAD=0` dan nol background daemon aktif.

## [Deploy]
- Commit dan push ke `origin main` untuk auto-deploy ke server online.
