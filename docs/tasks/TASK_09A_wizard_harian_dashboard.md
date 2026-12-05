# TASK_09A — Wizard Harian Ramah Petani di Dashboard Outlet (Jualan, Pemasukan, Pengeluaran) & Auto-Deploy

## [Scope]
- `frontend/src/components/dashboard/DailyWizardCard.tsx`
- `frontend/src/components/wizard/WizardShell.tsx`
- `frontend/src/pages/wizard/{SaleWizardPage,IncomeWizardPage,ExpenseWizardPage}.tsx`
- `frontend/src/pages/DashboardPage.tsx`, `frontend/src/App.tsx`
- `docs/PROGRESS.md`

## [Check & Balance]
- Tidak mengubah backend, tidak merusak halaman POS (`/app/pos`), Pemasukan (`/app/finance/incomes`), Pengeluaran (`/app/finance/expenses`), Laporan SAK, maupun `NiatraBridge`.
- Seluruh simpan data memakai `createPosSale`, `createIncome`, & `createExpense` agar otomatis tersinkron ke SAK, Gudang Fallback, `OfflineSyncQueue` Android, dan Printer Thermal.
- Setiap opsi membuka halaman penuh (`/app/wizard/{sale,income,expense}`), bukan modal bertumpuk.
- Patuh 100% font `Barlow` & Tema Biru Kolam Ikan (`#0A6EBD`, `#063A5E`, `#2EC5E6`, `#E6F4FB`, `#FFFFFF`, `#0B2A3F`; nol hijau emerald/emas/neon/dark mode total).

## [Implementasi]
1. Tambahkan `DailyWizardCard.tsx` di bagian teratas `DashboardPage.tsx` dengan sapaan sesuai jam, tombol sembunyikan/tampilkan, dan 3 kartu besar terfilter RBAC + tautan mode lengkap.
2. Buat `WizardShell.tsx` dengan progres langkah biru kolam `#0A6EBD` dan tombol navigasi `48px`.
3. Bangun `SaleWizardPage.tsx` (3 langkah, hide HPP jika `!can_view_cost`, cetak thermal/WA), `IncomeWizardPage.tsx` (2 langkah), dan `ExpenseWizardPage.tsx` (2 langkah).
4. Daftarkan rute `/app/wizard/{sale,income,expense}` di `App.tsx`.

## [Verifikasi Lokal & Deploy]
- `tsc --noEmit` & `npm run build` bebas error & `sourcemap: false` (`0` `.map`).
- Uji E2E lokal (`360x800` & `1280x800`): Owner menyelesaikan Wizard Penjualan, Wizard Pemasukan, & Wizard Pengeluaran lalu memverifikasi riwayat POS, Incomes, Expenses, Laba Rugi, & Neraca Seimbang; serta verifikasi akun Seller (`can_view_cost = false`) tidak melihat input HPP di Wizard Penjualan.
- Update `docs/PROGRESS.md` & `git push origin main`.
