# TASK_65A & TASK_65B — Tanda Tangan Basah di Pengaturan + Fallback Owner + Format Dokumen Formal & Blok TTD Semua PDF A4

## [Scope]
1. **Dokumen Tugas:** `docs/tasks/TASK_65A_65B_tanda_tangan_basah_fallback_owner_dan_pdf_a4_formal.md`
2. **Backend (TASK_65A — Penyimpanan Aman & Resolver/Fallback TTD Owner):**
   - `backend/app/models/{user,tenant}.py`, `backend/app/core/init_db.py` (`users.signature_path`, `tenants.owner_signature_path`)
   - `backend/app/services/media_service.py` (`SIGNATURE_UPLOADS_DIR`, `validate_and_save_signature_webp`, `save_signature_base64`)
   - `backend/app/services/pos_finance_helpers.py` (`resolve_tenant_signer` dengan isolasi ketat `tenant_id` + fallback otomatis owner)
   - `backend/app/schemas/{auth_schema,settings_schema,pos_schema,invoice_schema,customer_recurring_schema,ai_recap_schema}.py`
   - `backend/app/controllers/{settings_controller,account_controller,auth_controller,pos_controller,customer_controller,recurring_controller,ai_recap_controller}.py`
   - `backend/app/services/{invoice_service,price_estimate_service}.py`
3. **Backend (TASK_65B — Format Formal & Blok TTD Semua 11 PDF A4 Laporan):**
   - `backend/app/services/{cashflow_pdf_service,financial_report_pdf_service}.py`
   - `backend/app/controllers/{reports_controller,finance_controller}.py`
4. **Frontend (TASK_65A + TASK_65B):**
   - `frontend/src/types/niatra.ts`, `frontend/src/utils/media.ts`, `frontend/src/services/{invoiceService,posService,customerService,recurringService,aiRecapService}.ts`
   - `frontend/src/components/{WetSignaturePadCard,A4FormalSignatureBlock}.tsx`
   - `frontend/src/pages/settings/{SettingsProfilePage,SettingsTeamPage}.tsx`
   - `frontend/src/utils/a4ReceiptPdfBuilder.ts`
   - `frontend/src/components/invoices/{InvoiceA4PrintModal,PriceEstimatePrintModal}.tsx`, `frontend/src/pages/finance/InvoiceA4Page.tsx`, `frontend/src/components/{ReceiptA4ModernPrint,CustomerReceivablePrintables,AiRecapA4Print,CustomerTransactionDetailModal}.tsx`
5. **Verifikasi & Auto-Deploy:**
   - `backend/tests/verify_task_65a.py`, `backend/tests/verify_task_65b.py`
   - `docs/PROGRESS.md`, Git Commit & Push ke `origin main`
