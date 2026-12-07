# TASK_64A — Sisir Semua Cetak/Ekspor PDF A4 & Tampilkan Logo Outlet/Vendor di Header Dokumen/Halaman A4

## [Scope]
1. **Dokumen Tugas:** `docs/tasks/TASK_64A_logo_outlet_vendor_semua_cetak_pdf_a4_deploy.md`
2. **Backend (Model, Migrasi, Helper Prioritas Logo Outlet->Vendor, Endpoint Logo Cabang, & 11 Generator PDF SAK/Laporan A4):**
   - `backend/app/models/branch.py`, `backend/app/core/init_db.py` (`branches.logo_path` idempoten)
   - `backend/app/services/pos_finance_helpers.py` (`resolve_effective_logo_path`, `resolve_effective_logo_url`, `resolve_tenant_branch_optional`)
   - `backend/app/schemas/{branch_schema,auth_schema,pos_schema}.py`
   - `backend/app/controllers/{branch_controller,auth_controller,pos_controller,customer_controller,ai_recap_controller,recurring_controller,reports_controller,finance_controller}.py`
   - `backend/app/services/{ai_recap_service,cashflow_pdf_service,financial_report_pdf_service}.py` (sematkan logo gambar asli via Pillow+FlateDecode `/Image` XObject + fallback monogram Biru Kolam pada kop 11 laporan PDF A4)
3. **Frontend (Prioritas Logo Outlet->Vendor, Upload Logo Cabang, Generator PDF A4 Client, & Header Dokumen HTML/Print):**
   - `frontend/src/types/niatra.ts`, `frontend/src/utils/media.ts`, `frontend/src/services/posService.ts`
   - `frontend/src/pages/settings/SettingsBranchesPage.tsx` (upload/reset logo khusus outlet/cabang)
   - `frontend/src/components/AppShell.tsx`
   - `frontend/src/utils/a4ReceiptPdfBuilder.ts` (sematkan raster logo outlet/vendor `object-contain` + fallback monogram pada kuitansi, estimasi harga, nota POS, tagihan rutin, label A5, piutang A4, & rekap AI A4)
   - `frontend/src/components/invoices/{InvoiceA4PrintModal,PriceEstimatePrintModal}.tsx`, `frontend/src/pages/finance/InvoiceA4Page.tsx`, `frontend/src/components/{ReceiptA4ModernPrint,ShippingLabelA5Print,CustomerReceivablePrintables,AiRecapA4Print,CustomerTransactionDetailModal}.tsx`, `frontend/src/components/pos/ReceiptPreviewModal.tsx`, `frontend/src/components/settings/PosReceiptSettingsTab.tsx`
4. **Verifikasi & Dokumentasi:**
   - `backend/tests/verify_task_64a.py`
   - `docs/PROGRESS.md`

## [Check & Balance]
- Pertahankan seluruh endpoint dan kontrak existing POS, Invoice/Perkiraan Harga, Terima Bayar, Piutang/KOL, Rekap AI, Stock Opname, & Laporan Keuangan SAK beserta isolasi ketat `tenant_id`.
- Pastikan seluruh `.py` mematuhi Python 3.9 (`Optional[...]`, `List[...]`, `Dict[...]`, tanpa syntax `X | None`).
- Tema Biru Kolam Ikan (`#0A6EBD`, `#063A5E`, `#2EC5E6`, `#E6F4FB`, `Barlow`), semua gambar logo pada dokumen pakai `object-contain` + latar aman tanpa distorsi atau broken image.

## [Verifikasi Lokal & Deploy]
- Cek AST Python 3.9 & `py_compile`, jalankan `backend/tests/verify_task_64a.py`, jalankan `npm run build` (`tsc -b && vite build`, `MAP_COUNT=0`, `dist/version.json`), konfirmasi nol daemon berjalan, update `docs/PROGRESS.md`, commit & push ke `origin main`.
