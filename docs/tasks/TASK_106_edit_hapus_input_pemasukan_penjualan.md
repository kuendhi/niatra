# TASK_106_EDIT_HAPUS_INPUT_PEMASUKAN_PENJUALAN — Edit & Hapus Aman Input Pemasukan & Penjualan Ramah Petani + Auto-Deploy

## [Scope]
- Backend Services, Schemas, Controllers & Tests:
  - `backend/app/schemas/finance_schema.py`, `backend/app/schemas/pos_schema.py`
  - `backend/app/services/inventory_service.py`, `backend/app/services/accounting_service.py`
  - `backend/app/controllers/finance_controller.py`, `backend/app/controllers/pos_controller.py`
  - `backend/tests/verify_task_106.py`
- Frontend Services & Pages:
  - `frontend/src/services/financeService.ts`, `frontend/src/services/posService.ts`
  - `frontend/src/pages/finance/IncomesPage.tsx`, `frontend/src/pages/wizard/IncomeWizardPage.tsx`
  - `frontend/src/pages/PosCashierPage.tsx`

## [Check & Balance]
- Menjaga integritas Anti-Rugi 2% (`validate_anti_loss_margin`), keseimbangan Debit = Kredit Jurnal SAK (`Decimal(18,2)`), perlindungan nota dengan cicilan piutang susulan (`ReceivablePayment`), dan isolasi `tenant_id`.
- Memastikan kompatibilitas Python 3.9 (`Optional`, `List`, `Dict`, `Tuple`, nol union `|`) dan Tema Biru Kolam (`Barlow`, `#0A6EBD`, `#063A5E`, `#2EC5E6`, `#E6F4FB`, `#FFFFFF`, `#0B2A3F`).

## [Implementasi]
1. Menambahkan helper bersama `reverse_entries_by_reference` (`accounting_service.py`) & `restore_and_clear_movements_by_reference` (`inventory_service.py`) untuk pembalikan jurnal SAK seimbang & pemulihan stok katalog/gudang secara atomik per `tenant_id`.
2. Menambahkan endpoint `PUT/DELETE /api/v1/finance/incomes/{public_id}` (`finance_controller.py`) serta `PUT/DELETE /api/v1/pos/sales/{public_id}` (`pos_controller.py`) lengkap dengan `AuditLog`, validasi `Decimal(18,2)`, dan proteksi cicilan piutang.
3. Menambahkan tombol buka-tutup **Ubah / Hapus** yang tenang pada setiap kartu di `/app/finance/incomes` (`IncomesPage.tsx`) dan Tab **Log Struk / Riwayat Nota** `/app/pos?tab=history` (`PosCashierPage.tsx`), lengkap dengan `BottomSheetModal` form koreksi + dialog konfirmasi hapus bahasa sehari-hari (`min-h-[44px]`–`48px`) serta tautan pintas dari `IncomeWizardPage.tsx`.

## [Verifikasi Lokal]
- Cek sintaks Python 3.9 AST (`BINOP_OR=0`) dan jalankan `backend/tests/verify_task_106.py` + regresi `verify_task_05b.py` / `verify_task_09g.py` pada MariaDB sementara port `3307`.
- Jalankan `npm run build` di `frontend/` (`BUILD_EXIT=0`, `MAP_COUNT=0`, `HAS_VERSION=True`, `DAEMONS=0`).

## [Deploy]
- Perbarui `docs/PROGRESS.md`, pastikan `.env` tidak ikut ter-track dan nol daemon, lalu commit & `git push origin main`.
