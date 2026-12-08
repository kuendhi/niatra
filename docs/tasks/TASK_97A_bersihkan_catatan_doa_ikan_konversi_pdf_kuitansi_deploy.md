# TASK_97A — Bersihkan Kalimat Spesifik Ikan/DOA/Koi Saat Konversi Halaman Kuitansi ke PDF yang Disimpan ke Folder + Auto-Deploy

## [Scope]
- `frontend/src/utils/media.ts` — Memperkeras `sanitizeUniversalFooterNote` berbasis pola regex (`_LEGACY_FISH_DOA_REGEXES`) agar seluruh variasi frasa `"Garansi ikan (DOA) berlaku sesuai kesepakatan saat pengiriman."` / `"Garansi ikan ..."` / `"Semoga ikan koi ..."` (baik berdiri sendiri, tanpa titik, berbeda spasi, maupun menempel pada catatan panjang) bersih total dan terganti catatan universal.
- `frontend/src/utils/a4ReceiptPdfBuilder.ts` — Memasang `sanitizeUniversalFooterNote` secara terpusat di dalam `drawSummaryAndNotes` serta pada `buildRecurringInvoiceA4PdfBlob` (sehingga seluruh hasil konversi PDF yang disimpan ke folder lewat `savePdfDocumentWithFeedback` / `dispatchPdfToAndroidOrBrowser` dijamin bebas teks DOA/ikan/koi meskipun di layar pratinjau A4 sebelumnya tidak tampil).
- `frontend/src/services/posService.ts` — Menambahkan `sanitizeCachedBootstrap` pada `getCachedPosBootstrap` agar cache `localStorage` (`niatra_pos_bootstrap_*` & `localOfflineStore`) yang masih menyimpan `receipt_footer_note` lama otomatis tersaring sebelum dibaca halaman `/app/invoices` maupun generator PDF; mengubah `'Ambil di Farm'` -> `'Ambil di Tempat Usaha'`.
- `frontend/src/pages/settings/SettingsTemplatesPage.tsx` & `frontend/src/components/settings/operations/MessageTemplatesPanel.tsx` — Menetralkan teks pratinjau/deskripsi resi dari frasa spesifik koi/farm (`Usaha Nusantara`, `Ekspedisi Terdaftar • Paket Rapi`).
- `backend/app/models/tenant_setting.py`, `backend/app/core/init_db.py`, `backend/app/services/pos_finance_helpers.py` — Memperkeras `normalize_universal_receipt_footer` berbasis pola regex (`_LEGACY_FISH_DOA_PATTERNS`), memperbarui `_migrate_universal_receipt_footer_defaults` di `init_db.py` agar menormalkan seluruh baris `tenant_settings` lama yang masih mengandung frasa DOA ikan, dan mengubah `'Ambil langsung di farm'` -> `'Ambil langsung di tempat usaha'`.

## [Check & Balance]
- Catatan khusus yang ditulis sendiri oleh pemilik usaha (misalnya syarat retur atau info transfer) tetap dipertahankan.
- Seluruh alur simpan PDF ke folder (`savePdfDocumentWithFeedback`), A4 print, QR Tanda Tangan Terenkripsi, logo header PDF, POS, Kuitansi, Piutang, SAK, dan isolasi `tenant_id` tetap utuh.

## [Implementasi]
1. Menelusuri mengapa kalimat `"Garansi ikan (DOA) berlaku sesuai kesepakatan saat pengiriman."` tetap muncul pada hasil ekspor PDF meskipun tidak tampak di preview A4 HTML (`InvoiceA4PrintModal` tidak menampilkan `receipt_footer_note`, sedangkan `a4ReceiptPdfBuilder` mencetaknya dari cache/DB `receipt_footer_note`, termasuk celah pada `buildRecurringInvoiceA4PdfBlob`, `getCachedPosBootstrap`, dan pencocokan exact Set lama).
2. Memasang sanitasi regex terpusat di frontend (`drawSummaryAndNotes`, `sanitizeUniversalFooterNote`, `getCachedPosBootstrap`) maupun backend (`normalize_universal_receipt_footer`, `_migrate_universal_receipt_footer_defaults`).

## [Verifikasi Lokal]
- `PY39_AST_OK`, `py_compile`, `REGEX_SANITIZER_OK`, `verify_task_93a.py` (`ALL TASK_93A CHECKS PASSED!`), dan `verify_task_94a.py` (`ALL TASK_94A CHECKS PASSED!`).
- `npm run build` di `frontend/` -> `BUILD_EXIT=0`, `MAP_COUNT=0`, `HAS_VERSION=True`.
- Nol background daemon (`uvicorn`/`vite`).

## [Deploy]
- Memperbarui `docs/PROGRESS.md` (`TASK_97A` `SELESAI (Auto-Deploy)`).
- Commit seluruh perubahan `TASK_97A` & `git push origin main`.
