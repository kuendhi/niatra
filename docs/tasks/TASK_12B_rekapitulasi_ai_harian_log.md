# TASK_12B — Rekapitulasi AI Harian (Maksimal 3x/Hari), Penyimpanan Analisa & Halaman Log Riwayat AI

## [Scope]
- **Database & Model:**
  - `backend/app/models/tenant.py` & `backend/app/core/init_db.py`: kolom `ai_api_enabled`, `ai_provider`, `ai_model`, `ai_api_key` pada `tenants` (`_ensure_phase12b_columns()`).
  - `backend/app/models/ai_recap.py` & `backend/app/models/__init__.py`: tabel baru `ai_daily_recaps` (`BigInteger` PK, `TenantMixin` `tenant_id` terisolasi, `recap_date`, `run_sequence`, `snapshot_json`, `insights_json`, `summary_text`, & `UniqueConstraint("tenant_id", "recap_date", "run_sequence")`).
- **Backend:**
  - `backend/app/schemas/settings_schema.py` & `backend/app/controllers/settings_controller.py`: `GET/PUT /api/v1/settings/ai-config` (enkripsi Fernet API Key, masking di GET, & Audit Log tanpa secret).
  - `backend/app/schemas/ai_recap_schema.py`, `backend/app/services/ai_recap_service.py`, `backend/app/controllers/ai_recap_controller.py`, & `backend/app/main.py`: `GET /api/v1/ai-recaps/status`, `POST /api/v1/ai-recaps/generate`, `GET /api/v1/ai-recaps`, & `GET /api/v1/ai-recaps/{public_id}` dengan validasi koneksi, batas keras maksimal 3x/hari (`HTTP 429`), pengumpulan fakta DB hari itu anti-halu, pemecahan 4 insight + saran petani hemat token, & penanganan aman kegagalan LLM (`HTTP 502` tanpa menghabiskan kuota).
- **Frontend:**
  - `frontend/src/services/aiRecapService.ts`
  - `frontend/src/pages/settings/SettingsProfilePage.tsx`: form **Pengaturan API AI (Rekap Harian)** (`Terkoneksi`/`Belum Terkoneksi`).
  - `frontend/src/components/dashboard/AiRecapDashboardCard.tsx` & `frontend/src/pages/DashboardPage.tsx`: kartu Rekapitulasi AI di Dashboard (`Sisa X/3 hari ini`, 4 insight terpecah + saran, serta tautan pengaturan/log).
  - `frontend/src/pages/AiRecapLogPage.tsx`, `frontend/src/App.tsx`, `frontend/src/components/AppShell.tsx`, & `frontend/src/components/MobileBottomNavModal.tsx`: halaman baru `/app/ai-recaps` beserta 1 ikon menu khusus `Rekap AI`.

## [Check & Balance]
- Nol modifikasi terhadap fitur non-AI di `TASK_12A` maupun konfigurasi `IntegrationAiPage.tsx` existing.
- Isolasi `tenant_id` dari JWT & proteksi `404` lintas tenant.

## [Verifikasi Lokal]
- AST strict Python 3.9 check + `python -m app.core.init_db` 2x.
- `backend/tests/verify_task_12b.py` + regresi `backend/tests/verify_task_12a.py`.
- `npx tsc --noEmit` & `npm run build` (`MAP_COUNT=0`, `dist/version.json`).

## [Deploy]
- Update `docs/PROGRESS.md`, pastikan tidak ada daemon berjalan, lalu `git push origin main`.
