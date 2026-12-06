# Laporan Audit Menyeluruh Laporan Keuangan SAK & Aliran Pembayaran Kuitansi (`TASK_44A`)

**Tanggal Audit:** 2026-12-07  
**Cakupan:** Alur Pembuatan & Pembayaran Kuitansi (`customer_invoices` — Rutin & Sekali Bayar, Penuh, Sebagian, & Kelebihan/Titipan), Jurnal Umum & Buku Besar, Laba Rugi, Neraca, Arus Kas, Laporan Pajak (PKP & UMKM), Presisi `Decimal(18,2)`, dan Isolasi `tenant_id`.  
**Verifikasi Empiris:** Diuji silang via [verify_task_44a_audit.py](file:///f:/xampp/htdocs/niatra/backend/tests/verify_task_44a_audit.py) pada `TestClient` + MySQL lokal.

---

## 1. Status Masuknya Pendapatan Pembayaran Kuitansi (Rutin & Sekali Bayar)

Pembukuan kuitansi di [invoice_service.py](file:///f:/xampp/htdocs/niatra/backend/app/services/invoice_service.py) mengikuti standar akuntansi **basis akrual** (`SAK`):

1. **Saat Kuitansi Terbit (Manual, Impor CSV/XLSX/JSON, maupun Auto-Generate Rutin Bulanan):**
   - Pendapatan diakui **1 kali saja** melalui `_post_customer_invoice_issue_journal()` (`reference_type = "customer_invoice"`):
     - **Kredit `4101` (Pendapatan Penjualan)** untuk item barang (`item_type = "goods"`).
     - **Kredit `4103` (Pendapatan Jasa & Perawatan)** untuk item jasa (`item_type = "service"`).
     - **Debit `1101` (Kas)** / **`1102` (Bank / QRIS)** sebesar pembayaran awal (`initial_paid_amount`).
     - **Debit `1103` (Piutang Usaha)** sebesar sisa tagihan (`remaining_amount`).
     - Bila pembayaran awal melebihi tagihan: **Kredit `2104` (Titipan / Uang Muka Pelanggan)** dan saldo `customers.deposit_balance` bertambah (tidak masuk sebagai pendapatan).
     - Bila ada item barang gudang: mencatat `5101` (HPP) / `1104` (Persediaan), dan `1104` / `3102` untuk aset gudang otomatis.
2. **Saat Kuitansi Dibayar / Dilunasi (`pay_customer_invoice`):**
   - Melalui `_post_customer_invoice_payment_journal()` (`reference_type = "customer_invoice_payment"`):
     - **TIDAK ada pencatatan ganda ke `4101`/`4103`.**
     - **Debit `1101` (Kas)** jika `cash` / `other` tanpa rekening bank, atau **`1102` (Bank / QRIS)** jika `transfer` / `qris` / memilih rekening bank, sebesar `amount_received`.
     - **Kredit `1103` (Piutang Usaha)** sebesar porsi pelunasan (`min(pay_amount, remaining_amount)`).
     - **Pembayaran Sebagian (Kurang Bayar):** status menjadi `partial`, `remaining_amount` berkurang presisi `Decimal(18,2)`.
     - **Kelebihan Bayar / Titipan:** selisih lebih (`overpaid_amount`) dicatat ke **Kredit `2104` (Titipan / Uang Muka Pelanggan)** + `customers.deposit_balance`, tidak menggelembungkan Laba Rugi maupun Omzet Pajak.

**Kesimpulan Aliran Kuitansi:** Bebas *double-counting* pendapatan, mendukung penuh bayar penuh, cicilan/kurang bayar, maupun kelebihan/titipan `2104`.

---

## 2. Hasil Audit per Laporan Keuangan

| Laporan | Sumber File & Fungsi | Status | Hasil Pengujian & Penjelasan |
| :--- | :--- | :--- | :--- |
| **Buku Besar & Jurnal Umum** | [reports_controller.py](file:///f:/xampp/htdocs/niatra/backend/app/controllers/reports_controller.py) (`_compute_general_ledger`) | **LULUS (Catatan UI minor)** | Seluruh jurnal terbit & bayar kuitansi tercatat otomatis dengan pengunci `total_debit == total_credit` di [accounting_service.py](file:///f:/xampp/htdocs/niatra/backend/app/services/accounting_service.py). Filter akun pada dropdown UI [financeService.ts](file:///f:/xampp/htdocs/niatra/frontend/src/services/financeService.ts) belum mencantumkan `2104` & `6109`, meski datanya tampil normal pada mode "Semua Akun". |
| **Laba Rugi (SAK)** | [reports_controller.py](file:///f:/xampp/htdocs/niatra/backend/app/controllers/reports_controller.py) (`_compute_profit_loss`) | **LULUS** | Menjumlah `4101..4109` (`credit - debit`), dikurangi `5101` (HPP) & `6101..6109` (Beban). Dalam uji silang (tagihan jasa `100.000` + rutin barang `200.000` & jasa `50.000` + bayar sebagian `50.000` + bayar lebih `300.000`), total pendapatan akurat **`Rp 350.000,00`** (tanpa ganda & tanpa titipan `50.000`). |
| **Neraca (SAK)** | [reports_controller.py](file:///f:/xampp/htdocs/niatra/backend/app/controllers/reports_controller.py) (`_compute_balance_sheet`) | **LULUS** | Menghitung kumulatif `<= as_of_date` untuk Aset, Kewajiban, Ekuitas, dan `current_earnings`. Uji silang menghasilkan `is_balanced = True`: Aset **`Rp 400.000,00`** (`1101 Kas 300k + 1102 QRIS 50k + 1103 Piutang 50k`) = Kewajiban **`Rp 50.000,00`** (`2104 Titipan`) + Laba **`Rp 350.000,00`**. |
| **Arus Kas (SAK)** | [cashflow_pdf_service.py](file:///f:/xampp/htdocs/niatra/backend/app/services/cashflow_pdf_service.py) (`compute_sak_cash_flow`) | **LULUS** | Menghitung mutasi `1101` & `1102` berdasarkan tanggal pembayaran nyata (`JournalEntry.entry_date`), bukan saat piutang terbit. Uji silang mencatat kas masuk **`Rp 350.000,00`** (`1101 +300k`, `1102 +50k`), saldo akhir **`Rp 350.000,00`**. |
| **Laporan Pajak** | [reports_controller.py](file:///f:/xampp/htdocs/niatra/backend/app/controllers/reports_controller.py) (`_compute_tax_summary`) & [tax_record_service.py](file:///f:/xampp/htdocs/niatra/backend/app/services/tax_record_service.py) | **PERLU PERHATIAN (Celah Terdeteksi)** | Tagihan jasa kuitansi (`4103`) **sudah masuk** ke `other_revenue_amount` -> `total_taxable_turnover` -> estimasi PPh Final UMKM. **Namun item barang kuitansi (`4101`) dan PPN PKP kuitansi belum masuk ke perhitungan Pajak** (rincian di Bagian 4). |

---

## 3. Kesesuaian SAK, Presisi `Decimal(18,2)`, & Keamanan `tenant_id`

- **Presisi `Decimal(18,2)`:** Seluruh perhitungan jurnal, piutang, titipan, laporan SAK, dan pajak memakai `Decimal` + `ROUND_HALF_UP`, serta fungsi `to_decimal()` menolak `float` dan `bool`. (`float` hanya dipakai untuk koordinat gambar PDF di `cashflow_pdf_service.py`, bukan nominal uang.)
- **Isolasi `tenant_id`:** Semua query laporan, pajak, kuitansi, dan `TaxRecord` mengunci `tenant_id = require_user_tenant_id(current_user)` dari token JWT aktif. Hasil uji silang Tenant B menghasilkan `0.00` di Laba Rugi, Neraca, dan Arus Kas.
- **Keterlacakan Audit:** Pembuatan kuitansi, pelunasan, ekspor CSV, dan konfirmasi bayar pajak tercatat di `audit_logs`.

---

## 4. Temuan Celah / Risiko & Rekomendasi Tindak Lanjut

1. **[SEDANG-TINGGI] Omzet Barang Kuitansi (`4101`) Belum Terhitung di Laporan Pajak (`_compute_tax_summary`):**
   - **Fakta Kode & Uji Silang:** Pada `_compute_tax_summary()` ([reports_controller.py](file:///f:/xampp/htdocs/niatra/backend/app/controllers/reports_controller.py#L365-L449)), `pos_taxable_turnover` hanya mengambil `SalesTransaction.dpp_amount` (kasir POS), sedangkan `other_revenue_amount` hanya menjumlah akun `NON_POS_REVENUE_CODES = ("4103", "4104", "4105", "4109")`. Item barang (`item_type = "goods"`) pada kuitansi yang dijurnal ke **`4101`** tidak ikut terjumlah. Dalam uji silang: Laba Rugi `Rp 350.000,00`, tetapi `total_taxable_turnover` di Pajak hanya `Rp 150.000,00` (item barang `Rp 200.000,00` tidak ikut PPh UMKM).
   - **Rekomendasi:** Sertakan pendapatan `4101` yang berasal dari `reference_type = "customer_invoice"` ke `other_revenue_amount` (atau hitung seluruh kredit bersih `4101` dikurangi `pos_taxable_turnover` yang sudah dihitung dari `SalesTransaction`) agar omzet Laba Rugi dan Omzet Kena Pajak selalu selaras.
2. **[SEDANG] Mode PKP (PPN) pada Kuitansi (`CustomerInvoice`):**
   - **Fakta Kode:** Model `CustomerInvoice` belum memiliki kolom `is_pkp_applied` / `tax_amount` (`2102 Utang PPN Keluaran`), berbeda dengan `SalesTransaction` dan `RecurringInvoice` lama.
   - **Rekomendasi:** Jika tenant mengaktifkan PKP (`setting.is_pkp && setting.tax_enabled`), tambahkan opsi PPN pada `CustomerInvoice` atau catatan tegas di UI bahwa kuitansi tidak memungut PPN otomatis.
3. **[RENDAH] Zona Waktu Filter Pajak POS (`UTC` vs `WIB`):**
   - **Fakta Kode:** `_compute_tax_summary()` memakai batas `tzinfo=timezone.utc` untuk `SalesTransaction.sale_date`, sementara Dashboard & ringkasan kuitansi memakai WIB (`UTC+7`), sehingga transaksi POS pukul `00:00–06:59 WIB` pada awal/akhir bulan dapat berbeda tanggal laporannya.
   - **Rekomendasi:** Selaraskan jendela `sale_date` di `_compute_tax_summary()` ke WIB (`UTC+7`) seperti `dashboard_service.py`.
4. **[RENDAH] Fitur Pemakaian Saldo Titipan (`2104`) & Filter UI COA:**
   - **Fakta Kode:** Kelebihan bayar sudah aman tersimpan di `2104` dan `customers.deposit_balance`, tetapi belum ada tombol/aksi untuk *memotong* saldo titipan (`Debit 2104 / Kredit 1103`) pada tagihan berikutnya, dan `COA_FILTER_OPTIONS` di [financeService.ts](file:///f:/xampp/htdocs/niatra/frontend/src/services/financeService.ts#L454-L479) belum mendaftarkan `2104` & `6109`.
   - **Rekomendasi:** Tambahkan akun `2104` & `6109` di dropdown filter Buku Besar dan tambahkan opsi "Potong dari Saldo Titipan Pelanggan" pada pelunasan kuitansi berikutnya.
