# TASK_43A — Opsi Tampil/Sembunyikan Item di Marketplace (Default Tampil) Tunduk pada Status Tampil Outlet/Vendor + Auto-Deploy

## [Scope]
- **Database & Migrasi Idempoten (`backend/app/models/core_operations.py`, `backend/app/models/master_item.py`, `backend/app/core/init_db.py`):**
  - Tambahkan kolom `is_listed_online BOOLEAN NOT NULL DEFAULT TRUE` (+ index) pada `inventory_movements` (`InventoryMovement`) dan `master_items` (`MasterItem`) secara idempoten melalui `_ensure_phase43a_marketplace_item_columns()`.
- **Backend Schema, Service & Controller:**
  - `backend/app/schemas/pos_schema.py`: dukung `is_listed_online: Optional[bool] = None` (default `True` bila tidak diatur) pada `PosSaleItemCreate` dan `InventoryStockInCreate`, tambahkan `is_listed_online` + `effective_marketplace_visible` pada `InventoryMovementResponse`, `outlet_is_public_marketplace` pada `InventoryMovementListResponse`, serta `InventoryMovementUpdateMarketplaceRequest`.
  - `backend/app/schemas/master_item_schema.py`: tambahkan `is_listed_online: bool = True` / `Optional[bool] = None` dan `effective_marketplace_visible: bool = False` pada response, `outlet_is_public_marketplace: bool = False` pada list response, serta `MasterItemMarketplaceToggleRequest`.
  - `backend/app/schemas/marketplace_schema.py`: tambahkan field opsional backwards-compatible `item_source: str = "koi_catalog"` dan `unit_label: Optional[str] = None` pada `PublicMarketplaceKoiItem`.
  - `backend/app/services/accounting_service.py` & `backend/app/controllers/pos_controller.py`: simpan `is_listed_online` (default `True`) untuk item masuk gudang langsung (`create_manual_stock_in`) maupun penjualan langsung POS/Wizard (`create_pos_sale` -> `auto_in`/`sale_out`), dan tambahkan endpoint `PATCH /api/v1/inventory/movements/{public_id}/marketplace` (terisolasi `tenant_id` JWT + `AuditLog` + sinkron status `MasterItem`/pergerakan item terkait).
  - `backend/app/controllers/master_item_controller.py`: dukung `is_listed_online` (default `True`) saat tambah/edit + endpoint `PATCH /api/v1/master-items/{public_id}/marketplace` (terisolasi `tenant_id` + `AuditLog`).
  - `backend/app/controllers/marketplace_public_controller.py`: terapkan aturan hierarki 2 lapis untuk seluruh item (Katalog Koi + Master Barang + Item Gudang):
    - Jika `Tenant.is_public_marketplace = False` -> **0 item tampil di marketplace publik** meskipun flag item `True`.
    - Jika `Tenant.is_public_marketplace = True` -> **hanya item dengan `is_listed_online = True`** yang muncul di marketplace publik (tanpa pernah membocorkan `cost_price`/`unit_cost`/`tenant_id`).
- **Frontend (`frontend/src/`):**
  - `frontend/src/services/posService.ts`, `frontend/src/services/masterItemService.ts`, `frontend/src/types/niatra.ts`: sinkron tipe DTO & fungsi toggle marketplace item.
  - `frontend/src/pages/InventoryPage.tsx` (Penggudangan) & `frontend/src/pages/MasterItemsPage.tsx` (Master Barang): banner info ramah petani jika status outlet/vendor (`is_public_marketplace`) sedang mati dengan tombol link ke `/app/settings/profile`, opsi default ON saat tambah item/stok baru, serta tombol/switch sentuh nyaman (`min-height: 44px`) **Tampil di Marketplace** / **Disembunyikan** per item.
  - `frontend/src/pages/PosCashierPage.tsx` & `frontend/src/pages/wizard/SaleWizardPage.tsx`: opsi tampil/sembunyi item penjualan langsung (default `True` / ON).
  - `frontend/src/pages/MarketplacePage.tsx`: dukung tampilan rapi item gudang/non-koi (label satuan & harga "Hubungi Penjual" bila harga belum dipasang).

## [Check & Balance]
- Tidak merusak `KoiItem` (`verify_task_03b.py`), POS Sales-First, Anti-Rugi 2%, Buat Kuitansi (`TASK_23A`–`TASK_40A`), Sync Queue (`TASK_41A`), Biometrik Login (`TASK_42A`), maupun isolasi `tenant_id` JWT.
- Strict Python 3.9 typing (`Optional`, `List`, `Dict`, `Literal`) dan uang wajib `Decimal(18,2)`.
- Tema Biru Kolam Ikan (`Barlow`, `#0A6EBD`, `#063A5E`, `#2EC5E6`, `#E6F4FB`, `#FFFFFF`, `#0B2A3F`).

## [Verifikasi Lokal]
1. Jalankan `backend/tests/verify_task_43a.py` via `TestClient` sekali jalan (uji idempotensi `init_db`, default `True` pada gudang + POS + wizard, toggle per item, hierarki outlet OFF/ON, 0 kebocoran HPP/tenant_id, dan isolasi tenant B).
2. Jalankan regresi `verify_task_03b.py` (adaptasi `TestClient` / verifikasi kontrak publik & koi) dan `npx tsc --noEmit` + `npm run build` di `frontend/` (`MAP_COUNT=0`).

## [Deploy]
- Update `docs/PROGRESS.md`, pastikan 0 background daemon aktif, lalu `git add .`, `git commit`, `git push origin main`.
