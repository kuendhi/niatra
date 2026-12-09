# TASK_105_FIX_GEMINI_MODEL_AI_SETTINGS — Perbarui Model Gemini ke `gemini-3.5-flash-lite` + Normalisasi Legacy & Pengaturan AI

## [Scope]
- Backend Services, Controllers & Tests:
  - `backend/app/services/integration_tester.py`
  - `backend/app/services/ai_recap_service.py`
  - `backend/app/controllers/integrations_controller.py`
  - `backend/app/controllers/settings_controller.py`
  - `backend/tests/verify_task_04d.py`
  - `backend/tests/verify_task_105.py`
- Frontend Settings UI:
  - `frontend/src/components/settings/integrations/AiIntegrationsPanel.tsx`
  - `frontend/src/pages/settings/SettingsProfilePage.tsx`

## [Check & Balance]
- Memastikan seluruh fitur AI Voice Wizard (Penjualan, Pemasukan, Pengeluaran, Kuitansi Cepat), Rekap AI, dan Proposal Narasi menggunakan endpoint Gemini `v1beta/models/gemini-3.5-flash-lite:generateContent` dengan isolasi `tenant_id` tetap ketat.
- Kompatibilitas Python 3.9 (`typing.Optional`, `Dict`, `List`, `Tuple`, nol union `|`) dan Tema Biru Kolam (`Barlow`, `#0A6EBD`, `#063A5E`, `#2EC5E6`, `#E6F4FB`, `#FFFFFF`, `#0B2A3F`).

## [Implementasi]
1. Mengganti seluruh default model Gemini dari `gemini-2.5-flash` ke `gemini-3.5-flash-lite` (serta `google/gemini-3.5-flash-lite` untuk OpenRouter) dan menambahkan helper `normalize_ai_model_name` pada `integration_tester.py` yang:
   - Memetakan model lama `gemini-2.5-flash` dan `models/gemini-2.5-flash` secara otomatis menjadi `gemini-3.5-flash-lite`.
   - Menghapus prefix `models/` saat membentuk path REST `v1beta/models/{encoded_model}:generateContent` agar tidak menghasilkan error `404` / `%2F`.
2. Mengintegrasikan normalisasi tersebut pada baca/simpan integrasi AI (`integrations_controller.py`), konfigurasi AI profil vendor (`settings_controller.py`), serta kredensial & pemanggil LLM (`ai_recap_service.py`) beserta pesan error bahasa Indonesia yang jelas untuk kode status `401/403`, `404`, dan `429`.
3. Memperbarui `/app/settings/integrations/ai` (`AiIntegrationsPanel.tsx`) & `SettingsProfilePage.tsx` dengan default/preset cepat `gemini-3.5-flash-lite` dan ukuran kontrol sentuh `min-h-[44px]`.

## [Verifikasi Lokal]
- Cek sintaks Python 3.9 AST (`BINOP_OR=0`), jalankan `backend/tests/verify_task_105.py`, dan regresi `verify_task_04d.py` serta `verify_task_104.py` pada MariaDB sementara port `3307`.
- Jalankan `npm run build` di `frontend/` (`BUILD_EXIT=0`, `MAP_COUNT=0`, `HAS_VERSION=True`, `DAEMONS=0`).

## [Deploy]
- Perbarui `docs/PROGRESS.md`, pastikan `.env` tidak ikut ter-track dan nol daemon, lalu commit & `git push origin main`.
