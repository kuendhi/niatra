# TASK_08B — Frontend Core ERP: Halaman Pelanggan, Pengeluaran Tetap & Pemasukan Tetap (1 Fitur = 1 Halaman Penuh)

## [Scope]
- `frontend/src/services/customerService.ts`, `frontend/src/services/recurringService.ts`
- `frontend/src/pages/customers/{CustomersPage,CustomerFormPage,CustomerDetailPage}.tsx`
- `frontend/src/pages/finance/{RecurringIncomesPage,RecurringExpensesPage,RecurringScheduleFormPage,RecurringInvoicePayPage}.tsx`
- `frontend/src/App.tsx`, `frontend/src/pages/finance/FinanceHubPage.tsx`, `frontend/src/components/AppShell.tsx`, `frontend/src/components/MobileBottomNavModal.tsx`
- `docs/PROGRESS.md`

## [Check & Balance]
- Fitur POS Sales-First, Laporan SAK, Pemasukan/Pengeluaran Harian (`TASK_07`), Pengaturan, & Landing Page APK tidak boleh rusak.
- Setiap modul & form wajib berupa halaman penuh dan route tersendiri (bukan tab bertumpuk atau modal form).
- Patuh 100% font `Barlow`, Tema Biru Kolam Ikan (lunas/aktif = `#0A6EBD`, belum lunas = `#EF4444`, nol hijau emerald/emas/neon/dark mode total), & HP ultra-compact (`8px` padding, `6px` gap).

## [Implementasi]
1. Buat `customerService.ts` & `recurringService.ts` terhubung penuh ke API `TASK_08A`.
2. Bangun halaman penuh Pelanggan (`/app/customers`, `/app/customers/new`, `/app/customers/:publicId`, `/app/customers/:publicId/edit`).
3. Bangun halaman penuh Pemasukan Tetap (`/app/finance/recurring-incomes`), Pengeluaran Tetap (`/app/finance/recurring-expenses`), Form Jadwal Tetap (`/app/finance/recurring-incomes/new`, `/app/finance/recurring-expenses/new`, `/app/finance/recurring/:publicId/edit`), & Pelunasan Tagihan (`/app/finance/recurring-invoices/:publicId/pay`).
4. Daftarkan rute di `App.tsx` serta tautan di `FinanceHubPage.tsx`, Sidebar PC (`AppShell.tsx`), & Modal Grid 5 Kolom Mobile (`MobileBottomNavModal.tsx`).

## [Verifikasi Lokal]
- `tsc --noEmit` & `npm run build` (`sourcemap: false`, nol `.map`).
- Uji E2E browser di `360x800` & `1280x800`: tambah Pelanggan -> Detail Pelanggan -> tambah Pemasukan Tetap & Pengeluaran Tetap -> lunasi -> verifikasi Laba Rugi & Neraca Seimbang.
- Update `docs/PROGRESS.md` (push ditahan sampai `TASK_08C`).
