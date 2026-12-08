# TASK_89A — Audit Sinkronisasi Halaman `/app/master-items`, Kartu Analitik Data Master/Gudang & Paginasi 20 Item per Halaman + Auto-Deploy

## [Scope]
- `backend/app/schemas/master_item_schema.py` — Penambahan `MasterItemCategorySummary`, `MasterItemLocationSummary`, konteks cabang/gudang/stok (`branch_name`, `warehouse_names`, `live_stock_qty`) pada `MasterItemResponse`, serta statistik lengkap (`total_master_count`, `listed_online_count`, `hidden_count`, `missing_barcode_count`, `complete_master_count`, `categories_summary`, `locations_summary`, `synced_missing_count`) pada `MasterItemListResponse`.
- `backend/app/controllers/master_item_controller.py` — Penambahan sinkronisasi otomatis idempoten `_sync_missing_master_items_from_operations` untuk item dari `InventoryMovement` non-katalog, `SalesItem` POS direct, dan `CustomerInvoiceItem` barang agar muncul lengkap di `/app/master-items`, dukungan filter `location_key`/`warehouse_public_id`/`branch_id`/`missing_barcode`, analitik kategori & sebaran gudang/cabang, serta paginasi default `page_size=20`.
- `frontend/src/services/masterItemService.ts` — Pembaruan tipe DTO analitik kategori/lokasi/stok & default `pageSize: 20` beserta filter lokasi/cabang/gudang dan `missingBarcode`.
- `frontend/src/pages/MasterItemsPage.tsx` — Pembaruan halaman `/app/master-items` (Tema Biru Kolam, font `Barlow`) dengan 4 kartu analitik atas (**Total Master Item**, **Kelengkapan Data HPP & Barcode**, **Kelompok / Kategori**, **Gudang & Cabang**), **Smart Search** + filter kelompok & gudang/cabang, tampilan badge lokasi & stok per item, dan paginasi wajib **20 item/halaman** (`Sebelumnya`/`Berikutnya`).
- `backend/tests/verify_task_89a.py` — Uji verifikasi otonom auto-sync gudang/POS/invoice, analitik kategori/gudang/kelengkapan data (`Decimal(18,2)`), paginasi `20` item, proteksi HPP RBAC, dan isolasi `tenant_id`.
- `docs/PROGRESS.md` — Pembaruan status selesai `TASK_89A`.

## [Check & Balance]
- Seluruh regresi terdampak (`verify_task_31a.py`, `verify_task_43a.py`, `verify_task_78a.py`) tetap lulus 100%, tanpa union syntax Python 3.10+, dan seluruh nominal uang memakai `Decimal(18,2)`.

## [Verifikasi Lokal]
- `py39-check`: `PY39_UNION_BAD=0 []` (PASS).
- `py_compile`: terkompilasi bersih (PASS).
- `verify_task_89a.py`, `verify_task_31a.py`, `verify_task_43a.py`, `verify_task_78a.py`: 4/4 `PASS`.
