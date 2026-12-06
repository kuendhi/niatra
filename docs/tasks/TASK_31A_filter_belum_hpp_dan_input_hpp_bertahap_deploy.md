# TASK_31A — Tombol Filter Cepat "Belum ada HPP" & Input HPP Bertahap di Halaman Gudang + Auto-Deploy

## [Scope]
- Backend (`Python 3.9` strict, `Decimal(18,2)`, Tenant Guard, Audit Log):
  - `backend/app/schemas/master_item_schema.py` (`missing_hpp_count`, validasi anti-float)
  - `backend/app/controllers/master_item_controller.py` (query `missing_hpp=true`, hitung DB `missing_hpp_count`)
  - `backend/app/schemas/pos_schema.py` (`InventoryMovementUpdateHppRequest`, `missing_hpp_count`)
  - `backend/app/controllers/pos_controller.py` (`GET /api/v1/inventory/movements?missing_hpp=true`, `PATCH /api/v1/inventory/movements/{public_id}/hpp`)
  - `backend/tests/verify_task_31a.py` (baru)
- Frontend (`Tema Biru Kolam`, `min-h-[44px]`, ramah HP):
  - `frontend/src/services/masterItemService.ts` (`missingHpp` param & `missing_hpp_count`)
  - `frontend/src/services/posService.ts` (`missingHpp` param, `missing_hpp_count`, `updateInventoryMovementHpp`)
  - `frontend/src/pages/MasterItemsPage.tsx` (tombol filter cepat `Semua` & `Belum ada HPP (count)` server-side + tombol ringan `Isi HPP` bertahap per baris tanpa membuka form lain)
  - `frontend/src/pages/InventoryPage.tsx` (tombol filter cepat `Semua` & `Belum ada HPP (count)` server-side + tombol ringan `Isi HPP` bertahap per kartu)
- `docs/PROGRESS.md`

## [Check & Balance]
- Tidak mengubah rute URL `/app/inventory`, `/app/master-items`, kontrak payload lama, maupun isolasi `tenant_id` dari JWT aktif.
- Menjaga masking HPP RBAC (`can_view_cost`): user tanpa izin biaya tidak melihat hitungan/filter HPP kosong atau tombol `Isi HPP`.

## [Implementasi]
1. **Filter Server-Side & Hitungan Akurat (`master_item_controller.py`, `pos_controller.py`):**
   - Menambahkan parameter `?missing_hpp=true` pada `GET /api/v1/master-items` dan `GET /api/v1/inventory/movements` serta `missing_hpp_count` akurat tingkat tenant agar puluhan ribu barang terfilter cepat di database.
   - Menambahkan endpoint `PATCH /api/v1/inventory/movements/{public_id}/hpp` (`Decimal(18,2) > 0`, RBAC `create_edit` + `can_view_cost`, sinkron HPP ke `MasterItem`/`KoiItem` bila masih `<= 0`, + Audit Log).
2. **UI Filter Cepat & Input HPP Bertahap (`MasterItemsPage.tsx` & `InventoryPage.tsx`):**
   - Menampilkan pill tombol **`Semua`** berdampingan dengan **`Belum ada HPP (N)`** di bagian filter atas (`min-h-[44px]`).
   - Menyediakan tombol **`Isi HPP`** hanya pada item ber-badge `Belum ada HPP`; saat diketuk, membuka form ringkas khusus 1 baris itu (`RupiahInput` + `Simpan HPP` + `Batal`), lalu memperbarui list & hitungan `Belum ada HPP` secara instan tanpa memuat ulang seluruh halaman.

## [Verifikasi Lokal]
- Jalankan AST check Python 3.9 (`0` pelanggaran) & `backend/tests/verify_task_31a.py`.
- Jalankan `npm run build` (`tsc -b && vite build`) di `frontend/`, cek `MAP_COUNT=0` & `dist/version.json`.
- Pastikan tidak ada daemon background (`manage_task`).

## [Deploy]
- Perbarui `docs/PROGRESS.md`, `git status` (bebas `.env`), `git add .`, `git commit -m "feat(warehouse): add quick filter button for missing HPP items and inline HPP completion in warehouse page (TASK_31A)"`, & `git push origin main`.
