# TASK_133_PERBAIKAN_REKAP_GABUNGAN_VENDOR_WIB — Default Tanggal WIB, Info Antrean Offline & Label Terkunci

## [Scope]
- Backend: helper `wib_today()` di `backend/app/services/security_utils.py`; seluruh default tanggal bisnis `utcnow().date()` diganti ke `wib_today()` di `invoice_service`, `recurring_service`, `tax_record_service`, `stock_opname_service`, `price_estimate_service`, `proposal_service`, `ai_expense_voice_service` ("kemarin" = WIB−1), `finance_controller`, `pos_controller` (jurnal stok masuk), `recurring_controller`, dan `reports_controller` (default rentang laporan, referensi pajak, target tanggal, overdue piutang). Sisa `utcnow().date()` di `backend/app` = 0.
- Frontend: `DashboardSourceRecapPanel` menerima `pendingCount` (catatan antrean offline di blok Hari Ini) dan `locked` (kartu Terkunci); `DashboardPage` meneruskan `pendingCount` dari `useSyncStatus` dan menampilkan **Terkunci** pada angka kartu metrik keuangan bila `!canViewFinance`.
- Test: `backend/tests/verify_task_133.py` (baru). Docs: file ini + `docs/PROGRESS.md` + laporan diagnosa `docs/LAPORAN_CEK_REKAP_GABUNGAN_VENDOR.md` (dibuat pada TASK_132 mode laporan, ikut ter-commit kini).

## [Check & Balance]
- Jalur generator rutin tidak berubah selain acuan harinya: idempotensi siklus (`parent_recurring_id`+`recurring_cycle_date`, lock per jadwal) dan jurnal akrualnya persis sama — hanya cutoff/default kini memakai tanggal WIB, sehingga pada 00:00–06:59 WIB tagihan jatuh tempo hari ini langsung terbit (probe TASK_132 sebelumnya menghasilkan 0).
- Tidak ada perubahan skema/endpoint/nominal; `Decimal(18,2)`, isolasi `tenant_id`, dan RBAC endpoint tidak disentuh (label Terkunci hanya tampilan untuk peran yang memang sudah ditolak endpoint keuangan).
- Logika debounce/cooldown/sinkron offline Kotlin & web tidak diubah; catatan antrean pada panel hanya membaca `pendingCount` yang sudah ada.

## [Verifikasi Lokal]
- [x] `backend/tests/verify_task_133.py` (SQLite, simulasi 03:00 WIB = UTC kemarin 20:00): `wib_today()` memetakan jam itu ke tanggal WIB yang benar; `process_due_recurring_invoices` menerbitkan tepat 1 tagihan dengan `invoice_date` hari ini WIB dan total `75000.00`, panggilan kedua 0 (idempoten), template tenant-2 tidak ikut terbit; `generate_due_recurring_invoices` menerbitkan invoice keuangan hari ini WIB `250000.00` persis; HTTP owner-summary owner = 200 (termasuk kedua tagihan baru hari ini), staf tanpa `finance_sak.view` = **403**. Hasil: `VERIFY_TASK_133=ALL_PASS DB_MODE=sqlite`.
- [x] Regresi: `verify_task_123.py` tetap `ALL_PASS`.
- [x] `npm run build`: `tsc` bersih, `MAP_COUNT=0`, `dist/version.json` baru.
- [x] Union-type Python 3.10+ pada file `.py` yang diubah/ditambah = 0 (`py_compile` lulus); tidak ada daemon `uvicorn`/`vite` (port 8000/5173 bebas).

## [Deploy]
- `git add .` → commit `fix(vendor-dashboard-wib): use WIB default date for recurring bills and show offline queue count & locked finance label (TASK_133)` → `git push origin main` (GitHub Actions auto-deploy ke cPanel).
