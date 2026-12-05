# TASK_04H — Audit & Perbaikan Broken Image (Logo Farm, QRIS & Foto Koi) di Lokal & cPanel

## [Scope]
File yang diaudit / diubah:
- `backend/app/core/config.py` & `backend/app/services/media_service.py` — Kunci `UPLOADS_ROOT` absolut berbasis `Path(__file__).resolve()`, helper `resolve_upload_file()` anti-path-traversal, & auto-create folder `uploads/{koi,branding}`.
- `backend/app/main.py` — Sajikan media WebP aman pada **`/api/uploads/{filepath:path}`** dan `/uploads/{filepath:path}` dengan `Content-Type: image/webp` + cache header.
- `backend/app/schemas/auth_schema.py` & `backend/app/controllers/auth_controller.py` — Sertakan `logo_url` di `TenantSummary` agar Logo Farm tampil juga di Header/Sidebar.
- `frontend/src/services/api.ts` — Ekspor `getApiBaseUrl()`.
- `frontend/src/utils/media.ts` — Helper tunggal `resolveMediaUrl()` menggabungkan relative `uploads/...` dengan `getApiBaseUrl()` (`/niatra/api`) tanpa double slash / double `/api`.
- `frontend/src/components/AppShell.tsx`, `ProfileSettingsTab.tsx`, `PaymentCashSettingsTab.tsx` — Tampilkan Logo di Header/Sidebar + cache-buster `?t=Date.now()` pasca-upload Logo & QRIS.
- `docs/PROGRESS.md` — Catat audit & perbaikan `TASK_04H`.

## [Akar Penyebab yang Ditemukan]
1. FastAPI sebelumnya hanya me-mount `/uploads`, bukan `/api/uploads`, sedangkan cPanel Setup Python App aktif pada subpath `/niatra/api` — sehingga request gambar tidak diteruskan ke FastAPI dan menghasilkan 404.
2. Frontend `resolveMediaUrl()` menghasilkan `/niatra/uploads/...` alih-alih `/niatra/api/uploads/...`, sehingga request gambar di cPanel mendarat di folder statis `public_html/niatra/uploads/` yang tidak ada.

## [Verifikasi Lokal & Deploy]
- Uji upload Logo Farm di lokal XAMPP -> pastikan `.webp` tersimpan di `backend/uploads/branding/...` dan dapat diakses melalui `/api/uploads/branding/...` serta `/niatra/api/uploads/branding/...` (`200 OK`, `Content-Type: image/webp`).
- Uji render langsung di browser tanpa broken image di Tab Profil, Header, Preview Struk, QRIS, Katalog Koi, dan Marketplace.
- `npm run build` lulus (`0` error TS, `0` `.map`), lalu commit & push `main`.
