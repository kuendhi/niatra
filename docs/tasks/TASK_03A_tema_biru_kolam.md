# TASK_03A — Kunci Tema Biru Kolam Ikan & Penyelarasan Halaman Existing

## [Check & Balance — Zero-Regression]
- Membaca `GEMINI.md` dan `docs/PROGRESS.md`.
- Hanya mengubah styling/layout UI frontend dan dokumentasi tema. Tidak mengubah endpoint backend, logika auth/JWT, atau menghapus fitur aktif.

## [Scope]
- `docs/THEME_BIRU_KOLAM.md` & referensi di `GEMINI.md`.
- `frontend/index.html` & `frontend/src/index.css` (CSS Variables & aturan layout Tema Biru Kolam Ikan).
- `frontend/src/components/AppShell.tsx` (Navigasi responsif: Sidebar PC + Bottom Nav HP).
- `frontend/src/components/BottomSheetModal.tsx` (Modal Bottom-Sheet di HP, dialog terpusat di PC).
- Penyelarasan `HomePage.tsx`, `LoginPage.tsx`, `DashboardPage.tsx`, `SuperAdminPage.tsx`, `TenantSettingsPage.tsx`, `BranchesPage.tsx`, `PondsPage.tsx`.

## [Verifikasi Lokal]
- `npm run build` di `frontend/` sukses dengan `0` error TypeScript dan `0` file `.map`.
- Cek viewport HP (`375px`) dan PC (`1280px`): nol ruang kosong berlebih di HP, palet 100% Biru Kolam Ikan.
- Update `docs/PROGRESS.md` untuk `TASK_03A` (belum `git push` — push dilakukan di akhir `TASK_03C`).
