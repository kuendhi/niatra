# TASK_62A — Pengelompokan Otomatis Tagihan Berulang & Sekali Bayar (Bertingkat Tanggal/Bulan/Tahun) + Paginasi 10 Baris per Kelompok + Auto-Deploy

## [Scope]
- `frontend/src/utils/invoiceGrouping.ts` — Deteksi otomatis **Tagihan Berulang** vs **Tagihan Sekali Bayar**, penyusunan hierarki bertingkat **Tahun -> Bulan -> Tanggal**, serta utilitas paginasi `10` item per halaman per kelompok.
- `frontend/src/components/invoices/GroupedInvoiceListSection.tsx` — Komponen accordion kelompok bertingkat Tema Biru Kolam (`min-height: 44px`) dengan kontrol paginasi `10` baris per kelompok.
- `frontend/src/pages/finance/CustomerInvoicesPage.tsx` — Integrasi pemisahan otomatis 2 kelompok utama (**Tagihan Berulang** & **Tagihan Sekali Bayar**), pemilih tampilan **Per Tanggal / Per Bulan / Per Tahun**, batas fetch `limit: 500`, serta deep-link/auto-focus halaman & accordion saat membuat/membayar tagihan.
- `docs/PROGRESS.md`

## [Check & Balance]
- Mempertahankan seluruh aksi tagihan (`Bayar / Lunasi`, `Kirim WA`, `Cetak A4`, `Cetak Struk Thermal`, `Perkiraan Harga`, `Impor Tagihan`), deep-link `?pay=<public_id>`, pencarian, dan filter status/jenis tanpa regresi.
- Tema Biru Kolam (`Barlow`, `#0A6EBD`, `#063A5E`, `#2EC5E6`, `#E6F4FB`, `#FFFFFF`, `#0B2A3F`) & nol animasi berat pada baris daftar panjang.

## [Implementasi]
1. Mengelompokkan data kuitansi/tagihan secara otomatis menjadi **Tagihan Berulang** (`billing_mode === 'recurring'`, `parent_recurring_id !== null`, `recurring_frequency`, atau pola nomor `INV-R-*`) dan **Tagihan Sekali Bayar**.
2. Menyusun struktur **Tahun -> Bulan -> Tanggal** dengan pemilih tampilan **Per Tanggal**, **Per Bulan**, dan **Per Tahun** (tertutup default agar layar HP ringkas).
3. Menerapkan paginasi maksimal **10 baris/item per halaman per kelompok** lengkap dengan tombol **Sebelumnya**, nomor halaman, dan **Berikutnya** (`min-height: 44px`).

## [Verifikasi Lokal]
- `npm run build` di `frontend/` (`tsc -b && vite build`, `MAP_COUNT=0`, `dist/version.json`).
- Nol background daemon (`uvicorn`/`vite`).

## [Deploy]
- Update `docs/PROGRESS.md`, `git add .`, `git commit -m "feat(transactions): auto-group recurring and one-time bills with year/month/day hierarchy and 10-row pagination per group (TASK_62A)"`, `git push origin main`.
