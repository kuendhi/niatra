# TASK_04A — Perampingan Font (Barlow) & Tema Biru Kolam Ultra-Compact

## [Check & Balance — Zero-Regression]
- Membaca `GEMINI.md`, `docs/THEME_BIRU_KOLAM.md`, dan `docs/PROGRESS.md`.
- Hanya mengubah font (`Barlow`), skala tipografi, dan kepadatan spacing/layout UI. Tidak mengubah endpoint backend, logika bisnis, atau menghapus fitur aktif.

## [Scope]
- `docs/THEME_BIRU_KOLAM.md` & `GEMINI.md`: mengunci font `Barlow` (400–800) dan skala HP Ultra-Compact (`360–767px`) serta PC (`1024px+`).
- `frontend/index.html` & `frontend/src/index.css`: muat Google Font `Barlow` (`display=swap`), `font-size-adjust: from-font`, serta token & class tipografi/kontrol Ultra-Compact.
- Penyelarasan `AppShell.tsx`, `BottomSheetModal.tsx`, `HomePage.tsx`, `LoginPage.tsx`, `DashboardPage.tsx`, `SuperAdminPage.tsx`, `TenantSettingsPage.tsx`, `BranchesPage.tsx`, `PondsPage.tsx`, `KoiCatalogPage.tsx`, dan `MarketplacePage.tsx`.

## [Verifikasi Lokal]
- `npm run build` di `frontend/` (`0` error TypeScript, `0` file `.map`).
- Cek tampilan Login, Dashboard, Katalog Koi, dan Marketplace pada viewport HP (`375px`) dan PC (`1280px`) memastikan `Barlow` aktif, padat di HP, tanpa ruang kosong berlebih.
- Update `docs/PROGRESS.md` untuk `TASK_04A` (belum `git push` — push dilakukan di akhir `TASK_04C`).
