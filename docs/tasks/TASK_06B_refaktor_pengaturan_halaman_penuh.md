# TASK_06B — Frontend Refaktor Pengaturan Existing ke Halaman Terpisah (1 Fitur = 1 Halaman Penuh)

## [Scope]
- Buat komponen header & indikator feedback bersama:
  - [frontend/src/components/settings/SettingsPageHeader.tsx](file:///f:/xampp/htdocs/niatra/frontend/src/components/settings/SettingsPageHeader.tsx)
- Buat halaman Hub dengan backward-compatibility `?tab=...` di [frontend/src/pages/settings/SettingsHubPage.tsx](file:///f:/xampp/htdocs/niatra/frontend/src/pages/settings/SettingsHubPage.tsx) serta 10 halaman penuh terpisah (tanpa tab menumpuk maupun modal form kompleks) di `frontend/src/pages/settings/`:
  1. `SettingsProfilePage.tsx` (`/app/settings/profile`)
  2. `SettingsBranchesPage.tsx` (`/app/settings/branches`)
  3. `SettingsPosTaxPage.tsx` (`/app/settings/pos-tax`)
  4. `SettingsPaymentPage.tsx` (`/app/settings/payment-methods`)
  5. `SettingsTeamPage.tsx` (`/app/settings/team`)
  6. `SettingsRbacPage.tsx` (`/app/settings/rbac`)
  7. `SettingsAddonsPage.tsx` (`/app/settings/addons`)
  8. `SettingsTemplatesPage.tsx` (`/app/settings/templates`)
  9. `SettingsShippingPackingPage.tsx` (`/app/settings/shipping-packing`)
  10. `SettingsBackupPage.tsx` (`/app/settings/backup`)
- Perbarui rute di [frontend/src/App.tsx](file:///f:/xampp/htdocs/niatra/frontend/src/App.tsx), grup menu **Pengaturan** Sidebar PC di [frontend/src/components/AppShell.tsx](file:///f:/xampp/htdocs/niatra/frontend/src/components/AppShell.tsx), dan link di [frontend/src/pages/finance/TaxReportPage.tsx](file:///f:/xampp/htdocs/niatra/frontend/src/pages/finance/TaxReportPage.tsx).

## [Check & Balance]
- Gunakan endpoint backend existing tanpa perubahan (`/v1/settings/profile`, `/logo`, `/pos`, `/qris`, `/bank-accounts`, `/team`, `/rbac/roles`, `/addons`, `/operations/templates`, `/operations/shipping`, `/operations/packing`, `/operations/export/{dataset}`, `/branches`, `/ponds-warehouses`).
- Pertahankan 100% upload WebP (`resolveMediaUrl` + cache-buster), RBAC Auto-Save, switch PKP/Non-PKP, serta Tema Biru Kolam + Barlow Ultra-Compact.

## [Implementasi]
1. Buat `SettingsPageHeader.tsx` & `SettingsHubPage.tsx` (termasuk pengalihan `?tab=profile|branches|pos|payments|team|operations|integrations`).
2. Bangun 10 halaman independen di `frontend/src/pages/settings/` dengan form inline penuh di halaman (tanpa tab bertumpuk & tanpa Bottom-Sheet modal pada form tambah/edit utama).
3. Hubungkan semua rute di `App.tsx`, grup menu Sidebar PC **Pengaturan** di `AppShell.tsx`, dan link `/app/settings/pos-tax` di `TaxReportPage.tsx`.

## [Verifikasi Lokal]
- Jalankan `tsc --noEmit` & `npm run build` di `frontend/`.
- Uji di browser pada `375px` & `1280px`: akses `/app/settings` Hub, redirect `?tab=profile`, semua 10 rute terpisah, simpan Profil, switch PKP, dan RBAC Auto-Save.
- Perbarui `docs/PROGRESS.md`.

## [Deploy]
- Belum `git push` pada tahap ini (push dilakukan di akhir TASK_06C).
