# TASK_48A — Tampilkan Nama Item di Semua Laporan Penjualan & Laporan Keuangan (POS & Wizard) Secara Rapi & Kompak di HP + Auto-Deploy

## [Scope]
### Backend
- `backend/app/services/accounting_service.py`
  - Tambah helper `format_compact_items_summary`, `strip_items_summary_from_description`, dan `resolve_journal_items_summary_map` (batch query ketat per `tenant_id`, zero N+1, Python 3.9 strict).
  - Sertakan ringkasan item kompak pada deskripsi jurnal baru di `post_pos_sale_journal`, `_post_pos_sale_journal_lines_only`, dan `post_receivable_payment_journal`.
- `backend/app/services/invoice_service.py`
  - Sertakan `format_compact_items_summary` pada `_post_customer_invoice_issue_journal`.
- `backend/app/schemas/finance_schema.py` & `backend/app/schemas/pos_schema.py`
  - Tambah field opsional `items_summary: Optional[str] = None` pada `ReceivableItemResponse`, `AccountBalanceLine`, `CashFlowMovementItem`, `GeneralLedgerEntryItem`, dan `PosSaleResponse`.
- `backend/app/controllers/pos_controller.py`, `backend/app/controllers/finance_controller.py`, `backend/app/controllers/reports_controller.py`
  - Suntikkan `items_summary` dinamis (untuk transaksi baru maupun historis) serta perluas pencarian kata kunci agar cocok ke nama item terjual pada POS Riwayat Nota, Piutang, Arus Kas, Buku Besar, Laba Rugi, Neraca, dan ekspor CSV/PDF A4.
- `backend/app/services/cashflow_pdf_service.py` & `backend/app/services/financial_report_pdf_service.py`
  - Tampilkan baris ringkas `Item: ...` dengan ukuran kompak pada PDF A4 Arus Kas, Buku Besar, Piutang, Laba Rugi, dan Neraca tanpa tumpang tindih.

### Frontend
- `frontend/src/utils/formatters.ts`, `frontend/src/services/financeService.ts`, `frontend/src/services/posService.ts`
- `frontend/src/pages/finance/CashFlowPage.tsx`, `GeneralLedgerPage.tsx`, `ReceivablesPage.tsx`, `ProfitLossPage.tsx`, `BalanceSheetPage.tsx`
- `frontend/src/pages/PosCashierPage.tsx`, `frontend/src/pages/customers/CustomerDetailPage.tsx`

### Dokumentasi & Tes
- `backend/tests/verify_task_48a.py`
- `docs/PROGRESS.md`

## [Check & Balance]
- Tidak mengubah kontrak lama API (seluruh field baru `items_summary` bersifat opsional `default=None`).
- Tidak mengubah rumus `Decimal(18,2)` atau pemisahan akun SAK `4109` / `6109` / `2103` / `3101` dari `TASK_45A`–`TASK_47A`.
- Isolasi `tenant_id` wajib dikunci di setiap query lookup item.

## [Implementasi]
1. Bangun formatter item kompak (`A, B` atau `A (+N item)`) + batch enrichment berbasis `reference_type`/`reference_id` agar data historis juga otomatis terisi nama item.
2. Perbarui semua endpoint JSON, CSV (`sales`, `general_ledger`, `profit_loss`), dan generator PDF A4 (`cash_flow`, `general_ledger`, `receivables`, `profit_loss`, `balance_sheet`).
3. Tampilkan sub-baris kompak `Item: ...` bertema Biru Kolam (`truncate`, anti-melar di layar HP `360px`).

## [Verifikasi Lokal]
- AST check Python 3.9 strict (`Optional[...]`, tanpa `X | None`) + `py_compile`.
- `backend/tests/verify_task_48a.py` (POS & Wizard single/multi-item, jurnal historis, PDF text extraction, CSV, dan isolasi `tenant_id`).
- Regresi `verify_task_{35a,40a,43a,44a_audit,45a,46a,46b,47a}.py`.
- `npm run build` di `frontend/` (`MAP_COUNT=0`, `dist/version.json`).

## [Deploy]
- Commit dan push terukur ke `origin main` setelah seluruh uji lokal lulus 100%.
