# TASK_04B — Backend Halaman Pengaturan (Profil Farm, Struk, Pajak, Pembayaran & Tim)

## [Check & Balance — Zero-Regression]
- Membaca `GEMINI.md`, `docs/PROGRESS.md`, `tenant.py`, `init_db.py`, `media_service.py`, `auth_guard.py`, `main.py`.
- Python 3.9 strict (`Optional`, `List`, `Dict`, `Union`) dan `Decimal` untuk pajak/nominal.

## [Scope]
- Update `tenants` (`farm_address`, `logo_path`), tambah tabel `tenant_settings` dan `payment_accounts`, migrasi idempoten di `init_db.py`.
- Perluas `media_service.py` untuk upload WebP `< 150 KB` logo & QRIS ke `uploads/branding/{tenant_public_id}/{uuid}.webp`.
- API `/api/v1/settings/*`: `profile`, `logo`, `pos`, `qris`, `bank-accounts`, `team` dengan Auth JWT, CSRF, RBAC, Anti-IDOR, dan Audit Log.

## [Verifikasi Lokal]
- `python app/core/init_db.py` sukses & idempoten.
- `backend/tests/verify_task_04b.py`: uji semua endpoint pengaturan, upload logo/QRIS WebP `< 150 KB`, RBAC tim, anti-IDOR antar tenant, serta zero-regression `verify_task_02.py`.
- Update `docs/PROGRESS.md` (belum `git push` — push dilakukan di akhir `TASK_04C`).
