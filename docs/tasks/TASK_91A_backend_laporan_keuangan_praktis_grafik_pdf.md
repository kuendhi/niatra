# TASK_91A — Backend Laporan Keuangan Praktis Petani/Bos (Hari Ini & Bulan Ini, Keterangan Klik-Buka, Grafik & PDF Query Penuh)

## [Scope]
- `backend/app/schemas/practical_finance_schema.py` — Skema Pydantic `PracticalMetricDetailItem`, `PracticalMetricCard`, `PracticalChartPoint`, `PracticalFinanceReportResponse`.
- `backend/app/services/practical_finance_service.py` — Layanan agregasi presisi `Decimal(18,2)` `ROUND_HALF_UP` untuk periode `today` (**Hari Ini**) & `month` (**Bulan Ini**) + `branch_public_id` & `reference_date`, tanpa double-counting cicilan piutang, menyertakan alasan/keterangan ringkas per kartu, rincian klik-buka (`details`), rangkaian grafik harian (`chart_series`), nilai stok gudang (`compute_tenant_stock_cards`), saldo kas/bank live COA `1101 + 1102`, serta proteksi `can_view_cost` & isolasi `tenant_id`.
- `backend/app/services/practical_finance_pdf_service.py` — Generator PDF A4 query penuh (`generate_practical_finance_a4_pdf`) mengikuti `THEME_BIRU_KOLAM.md` (`_MinimalA4PdfBuilder`, kop surat, ringkasan KPI, grafik batang vektor harian Pemasukan vs Modal+Biaya, tabel kartu metrik & alasan ringkas, rincian aktivitas utama, dan tanda tangan formal).
- `backend/app/controllers/reports_controller.py` — Endpoint baru:
  - `GET /api/v1/reports/practical` (`period`, `branch_public_id`, `reference_date`)
  - `GET /api/v1/reports/practical/export-pdf` (`period`, `branch_public_id`, `reference_date`) + `AuditLog` (`PRACTICAL_FINANCE_PDF_EXPORT`).
- `backend/tests/verify_task_91a.py` — Uji terpadu `TestClient` terhadap perhitungan `today` vs `month`, anti-double-count `ReceivablePayment`, selisih minus `StockOpnameSession`, PDF export + ekstraksi teks grafik/alasan, guard `can_view_cost=False`, isolasi lintas tenant (`404`), dan pencatatan `AuditLog`.

## [Check & Balance]
- Fitur laporan SAK & PDF existing di `backend/app/controllers/reports_controller.py`, `backend/app/services/dashboard_service.py`, `backend/app/services/inventory_service.py`, dan `backend/app/services/stock_opname_service.py` tetap utuh tanpa perubahan kontrak API.
- Semua file `.py` mematuhi pengetikan ketat Python 3.9 (`Optional[...]`, `List[...]`, `Dict[...]`, `Tuple[...]`, tanpa `X | Y`).

## [Implementasi]
1. Definisikan kontrak respons terpusat pada `practical_finance_schema.py` untuk 9 kartu praktis (Untung, Rugi / Kerugian, Total Pendapatan, Total Pengeluaran, Hutang Baru, Bayar Hutang, Total Sisa Hutang, Uang Siap Pakai, Nilai Barang di Gudang).
2. Implementasikan `build_practical_finance_report` di `practical_finance_service.py` dengan konversi waktu WIB (`Asia/Jakarta`), isolasi DP vs cicilan `ReceivablePayment` / `CustomerInvoicePayment`, pembacaan susut `StockOpnameSession`, dan `can_view_cost` HPP guard.
3. Implementasikan `generate_practical_finance_a4_pdf` pada `practical_finance_pdf_service.py` menggunakan builder PDF internal tanpa dependensi daemon eksternal.
4. Daftarkan rute `/api/v1/reports/practical` dan `/api/v1/reports/practical/export-pdf` di `reports_controller.py` lengkap dengan guard RBAC `finance_sak.view`, validasi cabang lintas tenant (`404`), dan `AuditLog`.

## [Verifikasi Lokal]
- AST check annotation Python 3.9 (`PY39_ANNOTATION_UNION_BAD=0`) — **PASS**.
- `py_compile` seluruh file modul & test — **PASS**.
- `venv\Scripts\python.exe tests\verify_task_91a.py` (`TestClient` + MySQL lokal) — **PASS** (`ALL TASK_91A CHECKS PASSED!`).
- Regresi `tests\verify_task_86a.py` & `tests\verify_task_90a.py` — **PASS**.

## [Deploy]
- Task backend `TASK_91A` selesai terverifikasi lokal (tanpa perubahan `frontend/` dan tanpa `git push` sesuai ruang lingkup `TASK_91A`).
