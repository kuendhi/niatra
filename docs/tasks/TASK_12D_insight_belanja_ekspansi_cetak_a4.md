# TASK_12D — Insight AI Tambahan (Rekomendasi Belanja Maksimal, Strategi Belanja Aman, Kenapa Bisa/Harus/Tidak Belanja & Peluang Ekspansi), Tombol Insight Terpisah Hemat Token, Log Terpisah & Cetak Kertas A4 Ber-Kop Vendor/Outlet

## [Scope]
- **Database & Model:**
  - `backend/app/models/ai_recap.py` & `backend/app/core/init_db.py`: kolom `recap_type` (`VARCHAR(32)` default `'daily_summary'`) dan `spending_meta_json` (`Text`, nullable) pada `ai_daily_recaps` via `_ensure_phase12d_columns()`.
- **Backend:**
  - `backend/app/schemas/ai_recap_schema.py`, `backend/app/services/ai_recap_service.py`, & `backend/app/controllers/ai_recap_controller.py`:
    - `collect_multi_period_spending_snapshot()` (7, 30, 90, 180 hari, saldo kas 1101/1102, tanggungan bulanan, piutang KOL, batas belanja maksimal dana aman `Decimal(18,2)`).
    - Parameter `recap_type` (`daily_summary` / `spending_expansion`) pada `POST /api/v1/ai-recaps/generate` (berbagi kuota keras maks `3x/hari`) & filter `recap_type` pada `GET /api/v1/ai-recaps`, plus `vendor_info` untuk Kop Surat A4.
- **Frontend:**
  - `frontend/src/services/aiRecapService.ts`
  - `frontend/src/components/AiRecapA4Print.tsx`: portal pratinjau & cetak kertas A4 (`@page { size: A4 portrait; margin: 14mm; }`) ber-Kop Surat Resmi Vendor/Outlet + QR verifikasi.
  - `frontend/src/components/dashboard/AiRecapDashboardCard.tsx`: 2 tombol terpisah hemat token (**`Insight Rekap Hari Ini`** & **`Insight Belanja & Ekspansi`**) + tampilan batas belanja maksimal, alasan, strategi belanja aman, & peluang ekspansi.
  - `frontend/src/pages/AiRecapLogPage.tsx`: kelompok/tab log terpisah (`Semua Log`, `Log Rekap Harian`, `Log Belanja & Ekspansi`), badge kelompok, serta tombol **`Cetak A4`** per log & detail.

## [Check & Balance]
- Nol regresi pada `TASK_12A`, `TASK_12B`, `TASK_12C`, `POS`, & `ReceiptA4ModernPrint`.

## [Verifikasi Lokal]
- AST strict Python 3.9 check + `python -m app.core.init_db` 2x.
- `backend/tests/verify_task_12d.py` + regresi `verify_task_12b.py` & `verify_task_12c.py`.
- `npx tsc --noEmit` & `npm run build` (`MAP_COUNT=0`, `dist/version.json`).

## [Deploy]
- Update `docs/PROGRESS.md`, pastikan tidak ada daemon berjalan, lalu `git push origin main`.
