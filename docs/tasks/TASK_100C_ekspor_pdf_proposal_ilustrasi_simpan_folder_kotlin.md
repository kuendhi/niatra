# TASK_100C (incl. Template PDF) — Ekspor PDF Proposal Profesional (4 Template: Brosur Ilustrasi, Kedinasan, Masyarakat Umum & Informal) + Simpan Folder / Android Kotlin

## `[Scope]`
- **Backend & Migrasi IDEMPOTEN:**
  - `backend/app/models/proposal.py`: Menambahkan kolom `pdf_template` (`VARCHAR(30)`, default `'brosur_ilustrasi'`) pada tabel `proposals`.
  - `backend/app/schemas/proposal_schema.py`: Menambahkan `ProposalPdfTemplate` (`"brosur_ilustrasi" | "kedinasan" | "masyarakat_umum" | "informal"`) pada `ProposalSavePayload` & `ProposalResponse` (Python 3.9 strict).
  - `backend/app/services/proposal_service.py`: Menambahkan `_normalize_pdf_template`, penyimpanan/auto-save & serialisasi `pdf_template` serta pencatatan di `AuditLog`.
  - `backend/app/core/init_db.py`: Menambahkan `_ensure_phase100c_proposal_pdf_template_column()` di `run_migrations()`.
- **Frontend PDF Generator & Layanan Proposal:**
  - `frontend/src/services/proposalService.ts`: Menambahkan `ProposalPdfTemplate`, `PROPOSAL_PDF_TEMPLATE_META`, dan field `pdf_template`.
  - `frontend/src/utils/a4ReceiptPdfBuilder.ts`: Menambahkan `drawCircle(...)`, `drawProposalShowcaseIllustrations(...)` (ikon paket barang, checklist layanan/jasa, & grafik manfaat naik), `getProposalTemplateConfig(...)`, dan memperluas `buildProposalA4PdfBlob` agar menyesuaikan gaya penyajian, bahasa, dan gambar ilustrasi berdasarkan template terpilih (`brosur_ilustrasi`, `kedinasan`, `masyarakat_umum`, `informal`), bebas catatan spesifik ikan/DOA atau label TTD yang tidak diminta.
  - `frontend/src/pages/proposals/ProposalsPage.tsx`: Menambahkan pemilih 4 kartu **Template Tampilan PDF Proposal (Auto-Save)** (`min-h-[64px]`) pada editor dan lencana template pada daftar proposal tersimpan, serta tombol **Ekspor / Simpan PDF** yang menyimpan langsung ke folder perangkat.
- **Bridge Simpan Folder (Browser & Android Kotlin):**
  - `frontend/src/utils/androidBridge.ts` (`preferDirectDownload`), `NiatraBridge.kt` (`saveOrOpenPdfBase64`, `savePdfBase64`, `savePdfToDownloads`, `saveFileBase64`, `downloadPdfFromUrl`, `openPdfUrl` ke `Download/Niatra/<filename>`), `MainActivity.kt` (`setDownloadListener`), dan sinkronisasi `frontend/public/downloads/niatra.apk`.

## `[Verifikasi Lokal]`
- Python 3.9 AST (`PY39_CHECK_OK BINOP_OR=0`) + `verify_task_100a.py` (`ALL TASK_100A CHECKS PASSED!`) + smoke test 4 template (`PDF_TEMPLATE_SMOKE_OK`).
- Android Kotlin (`C:\Users\SERVER-MIDA-I\AndroidStudioProjects\niatra`): `.\gradlew.bat testDebugUnitTest assembleDebug --no-daemon` lulus (`GRADLE_EXIT=0`, `APK_SIZE=38246717`).
- Frontend (`F:\xampp\htdocs\niatra\frontend`): `npm run build` lulus (`BUILD_EXIT=0`, `MAP_COUNT=0`, `HAS_VERSION=True`, `DAEMONS=0`).

## `[Deploy]`
- Commit & push ke `origin/main` untuk auto-deploy.
