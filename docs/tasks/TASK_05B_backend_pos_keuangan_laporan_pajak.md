# TASK_05B — Backend API POS Sales-First, Piutang, Biaya Harian, Laporan SAK & Laporan Pajak

## [Scope]
- Buat skema Pydantic berbasis `Decimal` dan validasi ketat:
  - [backend/app/schemas/pos_schema.py](file:///f:/xampp/htdocs/niatra/backend/app/schemas/pos_schema.py)
  - [backend/app/schemas/finance_schema.py](file:///f:/xampp/htdocs/niatra/backend/app/schemas/finance_schema.py)
- Buat controller API baru & daftarkan pada [backend/app/main.py](file:///f:/xampp/htdocs/niatra/backend/app/main.py):
  - [backend/app/controllers/pos_controller.py](file:///f:/xampp/htdocs/niatra/backend/app/controllers/pos_controller.py) (`/api/v1/pos/*` dan `/api/v1/inventory/*`)
  - [backend/app/controllers/finance_controller.py](file:///f:/xampp/htdocs/niatra/backend/app/controllers/finance_controller.py) (`/api/v1/finance/receivables*` dan `/api/v1/finance/expenses*`)
  - [backend/app/controllers/reports_controller.py](file:///f:/xampp/htdocs/niatra/backend/app/controllers/reports_controller.py) (`/api/v1/reports/*`)
- Perbarui [backend/app/controllers/operations_controller.py](file:///f:/xampp/htdocs/niatra/backend/app/controllers/operations_controller.py) agar `/export/transactions` mengekspor data real `sales_transactions`.
- Buat script verifikasi [backend/tests/verify_task_05b.py](file:///f:/xampp/htdocs/niatra/backend/tests/verify_task_05b.py).

## [Check & Balance]
- Gunakan `Decimal` secara mutlak tanpa `float` di skema maupun logika perhitungan.
- Gunakan `Optional[...]`, `List[...]`, `Dict[...]`, `Union[...]` dari `typing` untuk kompatibilitas Python 3.9 cPanel.
- Kunci seluruh endpoint dengan `require_permission(...)`, isolasi `tenant_id` dari token sesi JWT, proteksi CSRF cookie/header, serta masking HPP (`can_view_cost`).

## [Implementasi]
1. Implementasikan skema `pos_schema.py` dan `finance_schema.py`.
2. Implementasikan `pos_controller.py`: `bootstrap`, `POST /sales` (idempotensi `client_request_id`, hitung PKP/non-PKP tanpa ongkir, tempo/DP, auto-journal & Gudang Fallback, teks struk WA), riwayat/detail nota dengan masking HPP, dan kartu stok + `stock-in`.
3. Implementasikan `finance_controller.py`: daftar piutang (`unpaid`/`partial` + status overdue), pelunasan piutang idempoten + jurnal, dan pencatatan biaya harian (`6101..6103`) serta setor titipan ongkir (`2103`).
4. Implementasikan `reports_controller.py`: Laba Rugi, Neraca (`is_balanced`), Arus Kas (`1101`/`1102`), Buku Besar, Ringkasan Pajak PKP/UMKM (memisahkan Titipan Ongkir `2103`), dan ekspor CSV UTF-8 BOM anti-Formula Injection.

## [Verifikasi Lokal]
- Cek AST Python 3.9 seluruh file baru/diubah.
- Jalankan `verify_task_05b.py` (bootstrap, POS direct PKP + ongkir + packing + tempo, idempotensi, masking Seller `can_view_cost=False`, pelunasan piutang, biaya/setor ongkir `2103`, neraca seimbang, rugi laba, arus kas, tax-summary, ekspor CSV, anti-IDOR) dan uji regresi `verify_task_02.py`.
- Perbarui `docs/PROGRESS.md`.

## [Deploy]
- Belum `git push` pada tahap ini (push dilakukan setelah modul frontend Paket Utama selesai di akhir TASK_05D).
