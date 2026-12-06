# TASK_26A — Ubah Teks Card Footer di Landing Page Menjadi Format Resmi Niatra & AI Lab Blitar + Auto-Deploy

## 1. [Scope] Target Perubahan
- `frontend/src/pages/HomePage.tsx`: Memperbarui baris keterangan pada card footer bagian paling bawah Landing Page menjadi:
  - Judul: `Ketentuan Resmi & Dukungan Niatra`
  - Baris keterangan: `By AI Lab Blitar / Abadi Innovation Lab Blitar  • Website: www.aplikasi.cv` dengan tautan aman `https://www.aplikasi.cv` (`target="_blank"`, `rel="noopener noreferrer"`), tetap rata tengah, rapi, serta mempertahankan tombol `min-h-[44px]` ke `/terms-and-conditions` dan `/terms-of-service`.
- `docs/PROGRESS.md`: Mencatat `TASK_26A` selesai.

## 2. [Check & Balance] Zero-Regression
- Rute publik/terproteksi, kontrak API backend, logika bisnis/akuntansi SAK, Tema Biru Kolam (`THEME_BIRU_KOLAM.md`), & isolasi `tenant_id` tidak diubah.

## 3. [Verifikasi & Deploy]
- `npm run build` di `frontend/` (`tsc -b && vite build`, `MAP_COUNT=0`, `dist/version.json`).
- `git add .`, `git commit`, dan `git push origin main`.
