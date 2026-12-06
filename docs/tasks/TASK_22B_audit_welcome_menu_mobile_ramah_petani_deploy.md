# TASK_22B — Audit Ulang Halaman Welcome & Seluruh Menu Aplikasi (Ikon Jelas & Tampilan Ramah Petani Awam di HP) + Auto-Deploy

## [Scope]
- `frontend/src/pages/HomePage.tsx`, `frontend/src/pages/LoginPage.tsx`, `frontend/src/pages/MarketplacePage.tsx`, & `frontend/src/pages/LegalDocumentPage.tsx` — Memperjelas rasio proporsional `NiatraBrandMark` (lebar landscape agar `logo_tr_kecil.png` terbaca tajam di HP/PC) serta menaikkan seluruh tombol/input welcome/landing/login ke `min-h-[44px]` agar nyaman ditekan jempol.
- `frontend/src/components/AppShell.tsx` — Menyesuaikan bingkai logo header HP/Sidebar PC agar proporsional untuk logo landscape `logo_tr_kecil.png`, menambahkan ikon khusus `ReceivableIcon` pada `Detail Piutang` (membedakannya dari `Laporan Keuangan`), serta memastikan tinggi sentuh item Sidebar `min-h-[44px]`.
- `frontend/src/components/MobileBottomNavModal.tsx` — Memberikan ikon berbeda untuk tiap fitur (`ReceivableSvg`, `ExpenseSvg`, `AccountSvg`), menyederhanakan istilah teknis/singkatan (`Msk Tetap` -> `Masuk Rutin`, `Klr Tetap` -> `Biaya Rutin`, `Sync HP` -> `Sinkron HP`, `POS Kasir` -> `Kasir POS`, `Stock Opname` -> `Cek Stok`, `Analitik Item & Pelanggan` -> `Analitik Usaha` agar muat rapi di grid 5 kolom HP `360–375px`), serta tombol/ikon `min-h-[44px]` / kotak `40x40px` (`min-h-[68px]` tile).
- `frontend/src/pages/settings/SettingsHubPage.tsx` — Menambahkan ikon visual Biru Kolam pada seluruh kartu Hub Pengaturan serta menerjemahkan istilah teknis (`Auto-Save`, `Switch PKP/UMKM`, `Multi-LLM`, `SMTP`, `Core ERP`, `CSV`) ke bahasa sehari-hari yang jelas bagi petani tanpa mengubah rute `/app/settings/*`.
- `frontend/src/pages/DashboardPage.tsx` — Menambahkan ikon visual pada pintasan utama atas (`Kasir POS`, `Buat Kuitansi`, `Piutang`) berdampingan dengan `Laporan Keuangan`.
- `docs/PROGRESS.md`.

## [Check & Balance]
- Seluruh rute URL existing, kontrak API, logika SAK, dan isolasi `tenant_id` JWT tidak berubah.
- Seluruh log/daftar ber-accordion (`CustomerInvoicesPage`, `AiRecapDashboardCard`, `AiRecapLogPage`, `StockOpnamePage`) terverifikasi tetap tertutup default (judul saja saat tertutup).

## [Verifikasi Lokal]
- `npm run build` (`tsc -b && vite build`) di `frontend/` lulus 0 error, `MAP_COUNT=0`, `dist/version.json` terbarui.
- 0 background daemon (`uvicorn`/`vite`/`GradleDaemon`) berjalan.

## [Deploy]
- `git add .`, `git commit`, dan `git push origin main`.
