# TASK_06A — Backend Integrasi Vendor (Multi-LLM AI, SMTP, Payment Gateway & WA Gateway Indonesia)

## [Scope]
- Audit kelengkapan implementasi integrasi vendor existing dari `TASK_04D` terhadap seluruh checklist `TASK_06A` (zero-regression & idempoten):
  - [backend/requirements.txt](file:///f:/xampp/htdocs/niatra/backend/requirements.txt) (`cryptography`, `httpx`)
  - [backend/app/core/crypto_vault.py](file:///f:/xampp/htdocs/niatra/backend/app/core/crypto_vault.py) (`Fernet`, `mask_secret`, `is_masked_or_empty`)
  - [backend/app/models/tenant_integration.py](file:///f:/xampp/htdocs/niatra/backend/app/models/tenant_integration.py) (4 tabel: `tenant_ai_providers`, `tenant_email_settings`, `tenant_payment_gateways`, `tenant_whatsapp_gateways`)
  - [backend/app/schemas/integrations_schema.py](file:///f:/xampp/htdocs/niatra/backend/app/schemas/integrations_schema.py)
  - [backend/app/services/integration_tester.py](file:///f:/xampp/htdocs/niatra/backend/app/services/integration_tester.py) (6 preset LLM AI, SMTP, 4 PG Indonesia, 3 WA Gateway Indonesia, anti-SSRF whitelist, timeout 12 detik)
  - [backend/app/controllers/integrations_controller.py](file:///f:/xampp/htdocs/niatra/backend/app/controllers/integrations_controller.py) (`/api/v1/settings/integrations/{ai,email,payment,whatsapp}`, `callback_url`, RBAC `owner`/`superadmin`, CSRF, Tenant Guard, Audit Log)
- Buat script verifikasi khusus [backend/tests/verify_task_06a.py](file:///f:/xampp/htdocs/niatra/backend/tests/verify_task_06a.py).

## [Check & Balance]
- Seluruh 4 tabel dan endpoint sudah ada secara aktif dan idempoten dari `TASK_04D`, sehingga tidak dilakukan duplikasi atau perubahan destruktif.
- Pastikan kompatibilitas Python 3.9 (`Optional[...]`, `List[...]`, `Dict[...]`, `Union[...]`, nol `|` union syntax) pada seluruh file terkait.

## [Implementasi]
1. Verifikasi dependensi `cryptography` & `httpx`, enkripsi Fernet, masking secret, 6 preset AI, 4 PG beserta `callback_url`, 3 WA Gateway, anti-SSRF, dan Audit Log.
2. Tambahkan `backend/tests/verify_task_06a.py` untuk menguji migrasi idempoten, enkripsi DB vs masking GET, pertahankan secret saat field kosong/mask, anti-IDOR, RBAC 403 `staff`, dan CSRF.

## [Verifikasi Lokal]
- Cek AST Python 3.9 seluruh file integrasi.
- Jalankan `python app/core/init_db.py` dua kali berturut-turut dan pastikan 4 tabel integrasi terbentuk.
- Jalankan `python tests/verify_task_06a.py` terhadap server `uvicorn` lokal.
- Perbarui `docs/PROGRESS.md`.

## [Deploy]
- Belum `git push` pada tahap ini (push dilakukan setelah TASK_06C).
