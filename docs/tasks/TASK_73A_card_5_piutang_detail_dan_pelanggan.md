# TASK_73A — Klik ke Detail Pelanggan + Tombol Menuju Halaman Pelanggan Keseluruhan di Card 5 Piutang Dashboard

## [Scope]
- Frontend (`frontend/src/`):
  - `components/dashboard/OldestReceivablesCard.tsx`: komponen card **5 Pelanggan Berpiutang Terlama** di Dashboard memakai data `/api/v1/customers/receivables` (`getCustomerReceivables`) lengkap dengan dukungan cache offline, pengurutan terlama/jatuh tempo teratas (maks 5 baris), Tema Biru Kolam Ikan (`#0A6EBD`, `#063A5E`, `#D9F0FB`, `#FFFFFF`, `#0B2A3F`), serta target sentuh nyaman (`min-h-[48px]` per baris):
    - Mengklik baris/nama pelanggan langsung membuka rute detail `/app/customers/:publicId` (`CustomerDetailPage.tsx`) dengan fallback aman ke `/app/customers/receivables` bila `customer_public_id` kosong.
    - Menambahkan tombol **`Semua {modeLabels.customerMenu} ->`** (`min-h-[44px]`) di header card serta tombol utama **`Kelola {modeLabels.customerMenu}`** (`min-h-[44px]`, menuju `/app/customers` mengikuti label `business_mode` aktif) dan **`Semua Piutang`** (`min-h-[44px]`, menuju `/app/customers/receivables`) di footer card.
  - `pages/DashboardPage.tsx`: memasang `<OldestReceivablesCard />` pada aliran Dashboard (baik peran keuangan penuh maupun kasir/operasional dengan izin pelanggan).

## [Check & Balance]
- Fitur inti POS, Wizard Penjualan, Anti-Rugi 2%, Buat Kuitansi, Perkiraan Harga, Terima Bayar Cepat, Piutang/KOL, Rekap AI, Stock Opname, Laporan Keuangan/SAK, dan isolasi `tenant_id` tidak tersentuh.

## [Verifikasi Lokal]
- `npm run build` (`tsc -b && vite build`): `BUILD_EXIT=0`, `MAP_COUNT=0`, `dist/version.json` terbarui.
- Nol daemon latar belakang berjalan.

## [Deploy]
- Commit & push ke `origin/main` untuk auto-deploy GitHub Actions.
