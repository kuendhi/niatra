# TASK_30A — Stock Opname: Semua Item (Termasuk Stok 0/Minus), Auto-HET Penjualan POS/Wizard, Opsional Input HPP & Pembukuan SAK + Auto-Deploy

## [Scope]
- `backend/app/models/stock_opname.py` & `backend/app/core/init_db.py` (kolom idempoten `selling_price`, `estimated_profit_loss`, `hpp_missing`, `profit_loss_note`, `has_unrecorded_hpp`)
- `backend/app/schemas/stock_opname_schema.py`
- `backend/app/services/inventory_service.py` (parameter opsional `allow_negative=False` untuk keseimbangan stok riil minus tanpa mengubah perilaku POS)
- `backend/app/services/stock_opname_service.py` & `backend/app/controllers/stock_opname_controller.py`
- `backend/app/services/accounting_service.py` (`post_stock_opname_journal`)
- `backend/tests/verify_task_30a.py` (baru)
- `frontend/src/services/stockOpnameService.ts`
- `frontend/src/pages/inventory/StockOpnamePage.tsx`
- `docs/PROGRESS.md`

## [Check & Balance]
- Tetap menjaga kompatibilitas penuh `TASK_14A` & `TASK_14B`, kontrak Add-On (`warehouse`, `pond_cultivation`), masking HPP via `can_view_cost`, validasi anti-float `Decimal(18,2)`, idempotensi `client_request_id`, serta isolasi mutlak `tenant_id` dari JWT aktif.
- Tidak mengubah alur POS Kasir, Wizard Penjualan, Anti-Rugi 2%, Buat Kuitansi, maupun Piutang.

## [Implementasi]
1. **Backend (`list_stock_opname_sources`, `create_stock_opname_session`, `init_db.py`):**
   - Menampilkan seluruh item gudang, katalog, & master barang (`tenant_id` aktif) **termasuk stok `0` dan stok minus** (tanpa clamp `max(0, net_qty)` saat menghitung `system_qty`). Mendukung parameter pencarian `q` agar tenant dengan puluhan ribu master barang tetap cepat dicari dari `/app/stock-opname`.
   - **Auto-HET dari POS/Wizard:** jika HET (`default_sell_price` / `sell_price`) masih kosong/`<= 0`, mengambil harga jual terbaru dari `sales_items` / `customer_invoice_items` pada `tenant_id` yang sama secara otomatis (dan menyimpannya ke master/katalog hanya jika sebelumnya kosong/`<= 0`, tanpa menimpa HET yang sudah ada).
   - **Deteksi HPP Kosong & Pembukuan SAK:** jika HPP belum diinput (`<= 0`), simpan fisik stok & mutasi gudang tetap sukses tanpa memblokir; jurnal SAK tidak memaksakan angka fiktif (`diff_value = 0.00`), mencatat penanda `hpp_missing = True` + catatan SAK jelas. Jika HPP diisi (`> 0`), simpan ke `MasterItem`/`KoiItem`, hitung `diff_value` & `estimated_profit_loss` dengan `Decimal(18,2)`, dan posting Jurnal Penyesuaian SAK seimbang (`1104` / `6101` / `4109`).
2. **Frontend (`/app/stock-opname` — `StockOpnamePage.tsx`, Tema Biru Kolam & Petani-Simple-First):**
   - Menampilkan semua item (termasuk badge jelas stok `0` & stok minus merah) serta kotak pencarian live item gudang/master barang (`min-h-[44px]`).
   - Menampilkan badge/nilai HET (plus penanda bila terisi otomatis dari penjualan POS/Wizard).
   - Saat item memiliki HPP kosong/`<= 0`, form HPP **tersembunyi awalnya**; hanya tampil **peringatan kecil berwarna merah** (*"Selisih keuntungan dan kerugian item ini belum bisa dicatat karena HPP belum diinput"*) + tombol/tautan **`Input HPP`** (`min-h-[44px]`) untuk membuka input HPP opsional.
   - Simpan Stock Opname tetap lancar baik HPP diisi maupun dibiarkan kosong.

## [Verifikasi Lokal]
- Jalankan cek AST Python 3.9 (`0` pelanggaran), `init_db.py` 2x idempoten, `verify_task_30a.py`, dan `npm run build` (`tsc -b && vite build`, `MAP_COUNT=0`, `dist/version.json`).
- Pastikan nol daemon background berjalan (`manage_task`).

## [Deploy]
- Perbarui `docs/PROGRESS.md`, cek `git status` (bebas `.env`), `git add .`, `git commit -m "feat(stock-opname): show zero/negative stock items, auto-fill HET from POS/Wizard sales, optional HPP with red alert and SAK-compliant accounting (TASK_30A)"`, & `git push origin main`.
