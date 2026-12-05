# TASK_09G — Sistem Anti-Rugi Penjualan (Minimal Untung 2% di POS, Wizard & Backend)

## [Scope]
- **Backend:**
  - `backend/app/controllers/pos_controller.py`:
    - Tambah helper otoritatif `validate_anti_loss_margin(items_resolved, subtotal_sales, discount_amount, can_view_cost)` memakai `Decimal` & `ROUND_CEILING`.
    - Kunci `source_mode == "catalog"` agar `unit_hpp` selalu diambil dari `koi_items.cost_price` database (anti-bypass oleh staf/client).
    - Panggil `validate_anti_loss_margin(...)` di `POST /api/v1/pos/sales` sebelum membuat `SalesTransaction` atau jurnal SAK; tolak `HTTP 422 Unprocessable Entity` dengan pesan spesifik jika `can_view_cost=True` atau pesan generik tanpa angka HPP jika `can_view_cost=False`.
- **Frontend:**
  - `frontend/src/utils/antiLoss.ts`: utilitas murni `calculateMinSafePrice`, `checkItemAntiLoss`, `checkSaleAntiLoss`, dan helper format pesan/rupiah anti-IEEE-754 float drift.
  - `frontend/src/pages/PosCashierPage.tsx`: validasi real-time di Input Langsung (disable `+ Tambah ke Nota`), edit harga inline item keranjang & keranjang vs diskon (disable `Bayar Sekarang` & `Simpan & Selesaikan`), plus badge positif `#0A6EBD` / peringatan `#EF4444` (`#FEE2E2`) menghormati `can_view_cost`.
  - `frontend/src/pages/wizard/SaleWizardPage.tsx`: validasi real-time Step 1 per baris item (disable `+ Tambah Barang Lain` & `Lanjut`) + tambah input Diskon Penjualan opsional & validasi anti-rugi Step 3 (disable `Simpan Penjualan`).
- **Verifikasi & Dokumentasi:**
  - `backend/tests/verify_task_09g.py`
  - `docs/PROGRESS.md`

## [Check & Balance]
- `backend/app/controllers/pos_controller.py`, `backend/app/schemas/pos_schema.py`, `frontend/src/services/posService.ts`: pertahankan idempotensi `client_request_id`, Gudang Fallback, Auto-Journal SAK, `OfflineSyncQueue`, RBAC `can_view_cost`, format input Rupiah & lampiran gambar (`TASK_09F`).
- Zero-regression pada `verify_task_05b.py` (penjualan margin +80% tetap lolos 201/200).
- Python 3.9 Strict annotations (`Optional[...]`, `List[...]`, `Dict[...]`, tanpa `|`).

## [Implementasi]
1. Backend `pos_controller.py` -> helper `validate_anti_loss_margin` & enforce `koi.cost_price` pada mode katalog -> `HTTP 422`.
2. Frontend `antiLoss.ts` -> integrasi konsisten di `PosCashierPage.tsx` (Input Langsung, edit harga keranjang, Diskon, `Bayar Sekarang`, `Simpan & Selesaikan`) dan `SaleWizardPage.tsx` (Langkah 1 & Langkah 3).

## [Verifikasi Lokal]
- AST check Python 3.9 strict di semua file `.py` yang diubah/dibuat.
- Jalankan `verify_task_09g.py` (0% -> 422, 1.9% -> 422, pas 2% -> 201, diskon jeblok < 2% -> 422, staf non-HPP katalog < 2% -> 422 tanpa bocor HPP) + `verify_task_05b.py`.
- `tsc --noEmit` + `npm run build` (`sourcemap: false`, 0 `.map`).
- Verifikasi UI browser lokal di XAMPP (`360x800` & `1280x800`) untuk Wizard & POS Kasir.

## [Deploy]
- Update `docs/PROGRESS.md`, cek `git status` (tanpa `.env`), lalu `git add .`, `git commit -m "feat(pos,wizard): enforce anti-loss minimum 2% profit guard on backend and disable submit/next on loss (TASK_09G)"`, dan `git push origin main`.
