# TASK_03C — Frontend Katalog Koi ERP, Marketplace Publik & Auto-Deploy

## [Check & Balance — Zero-Regression]
- Membaca `GEMINI.md`, `docs/THEME_BIRU_KOLAM.md`, dan `docs/PROGRESS.md`.
- Menggunakan endpoint `TASK_03B` (`/api/v1/koi`, `/api/v1/koi/{public_id}/media`, `/api/v1/koi/{public_id}/toggle-online`, `/api/v1/tenant/marketplace-settings`, `/api/public/marketplace/items`) dan token Tema Biru Kolam Ikan.

## [Scope]
- `frontend/vite.config.ts` (proxy `/uploads`), `frontend/src/services/api.ts` (dukungan `FormData`), `frontend/src/types/niatra.ts`, `frontend/src/App.tsx`, `AppShell.tsx`, `DashboardPage.tsx`, `LoginPage.tsx`, `HomePage.tsx`.
- `frontend/src/pages/KoiCatalogPage.tsx` (`/app/koi` — Katalog Koi ERP + Kontrol Saklar 2 Lapis + Bottom-Sheet Upload/Edit).
- `frontend/src/pages/MarketplacePage.tsx` (`/marketplace` — Marketplace Publik tanpa login + Lazy-Load Video Preview + WhatsApp order).

## [Verifikasi Lokal & Deploy]
- `npm run build` di `frontend/` (`0` error TypeScript, `0` file `.map`).
- Uji tampilan `/app/koi` dan `/marketplace` di viewport HP (`375px`) dan PC (`1280px`).
- Update `docs/PROGRESS.md` (`TASK_03A`, `TASK_03B`, `TASK_03C` selesai) dan `git push origin main`.
