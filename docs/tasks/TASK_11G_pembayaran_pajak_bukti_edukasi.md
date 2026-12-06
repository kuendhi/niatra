# TASK_11G — Konfirmasi Pembayaran Pajak + Lampiran Bukti Bayar (<= 200 KB) & Edukasi Konsekuensi Keterlambatan Pajak di Halaman Pajak

## [Scope]
- `backend/app/models/core_operations.py`, `backend/app/models/__init__.py`, & `backend/app/core/init_db.py`: Model `TaxRecord` (`tax_records`) beserta migrasi idempoten `_ensure_phase11g_columns()` untuk kolom `is_paid`, `paid_at`, `paid_amount`, `payment_notes`, `payment_proof_url`.
- `backend/app/services/accounting_service.py`: Tambah COA `6109` (`Beban Pajak & PPh Final UMKM`) dan `post_tax_payment_journal()` (Debit `2102` Utang PPN Keluaran / `6109` Beban Pajak UMKM, Kredit Kas/Bank `1101`/`1102`, seimbang `total_debit == total_credit`).
- `backend/app/schemas/finance_schema.py`, `backend/app/controllers/reports_controller.py`, & `backend/app/controllers/finance_controller.py`: Upsert otomatis `TaxRecord` saat menghitung ringkasan pajak periode di `GET /api/v1/reports/tax-summary` (+ `active_record` & `tax_history` dengan jatuh tempo/status terlambat), tambah `GET /api/v1/finance/tax` & `POST /api/v1/finance/tax/{tax_id}/pay` (JWT + CSRF + Tenant Guard + sanitasi URL bukti + Jurnal SAK + Audit Log `tax_payment_confirmed`).
- `frontend/src/services/financeService.ts`: Tipe `TaxRecordDto`, `TaxPaymentConfirmPayload`, `confirmTaxPayment(...)`.
- `frontend/src/pages/finance/TaxReportPage.tsx`: Status & tombol **`Tandai Sudah Dibayar`** dengan form konfirmasi (Tanggal Bayar, `RupiahInput` Nominal Dibayar, `TransactionImagePicker` bukti bayar <= 200 KB WebP, Catatan/NTPN), lencana **`Sudah Dibayar`** + thumbnail bukti & `ImagePreviewLightbox`, daftar riwayat kewajiban pajak periode lain, serta panel Pengingat & Edukasi (**Konsekuensi Telat Bayar Pajak** & **Kenapa Pajak Harus Tetap Dibayar**).
- `backend/tests/verify_task_11g.py`: Uji `TestClient(app)` untuk `is_paid=True`, bukti bayar <= 200 KB, Jurnal SAK seimbang, isolasi tenant, & zero-regression `verify_task_11f.py`.

## [Verifikasi & Deploy]
- `python app/core/init_db.py` (2x), AST Python 3.9, `verify_task_11g.py`, `verify_task_11f.py`, `tsc --noEmit`, `npm run build` (`sourcemap: false`, `0` `.map`, `dist/version.json`), update `docs/PROGRESS.md`, & `git push origin main`.
