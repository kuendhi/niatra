# TASK_06F — Redesign Bottom Nav Mobile (Icon-Only + Tombol Menu Menyolok + Modal Grid 5 Kolom) & Auto-Deploy

## [Scope]
- `frontend/src/components/MobileBottomNavModal.tsx` (Bottom Navigation mobile `< 1024px` mode icon-only + tombol toggle menu menyolok `-mt-3` + drawer/modal grid 5 kolom per baris terfilter dinamis).
- `frontend/src/components/AppShell.tsx` (pisahkan render Sidebar PC `hidden lg:flex` tanpa perubahan dan pasang `MobileBottomNavModal` untuk mobile `< 1024px`).
- `docs/PROGRESS.md`.

## [Check & Balance]
- Sidebar PC (`1024px+`), header mobile `46px`, badge antrean `SyncQueue`, dan seluruh rute di `App.tsx` tidak berubah (`zero-regression`).
- Hanya rute yang benar-benar terdaftar di `App.tsx` dan lolos izin `useAccess`/`hasAddon` yang ditampilkan pada grid 5 kolom.

## [Implementasi]
1. Bar bawah `fixed bottom-0 left-0 right-0` (`min-h-[52px]`, latar `#FFFFFF`, border atas `#D2E8F5`, `env(safe-area-inset-bottom)`):
   - Hingga 5 ikon pintasan cepat tanpa teks label (`aria-label` & `title`, touch area `>= 42x42px`, indikator aktif `#0A6EBD` / `#E6F4FB` + garis tipis `2px`).
   - Tombol toggle menyolok (`46px`, `-mt-3`, border putih `2px`): tertutup = gradien `#063A5E -> #0A6EBD` + ikon grid & panah atas; terbuka = `#063A5E` + ikon `X`.
2. Drawer `Semua Menu` menempel di `bottom-[52px]` (`z-50`, sudut atas `16px`, backdrop `rgba(6, 58, 94, 0.35)`, `overscroll-behavior: contain` tanpa mengubah `overflow` pada `html`/`body`), header `Semua Menu` + `Tutup`, serta CSS Grid `grid-cols-5` (`gap: 6px`) berisi kotak ikon `38x38px` dan label max 2 baris `10px`.
3. Transisi `180ms ease-out` dan auto-tutup pada klik item, klik toggle, tombol `Tutup`, klik backdrop, maupun tombol `Escape`.

## [Verifikasi Lokal & Deploy]
- `tsc --noEmit` & `npm run build` lulus tanpa error (`sourcemap: false`).
- Uji lokal pada viewport HP `360px` & `375px` serta PC `1280px`+ (verifikasi icon-only, tombol menyolok, modal 5 kolom rapi tanpa overflow, navigasi tutup otomatis, dan Sidebar PC normal).
- Perbarui `docs/PROGRESS.md` & push ke `origin/main`.
