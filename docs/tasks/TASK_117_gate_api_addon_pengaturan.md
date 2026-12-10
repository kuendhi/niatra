# TASK_117 — Hubungkan Halaman Pengaturan Dengan Status Add-On & Blokir Input API Saat Add-On Belum Dipesan

## [Scope]
- **Dokumentasi:**
  - `docs/tasks/TASK_117_gate_api_addon_pengaturan.md`
  - `docs/PROGRESS.md`
- **Backend:**
  - `backend/app/services/entitlement_service.py` — Helper validasi gerbang API add-on (`get_pending_addon_order_status`, `require_active_addon_for_api_config`) agar tenant non-superadmin terblokir (`403`) saat add-on belum dipesan/aktif (termasuk membedakan pesan menunggu ACC Super Admin vs belum dipesan), tetap memberi akses `superadmin`, serta menjaga isolasi `tenant_id`.
  - `backend/app/controllers/integrations_controller.py` — Penjagaan `require_active_addon_for_api_config(..., "ai_assistant")` pada `PUT /api/v1/settings/integrations/ai/{provider_code}` dan `POST /api/v1/settings/integrations/ai/{provider_code}/test`.
  - `backend/app/controllers/settings_controller.py` — Penjagaan `require_active_addon_for_api_config(..., "ai_assistant")` pada `PUT /api/v1/settings/ai-config` dan penyelarasan status koneksi `GET /api/v1/settings/ai-config`.
  - `backend/tests/verify_task_117.py` — Verifikasi otomatis (SQLite fallback / MySQL), presisi `Decimal(18,2)`, status menunggu ACC vs aktif, akses `superadmin`, dan isolasi `tenant_id`.
- **Frontend:**
  - `frontend/src/components/settings/integrations/IntegrationShared.tsx` — Dukungan `disabled` pada `SecretInput` (menonaktifkan input, tombol Lihat/Tutup, dan tombol Tempel saat terkunci).
  - `frontend/src/pages/settings/integrations/IntegrationAiPage.tsx` — Hubungkan ke `useAccess().hasAddon('ai_assistant')` & status order `/v1/settings/addons/store`, tampilkan banner ramah petani, tombol `min-h-[44px]` ke `/app/settings/addons`, dan kunci input/tombol tempel/simpan/uji AI saat add-on belum dipesan/aktif.
  - `frontend/src/components/settings/integrations/AiIntegrationsPanel.tsx` — Kunci form input model, API key, Tempel, Simpan, Jadikan Utama, dan Tes Koneksi saat `ai_assistant` belum aktif.
  - `frontend/src/pages/settings/SettingsProfilePage.tsx` — Kunci kartu **Pengaturan API AI (Rekap Harian)** (toggle, provider, model, API key, Tempel, Simpan) saat `ai_assistant` belum dipesan/aktif dengan peringatan & tombol `/app/settings/addons`.
  - `frontend/src/pages/AccountProfilePage.tsx` — Hubungkan `/app/account` dengan status Paket & Add-On tenant serta tautan cepat ke `/app/settings/addons`.
  - `frontend/src/pages/settings/SettingsHubPage.tsx` & `frontend/src/pages/settings/SettingsBranchesPage.tsx` — Sinkronkan indikator/tautan status add-on (`Perlu Add-On`, jumlah add-on aktif, tautan pesan add-on).

## [Check & Balance]
- Fitur inti POS, Wizard Penjualan, Anti-Rugi 2%, Buat Kuitansi, Perkiraan Harga, Terima Bayar Cepat, Piutang/KOL, Stock Opname, Laporan Keuangan/SAK, serta integrasi SMTP Email, Payment Gateway, WhatsApp Gateway, dan saklar `is_public_marketplace` di `/v1/settings/profile` tidak boleh mengalami regresi.
- Akun `superadmin` tetap bisa mengelola pengaturan & katalog tanpa terblokir oleh gate tenant.

## [Implementasi]
1. Tambahkan validasi entitlement terpusat di `entitlement_service.py` dan pasang pada endpoint penulisan/uji API AI (`integrations_controller.py`, `settings_controller.py`) dengan Python 3.9 strict typing.
2. Sinkronkan `SecretInput`, `IntegrationAiPage`, `AiIntegrationsPanel`, `SettingsProfilePage`, `AccountProfilePage`, `SettingsHubPage`, dan `SettingsBranchesPage` dengan Tema Biru Kolam (`Barlow`, `#0A6EBD`, `#063A5E`, `#2EC5E6`, `#E6F4FB`, `#FFFFFF`, `#0B2A3F`) & tinggi sentuh `>= 44px`.

## [Verifikasi Lokal]
- AST check Python 3.9 (`TYPE_BINOP_OR=0`).
- `backend/tests/verify_task_117.py` + regresi `verify_task_116b.py`, `verify_task_116.py`, `verify_task_115.py`, `verify_task_114.py`, `verify_task_110.py`.
- `npm run build` di `frontend/` (`BUILD_EXIT=0`, `sourcemap: false`, `dist/version.json` ada, nol daemon).

## [Deploy]
- Update `docs/PROGRESS.md`, verifikasi `.env` tidak ter-track, commit & `git push origin main`.
