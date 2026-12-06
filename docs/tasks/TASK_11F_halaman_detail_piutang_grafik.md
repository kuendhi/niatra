# TASK_11F — Halaman Baru Detail Piutang, Grafik Ringkasan Status Pelunasan & Jatuh Tempo, serta Aksi Cetak A4, Thermal & WhatsApp

## [Scope]
- `backend/app/schemas/customer_recurring_schema.py` & `backend/app/controllers/customer_controller.py`: Endpoint `GET /api/v1/customers/receivables` (`status` filter `all`/`overdue`/`kol_1_2`/`kol_3_5`/`active_debt` + `q` pencarian, `summary` eksekutif `Decimal(18,2)`, `kol_breakdown`, `vendor_info`, dan `items` per pelanggan lengkap dengan `unpaid_invoices` & `items_summary` tanpa HPP).
- `frontend/src/services/customerService.ts`: Tipe & helper `getCustomerReceivables(...)`.
- `frontend/src/components/ReceivablesSummaryCards.tsx`: 3 kartu metrik utama (Sudah Lunas, Belum Lunas/Sisa Hutang, Lewat Jatuh Tempo) + 1 kartu grafik komposisi piutang & KOL 1–5 berbasis inline SVG ringan offline.
- `frontend/src/components/CustomerReceivablePrintables.tsx`: Pratinjau & cetak **Rekap Piutang A4** (`@page { size: A4 portrait; margin: 12mm; }`), cetak **Thermal** (`NiatraBridge`/browser sempit), dan generator pesan **WhatsApp** per pelanggan.
- `frontend/src/pages/customers/CustomerReceivablesPage.tsx`: Halaman penuh `/app/customers/receivables` (dan alias `/app/receivables`) dengan filter cepat, daftar piutang terurut tingkat keterlambatan/KOL, ringkasan item dibeli waktu itu, dan 3 tombol aksi (**Cetak A4**, **Cetak Thermal**, **Kirim WA**).
- `frontend/src/App.tsx`, `frontend/src/components/AppShell.tsx`, `frontend/src/components/MobileBottomNavModal.tsx`, `frontend/src/pages/customers/CustomersPage.tsx`: Navigasi `Detail Piutang`.
- `backend/tests/verify_task_11f.py`: Uji `GET /api/v1/customers/receivables`, akurasi `Decimal`, item transaksi, isolasi `tenant_id`, dan zero-regression `verify_task_11d.py` & `verify_task_11e.py`.

## [Verifikasi & Deploy]
- AST Python 3.9, `verify_task_11f.py`, `verify_task_11e.py`, `verify_task_11d.py`, `npx tsc --noEmit`, `npm run build` (`sourcemap: false`, `0` `.map`, `dist/version.json`), update `docs/PROGRESS.md`, & `git push origin main`.
