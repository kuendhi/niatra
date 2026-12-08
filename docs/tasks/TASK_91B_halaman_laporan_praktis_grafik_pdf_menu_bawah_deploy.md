# TASK_91B — Halaman Laporan Praktis Petani/Bos (Hari Ini & Bulan Ini, Kartu Klik-Buka Keterangan, Grafik, PDF & Menu Bilah Ikon Bawah) + Auto-Deploy

## [Scope]
- `frontend/src/services/financeService.ts` — DTO (`PracticalMetricDetailItemDto`, `PracticalMetricCardDto`, `PracticalChartPointDto`, `PracticalFinanceReportDto`) dan helper `getPracticalFinanceReport` (dengan cache offline HP) + `exportPracticalFinancePdf` (terhubung ke `/api/v1/reports/practical/export-pdf` & jembatan PDF Android/Browser).
- `frontend/src/components/finance/PracticalFinanceChart.tsx` — Komponen grafik SVG responsif Tema Biru Kolam untuk mode **Hari Ini** (perbandingan bar Pemasukan, Modal/Biaya Keluar, Untung/Rugi, & Arus Kas) serta **Bulan Ini** (grafik batang harian interaktif yang bisa disentuh per tanggal).
- `frontend/src/pages/finance/PracticalFinancePage.tsx` — Halaman khusus `/app/finance/practical` ramah petani: pemilih periode **Hari Ini** & **Bulan Ini**, filter tanggal/cabang, tombol utama **Cetak / Simpan PDF**, serta 9 kartu ringkas (*accordion* klik-buka alasan & rincian transaksi sumber), tombol sentuh `min-h-[44px]`–`48px`.
- `frontend/src/App.tsx`, `frontend/src/components/MobileBottomNavModal.tsx`, `frontend/src/components/AppShell.tsx`, `frontend/src/pages/finance/FinanceHubPage.tsx` — Penambahan ikon & label singkat **Praktis** di grup ikon menu paling bawah (`quickShortcuts` HP), drawer `Semua Menu`, sidebar PC, hub `Laporan Keuangan`, serta pendaftaran rute `/app/finance/practical`.

## [Check & Balance]
- Fitur POS, Wizard Penjualan, Anti-Rugi 2%, Kuitansi/Perkiraan Harga, Terima Bayar Cepat, Piutang/KOL, Rekap AI, Stock Opname, & Laporan SAK lainnya tidak mengalami perubahan kontrak API maupun alur UI existing.
- 100% mematuhi `docs/THEME_BIRU_KOLAM.md` (`Barlow`, `#0A6EBD`, `#063A5E`, `#2EC5E6`, `#E6F4FB`, `#FFFFFF`, `#0B2A3F`; tanpa hijau emerald, emas, neon/glow, atau dark mode).

## [Implementasi]
1. Tambahkan tipe & layanan `getPracticalFinanceReport` serta `exportPracticalFinancePdf` ke `financeService.ts`.
2. Bangun komponen `PracticalFinanceChart.tsx` untuk visualisasi data `Hari Ini` dan `Bulan Ini`.
3. Bangun halaman `PracticalFinancePage.tsx` dengan toggle `Hari Ini` / `Bulan Ini`, kartu ringkas klik-untuk-buka alasan & rincian transaksi, dan tombol `Cetak / Simpan PDF`.
4. Pasang rute `/app/finance/practical` di `App.tsx`, ikon menu **Praktis** di grup ikon paling bawah (`MobileBottomNavModal.tsx`), menu drawer, sidebar `AppShell.tsx`, dan hub `FinanceHubPage.tsx` (disertai perbaikan highlight aktif `/app/finance` agar tidak bentrok dengan `/app/finance/practical`).

## [Verifikasi Lokal]
- `npm run build` (`tsc -b && vite build`) di `frontend/` — **PASS** (`BUILD_EXIT=0`, `MAP_COUNT=0`, `HAS_VERSION=True`).
- Nol background daemon tersisa (`uvicorn`/`vite`).

## [Deploy]
- `git add .`
- `git commit -m "feat(reports): add farmer-friendly daily/monthly report cards, click-to-expand reasons, chart, query-backed PDF export, and bottom nav icon (TASK_91A-91B)"`
- `git push origin main`
