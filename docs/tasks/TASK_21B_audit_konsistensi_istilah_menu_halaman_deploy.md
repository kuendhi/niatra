# TASK_21B — Audit Konsistensi Istilah "Buat Kuitansi" & "Laporan Keuangan" di Seluruh Menu dan Halaman (Tanpa Mengubah Rute Existing) + Auto-Deploy

## [Scope]
- `frontend/src/components/AppShell.tsx` — Menyeragamkan label Sidebar PC `/app/invoices` -> **`Buat Kuitansi`** dan `/app/finance` -> **`Laporan Keuangan`** tanpa mengubah path rute maupun submenu laporan detail.
- `frontend/src/components/MobileBottomNavModal.tsx` — Menyeragamkan pintasan cepat bawah `/app/finance` -> **`Laporan Keuangan`** serta item Grid 5 Kolom `/app/invoices` -> **`Buat Kuitansi`** dan `/app/finance` -> **`Laporan Keuangan`** (dengan akses langsung `Arus Kas` tetap terjaga di Grid 5 Kolom).
- `frontend/src/pages/settings/SettingsHubPage.tsx` — Menyeragamkan kartu `/app/invoices` menjadi **`Buat Kuitansi`**.
- `frontend/src/pages/finance/FinanceHubPage.tsx` — Menyeragamkan judul halaman & hero `/app/finance` menjadi **`Laporan Keuangan`** / **`Laporan Keuangan & Pembukuan Farm`**.
- `frontend/src/pages/finance/CustomerInvoicesPage.tsx` & `frontend/src/components/dashboard/DashboardInvoiceSection.tsx` — Menyeragamkan judul header halaman, tombol `+ Buat Kuitansi Baru`, form heading `Buat Kuitansi Baru`, tautan `Daftar Kuitansi →`, dan pesan status kosong di `/app/invoices` dengan tetap menjaga seluruh rute & kontrak API existing.
- `docs/PROGRESS.md`.

## [Check & Balance]
- Seluruh path rute existing (`/app/invoices`, `/app/finance`, `/app/finance/cash-flow`, `/app/dashboard`, dll.) tetap 100% utuh tanpa broken link.
- Logika bisnis, SAK, dan isolasi `tenant_id` tidak diubah.

## [Verifikasi Lokal]
- `npm run build` (`tsc -b && vite build`) lulus 0 error, `MAP_COUNT=0`, `dist/version.json` terbarui.
- 0 background daemon (`uvicorn`/`vite`/`GradleDaemon`) berjalan.

## [Deploy]
- `git add .`, `git commit`, dan `git push origin main`.
