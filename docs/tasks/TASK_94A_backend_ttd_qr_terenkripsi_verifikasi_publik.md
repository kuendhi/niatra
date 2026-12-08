# TASK_94A — Backend Tanda Tangan Terenkripsi ke QR (Fallback Owner), Pengaturan di Setting & Endpoint Verifikasi Publik

## [Scope]
- `backend/app/core/config.py` — Penambahan opsional `SIGNATURE_QR_SECRET_KEY` dari `.env` (fallback terisolasi ke `INTEGRATION_ENCRYPTION_KEY`/`SECRET_KEY`/`JWT_SECRET_KEY`, tanpa hardcode rahasia).
- `backend/app/schemas/auth_schema.py` & `backend/app/schemas/signature_schema.py` — Penambahan `signature_status` (`ready` / `fallback_owner` / `missing_signature`), `missing_signature`, `qr_token`, dan `qr_verify_url` pada `SignerInfoResponse` serta skema `SignatureOverviewResponse`, `SignatureQrTokenRequest`/`Response`, & `PublicSignatureVerifyResponse`.
- `backend/app/services/signature_verification_service.py` — Enkripsi & autentikasi payload QR tanda tangan (Fernet AES+HMAC domain-separated + kompresi `zlib`) via `encrypt_signature_qr_token` & `build_signature_verify_url`, layanan status TTD per tenant/cabang `get_tenant_signature_overview`, penerbitan token dokumen `issue_signature_qr_token_for_document`, serta dekripsi & verifikasi publik aman `decrypt_and_verify_signature_token`.
- `backend/app/services/pos_finance_helpers.py` & pembangkit dokumen (`invoice_controller.py`, `invoice_service.py`, `price_estimate_service.py`, `pos_controller.py`, `recurring_controller.py`) — Penyelarasan `resolve_signer_from_loaded` & `resolve_tenant_signer` (TTD staf -> fallback TTD Owner -> `missing_signature`) sekaligus penyematan otomatis `qr_token` & `qr_verify_url` dokumen.
- `backend/app/controllers/settings_controller.py` — Penambahan endpoint `GET /api/v1/settings/signatures` & `POST /api/v1/settings/signatures/qr-token` berisolasi `tenant_id` (`404` lintas tenant/cabang).
- `backend/app/controllers/signature_public_controller.py` & `backend/app/main.py` — Penambahan endpoint publik rate-limited `GET /api/public/signature/verify` (tanpa login & tanpa membocorkan `tenant_id`/path rahasia, mengembalikan status resmi/sah/terenkripsi vs tidak valid/palsu/`missing_signature`).
- `backend/tests/verify_task_94a.py` — Uji terpadu `TestClient` (status awal `missing_signature`, fallback TTD Owner resmi, prioritas TTD staf pribadi, enkripsi token QR bebas kebocoran `tenant_id`, verifikasi publik valid vs diubah/palsu, & isolasi cabang/staf lintas tenant `404`).

## [Check & Balance]
- Endpoint & penyimpanan TTD existing (`/api/v1/settings/signature*`, `/api/v1/settings/team/{public_id}/signature*`, `/api/v1/account/signature*`) serta seluruh endpoint POS/Invoice/SAK tetap berjalan tanpa breaking change.
- Mematuhi Python 3.9 strict typing (`PY39_ANNOTATION_UNION_BAD=0`), rahasia murni dari `.env`, & isolasi `tenant_id`.

## [Implementasi]
1. Tambahkan `SIGNATURE_QR_SECRET_KEY` opsional di `config.py` dan perluas `SignerInfoResponse`.
2. Implementasikan layanan enkripsi/verifikasi QR & overview pengaturan TTD pada `signature_verification_service.py` + `signature_schema.py`.
3. Perbarui `resolve_signer_from_loaded` / `resolve_tenant_signer` dan sematkan konteks dokumen di controller/service kuitansi, perkiraan harga, POS, & tagihan rutin.
4. Daftarkan endpoint settings `/api/v1/settings/signatures*` dan publik `/api/public/signature/verify`.

## [Verifikasi Lokal]
- `py39-annotation-check` (`PY39_ANNOTATION_UNION_BAD=0`) — **PASS**.
- `py_compile` seluruh file modul & test — **PASS**.
- `venv\Scripts\python.exe tests\verify_task_94a.py` — **PASS** (`ALL TASK_94A CHECKS PASSED!`).
- Regresi `verify_task_65a.py`, `verify_task_92a.py`, & `verify_task_93a.py` — **PASS**.

## [Deploy]
- Task backend `TASK_94A` selesai terverifikasi lokal (tanpa perubahan frontend & tanpa `git push` sesuai ruang lingkup `TASK_94A`).
