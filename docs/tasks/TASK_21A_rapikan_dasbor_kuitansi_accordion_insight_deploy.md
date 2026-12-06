# TASK_21A — Evaluasi & Rapikan Dasbor (Hapus Floating Menu/Pintasan Cepat Tagihan, Ubah Wizard/Menu Jadi "Buat Kuitansi" & "Laporan Keuangan", serta Accordion Ringkas Rekap Harian) + Auto-Deploy

## [Scope]
- `frontend/src/components/AppShell.tsx` — Hapus tombol melayang (*floating quick menu* / FAB) `Tagihan & Cepat` beserta state lokalnya; rute `/app/invoices` tetap aktif via Sidebar PC, Menu Grid Mobile, Pengaturan, dan Dashboard.
- `frontend/src/components/dashboard/DailyWizardCard.tsx` — Hapus kartu pintasan duplikat ke-4 (`Buat Tagihan Pelanggan`) dan kembalikan grid rapi 3 kartu (`Penjualan`, `Pemasukan`, `Pengeluaran`).
- `frontend/src/pages/DashboardPage.tsx` — Rapikan menu paling atas Dashboard (`Laporan Keuangan` mengarah ke `/app/finance` menggantikan `Buka Arus Kas`, dan `Buat Kuitansi` mengarah ke `/app/invoices?new=1` menggantikan `Tagihan`, seluruh tombol `min-h-[44px]`).
- `frontend/src/components/dashboard/DashboardInvoiceSection.tsx` — Ubah judul/label wizard tagihan cepat di Dashboard menjadi **`Buat Kuitansi`** (`+ Buat Kuitansi`, `Tutup Buat Kuitansi`, `Buat Kuitansi • Langkah X dari 3`, `Simpan Kuitansi Sekarang`) dengan alur tagihan pelanggan & SAK tetap konsisten.
- `frontend/src/components/dashboard/AiRecapDashboardCard.tsx` — Ubah tampilan hasil **Insight Rekap Harian** (`latestDaily`) dan **Insight Belanja & Ekspansi** (`latestSpending`) menjadi **accordion ringkas** (tertutup default saat dimuat, header ringkas `min-h-[48px]`, toggle buka/tutup per klik) dengan Tema Biru Kolam.
- `docs/PROGRESS.md`.

## [Check & Balance]
- Fitur POS, Wizard Penjualan (`TASK_09A`), Anti-Rugi 2% (`TASK_09G`), Piutang/KOL (`TASK_11D`), Rekap AI & Log (`TASK_12B`–`12E`), Stock Opname (`TASK_14B`), Tagihan Pelanggan (`/app/invoices`), serta isolasi `tenant_id` JWT tidak berubah kontraknya.

## [Verifikasi Lokal]
- `npm run build` (`tsc -b && vite build`) di `frontend/` lulus 0 error, `MAP_COUNT=0` (`sourcemap: false`), `dist/version.json` terbarui.
- 0 background daemon (`uvicorn`/`vite`/`GradleDaemon`) aktif.

## [Deploy]
- `git add .`, `git commit`, dan `git push origin main` untuk auto-deploy ke server online.
