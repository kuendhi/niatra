# TASK_122_DASHBOARD_REKAP_INVOICE_TAGIHAN — Pemasukan & Pengeluaran Invoice/Tagihan di Kartu Dashboard Utama

> Catatan penomoran: task sinkron-online sebelumnya memakai nomor 122 dan telah ter-deploy; labelnya kini menjadi **TASK_122S** agar nomor 122 untuk task dashboard ini sesuai instruksi terbaru. Isi task 122S tidak diubah selain label.

## [Scope]
- Backend: `backend/app/services/dashboard_service.py` (agregasi baru tagihan pelanggan), `backend/app/schemas/dashboard_schema.py` (field rincian baru, aditif dengan default `0.00`).
- Frontend: `frontend/src/services/dashboardService.ts` (DTO), `frontend/src/pages/DashboardPage.tsx` (rincian sumber pada kartu Transaksi, Pemasukan Cash, Pemasukan, Pengeluaran, Piutang).
- Test: `backend/tests/verify_task_122.py` (baru).
- Docs: file ini + baris status di `docs/PROGRESS.md` + rename label TASK_122S.

## [Check & Balance] — Hasil Audit Sumber Data Dashboard
- **Sudah masuk sebelum task ini:** POS/Wizard `SalesTransaction` (non-retur, `grand_total` saat `sale_date`), `OperationalIncome` non-`3101`, `OperationalExpense` non-`2103`, `RecurringInvoice` keuangan (pemasukan akrual saat terbit + kas saat lunas; pengeluaran akrual saat terbit), pajak terkonfirmasi saat dibayar. Kontrak ini **tidak diubah**.
- **Celah sebelum task ini:** `CustomerInvoice` (tagihan pelanggan **sekali bayar** `billing_mode="one_time"` dan **rutin/bulanan** `billing_mode="recurring"`) **tidak masuk** `today_income_total`, impas, seri 7 hari, gross profit, maupun kas dashboard — hanya tampil di kartu kuitansi terpisah (`receipt_payments`). Padahal jurnalnya akrual `4101/4103` saat terbit dan **tidak** membuat baris `OperationalIncome`, jadi tidak ada double-count bila kini ditambahkan dengan basis yang sama.
- **Anti-double-count yang dijaga:** `PriceEstimate`/Perkiraan Harga (tabel terpisah, non-SAK) tidak pernah dihitung; retur POS tetap dikecualikan; tagihan `status="cancelled"` dikecualikan; `RecurringInvoice` keuangan tetap dihitung sekali pada `issue_date` dan tidak tercampur tagihan pelanggan.
- **Semantik kartu:** pemasukan = akrual saat tagihan terbit (`total_amount` pada `invoice_date`, sama seperti POS `grand_total` dan RecurringInvoice `grand_total`); kartu Pemasukan Cash = uang diterima (`CustomerInvoicePayment.amount_received` pada `payment_date`, termasuk bayar awal/DP yang tercatat sebagai baris pembayaran); HPP tagihan = `InventoryMovement` `sale_out` berreferensi `customer_invoice`.

## [Implementasi]
1. `dashboard_service.py` §4b (baru): tagihan pelanggan non-cancelled dalam jendela 7 hari ditambahkan ke `daily_income[ invoice_date ]`; hari ini dirinci menjadi `today_customer_invoice_income`, `..._recurring_income` (bulanan/rutin), `..._one_time_income` (sekali bayar), `today_customer_invoice_count`. HPP tagihan hari ini & sepanjang masa dari `InventoryMovement.total_cost` (`reference_type="customer_invoice"`, `sale_out`) masuk `today_cogs_total`/`all_time_cogs_total` (tampilan gross tetap mengikuti gate `can_view_cost` existing).
2. Kas hari ini: pembayaran tagihan (`amount_received`, `payment_date == hari ini WIB`, join `billing_mode`) masuk `today_cash_inflow` sebagai `today_customer_invoice_cash`; rincian `today_recurring_invoice_income/expense` kini diekspos.
3. Gross sepanjang masa: pendapatan + HPP dari semua tagihan non-cancelled milik tenant ikut masuk `all_time_revenue_total`/`all_time_cogs_total`; sisa tagihan belum dibayar diekspos sebagai `invoice_receivables_total` (rincian kartu Piutang; kontrak `total_receivables_debt` POS tidak berubah).
4. `dashboard_schema.py`: 9 field baru aditif ber-default `Decimal("0.00")`/`0` (aman untuk cache offline lama). Python 3.9 strict, `Decimal(18,2)`, isolasi `tenant_id` + filter cabang existing, tanpa perubahan endpoint/auth.
5. Frontend (`Petani Simple First`, Tema Biru Kolam): kartu Transaksi menampilkan `+ N tagihan • Rp…`; kartu Pemasukan menampilkan `dari tagihan: Rp… (rutin Rp…, sekali bayar Rp…)`; Pemasukan Cash: `termasuk bayar tagihan Rp…`; Pengeluaran: `dari tagihan rutin keluar: Rp…`; Piutang: `+ tagihan belum dibayar Rp…`. Semua hanya tampil bila nilai > 0, teks kecil `pond-meta` yang sudah ada — tanpa mengubah layout/tombol kartu.

## [Verifikasi Lokal]
- [x] `backend/tests/verify_task_122.py`: seed SQLite (skema penuh `metadata.create_all`) — POS + retur, pemasukan non-POS + modal 3101, pengeluaran + pass-through 2103, RecurringInvoice pemasukan/pengeluaran, tagihan pelanggan sekali bayar + rutin/bulanan + dibatalkan + kemarin, HPP tagihan, tenant kedua — lalu `build_owner_dashboard_summary` & HTTP `GET /api/v1/dashboard/owner-summary` persis: pemasukan hari ini `2.250.000,00`, pengeluaran `270.000,00`, impas `1.980.000,00`, kas masuk `1.400.000,00`, gross hari ini `1.810.000,00`, gross sepanjang masa `1.921.111,00`, tagihan hari ini `750.000,00` (rutin `250.000,00` + sekali bayar `500.000,00`, 2 dokumen), sisa tagihan `261.111,00`; tenant-2 tidak bocor. Hasil: `VERIFY_TASK_122=ALL_PASS DB_MODE=sqlite`.
- [x] Regresi: `verify_task_121.py` tetap lulus (`VERIFY_TASK_121=ALL_PASS`). Catatan: `verify_task_12a.py` lama gagal di login superadmin password `.env` (baris 124, sebelum dashboard disentuh) — script usang terhadap auth PIN saat ini, bukan regresi task ini (diff task ini tidak menyentuh auth).
- [x] `npm run build` di `frontend/`: `tsc` bersih, `sourcemap:false`, `MAP_COUNT=0`, `dist/version.json` baru.
- [x] Nol union-type Python 3.10+ (`X | None`) pada file `.py` yang diubah (grep = 0, `py_compile` lulus); tidak ada daemon `uvicorn`/`vite` tertinggal (tidak ada dev server yang dijalankan).

## [Deploy]
- `git add .` → commit `feat(dashboard-invoices): include monthly, recurring, and one-time invoice income and expenses in dashboard cards (TASK_122)` → `git push origin main` (GitHub Actions auto-deploy ke cPanel; `.env` tidak ikut ter-track).
