# TASK_70A — Audit & Rapikan Sisa Utang Teknis Kecil + Konsistensi Label Halaman Utama Pasca TASK_67A–69A

## [Scope]
- Backend (`backend/app/`):
  - `controllers/rbac_addons_controller.py`: hapus duplikasi definisi rute `@superadmin_addons_router.get("/api/v1/addons/registry")` agar router bersih dan bebas fungsi tertimpa.
- Frontend (`frontend/src/`):
  - `utils/businessModeConfig.ts`: tambahkan fallback aman `'general'` saat `business_mode` belum diset/kosong di frontend agar mode non-koi/Superadmin/sesi awal tidak memunculkan istilah koi secara paksa; lengkapi kamus `BusinessMenuLabels` dengan `appBrandSubtitle`, `incomeWizardDesc`, `expenseWizardDesc`, `expenseMetricHint`, & `aiAdviceHeading` untuk seluruh 5 mode (`koi_farm`, `nila_farm`, `palawija_farm`, `grocery_store`, `general`).
  - `components/AppShell.tsx` & `components/MobileBottomNavModal.tsx`: ganti label statis `'Niatra Koi ERP'`, `'Farm Koi'`, dan `'Pasar Koi'` (pada mode Superadmin & fallback brand) menjadi label dinamis sesuai mode usaha / `'Etalase Publik'`; selaraskan label menu `Stock Opname` dan filter `isModuleVisibleForBusinessMode` pada `branches`.
  - `pages/DashboardPage.tsx`, `components/dashboard/DailyWizardCard.tsx`, `components/dashboard/AiRecapDashboardCard.tsx`, `components/dashboard/DashboardInvoiceSection.tsx`, & `pages/settings/SettingsAddonsPage.tsx`: selaraskan seluruh subjudul wizard harian, hint pengeluaran, judul saran Rekap AI, fallback nama outlet WA, dan penyaringan `is_relevant_for_mode` dengan mode usaha aktif.

## [Check & Balance]
- Fitur inti POS, Wizard Penjualan, Anti-Rugi 2%, Buat Kuitansi, Perkiraan Harga, Terima Bayar Cepat, Piutang/KOL, Rekap AI, Stock Opname, Laporan Keuangan SAK, dan isolasi `tenant_id` tetap berjalan tanpa perubahan kontrak API.
- Backend `normalize_business_mode` di `business_mode_service.py` tetap menjaga kompatibilitas penuh `TASK_67A–69A`.

## [Verifikasi Lokal]
- AST Python 3.9 (`PY39_UNION_BAD=0 []`), `py_compile`, & `verify_task_69a.py`: Lulus 100%.
- Frontend `npm run build` (`tsc -b && vite build`): `BUILD_EXIT=0`, `MAP_COUNT=0`, `dist/version.json` terbarui.
- Nol daemon latar belakang berjalan.

## [Deploy]
- Commit & push ke `origin/main` untuk auto-deploy GitHub Actions.
