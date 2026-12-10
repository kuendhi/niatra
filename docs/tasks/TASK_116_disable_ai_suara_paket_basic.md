# TASK_116 — Cek & Nonaktifkan Asisten AI Petani dan Catat Suara dari Paket Basic (Backend, Super Admin & Klien)

## [Scope]
- Backend:
  - `backend/app/controllers/ai_recap_controller.py` (kunci semua rute `/api/v1/ai-recaps*` dengan `Depends(require_addon("ai_assistant"))`)
  - `backend/app/controllers/ai_sale_voice_controller.py` (kunci `/api/v1/wizard/voice-sale/*` dengan `Depends(require_addon("ai_assistant"))`)
  - `backend/app/controllers/ai_income_voice_controller.py` (kunci `/api/v1/wizard/voice-income/*` dengan `Depends(require_addon("ai_assistant"))`)
  - `backend/app/controllers/ai_expense_voice_controller.py` (kunci `/api/v1/wizard/voice-expense/*` dengan `Depends(require_addon("ai_assistant"))`)
  - `backend/app/controllers/ai_quick_receipt_voice_controller.py` (kunci `/api/v1/wizard/voice-quick-receipt/*` dengan `Depends(require_addon("ai_assistant"))`)
  - `backend/app/core/init_db.py` (tambahkan `_ensure_phase116_disable_ai_for_basic_plan` pada `run_migrations()` untuk memastikan paket & akun `BASIC` tanpa pembelian add-on mandiri tidak membawa `ai_assistant`)
  - `backend/tests/verify_task_116.py` (uji paket `BASIC` ditolak `403` untuk Asisten AI & Catat Suara, tetap bisa membeli add-on `ai_assistant` mandiri `Decimal(18,2)` + ACC Super Admin -> langsung `200`, serta isolasi `tenant_id` & non-regresi fitur `core_erp`)
- Frontend:
  - `frontend/src/App.tsx` (lindungi `/app/ai-recaps` dengan `requiredAddon="ai_assistant"`)
  - `frontend/src/components/AppShell.tsx` (ikat menu sidebar `Rekap AI` ke `addonCode: 'ai_assistant'`)
  - `frontend/src/components/MobileBottomNavModal.tsx` (sembunyikan pintasan & menu `Rekap AI` bila `!hasAddon('ai_assistant')`)
  - `frontend/src/pages/AiRecapLogPage.tsx` (guard `hasAddon('ai_assistant')` & tampilkan `AccessGuardNotice`)
  - `frontend/src/pages/DashboardPage.tsx` (ganti kartu `AiRecapDashboardCard` dengan kartu info add-on mandiri saat `!hasAddon('ai_assistant')`)
  - `frontend/src/components/dashboard/DailyWizardCard.tsx` (jangan fetch status mic AI & kunci `CircularRedMicButton` + tampilkan info add-on saat `!hasAddon('ai_assistant')`)
  - `frontend/src/components/dashboard/DashboardInvoiceSection.tsx` (jangan fetch status mic AI kuitansi cepat & kunci `CircularRedMicButton` saat `!hasAddon('ai_assistant')`)
  - `frontend/src/components/VoiceMicButton.tsx` (kunci tombol Catat/Dikte Suara lintas form bila `!hasAddon('ai_assistant')`)
- Dokumentasi:
  - `docs/PROGRESS.md`

## [Check & Balance]
- Fitur inti Paket `BASIC` (`core_erp`: POS, Wizard manual, Anti-Rugi 2%, Buat Kuitansi, Perkiraan Harga, Piutang/KOL, Stock Opname, Laporan Keuangan SAK/Praktis) wajib berjalan 100% normal.
- Paket `BISNIS`, Paket `TANI_BUDIDAYA`, atau akun Paket `BASIC` yang telah membeli/mengaktifkan Add-On `ai_assistant` tetap bisa memakai Asisten AI & Catat Suara normal dengan isolasi `tenant_id`.

## [Implementasi]
1. Pasang `Depends(require_addon("ai_assistant"))` pada 5 controller AI & suara di backend, serta tambahkan migrasi idempoten `_ensure_phase116_disable_ai_for_basic_plan()` di `init_db.py`.
2. Selaraskan guard frontend di `App.tsx`, `AppShell.tsx`, `MobileBottomNavModal.tsx`, `AiRecapLogPage.tsx`, `DashboardPage.tsx`, `DailyWizardCard.tsx`, `DashboardInvoiceSection.tsx`, dan `VoiceMicButton.tsx` dengan bahasa petani ramah HP (`min-height: 44px`).

## [Verifikasi Lokal]
- AST check Python 3.9 (`BINOP_OR=0`), jalankan `verify_task_116.py`, `verify_task_115.py`, `verify_task_114.py`, `verify_task_110.py`.
- `npm run build` di `frontend/` (`BUILD_EXIT=0`, `MAP_COUNT=0`, `HAS_VERSION=True`, `DAEMONS=0`).

## [Deploy]
- `git add .`
- `git commit -m "fix(basic-package): remove AI assistant and voice note add-ons from Basic package and enforce standalone purchase activation (TASK_116)"`
- `git push origin main`
