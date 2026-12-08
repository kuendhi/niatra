# TASK_96A — Hapus Catatan Spesifik Ikan ("Garansi ikan (DOA)...") & Bersihkan Teks/Data Spesifik Koi/Ikan dari Kuitansi/Invoice/PDF Agar Universal + Auto-Deploy

## [Scope]
- `backend/app/models/tenant_setting.py` — Mengubah `DEFAULT_RECEIPT_FOOTER` dari `"Terima kasih. Garansi ikan (DOA) berlaku sesuai kesepakatan saat pengiriman."` menjadi kalimat universal `"Terima kasih atas kepercayaan Anda."`, menambahkan `LEGACY_FISH_DOA_FOOTERS` & `normalize_universal_receipt_footer`.
- `backend/app/core/init_db.py` — Menambahkan migrasi startup idempoten `_migrate_universal_receipt_footer_defaults` untuk membersihkan catatan default DOA ikan lama pada tabel `tenant_settings` tanpa mengubah catatan khusus milik user.
- `backend/app/controllers/{settings,pos,recurring,operations}_controller.py` — Menormalkan `receipt_footer_note` pada respons settings/POS/recurring serta membersihkan teks default resi/template pengiriman spesifik koi (`Info Pengiriman & Resi`, fallback `Usaha Niatra`).
- `frontend/src/utils/media.ts` — Menambahkan helper `sanitizeUniversalFooterNote` dan konstanta `DEFAULT_UNIVERSAL_RECEIPT_FOOTER`.
- `frontend/src/utils/a4ReceiptPdfBuilder.ts`, `frontend/src/services/{invoiceService,posService}.ts`, `frontend/src/pages/{PosCashierPage,finance/InvoiceA4Page}.tsx`, `frontend/src/components/{AiRecapA4Print,CustomerReceivablePrintables,CustomerTransactionDetailModal,ReceiptA4ModernPrint,ShippingLabelA5Print}.tsx`, `frontend/src/components/invoices/{InvoiceA4PrintModal,PriceEstimatePrintModal}.tsx`, `frontend/src/components/pos/ReceiptPreviewModal.tsx`, `frontend/src/components/settings/PosReceiptSettingsTab.tsx` — Menetralkan seluruh label/fallback cetak, pratinjau struk, resi A5 (`RESI PENGIRIMAN PAKET (A5)`), placeholder DOA/koi, dan catatan footer menjadi universal untuk berbagai bidang usaha.

## [Check & Balance]
- Fitur khusus add-on Budidaya Kolam & Katalog Koi (`KoiCatalogPage`), POS, Kuitansi, Perkiraan Harga, Piutang, SAK, dan QR Tanda Tangan Terenkripsi tetap berfungsi penuh.
- Catatan khusus yang ditulis sendiri oleh pemilik usaha tetap dipertahankan (hanya teks default lama spesifik DOA ikan yang dinormalkan).

## [Implementasi]
1. Mengganti default footer database, migrasi data lama pada `init_db`, serta normalisasi serializer backend.
2. Membersihkan seluruh label & fallback cetakan/PDF frontend (`a4ReceiptPdfBuilder`, modal cetak, thermal payload, & pengaturan struk) menjadi teks universal netral.

## [Verifikasi Lokal]
- `py_compile`, pemeriksaan AST Python 3.9 (`PY39_UNION_BAD=0`), `UNIVERSAL_FOOTER_CHECK_OK`, `verify_task_93a.py`, dan `verify_task_94a.py`.
- `npm run build` di `frontend/` -> `BUILD_EXIT=0`, `MAP_COUNT=0`, `HAS_VERSION=True`.
- Nol background daemon (`uvicorn`/`vite`).

## [Deploy]
- Memperbarui `docs/PROGRESS.md` (`TASK_96A` `SELESAI (Auto-Deploy)`).
- Commit seluruh perubahan `TASK_96A` & `git push origin main`.
