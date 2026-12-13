# TASK_123_RINCIAN_SUMBER_DAN_REKAP_GABUNGAN_HARIAN_MINGGUAN — Rincian Per Sumber (POS, Wizard, Kuitansi/Invoice) + Rekap Gabungan Hari Ini & Minggu Ini

## [Scope]
- Backend: `backend/app/services/dashboard_service.py` (bucket per sumber + rekap minggu berjalan), `backend/app/schemas/dashboard_schema.py` (field baru aditif).
- Frontend: `frontend/src/services/dashboardService.ts` (DTO), komponen baru `frontend/src/components/dashboard/DashboardSourceRecapPanel.tsx`, pemasangan di `frontend/src/pages/DashboardPage.tsx`.
- Test: `backend/tests/verify_task_123.py` (baru). Docs: file ini + `docs/PROGRESS.md`.

## [Check & Balance] — Audit Penanda Sumber
- Data historis **tidak memiliki kolom channel POS-vs-Wizard**: Wizard Penjualan memakai endpoint POS yang sama (`createPosSale` → `SalesTransaction`), Wizard Pemasukan/Pengeluaran memakai endpoint keuangan yang sama (`OperationalIncome/OperationalExpense`); kolom `source_module` yang ada adalah modul stok (gudang/kolam/lahan/core), bukan channel input.
- Karena itu pemisahan dilakukan berdasarkan **tabel sumber data** (deterministik untuk data lama & baru, tanpa migrasi berisiko):
  - **POS** = `SalesTransaction` non-retur (termasuk Wizard Jual yang memakai mesin kasir sama).
  - **Wizard** = `OperationalIncome` non-`3101` + `OperationalExpense` non-`2103` + pajak terkonfirmasi dibayar (pengeluaran operasional keuangan).
  - **Kuitansi/Invoice & Tagihan** = `CustomerInvoice` (sekali bayar & rutin/bulanan, akrual saat terbit) + `RecurringInvoice` keuangan (pemasukan & pengeluaran tagihan rutin).
- Anti-dobel: ketiga bucket adalah partisi persis dari agregasi TASK_122 — jumlah bucket hari ini == `today_income_total`/`today_expense_total` lama; kas (`today_cash_inflow`) tidak berubah; retur POS tetap dikecualikan dari semua bucket. Pengeluaran POS selalu `0.00` (kasir tidak mencatat pengeluaran; dirinci apa adanya di accordion).

## [Implementasi]
1. `dashboard_service.py`: enam kamus harian per sumber (`daily_income_pos/wizard/invoice`, `daily_expense_pos/wizard/invoice`) diisi di loop yang sama dengan agregasi existing; rekap minggu berjalan = jumlah Senin WIB s.d. hari ini (selalu di dalam jendela seri 7 hari), terekspos sebagai `week_*` + `week_start_date`.
2. `dashboard_schema.py`: field aditif ber-default `0.00` — `today_income_pos/wizard/invoice`, `today_expense_pos/wizard/invoice`, `week_income_pos/wizard/invoice/total`, `week_expense_pos/wizard/invoice/total`, `week_start_date`. Python 3.9 strict, `Decimal(18,2)`, isolasi `tenant_id`/cabang existing.
3. Frontend: panel baru `DashboardSourceRecapPanel` (judul dulu, total gabungan selalu terlihat sekilas; rincian per sumber dalam accordion tertutup default dengan tombol `min-h-[44px]`) — blok "Total Gabungan Hari Ini" dan "Total Gabungan Minggu Ini (Senin – Hari Ini)" masing-masing Masuk/Keluar/Selisih + rincian Pemasukan/Pengeluaran POS, Wizard, Kuitansi/Tagihan. Bahasa petani sehari-hari, Tema Biru Kolam, tanpa mengubah kartu existing (kontrak TASK_122 utuh).

## [Verifikasi Lokal]
- [x] `backend/tests/verify_task_123.py` (seed SQLite seperti TASK_122 + probe Senin minggu berjalan & POS Minggu pekan lalu): bucket hari ini POS `1.000.000,00` / Wizard `200.000,00` / Invoice `1.050.000,00`, pengeluaran Wizard `150.000,00` / Invoice `120.000,00` / POS `0,00`; gabungan = total lama; minggu berjalan persis (probe Senin masuk, Minggu lalu keluar); isolasi tenant-2; HTTP + 401 anonim. Hasil: `VERIFY_TASK_123=ALL_PASS DB_MODE=sqlite WEEK_START=2026-12-07 PROBE_BEFORE=True`.
- [x] Regresi: `verify_task_122.py` tetap `ALL_PASS` (kontrak total dashboard tidak berubah).
- [x] `npm run build`: `tsc` bersih, `MAP_COUNT=0`, `dist/version.json` baru.
- [x] Union-type Python 3.10+ pada file diubah = 0 (`py_compile` lulus); tidak ada daemon `uvicorn`/`vite` (port 8000/5173 bebas, tidak ada dev server dijalankan).

## [Deploy]
- `git add .` → commit `feat(dashboard-breakdown): separate today POS, Wizard, and receipt/invoice income & expense with combined today and weekly totals (TASK_123)` → `git push origin main` (GitHub Actions auto-deploy ke cPanel).
