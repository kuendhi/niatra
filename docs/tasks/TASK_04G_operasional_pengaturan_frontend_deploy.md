# TASK_04G — Frontend Tab Operasional & Backup pada Pengaturan & Auto-Deploy

## [Scope]
File yang dibuat / diubah:
- `frontend/src/types/niatra.ts` — Kontrak TS (`MessageTemplateItem`, `ShippingRateItem`, `PackingFeeItem`, `ExportDatasetType`).
- `frontend/src/services/api.ts` — Helper `apiDownloadBlob` (cookie JWT + auto-refresh 401 untuk unduh file CSV).
- `frontend/src/components/settings/OperationsTab.tsx` — Tab `Operasional` dengan 3 sub-pill horizontal (`30px`, `.no-scrollbar`) dan RBAC sesuai backend (`owner` & `branch_admin` untuk Template/Ekspedisi/Packing; khusus `owner` untuk Backup CSV).
- `frontend/src/components/settings/operations/` — 3 sub-panel modular:
  - `MessageTemplatesPanel.tsx` (4 kartu template + accordion/Bottom-Sheet edit, channel `WA`/`Email`/`Keduanya`, Chip Variabel Cepat klik-sisip ke textarea, Pratinjau Pesan Contoh, Simpan Biru Kolam)
  - `ShippingPackingPanel.tsx` (Blok Ekspedisi Koi + Blok Biaya Packing Styrofoam & Oksigen, grid rapat, `BottomSheetModal` Tambah/Edit)
  - `BackupExportPanel.tsx` (Khusus `owner`, grid 2 kolom HP / 4 kolom PC untuk 4 tombol unduh `.csv` + toast biru sukses)
- `frontend/src/pages/TenantSettingsPage.tsx` — Tambah tab `Operasional` ke bar tab horizontal sticky tanpa merusak 6 tab existing.
- `docs/PROGRESS.md` — Tandai `TASK_04F` dan `TASK_04G` selesai.

## [Check & Balance]
- Seluruh tab existing (`Profil & Marketplace`, `Cabang & Kolam`, `Kasir & Struk`, `Pembayaran & Kas`, `Tim & Akses`, `Integrasi`) tetap aktif (zero-regression).
- Font `Barlow`, Tema Biru Kolam Ikan (`#0A6EBD` sukses biru), HP Ultra-Compact (`padding: 8px`, `gap: 6px`).

## [Verifikasi Lokal & Deploy]
- `npm run build` di `frontend/` -> `0` error TypeScript, `0` `.map`.
- Tes UI di browser (`1280x800` & `375x812`): simpan template, tambah/edit ekspedisi & packing, dan uji unduh CSV `.csv`.
- Update `docs/PROGRESS.md`, lalu `git add .`, `git commit -m "feat(niatra): operational settings for message templates, koi shipping/packing, and csv backup (TASK_04F-G)"`, `git push origin main`.
