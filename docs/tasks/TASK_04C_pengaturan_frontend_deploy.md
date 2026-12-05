# TASK_04C — Frontend Halaman Pengaturan (5 Tab Ultra-Compact) & Auto-Deploy

## [Scope]
File yang dibuat / diubah:
- `frontend/src/types/niatra.ts` — Tambah kontrak TypeScript untuk Pengaturan (`ProfileSettings`, `PosSettings`, `PaymentAccountItem`, `TeamMemberItem`).
- `frontend/src/components/AppShell.tsx` & `frontend/src/pages/DashboardPage.tsx` — Pastikan tautan navigasi Sidebar PC, Bottom Nav HP, dan kartu beranda menuju `/app/settings`.
- `frontend/src/components/settings/` — Komponen modular untuk 5 tab pengaturan:
  - `ProfileSettingsTab.tsx` (Tab 1: Profil & Marketplace)
  - `BranchPondSettingsTab.tsx` (Tab 2: Cabang & Kolam)
  - `PosReceiptSettingsTab.tsx` (Tab 3: Kasir & Struk + Live Mini Receipt Preview)
  - `PaymentCashSettingsTab.tsx` (Tab 4: Pembayaran, Multi-Bank CRUD, & QRIS WebP)
  - `TeamAccessSettingsTab.tsx` (Tab 5: Tim & Akses `branch_admin`/`staff` owner-only)
- `frontend/src/pages/TenantSettingsPage.tsx` — Halaman Pengaturan terpadu dengan 5 Tab Horizontal Sticky (`h-[34px]`, `.no-scrollbar`).
- `docs/PROGRESS.md` — Update progres akhir TASK_04A, TASK_04B, dan TASK_04C.

## [Check & Balance]
- Halaman existing (`/app/branches`, `/app/ponds`, `/app/koi`, `/marketplace`, `/superadmin`) tetap aktif dan tidak terputus.
- Seluruh API TASK_04B (`/api/v1/settings/profile`, `/logo`, `/pos`, `/qris`, `/bank-accounts`, `/team`) dan existing (`/api/branches`, `/api/ponds-warehouses`) dipakai tanpa mengubah kontrak backend.
- Kepatuhan penuh pada `docs/THEME_BIRU_KOLAM.md`: font `Barlow`, HP Ultra-Compact (`8px` padding, `6px` gap, tombol `42-44px`, input `40px`), sukses berwarna biru (`--blue-pond`/`--aqua-soft`).

## [Implementasi]
1. Tambah interface TS pada `frontend/src/types/niatra.ts`.
2. Perbarui label navigasi `/app/settings` menjadi `"Pengaturan"` di `AppShell.tsx` dan perbarui kartu Pintasan di `DashboardPage.tsx`.
3. Implementasikan 5 Tab pada `/app/settings` lengkap dengan `BottomSheetModal` untuk form tambah/edit Cabang, Kolam, Rekening Bank, dan Anggota Tim, serta Live Mini Receipt Preview pada Tab Kasir & Struk.

## [Verifikasi Lokal]
- `npm run build` di `frontend/` -> `0` error TypeScript dan `0` file `.map`.
- Tes UI di browser (`375x812` & `1280x800`) pada seluruh 5 tab terhadap backend XAMPP lokal (simpan profil, tambah/cek cabang/kolam, simpan pajak/struk + preview, simpan metode bayar/bank/QRIS, tambah/toggle tim).

## [Deploy]
- Update `docs/PROGRESS.md`, cek `git status` agar `.env` & file sensitif aman, lalu `git add .`, `git commit -m "feat(niatra): ultra-compact barlow theme and 5-tab settings module (TASK_04)"`, `git push origin main`.
