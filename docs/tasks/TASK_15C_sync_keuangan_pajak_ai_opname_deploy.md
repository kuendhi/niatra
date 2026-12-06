# TASK_15C — Sinkronisasi Real-Time Halaman Keuangan, Pajak, Analitik, Rekap AI & Stock Opname + Finalisasi Auto-Deploy

## [Scope]
- `backend/app/models/core_operations.py` & `backend/app/models/stock_opname.py` — Penambahan kolom idempoten `client_request_id` pada `TaxRecord` & `StockOpnameSession`.
- `backend/app/core/init_db.py` — Penambahan `_ensure_phase15c_columns()` dalam `run_migrations()`.
- `backend/app/services/media_service.py` — Helper `save_transaction_proof_base64()` yang mendekode & memvalidasi bukti bayar offline base64 lewat `validate_and_save_transaction_webp()` (`<= 200 KB` WebP).
- `backend/app/schemas/finance_schema.py` & `backend/app/services/tax_record_service.py` — Idempotensi `confirm_tax_payment` berdasar `client_request_id` dan dukungan decode `payment_proof_base64` saat sinkronisasi pembayaran pajak offline.
- `backend/app/schemas/stock_opname_schema.py` & `backend/app/services/stock_opname_service.py` — Idempotensi `create_stock_opname_session` berdasar `client_request_id`.
- `frontend/src/utils/androidBridge.ts`, `frontend/src/utils/localOfflineStore.ts`, `frontend/src/stores/syncStore.tsx`, `frontend/src/components/TransactionImagePicker.tsx` — Penambahan `tax_payment` & `stock_opname` pada outbox queue, pre-warm cache keuangan/pajak/AI/opname, pembersihan struk tertunda pasca sync, serta dukungan data URI terkompresi `< 200 KB` saat offline untuk bukti bayar pajak.
- `frontend/src/services/{financeService,aiRecapService,stockOpnameService}.ts` — Cache lokal baca offline & antrean tulis idempoten untuk Arus Kas, Pajak (+ bukti), Analitik Item & Pelanggan, Log Rekap AI, & Stock Opname.
- `frontend/src/pages/finance/{CashFlowPage,TaxReportPage,AnalyticsReportPage}.tsx`, `frontend/src/pages/AiRecapLogPage.tsx`, `frontend/src/pages/inventory/StockOpnamePage.tsx` — Listener rekoneksi/sync otomatis, mempertahankan accordion per hari/item log, serta indikator Biru Kolam ramah petani (`min-h-[44px]`).
- `docs/OFFLINE_AUDIT_15.md` & `docs/PROGRESS.md` — Finalisasi matriks audit offline & log selesai `TASK_15A–15C`.

## [Check & Balance]
- Fitur existing pajak (`verify_task_11g.py`), analitik & AI (`verify_task_12c/12d.py`), serta Stock Opname (`verify_task_14b.py`) tetap terjaga tanpa regresi.
- Bukti gambar pajak offline tetap divalidasi magic-bytes dan dikompres ulang ke WebP `<= 200 KB` oleh server saat tersinkronisasi.

## [Implementasi]
1. Idempotensi backend (`tax_records`, `stock_opname_sessions`, & decode aman bukti base64 offline -> WebP).
2. Cache baca & outbox tulis idempoten pada service Keuangan, Pajak, Analitik, Rekap AI, & Stock Opname + prapemanasan (`warmTenantOfflineCache`).
3. Pemasangan listener rekoneksi/sync real-time & banner status Biru Kolam pada halaman Arus Kas, Pajak, Analitik, Log Rekap AI (accordion tetap utuh + pesan offline untuk generate AI baru), dan Stock Opname.

## [Verifikasi Lokal]
- Backend: Python 3.9 strict AST/`py_compile`, `init_db.py` 2x, `TestClient` idempotensi pembayaran pajak berbukti base64 offline + Stock Opname replay + isolasi tenant, serta regresi `verify_task_11g.py`, `verify_task_12d.py`, & `verify_task_14b.py`.
- Frontend: `tsc -b && vite build` (`MAP_COUNT=0`, `dist/version.json`) & nol daemon berjalan.

## [Deploy]
- Commit & push `origin/main` untuk auto-deploy ke Shared Hosting.
