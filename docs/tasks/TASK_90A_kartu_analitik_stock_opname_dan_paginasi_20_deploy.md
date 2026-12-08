# TASK_90A — Kartu Ringkasan Analitik Stock Opname Fisik & Paginasi 20 Item per Halaman di `/app/stock-opname` + Auto-Deploy

## [Scope]
- `backend/app/schemas/stock_opname_schema.py` — Penambahan `StockOpnameAnalyticsSummary` (hari ini WIB, total opname, nilai nominal fisik & selisih `Decimal(18,2)`, item berselisih, dan item aktif belum dicek) serta field paginasi (`page`, `page_size=20`, `total_pages`) pada `StockOpnameListResponse`.
- `backend/app/services/stock_opname_service.py` — Penambahan `list_stock_opname_history(...)` dengan kalkulasi analitik `Decimal(18,2)` (`ROUND_HALF_UP`), proteksi HPP RBAC (`can_view_cost`), filter `q`/`today_only`/`discrepancy_only`/`branch_id`, dan paginasi `20` item per halaman.
- `backend/app/controllers/stock_opname_controller.py` — Peningkatan `GET /api/v1/stock-opname` mendukung `branch_public_id` (404 lintas tenant), `q`, `discrepancy_only`, `today_only`, `page`, & `page_size=20`.
- `frontend/src/services/stockOpnameService.ts` — Pembaruan DTO ringkasan analitik & paginasi `getStockOpnameHistory` (`page_size = 20`).
- `frontend/src/pages/inventory/StockOpnamePage.tsx` — Penambahan 5 kartu ringkasan analitik Tema Biru Kolam (**Di-Opname Hari Ini**, **Total Stock Opname**, **Total Nilai Nominal**, **Item Berselisih**, **Belum Dicek Hari Ini**), filter/pencarian riwayat, dan paginasi `20` item/halaman (`Sebelumnya`/`Berikutnya`) baik pada picker stok maupun riwayat sesi.
- `backend/tests/verify_task_90a.py` — Script uji otonom ringkasan hari ini, nominal `Decimal(18,2)`, paginasi `20` item, masking HPP staff, & isolasi `tenant_id`.
- `docs/PROGRESS.md` — Pembaruan progres modul `TASK_90A`.

## [Check & Balance]
- Seluruh regresi `verify_task_14b.py` & `verify_task_30a.py` tetap lulus 100%, nol union syntax Python 3.10+, dan nol daemon latar belakang.
