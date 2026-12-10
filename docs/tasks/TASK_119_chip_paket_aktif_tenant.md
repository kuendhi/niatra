# TASK_119 — Tanda Chip Paket Aktif Yang Sedang Dipakai Owner / Vendor / Outlet di Lokasi Mudah Terlihat

## [Scope]
- **Dokumentasi:**
  - `docs/tasks/TASK_119_chip_paket_aktif_tenant.md`
  - `docs/PROGRESS.md`
- **Backend:**
  - `backend/app/schemas/auth_schema.py` — Tambah field opsional `subscription_plan_name: Optional[str] = None` pada `TenantSummary`.
  - `backend/app/controllers/auth_controller.py` — Isi `subscription_plan_name` secara terisolasi per `tenant.public_id` dari `SubscriptionPlan` (dengan fallback ramah petani untuk `BASIC`, `BISNIS`, `TANI_BUDIDAYA`, maupun paket kustom Super Admin).
- **Frontend:**
  - `frontend/src/types/niatra.ts` — Tambah `subscription_plan_name?: string | null` pada `TenantSummary`.
  - `frontend/src/components/ActivePackageChip.tsx` — Komponen chip paket aktif (`Paket: Basic` / `Paket: Bisnis` / `Paket: Tani & Budidaya`, + jumlah add-on aktif opsional), otomatis tersembunyi untuk `superadmin`, mengarah ke `/app/settings/addons` untuk `owner` (`min-h-[44px]`), dengan Tema Biru Kolam.
  - `frontend/src/components/AppShell.tsx` — Tampilkan `ActivePackageChip` pada header mobile (rapi pada 360px+) dan kartu identitas sidebar desktop.
  - `frontend/src/components/MobileBottomNavModal.tsx` — Tampilkan `ActivePackageChip` di atas drawer grid menu HP.
  - `frontend/src/pages/DashboardPage.tsx` — Tampilkan `ActivePackageChip` di bagian hero ringkasan dashboard.
  - `frontend/src/pages/settings/SettingsAddonsPage.tsx` — Gunakan nama paket konsisten di bagian info Paket Aktif.

## [Check & Balance]
- Fitur inti POS, Wizard Penjualan, Anti-Rugi 2%, Buat Kuitansi, Perkiraan Harga, Terima Bayar Cepat, Piutang/KOL, Rekap AI, Stock Opname, Laporan Keuangan/SAK, dan isolasi `tenant_id` tidak boleh mengalami regresi.
- Tampilan akun `superadmin` tidak terganggu atau menampilkan chip paket tenant.

## [Implementasi]
1. Tambah `subscription_plan_name` di `auth_schema.py` + `auth_controller.py` (Python 3.9 strict).
2. Buat `ActivePackageChip.tsx` dengan Tema Biru Kolam (`Barlow`, `#0A6EBD`, `#063A5E`, `#2EC5E6`, `#E6F4FB`) & pasang pada `AppShell.tsx`, `MobileBottomNavModal.tsx`, `DashboardPage.tsx`, dan `SettingsAddonsPage.tsx`.

## [Verifikasi Lokal]
- AST check Python 3.9 (`TYPE_BINOP_OR=0`) + script uji cepat `verify_task_119` (atau uji `auth/me` `subscription_plan_name` + regresi `verify_task_118b`).
- `npm run build` di `frontend/` (`BUILD_EXIT=0`, `sourcemap: false`, `dist/version.json` ada, nol daemon).

## [Deploy]
- Update `docs/PROGRESS.md`, verifikasi `.env` tidak ter-track, commit & `git push origin main`.
