# TASK_03B — Backend Katalog Koi (WebP + Video) & API Marketplace Privasi 2 Lapis

## [Check & Balance — Zero-Regression]
- Memeriksa `GEMINI.md`, `docs/PROGRESS.md`, `tenant.py`, `init_db.py`, `tenant_controller.py`, `main.py`.
- Tidak mengubah/merusak endpoint `/api/health`, `/api/auth/*`, `/api/superadmin/*`, `/api/tenant/settings`, `/api/branches`, `/api/ponds-warehouses`.
- Seluruh file `.py` menggunakan anotasi Python 3.9 (`Optional`, `List`, `Dict`, `Union`).

## [Scope]
- Update `tenants` (`store_slug`, `store_whatsapp`, `store_city`) & tambah tabel `koi_items`, `koi_media` + migrasi idempoten di `init_db.py`.
- Layanan upload & kompresi WebP `< 150 KB` (`media_service.py`) + validasi regex `video_url` (YouTube/TikTok/Instagram) + `python-multipart`.
- API Privat ERP (`/api/v1/koi`, `/api/v1/koi/{public_id}/media`, `/api/v1/koi/{public_id}/toggle-online`, `/api/v1/tenant/marketplace-settings`).
- API Publik Marketplace (`/api/public/marketplace/items`, `/api/public/marketplace/items/{public_id}`) terpisah total tanpa `cost_price`/`tenant_id`/`pond_id`.

## [Verifikasi Lokal]
- `python app/core/init_db.py` sukses dan idempoten.
- Upload JPG/PNG menghasilkan `.webp` `< 150 KB`.
- Uji Privasi 2 Lapis, anti-IDOR antar tenant, dan tidak ada `cost_price` di JSON publik.
- Update `docs/PROGRESS.md` (belum `git push`).
