# TASK_04D — Backend Integrasi Vendor (Multi-LLM AI, SMTP, Payment Gateway & WA Gateway Indonesia)

## [Scope]
File yang dibuat / diubah:
- `backend/requirements.txt` — Pastikan `cryptography` & `httpx` tersedia.
- `backend/app/core/config.py` — Tambah `INTEGRATION_ENCRYPTION_KEY: Optional[str] = None`.
- `backend/app/core/crypto_vault.py` — Enkripsi Fernet & masking kredensial (`mask_secret`).
- `backend/app/models/tenant_integration.py` — 4 model ORM (`TenantAiProvider`, `TenantEmailSetting`, `TenantPaymentGateway`, `TenantWhatsappGateway`).
- `backend/app/models/__init__.py` & `backend/app/core/init_db.py` — Registrasi model & migrasi idempoten.
- `backend/app/schemas/integrations_schema.py` — Skema Pydantic v2 (kompatibel Python 3.9 typing).
- `backend/app/services/integration_tester.py` — Preset LLM & tester resmi AI, SMTP, Payment Gateway Indonesia, dan WA Gateway Indonesia dengan anti-SSRF whitelist & timeout 12 detik.
- `backend/app/controllers/integrations_controller.py` — Endpoint `/api/v1/settings/integrations/*` (JWT + CSRF + Tenant Guard + RBAC `owner` + Audit Log).
- `backend/app/main.py` — Mount router `integrations_controller`.
- `backend/tests/verify_task_04d.py` — Pengujian otomatis enkripsi DB, masking GET, isolasi tenant (anti-IDOR), RBAC (`staff` -> `403`), & tester mock/unit.
- `docs/PROGRESS.md` — Update progres `TASK_04D`.

## [Check & Balance]
- Fitur existing (`settings_controller.py`, `auth_guard.py`, `tenant_settings`, `payment_accounts`, `koi`, `branches`, `ponds`) tidak dirusak.
- Seluruh file `.py` baru wajib kompatibel Python 3.9 (`Optional`, `List`, `Dict`, `Union`, `Literal`).

## [Implementasi]
1. Enkripsi Fernet (`INTEGRATION_ENCRYPTION_KEY` atau derivasi deterministik SHA-256 + base64 dari `JWT_SECRET_KEY`/`SECRET_KEY`) + `mask_secret`.
2. Tabel `tenant_ai_providers`, `tenant_email_settings`, `tenant_payment_gateways`, `tenant_whatsapp_gateways`.
3. Endpoint CRUD + Test Koneksi (`/ai`, `/email`, `/payment`, `/whatsapp`) dengan whitelist URL ketat anti-SSRF.

## [Verifikasi Lokal]
- `python app/core/init_db.py` sukses membentuk 4 tabel baru idempoten.
- `verify_task_04d.py` memastikan kolom `*_enc` tersimpan terenkripsi, response GET ter-mask, secret kosong saat update menjaga nilai lama, `staff` ditolak `403`, dan isolasi lintas tenant aman.
