# TASK_09F — Format Input Rupiah Otomatis & Lampiran Gambar Opsional (<= 200 KB)

## [Scope]
- `backend/app/models/{accounting,core_operations}.py` & `backend/app/core/init_db.py` — Tambah `attachment_url` (`VARCHAR(255)`, nullable) secara idempoten pada `sales_items`, `sales_transactions`, `operational_incomes`, `operational_expenses`, & `journal_entries`.
- `backend/app/services/media_service.py`, `backend/app/controllers/media_controller.py`, & `backend/app/main.py` — Endpoint `POST /api/v1/media/transaction-image` (auth JWT + CSRF + Tenant Guard + izin `pos`/`finance_sak`, terima hingga 20 MB, magic bytes JPEG/PNG/WebP, resize maks `1280px`, kompres iteratif WebP `<= 200 KB`, UUID acak, & Audit Log) serta validator `sanitize_internal_attachment_url`.
- `backend/app/schemas/{pos_schema,finance_schema}.py`, `backend/app/services/accounting_service.py`, `backend/app/controllers/{pos,finance,reports}_controller.py` — Terima, validasi, simpan, teruskan `attachment_url` ke jurnal SAK, Audit Log, serta kembalikan di POS, Pemasukan, Pengeluaran, Buku Besar, & Arus Kas.
- `frontend/src/components/{RupiahInput,TransactionImagePicker,ImagePreviewLightbox}.tsx` — Komponen input titik ribuan real-time (`inputMode="numeric"`), pemilih & kompresor canvas browser `<= 200 KB` ramah Android WebView/browser, & pratinjau lightbox.
- `frontend/src/services/{mediaService,posService,financeService}.ts`, `frontend/src/pages/wizard/{Sale,Income,Expense}WizardPage.tsx`, `frontend/src/pages/PosCashierPage.tsx`, `frontend/src/components/pos/ReceiptPreviewModal.tsx`, `frontend/src/pages/finance/{IncomeCreate,ExpenseCreate,Incomes,Expenses,GeneralLedger,CashFlow}Page.tsx` — Integrasi `RupiahInput`, `TransactionImagePicker`, dan thumbnail lampiran di riwayat/log.
- `backend/tests/verify_task_09f.py` — Pengujian otomatis upload `<= 200 KB`, penolakan file palsu, penyimpanan & pemanggilan `attachment_url` di POS, Pemasukan, Pengeluaran, & Buku Besar.

## [Check & Balance]
- Alur Wizard (`TASK_09A`), POS (`TASK_05C`), Pemasukan/Pengeluaran (`TASK_07`), RBAC `can_view_cost`, & OfflineSyncQueue Android tetap berjalan utuh tanpa regresi.
- Semua nominal tetap presisi `Decimal(18,2)` (dilarang `float`) & file `.py` patuh Python 3.9 strict.

## [Verifikasi Lokal]
- AST check Python 3.9 strict + jalankan `init_db.py` 2x idempoten.
- Jalankan `verify_task_09f.py`, `verify_task_05b.py`, & `verify_task_07a.py`.
- `tsc --noEmit` & `npm run build` bebas error, `MAP_COUNT=0`.
- Uji browser `360x800` & `1280x800`: format titik `150.000`/`350.000`, kompresi gambar > 2 MB jadi `<= 200 KB`, thumbnail & lightbox di POS/Pemasukan/Pengeluaran/Buku Besar, serta `can_view_cost = false` tetap menyembunyikan HPP.

## [Deploy]
- Update `docs/PROGRESS.md`, lalu `git add .`, `git commit`, dan `git push origin main`.
