# TASK_124_FILTER_RENTANG_TANGGAL_FINANCE_PRACTICAL — Filter Rentang Tanggal (Custom Date Range) di /app/finance/practical

## [Scope]
- Backend: `backend/app/services/practical_finance_service.py` (parameter rentang kustom), `backend/app/schemas/practical_finance_schema.py` (`period` + `"custom"`), `backend/app/controllers/reports_controller.py` (query `date_from`/`date_to` + validasi 422 di report & export PDF).
- Frontend: `frontend/src/services/financeService.ts` (param + cache key rentang), `frontend/src/pages/finance/PracticalFinancePage.tsx` (kontrol Dari/Sampai Tanggal, Terapkan/Reset, preset), `frontend/src/components/finance/PracticalFinanceChart.tsx` (rentang 1 hari seperti Hari Ini).
- Test: `backend/tests/verify_task_124.py` (baru). Docs: file ini + `docs/PROGRESS.md`.

## [Check & Balance] — Audit Existing
- Halaman `/app/finance/practical` sebelumnya hanya punya periode **Hari Ini/Bulan Ini** + satu tanggal patokan + cabang; daftar transaksi per kartu, ringkasan 9 kartu, grafik, dan PDF semuanya bersumber dari satu jalur: `build_practical_finance_report(db, tenant_id, period, branch, reference_date)` dengan `resolve_practical_period_dates()` menghasilkan `start_date/end_date` yang dipakai **semua** query jendela waktu (POS, tagihan, pemasukan/pengeluaran, rutin, pajak, kas).
- Karena itu rentang kustom cukup ditambahkan sebagai **override start/end** pada jalur yang sama — nol perubahan kontrak lama: panggilan tanpa `date_from/date_to` menghasilkan laporan yang identik (label, angka, PDF).

## [Implementasi]
1. Backend service: `date_from`/`date_to` opsional; bila keduanya diisi, rentang itulah yang dipakai dengan label `Rentang Pilihan (<Dari> – <Sampai>)`, `period="custom"`, batas maks **366 hari**, dan `ValueError` jelas bila terbalik/kelewat panjang. `Decimal(18,2)`, isolasi `tenant_id`/cabang existing tidak berubah.
2. Controller (`GET /api/v1/reports/practical` & `/export-pdf`): query `date_from`/`date_to`; validasi ramah petani **422** — hanya satu tanggal diisi, `period=custom` tanpa tanggal, Sampai < Dari, atau >366 hari. PDF otomatis ikut rentang karena memakai report yang sama; audit log ekspor kini mencatat `date_from/date_to`.
3. Frontend (`Petani Simple First`, Tema Biru Kolam): blok **Filter Rentang Tanggal** di hero — input *Dari Tanggal* & *Sampai Tanggal* `min-h-[44px]`, tombol **Terapkan Filter** & **Reset / Hari Ini** `min-h-[48px]`, preset **7 Hari Terakhir** dan **Bulan Lalu**; validasi instan di HP (tanggal kosong/terbalik → pesan jelas, tidak mengirim request), chip "Filter aktif: … • PDF ikut rentang ini", pill Hari Ini/Bulan Ini menonaktifkan filter. Service FE meneruskan rentang ke report **dan** PDF dengan cache offline terpisah per rentang.

## [Verifikasi Lokal]
- [x] `backend/tests/verify_task_124.py` (seed SQLite 2 tenant): rentang `[H-2, H-1]` persis memfilter revenue `130000.00`/expense `12000.00`, rincian kartu memuat POS & tagihan dalam rentang dan bukan di luar, grafik 2 titik; periode `today` lama tetap `120000.00/15000.00`; HTTP 422 untuk terbalik/satu-tanggal/tanpa-tanggal/>366 hari; PDF rentang kustom `200 application/pdf` mulai `%PDF`; tenant-2 terisolasi `12345.00`; anonim 401. Hasil: `VERIFY_TASK_124=ALL_PASS DB_MODE=sqlite`.
- [x] Regresi: `verify_task_123.py` tetap `ALL_PASS`.
- [x] `npm run build`: `tsc` bersih, `MAP_COUNT=0`, `dist/version.json` baru.
- [x] Union-type Python 3.10+ pada file diubah = 0 (`py_compile` lulus); tidak ada daemon `uvicorn`/`vite` (port 8000/5173 bebas).

## [Deploy]
- `git add .` → commit `feat(finance-practical): add custom date range filter for transactions and report on /app/finance/practical (TASK_124)` → `git push origin main` (GitHub Actions auto-deploy ke cPanel).
