# TASK_76A — Paginasi 30 Item per Halaman pada Kartu Log/Data Transaksi Arus Kas

## [Scope]
- **Backend:**
  - `backend/app/schemas/finance_schema.py`: menambahkan field paginasi `movements_total`, `movements_page`, `movements_page_size`, `movements_total_pages` pada `CashFlowResponse`.
  - `backend/app/services/cashflow_pdf_service.py`: menambahkan parameter opsional `page` & `page_size` (default 30) pada `compute_sak_cash_flow` sambil mempertahankan seluruh agregat arus kas (`opening_balance`, `total_cash_in`, `total_cash_out`, `net_cash_flow`, `closing_balance`, `accounts`, `sak_activities`) akurat dan ekspor PDF A4 lengkap tanpa terpotong.
  - `backend/app/controllers/reports_controller.py`: menambahkan query parameter `page` (`>= 1`, default `1`) dan `page_size` (`1..200`, default `30`) pada `GET /api/v1/reports/cash-flow`.
  - `backend/tests/verify_task_76a.py`: uji otomatis paginasi 30 item/halaman (65 mutasi -> 3 halaman), reset/filter (`flow_type`, `q`), PDF export zero-regression, & isolasi mutlak `tenant_id`.
- **Frontend:**
  - `frontend/src/services/financeService.ts`: memperbarui `CashFlowDto` & `getCashFlow` agar mendukung `page` + `page_size=30` dan cache offline per halaman.
  - `frontend/src/pages/finance/CashFlowPage.tsx`: menerapkan paginasi 30 baris/halaman pada kartu **Mutasi Kronologis** dengan tombol **Sebelumnya** / **Berikutnya** + nomor halaman ramah HP (`min-h-[44px]`, Tema Biru Kolam Ikan), fallback `paginateSlice` offline aman, serta reset otomatis ke halaman `1` saat filter/periode/pencarian berubah.

## [Check & Balance]
- Perhitungan total kas masuk, kas keluar, saldo akhir, aktivitas SAK, laba bersih periode, dan ekspor PDF A4 tetap identik dan lengkap.
- Python 3.9 strict (`Optional[...]`, `Decimal(18,2)`), Auth JWT + RBAC + isolasi `tenant_id`.

## [Verifikasi Lokal]
- AST Python 3.9 check (`PY39_UNION_BAD=0`) + `py_compile`.
- `backend/tests/verify_task_76a.py` + regresi `verify_task_46b.py` & `verify_task_48a.py`.
- `npm run build` di `frontend/` (`BUILD_EXIT=0`, `MAP_COUNT=0`, `dist/version.json`).
- Nol daemon latar belakang aktif (`uvicorn`/`vite`).

## [Deploy]
- Commit: `perf(cashflow): add 30-item pagination to cashflow transaction log card for faster loading (TASK_76A)` & `git push origin main`.
