# TASK_68A — Menu Navigasi, Dashboard & Istilah Halaman Dinamis per Mode Usaha + Sembunyikan Modul Tidak Relevan

- **Scope:**
  - `frontend/src/utils/businessModeConfig.ts`: Kelengkapan kamus `menuLabels` (`marketplaceMenu`, `dashboardGreetingDefault`, `saleWizardDesc`, `catalogDesc`) & penambahan kode add-on (`fish_keeping`, `fish_cultivation`, `palawija_cultivation`) di `hiddenModuleKeys`.
  - `frontend/src/components/AppShell.tsx` & `frontend/src/components/MobileBottomNavModal.tsx`: Adaptasi label menu dinamis per `business_mode` aktif serta penyembunyian otomatis menu & modul tidak relevan (`koi_catalog`, `ponds`, `marketplace` sesuai aturan mode).
  - `frontend/src/pages/DashboardPage.tsx` & `frontend/src/components/dashboard/DailyWizardCard.tsx`: Judul, badge mode usaha, kartu pintas kasir/katalog (`Master Barang` saat `koi_catalog` disembunyikan pada `grocery_store` / `palawija_farm`), sapaan, & deskripsi wizard sesuai mode aktif.
  - `frontend/src/pages/PosCashierPage.tsx`, `frontend/src/pages/settings/SettingsHubPage.tsx`, `frontend/src/pages/settings/SettingsAddonsPage.tsx`, `frontend/src/pages/settings/SettingsProfilePage.tsx`, & `frontend/src/pages/settings/SettingsBranchesPage.tsx`: Penyesuaian judul/subjudul dan filter daftar paket/add-on agar selaras penuh dengan `business_mode` tanpa menghapus rute inti.
- **Check & Balance:** Zero-regression terhadap POS Sales-First, Wizard Penjualan, Anti-Rugi 2%, Buat Kuitansi, Perkiraan Harga, Piutang/KOL, Rekap AI, Stock Opname, Laporan Keuangan SAK, & Tema Biru Kolam.
- **Verifikasi:** `npm run build` (`tsc -b && vite build`, `MAP_COUNT=0`, `dist/version.json`) & nol daemon latar belakang aktif.
- **Deploy:** Update `docs/PROGRESS.md`, `git add .`, commit, & `git push origin main`.
