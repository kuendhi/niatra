# TASK_47A — Tombol/Aksi Sinkronisasi & Rekonsiliasi Jurnal SAK untuk Data Existing di Server Produksi (Tanpa SSH) + Auto-Deploy

## [Scope]
- Backend Service, Schema, Controller & Router:
  - `backend/app/services/tax_record_service.py`
  - `backend/app/services/accounting_service.py`
  - `backend/app/schemas/finance_schema.py`
  - `backend/app/controllers/accounting_controller.py`
  - `backend/app/main.py`
- Frontend Layanan, Komponen & Halaman Keuangan:
  - `frontend/src/services/financeService.ts`
  - `frontend/src/components/finance/SakReconcileAction.tsx`
  - `frontend/src/pages/finance/FinanceHubPage.tsx`
  - `frontend/src/pages/finance/GeneralLedgerPage.tsx`
- Verifikasi & Dokumentasi:
  - `backend/tests/verify_task_47a.py`
  - `docs/PROGRESS.md`

## [Check & Balance]
- Pertahankan seluruh fitur existing (`POS`, `Wizard`, `Anti-Rugi 2%`, `Buat Kuitansi`, `Piutang/KOL`, `Rekap AI`, `Stock Opname`, `TASK_46A`, `TASK_46B`, serta isolasi `tenant_id`).
- Patuhi Python 3.9 strict (`Optional`, `List`, `Dict`, `Union`, nol `X | None`), `Decimal(18,2)`, dan Tema Biru Kolam Ikan (`Barlow`, `#0A6EBD`, `#063A5E`, `#2EC5E6`, `#E6F4FB`).

## [Implementasi]
1. **Endpoint Backend `POST /api/v1/accounting/reconcile`:**
   - Terproteksi JWT + CSRF + `require_permission("finance_sak", "create_edit")` + Rate Limiter + `AuditLog` + `tenant_id` mutlak dari token aktif.
   - Mendukung `dry_run` opsional berbasis MySQL `SAVEPOINT` (`begin_nested()`).
   - Menjalankan `reconcile_tenant_sak_journals(db, tenant_id)`: deduplikasi jurnal, pembersihan orphan, pembersihan `3102` Gudang Fallback / reklasifikasi ke `2101`, melengkapi jurnal tagihan/pembayaran/POS/pemasukan/pengeluaran yang belum berjurnal tanpa menggandakan stok atau pembayaran, menyeragamkan `JRN-YYYYMMDD-XXXX`, menyelaraskan total header Debit=Kredit, dan merapikan `tax_records` tenant aktif.
2. **UI Ramah Petani Tanpa SSH (`SakReconcileAction.tsx`):**
   - Tombol **`Sinkronkan & Rapikan Jurnal`** (`min-h-[44px]`) di `/app/finance` dan `/app/finance/general-ledger`.
   - Dialog konfirmasi singkat dengan opsi **Cek Dulu (Pratinjau)** (`dry_run`) dan **Ya, Sinkronkan Sekarang**, ringkasan hasil ramah petani, serta auto-reload data laporan setelah selesai.

## [Verifikasi Lokal]
- AST & `py_compile` Python 3.9 strict pada seluruh file `.py`.
- `backend/tests/verify_task_47a.py` (RBAC/CSRF, `dry_run`, run #1 backfill/cleanup, run #2 idempotency, isolasi `tenant_id`) + tes regresi (`46b`, `46a`, `45a`, `44a_audit`, `43a`, `40a`, `35a`).
- `npm run build` di `frontend/` (`MAP_COUNT=0`, `dist/version.json`).

## [Deploy]
- Pastikan nol daemon berjalan (`uvicorn`/`vite`), update `docs/PROGRESS.md`, `git status`, `git add .`, `git commit`, dan `git push origin main`.
