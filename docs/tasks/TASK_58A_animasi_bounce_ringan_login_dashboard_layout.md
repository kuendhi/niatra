# TASK_58A — Fondasi Animasi Bounce Ringan (transform & opacity) + Login, Dashboard & Layout Utama

## [Scope]
- `docs/tasks/TASK_58A_animasi_bounce_ringan_login_dashboard_layout.md` (spesifikasi tugas)
- `frontend/src/index.css` (utilitas `.anim-bounce-btn`, `.anim-bounce-card`, `.anim-panel-enter`, dukungan `linear()` fallback & `@media (prefers-reduced-motion: no-preference|reduce)`)
- `frontend/src/pages/LoginPage.tsx` (kartu utama, profil tersimpan, tombol aksi, panel hint/alert)
- `frontend/src/pages/DashboardPage.tsx` (tombol hero, metrik inti, shortcut non-keuangan, banner status)
- `frontend/src/components/dashboard/DailyWizardCard.tsx` (3 kartu aksi cepat wizard & tombol toggle)
- `frontend/src/components/dashboard/DashboardInvoiceSection.tsx` (tombol Terima Bayar/Buat Kuitansi/Perkiraan Harga, kotak Rutin/Sekali Bayar, panel quick-pay & wizard)
- `frontend/src/components/AppShell.tsx` (header mobile, menu sidebar PC, avatar/logout/reauth)
- `frontend/src/components/MobileBottomNavModal.tsx` (ikon navigasi bawah, tombol "+" menu mengambang, grid 5 kolom drawer, tanpa `transition-all`)
- `frontend/src/components/BottomSheetModal.tsx` (panel modal/sheet masuk dengan `.anim-panel-enter` & tombol tutup)
- `docs/PROGRESS.md` (catatan progres `TASK_58A`)

## [Check & Balance]
- Fitur inti tidak tersentuh kontraknya: POS, Wizard Penjualan, Anti-Rugi 2%, Buat Kuitansi & Perkiraan Harga, Piutang KOL, Rekap AI, Stock Opname, SAK, maupun isolasi `tenant_id`.
- Hanya `transform` (`translate3d`, `scale`) dan `opacity` yang dianimasikan (`140ms–220ms`), nol animasi `width`/`height`/`top`/`left`/`margin`/`padding`, nol `backdrop-filter` berlapis, nol request API baru.
- `vite.config.ts` tetap `build.sourcemap = false`; tema tetap `Barlow` + Biru Kolam (`#0A6EBD`, `#063A5E`, `#2EC5E6`, `#E6F4FB`, `#FFFFFF`, `#0B2A3F`), area sentuh minimum `44px–48px`.

## [Implementasi]
1. Tambahkan variabel `--ease-bounce` (kurva `cubic-bezier(0.34, 1.56, 0.64, 1)` + upgrade `@supports` `linear()` 7-stop) serta `.anim-bounce-btn`, `.anim-bounce-card`, dan `.anim-panel-enter` (memisah `niatraPanelTransform` dan `niatraPanelOpacity` agar opacity tidak pernah overshoot) + `@media (prefers-reduced-motion)` yang bersih.
2. Pasang kelas utilitas pada elemen interaktif Login, Dashboard (beserta `DailyWizardCard` & `DashboardInvoiceSection`), serta layout navigasi utama (`AppShell`, `MobileBottomNavModal`, `BottomSheetModal`).

## [Verifikasi Lokal]
- `npm run build` di `frontend/` (`tsc -b && vite build`) lulus 100%, `MAP_COUNT=0`, `dist/version.json` terbit.
- `manage_task` mengonfirmasi nol background daemon (`uvicorn`/`vite`) aktif.

## [Deploy]
- Perbarui `docs/PROGRESS.md`, `git add .`, `git commit`, `git push origin main`.
