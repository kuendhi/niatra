# TASK_29A — Standarisasi Format Tanggal Indonesia (Tanggal, Bulan, Tahun) di Seluruh Halaman, Cetakan & Dokumen + Auto-Deploy

## [Scope]
- `backend/app/services/date_utils.py` (baru, Python 3.9 strict)
- `backend/app/services/cashflow_pdf_service.py`
- `backend/app/services/pos_finance_helpers.py`
- `backend/app/services/recurring_service.py`
- `frontend/src/utils/dateId.ts` (baru, helper terpusat format tanggal Indonesia `id-ID`)
- Komponen cetak, WhatsApp, & modal: `ReceiptA4ModernPrint.tsx`, `InvoiceA4PrintModal.tsx`, `ShippingLabelA5Print.tsx`, `AiRecapA4Print.tsx`, `ReceiptPreviewModal.tsx`, `CustomerCreditBanner.tsx`, `CustomerReceivablePrintables.tsx`, `CustomerTransactionDetailModal.tsx`, `RecurringLedgerBoard.tsx`, `AiRecapDashboardCard.tsx`, `DashboardCharts.tsx`, `invoiceService.ts`, `posService.ts`
- Halaman (`frontend/src/pages/`): `DashboardPage.tsx`, `AiRecapLogPage.tsx`, `InventoryPage.tsx`, `PosCashierPage.tsx`, `SyncQueuePage.tsx`, `inventory/StockOpnamePage.tsx`, `settings/SettingsAddonsPage.tsx`, `customers/CustomerDetailPage.tsx`, `finance/{CashFlowPage,CustomerInvoicesPage,ExpensesPage,GeneralLedgerPage,IncomesPage,InvoiceA4Page,ReceivablesPage,TaxReportPage}.tsx`
- `docs/PROGRESS.md`

## [Check & Balance]
- Payload API, parameter query (`YYYY-MM-DD`), penyimpanan database MySQL, `period_key` anti-duplikasi, serta penomoran nota (`INV-YYYYMMDD-*`, `TAG-YYYYMMDD-*`, `JRN-YYYYMMDD-*`) TIDAK diubah agar kompatibel 100% tanpa regresi.
- Mematuhi Python 3.9 strict (`Optional`, `Union`, `Dict`, dilarang `|`), `Decimal(18,2)` untuk seluruh nominal, isolasi `tenant_id`, dan Tema Biru Kolam.

## [Implementasi]
1. **Helper Tanggal Indonesia Terpusat (`dateId.ts` & `date_utils.py`):**
   - Menyediakan `formatTanggalId` (`6 Desember 2026`), `formatTanggalHariId` (`Minggu, 6 Desember 2026`), `formatTanggalJamId` (`6 Desember 2026, 20:05`), `formatJamId` (`20:05`), dan `formatRentangTanggalId` (`6 Desember 2026 s/d 10 Desember 2026`) berbasis tabel bulan Indonesia (`Januari`–`Desember`) dan parsing aman terhadap string `YYYY-MM-DD` (anti-geser zona waktu UTC).
   - Menyediakan padanan Python 3.9 di `backend/app/services/date_utils.py` (`format_tanggal_id`, `format_tanggal_jam_wib`) untuk generator PDF A4 & pesan WhatsApp backend.
2. **Penerapan Merata ke Halaman, Accordion, Cetak A4/Thermal/A5, PDF & WhatsApp:**
   - Mengganti seluruh tampilan tanggal mentah (`YYYY-MM-DD`), format garis miring (`DD/MM/YYYY`), singkatan bulan (`Des`), dan `toLocaleDateString` tanpa opsi di seluruh halaman, cetakan A4/A5/Thermal, pesan WhatsApp, dan PDF Arus Kas (dengan penyesuaian lebar kolom tanggal tabel PDF agar tidak bertumpuk).

## [Verifikasi Lokal]
- Jalankan cek AST Python 3.9 pada `backend/app/**/*.py` dan smoke check helper `date_utils.py` + generator PDF (`cashflow_pdf_service.py`) sekali jalan.
- Jalankan `npm run build` (`tsc -b && vite build`) di `frontend/` dan verifikasi `MAP_COUNT=0` dan `dist/version.json`.
- Pastikan tidak ada daemon background berjalan (`manage_task`).

## [Deploy]
- Perbarui `docs/PROGRESS.md`, jalankan `git status` (pastikan `.env` tidak ter-track), `git add .`, `git commit -m "feat(date-id): standardize Indonesian date formatting (day month year) across all pages, printouts, PDFs, and messages (TASK_29A)"`, dan `git push origin main`.
