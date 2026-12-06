# TASK_24A — Impor Puluhan Ribu Master Barang dari `data barang.xlsx` ke Master Barang Utama + Auto-Deploy

## 1. [Scope] Target File Baru & Perubahan
- **Backend Models & DB Migration:**
  - `backend/app/models/master_item.py` (BARU): Model `MasterItem` (`master_items`) dengan `TenantMixin`, `normalized_name`, `item_code`, `category`, `unit_label`, `default_cost_price` (`Decimal(18,2)`), `default_sell_price` (`Decimal(18,2)`), `default_stock_qty`, `source_tag`, constraint unik `(tenant_id, normalized_name)` dan index `(tenant_id, normalized_name)` agar lookup & paginasi puluhan ribu barang tetap instan.
  - `backend/app/models/__init__.py` & `backend/app/core/init_db.py`: Daftarkan `MasterItem` agar `run_migrations()` membuat tabel `master_items` dan indeks secara idempoten.
- **Backend Schemas, Services & Controllers:**
  - `backend/app/schemas/master_item_schema.py` (BARU): Skema Pydantic request/response dengan `Decimal` dan filter `can_view_cost`.
  - `backend/app/services/master_item_import_service.py` (BARU):
    - Streaming parser `.xlsx` berbasis stdlib Python (`zipfile` + `xml.etree.ElementTree.iterparse`, 0 dependensi eksternal tambahan sehingga langsung berjalan di XAMPP & cPanel Python 3.9).
    - Deteksi cerdas baris header (mendukung Excel 1 kolom tanpa header seperti `data barang.xlsx` sebanyak 50.601 baris maupun Excel multi-kolom berheader).
    - Normalisasi spasi, unescape entitas HTML (`&amp;` -> `&`), validasi `Decimal(18,2)` aman tanpa `float`, deduplikasi dalam file, serta **chunked batch upsert** (~500–1000 baris/transaksi) tanpa membuat jurnal kas palsu.
  - `backend/app/services/inventory_service.py`: Optimasi SQL filter awal pada `lookup_tenant_stock_items` agar pencarian stok tidak memindai baris yang tidak relevan.
  - `backend/app/controllers/master_item_controller.py` (BARU) & `backend/app/main.py`: Endpoint terisolasi `tenant_id` (`/api/v1/master-items`, `/lookup`, `POST`, `PATCH`, `DELETE`, `POST /import-excel`).
- **CLI Batch Importer:**
  - `backend/scripts/import_data_barang_xlsx.py` (BARU): CLI streaming importer (`--file`, `--tenant-id`, `--branch-id`, `--batch-size`, `--dry-run`, `--all-tenants`).
- **Frontend:**
  - `frontend/src/services/masterItemService.ts` (BARU)
  - `frontend/src/components/SmartItemNameInput.tsx` (UPDATE): Gabungkan lookup instan Master Barang (`/api/v1/master-items/lookup`) saat user mengetik `>= 2` huruf pada Kasir, Buat Kuitansi, Pemasukan, Pengeluaran, & Gudang.
  - `frontend/src/pages/MasterItemsPage.tsx` (BARU): Halaman Penuh `/app/master-items` ramah petani (Tema Biru Kolam, daftar terpaginasi, cari instan, tambah/edit ringkas, serta kartu upload/impor Excel `.xlsx` dengan ringkasan hasil).
  - `frontend/src/pages/InventoryPage.tsx`, `frontend/src/App.tsx`, `frontend/src/components/AppShell.tsx`, `frontend/src/components/MobileBottomNavModal.tsx` (UPDATE): Tautan & rute Master Barang + `SmartItemNameInput` pada Stok Masuk.

## 2. [Check & Balance] File Existing yang Dijaga (Zero-Regression)
- `koi_items`, `KoiCatalogPage.tsx`, dan `GET /api/v1/pos/bootstrap` tetap fokus pada Katalog Koi & item siap jual agar tidak memuat puluhan ribu baris sekaligus ke browser.
- `inventory_movements` dan `accounting_service.py` (SAK Auto-Journal) tidak dipicu jurnal palsu saat impor Master Barang.
- Seluruh query endpoint memakai `tenant_id = session_tenant_id` dan menyembunyikan `default_cost_price` saat `can_view_cost = False`.

## 3. [Implementasi & Python 3.9 Strict]
- Semua `.py` wajib Python 3.9 strict (`Optional[...]`, `List[...]`, `Dict[...]`, tanpa operator `|`).
- Semua nominal uang wajib `Decimal` (`Decimal("0.00")`), dilarang memakai `float`.

## 4. [Verifikasi Lokal]
- Jalankan `python backend/app/core/init_db.py` 2x (idempoten).
- Cek AST Python 3.9 pada semua file backend baru/diubah.
- Uji `backend/scripts/import_data_barang_xlsx.py --file "...\data barang.xlsx" --dry-run` lalu impor penuh ke tenant lokal (`50.601` baris dibaca -> `50.519` unik), lalu jalankan ulang impor ke-2 untuk membuktikan idempotensi (0 duplikat baru) + uji query lookup 2 karakter & `tenant_id` isolation + 0 jurnal palsu.
- Jalankan `npm run build` di `frontend/` (`tsc -b && vite build`, `MAP_COUNT=0`).

## 5. [Deploy]
- Sinkronkan `docs/PROGRESS.md`, pastikan 0 background tasks aktif, `git add .`, `git commit`, dan `git push origin main`.
