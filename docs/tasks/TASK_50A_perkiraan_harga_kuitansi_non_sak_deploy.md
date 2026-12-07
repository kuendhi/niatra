# TASK_50A — Dokumen "Perkiraan Harga" (Penawaran / Estimasi / Proforma) di Alur Pembuatan Kuitansi (Ramah Petani & Aman SAK) + Auto-Deploy

## [Scope]
### Backend
- `backend/app/models/price_estimate.py` & `backend/app/models/__init__.py`
  - Tabel baru terpisah `price_estimates` & `price_estimate_items` (terisolasi ketat `tenant_id`), bebas dari relasi `customer_invoices`, `journal_entries`, maupun `inventory_movements`.
- `backend/app/schemas/invoice_schema.py`
  - Skema Pydantic presisi `Decimal(18,2)` (`PriceEstimateItemInput`, `PriceEstimateCreate`, `PriceEstimateItemResponse`, `PriceEstimateResponse`, `PriceEstimateListResponse`, `PriceEstimateMarkConvertedPayload`).
- `backend/app/services/price_estimate_service.py`
  - Layanan CRUD & konversi status `Perkiraan Harga` (`EST-YYYYMMDD-XXXX`) tanpa memicu jurnal SAK maupun pengurangan stok gudang.
- `backend/app/controllers/invoice_controller.py`
  - Endpoint `GET/POST /api/v1/invoices/estimates`, `GET/DELETE /api/v1/invoices/estimates/{estimate_public_id}`, & `PATCH /api/v1/invoices/estimates/{estimate_public_id}/mark-converted` (terdaftar sebelum `/{public_id}`).

### Frontend
- `frontend/src/services/invoiceService.ts`
  - DTO & client API perkiraan harga, plus formatter Kirim WhatsApp & Thermal Printer bertanda `PERKIRAAN HARGA (BUKAN BUKTI BAYAR)`.
- `frontend/src/components/invoices/PriceEstimatePrintModal.tsx`
  - Modal pratinjau/cetak A4 & Thermal `58mm`/`80mm`, Kirim WA, serta tombol `Lanjut Jadi Kuitansi`.
- `frontend/src/pages/finance/CustomerInvoicesPage.tsx` & `frontend/src/components/dashboard/DashboardInvoiceSection.tsx`
  - Mode pilihan `Perkiraan Harga` vs `Kuitansi Resmi` dengan nama penerima opsional, accordion `Riwayat Perkiraan Harga` (tertutup default), alur `Lanjut Jadi Kuitansi`, & pintasan cepat dari Dashboard (`?estimate=1`).

### Pengujian & Dokumentasi
- `backend/tests/verify_task_50a.py`
- `docs/PROGRESS.md`

## [Check & Balance]
- Tidak menyentuh/memodifikasi jurnal SAK, POS, Anti-Rugi 2%, stok gudang, atau kontrak `customer_invoices` existing.
- Python 3.9 strict (`Optional[...]`, `List[...]`, `Dict[...]`, `Union[...]`), `Decimal(18,2)` di semua nominal.
- Tema Biru Kolam (`Barlow`, `#0A6EBD`, `#063A5E`, `#2EC5E6`, `#E6F4FB`, `#0B2A3F`), area sentuh `min-h-[44px]`.

## [Implementasi]
1. Bangun model, skema, service, dan route backend `price_estimates` yang 100% terisolasi dari SAK & stok.
2. Tambah UI `Perkiraan Harga` ramah petani + cetak/WA `PERKIRAAN HARGA (BUKAN BUKTI BAYAR)` + konversi ke `Kuitansi Resmi`.

## [Verifikasi Lokal]
- AST check Python 3.9 strict & `py_compile`.
- `backend/tests/verify_task_50a.py` + regresi `verify_task_{35a,40a,45a,46a,46b,47a,48a}.py`.
- `npm run build` di `frontend/` (`MAP_COUNT=0`, `dist/version.json`).

## [Deploy]
- Commit & push ke `origin main`.
