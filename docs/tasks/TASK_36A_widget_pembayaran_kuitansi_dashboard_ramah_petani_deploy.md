# TASK_36A — Widget Pembayaran Kuitansi (Rutin & Sekali Bayar) Tergabung dengan Widget Lain di Dashboard (Ramah Petani) + Auto-Deploy

## [Scope]
### 1. Backend (Python 3.9 Strict, `Decimal(18,2)`, Tenant Isolation)
- `backend/app/schemas/invoice_schema.py`: Perluas `CustomerInvoiceSummaryResponse` dengan rincian presisi `Decimal(18,2)` pembayaran masuk & sisa tagihan untuk **Rutin / Bulanan** (`recurring_collected_amount`, `recurring_outstanding_amount`, `recurring_paid_this_month`, `recurring_paid_today`, `recurring_paid_count`, `recurring_unpaid_count`), **Sekali Bayar** (`one_time_collected_amount`, `one_time_outstanding_amount`, `one_time_paid_this_month`, `one_time_paid_today`, `one_time_paid_count`, `one_time_unpaid_count`), serta `paid_amount_today`.
- `backend/app/services/invoice_service.py`: Perbarui `get_customer_invoice_summary()` memakai zona tanggal WIB (`UTC+7`), pemisahan akurat `billing_mode == "recurring"` vs `"one_time"` pada uang masuk (dari `JournalEntry` akun kas/bank `1101`/`1102` + fallback `paid_amount` tanpa double-counting), serta dukungan filter `branch_public_id` opsional.
- `backend/app/schemas/dashboard_schema.py` & `backend/app/services/dashboard_service.py`: Sertakan `receipt_payments: Optional[CustomerInvoiceSummaryResponse] = None` di `GET /api/v1/dashboard/owner-summary`.

### 2. Frontend (`Tema Biru Kolam`, `Barlow`, `min-height: 44px`, Ramah Petani)
- `frontend/src/services/invoiceService.ts` & `frontend/src/services/dashboardService.ts`: Perbarui tipe DTO `CustomerInvoiceSummaryDto` & `DashboardOwnerSummaryDto`.
- `frontend/src/components/dashboard/DashboardInvoiceSection.tsx`: Rampungkan tampilan atas agar tidak memecah 5 kotak teknis terpisah di luar grid metrik dashboard; sisakan bar aksi ringkas (`+ Buat Kuitansi` wizard cepat 3 langkah & `Buka Daftar Kuitansi ->`).
- `frontend/src/pages/DashboardPage.tsx`: Gabungkan kartu widget **`Pembayaran Kuitansi`** ke dalam grid metrik utama Dashboard (berdampingan dengan `Transaksi Hari Ini`, `Pemasukan Cash Hari Ini`, `Piutang Pelanggan`, & `Tanggungan / Bulan`) serta tersedia juga untuk peran kasir/POS; menampilkan **Uang Masuk** (Hari Ini & Bulan Ini), pemisahan jelas **Rutin / Bulanan** vs **Sekali Bayar**, total **Belum Dibayar**, dan tautan 1-ketuk langsung ke `/app/invoices`.

## [Check & Balance]
- Seluruh angka `Decimal(18,2)` dashboard existing (`today_gross_profit`, `all_time_gross_profit`, `today_cash_inflow`, `total_receivables_debt`), `DailyWizardCard`, `AiRecapDashboardCard`, grafik 7 hari, dan `/app/invoices` tetap utuh 100% (`Zero-Regression`).

## [Verifikasi Lokal]
- AST check Python 3.9 (`0` pelanggaran `X | Y`).
- `backend/tests/verify_task_36a.py`: Uji tagihan `recurring` (sebagian bayar + lunas) & `one_time` (DP + lunas) memakai `Decimal(18,2)` lewat `/api/v1/invoices/summary` dan `/api/v1/dashboard/owner-summary`, pastikan `recurring + one_time == total`, tidak ada double-counting SAK, dan isolasi lintas `tenant_id`.
- `npm run build` di `frontend/` (`tsc -b && vite build`, `MAP_COUNT=0`, `dist/version.json`).

## [Deploy]
- Pastikan 0 daemon aktif, update `docs/PROGRESS.md`, commit `feat(dashboard): merge farmer-friendly receipt payment widget for recurring and one-time invoices with dashboard widgets (TASK_36A)`, dan `git push origin main`.
