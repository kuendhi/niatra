# TASK_61A — Default Pembayaran Tunai (`cash`) di Semua Alur + Tombol & Fitur "Terima Pembayaran" di Pembuatan Invoice + Auto-Deploy

## [Scope]
- `backend/app/schemas/invoice_schema.py`, `backend/app/schemas/finance_schema.py`, `backend/app/schemas/customer_recurring_schema.py`, `backend/app/services/invoice_service.py`
- `backend/tests/verify_task_61a.py`
- `frontend/src/utils/paymentMethods.ts`, `frontend/src/services/invoiceService.ts`
- `frontend/src/pages/finance/CustomerInvoicesPage.tsx`
- `frontend/src/components/dashboard/DashboardInvoiceSection.tsx`
- `frontend/src/pages/finance/RecurringInvoicePayPage.tsx`, `frontend/src/pages/finance/TaxReportPage.tsx`
- `frontend/src/pages/PosCashierPage.tsx`, `frontend/src/pages/wizard/SaleWizardPage.tsx`
- `docs/PROGRESS.md`

## [Check & Balance]
- Seluruh opsi metode bayar (`Tunai`, `Transfer Bank`, `QRIS`, `Payment Gateway`, `Lainnya`, & `Tempo / DP` pada POS/Wizard) tetap dapat dipilih bebas tanpa terkunci.
- Perhitungan tagihan, bayar sebagian, bayar lebih/titipan (`2104`), & jurnal SAK tetap presisi `Decimal(18,2)` dengan isolasi mutlak `tenant_id` JWT.

## [Implementasi]
1. Menyeragamkan default metode pembayaran menjadi `cash` (`Tunai`) di seluruh schema Pydantic (`invoice_schema.py`, `finance_schema.py`, `customer_recurring_schema.py`), `invoice_service.py`, serta seluruh state & reset form frontend (`CustomerInvoicesPage.tsx`, `DashboardInvoiceSection.tsx`, `RecurringInvoicePayPage.tsx`, `TaxReportPage.tsx`, `PosCashierPage.tsx`, `SaleWizardPage.tsx`, `paymentMethods.ts`, & `invoiceService.ts`).
2. Menambahkan tombol **`Simpan & Terima Bayar`** (`min-h-[48px]`, Tema Biru Kolam `.anim-bounce-btn`) di halaman pembuatan invoice (`CustomerInvoicesPage.tsx` & `DashboardInvoiceSection.tsx`) yang menyimpan invoice resmi lalu langsung membuka modal **Terima Pembayaran** (default `Tunai`, dukung bayar penuh/sebagian/kelebihan titipan `Decimal(18,2)` serta QRIS/Transfer/Gateway + bukti opsional).

## [Verifikasi Lokal]
- AST Python 3.9 strict (`0` union `|`), `py_compile`, `backend/tests/verify_task_61a.py` + regresi `verify_task_40a.py` / `verify_task_53a.py` / `verify_task_55a.py`.
- `npm run build` di `frontend/` (`tsc -b && vite build`, `MAP_COUNT=0`, `dist/version.json`) & nol daemon latar belakang.

## [Deploy]
- Update `docs/PROGRESS.md`, `git add .`, `git commit -m "feat(invoices): set cash as default payment method across payment flows and add receive payment button and action on invoice creation (TASK_61A)"`, `git push origin main`.
