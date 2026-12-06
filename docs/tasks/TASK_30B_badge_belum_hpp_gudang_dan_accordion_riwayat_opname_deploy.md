# TASK_30B — Penanda Item Belum Ber-HPP di Halaman Gudang & Accordion Ringkas pada Riwayat Stock Opname + Auto-Deploy

## [Scope]
- `frontend/src/pages/InventoryPage.tsx` (Kartu Stok & Penggudangan — badge `Belum ada HPP`, filter cepat `Belum ada HPP`, + ringkasan saldo/status item gudang)
- `frontend/src/pages/MasterItemsPage.tsx` (Master Barang Utama — badge `Belum ada HPP` pada item `default_cost_price <= 0` & filter cepat `Belum ada HPP`)
- `frontend/src/pages/inventory/StockOpnamePage.tsx` (Riwayat Stock Opname — **accordion per hari** + **accordion per sesi** + **accordion per item opname** yang menampilkan judul & ringkasan singkat saja saat tertutup)
- `docs/PROGRESS.md`

## [Check & Balance]
- Tidak mengubah rute `/app/inventory`, `/app/master-items`, `/app/stock-opname`, kontrak API backend, maupun isolasi `tenant_id`.
- Mematuhi masking HPP RBAC: badge & filter `Belum ada HPP` menghormati `can_view_cost` / `canViewCost` agar role tanpa izin HPP tidak melihat detail biaya modal yang disembunyikan.
- Mematuhi `docs/THEME_BIRU_KOLAM.md` (`Barlow`, `#0A6EBD`, `#063A5E`, `#2EC5E6`, `#E6F4FB`, `#FFFFFF`, `#0B2A3F`, `#FEE2E2`/`#DC2626` untuk peringatan HPP kosong, & area sentuh HP `min-h-[44px]`).

## [Implementasi]
1. **Penanda `Belum ada HPP` di Penggudangan (`InventoryPage.tsx` & `MasterItemsPage.tsx`):**
   - Pada `InventoryPage.tsx`: deteksi pergerakan stok (`unit_cost === null` / `Number(mov.unit_cost) <= 0`) serta tampilkan badge peringatan merah lembut **`Belum ada HPP`** (ketika `canViewCost`), tombol filter cepat **`Belum ada HPP`** (`min-h-[44px]`), dan ringkasan jumlah entri/item belum ber-HPP di bagian atas daftar.
   - Pada `MasterItemsPage.tsx`: ketika `canViewCost`, tampilkan badge **`Belum ada HPP`** apabila `default_cost_price` kosong/`<= 0`, serta pill filter cepat **`Belum ada HPP`** (`min-h-[44px]`) untuk menyaring daftar barang.
2. **Accordion Ringkas pada Riwayat Stock Opname (`StockOpnamePage.tsx`):**
   - Menjadikan setiap item di dalam sesi Riwayat Stock Opname sebagai **accordion per item tersendiri** (di dalam **accordion per hari** -> **accordion per sesi**):
     - Saat **tertutup**, tampilkan **judul & ringkasan singkat satu baris** (`nama item` + selisih/status singkat + ikon chevron, `min-h-[46px]`) tanpa menumpuk rincian terbuka.
     - Saat **diketuk**, buka rincian stok sistem, stok fisik, selisih, HET/HPP, estimasi selisih laba/rugi, dan peringatan HPP kosong/catatan SAK; ketuk ulang untuk menutup kembali.

## [Verifikasi Lokal]
- Jalankan `npm run build` (`tsc -b && vite build`) di `frontend/`, cek `MAP_COUNT=0`, & `dist/version.json`.
- Pastikan tidak ada daemon background (`manage_task`).

## [Deploy]
- Perbarui `docs/PROGRESS.md`, `git status` (bebas `.env`), `git add .`, `git commit -m "feat(warehouse-opname): add missing-HPP badge in warehouse and compact day/item accordions in stock opname history (TASK_30B)"`, & `git push origin main`.
