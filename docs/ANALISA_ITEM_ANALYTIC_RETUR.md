# Analisa Item Analytic, Pelanggan, Keterpakaian di POS/Dashboard & Pemisahan Retur vs Bukan Retur (`TASK_108`)

## 1. Analisa Hal 1: Jadwal / Alur Pembaruan Item Analytic & Pelanggan
- **Mekanisme Pembaruan:** Aplikasi Niatra **tidak memakai cronjob atau background scheduler** untuk menghitung *Item Analytic* maupun analitik pelanggan.
- **Perhitungan Real-Time / On-Demand:**
  - Endpoint `GET /api/v1/finance/analytics-report` (`build_finance_analytics_report()` di `backend/app/services/finance_analytics_service.py`) mengagregasi data secara langsung (*real-time*) dari tabel live (`KoiItem`, `SalesTransaction`, `SalesItem`, `Customer`) serta metrik kredit `compute_credit_from_sales()` (`customer_credit_service.py`), dengan isolasi ketat `tenant_id` dan presisi `Decimal(18,2)`.
  - Halaman frontend `/app/finance/analytics-report` (`AnalyticsReportPage.tsx`) otomatis memuat ulang saat halaman dibuka, periode/kata kunci diubah, koneksi kembali online (`online` / `niatra-network-change`), atau sinkronisasi offline selesai (`niatra-sync-status`).
  - Saat transaksi POS (`create_pos_sale` di `pos_controller.py`) disimpan, barang non-katalog langsung tersinkron ke `MasterItem` (`ensure_transaction_item_registered`) dan pelanggan non-generik otomatis tercatat ke tabel `customers` (`resolve_or_create_tenant_customer`).

## 2. Keterpakaian Item Barang & Pelanggan di POS maupun Pembayaran/Pemasukan Dashboard
- **Kasir POS (`PosCashierPage.tsx`) & Wizard Penjualan (`SaleWizardPage.tsx`):**
  - Pelanggan dari hasil analisa pembeli langsung muncul lewat `SmartCustomerNameInput` (`GET /api/v1/customers/suggestions`, terisolasi `tenant_id`).
  - Barang dari katalog & transaksi langsung muncul lewat `SmartItemNameInput` (`GET /api/v1/master-items/lookup` dan `GET /api/v1/inventory/stock-lookup`).
- **Pembayaran / Kuitansi Dashboard (`DashboardInvoiceSection.tsx`):**
  - Fitur *Terima Bayar Cepat* dan *Buat Kuitansi Cepat* sudah memakai `SmartCustomerNameInput` dan `SmartItemNameInput`.
- **Celah yang Ditemukan & Ditutup pada `TASK_108`:**
  - Pada form **Wizard Pemasukan (`IncomeWizardPage.tsx`)** dan **Catat Pemasukan (`IncomeCreatePage.tsx`)**, input pembayar/pelanggan (`payer_name` / *"Dari Siapa"*) sebelumnya masih memakai `<input type="text">` polos sehingga daftar pelanggan analisa belum bisa langsung dipilih. Kini ditingkatkan memakai `SmartCustomerNameInput` (tetap opsional dan aman untuk nama baru).

## 3. Analisa Hal 2 & Fondasi Pemisah: Retur vs Bukan Retur + 2 Wadah Terpisah
- **Kondisi Sebelum `TASK_108`:**
  - Tabel `sales_transactions` dan `sales_items` belum memiliki kolom penanda retur (`transaction_kind` / `item_bucket`), sehingga belum ada pembeda eksplisit antara transaksi penjualan biasa (*Bukan Retur*) dan transaksi *Retur*.
  - Akibatnya, `finance_analytics_service.py` hanya memiliki satu jalur agregasi untuk semua baris `SalesTransaction`.
- **Fondasi Pemisah yang Dibangun:**
  1. **Skema & Migrasi Idempoten (`core_operations.py` + `init_db.py`):**
     - `SalesTransaction.transaction_kind`: `"sale"` (**Penjualan Biasa / Bukan Retur**, default) vs `"return"` (**Retur**), ditambah `return_reference_sale_id` dan `return_reason`.
     - `SalesItem.item_bucket`: `"analytic"` (**Barang Analisa**, default) vs `"return"` (**Barang Retur**), ditambah `return_reason`.
  2. **Pencatatan & Proteksi Metrik (`pos_controller.py`, `accounting_service.py`, `customer_credit_service.py`, `dashboard_service.py`, `master_item_controller.py`):**
     - Endpoint khusus `POST /api/v1/pos/returns` mencatat retur penjualan berbasis `Decimal(18,2)` dengan pengembalian stok, jurnal retur SAK seimbang (`post_pos_return_journal`), `AuditLog`, serta isolasi `tenant_id`.
     - Perhitungan penjualan biasa di Dashboard, kredit/piutang pelanggan, sinkronisasi `MasterItem`, dan rekonsiliasi jurnal SAK mengecualikan `transaction_kind == "return"` / `item_bucket == "return"` agar data retur tidak mencemari omzet penjualan biasa.
  3. **2 Wadah Terpisah Siap Pakai (`analytics_schema.py`, `finance_analytics_service.py`, `AnalyticAndReturnBucketsPanel.tsx`):**
     - **`analytic_items_bucket` (Wadah Barang Analisa / Bukan Retur):** Memuat item barang terjual & pelanggan transaksi biasa untuk grafik, terlaris, teruntung, dan loyalitas.
     - **`return_items_bucket` (Wadah Barang Retur):** Memuat khusus item barang yang diretur (`return_qty`, `return_amount` `Decimal(18,2)`, alasan retur, tanggal retur terakhir) dan pelanggan retur, siap diolah ke tampilan Dashboard pada tahap berikutnya.
