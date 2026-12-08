# TASK_88A — Audit Sinkronisasi Kartu Stok & Gudang dengan Transaksi Pelanggan + Endpoint Laporan PDF Stok Terkelompok

## [Scope]
- `backend/app/schemas/pos_schema.py` — Penambahan field kategori, satuan, status stok kritis (`< 10`), paginasi (`page`, `page_size=20`, `total_pages`), serta schema `InventoryStockCardItemResponse` & `InventoryStockCardListResponse`.
- `backend/app/services/inventory_service.py` — Penambahan `compute_tenant_stock_cards(...)` yang menyatukan saldo aktif `KoiItem`, mutasi `InventoryMovement` non-katalog, dan fallback `MasterItem` per `tenant_id` (dan opsional `branch_id`) beserta perhitungan stok kritis (`< 10`), pencarian `q`, filter `category`, dan valuasi `Decimal(18,2)`.
- `backend/app/services/invoice_service.py` — Perbaikan pemotongan stok parsial gudang pada `_resolve_warehouse_and_process_item` agar sisa stok eksisting (`0 < available_qty < qty`) terpotong habis (`auto_in` selisih + `sale_out` penuh) alih-alih menyisakan stok lama.
- `backend/app/services/inventory_pdf_service.py` — Generator PDF ukuran A4 Tema Biru Kolam (`generate_grouped_stock_cards_a4_pdf`) terkelompok berdasarkan kategori/kelompok item dengan query penuh seluruh item aktif, ringkasan KPI, kolom HPP terproteksi RBAC (`can_view_cost`), & tanda tangan resmi.
- `backend/app/controllers/pos_controller.py` — Peningkatan `GET /api/v1/inventory/movements` (filter `q`, `category`, `branch_public_id`, `critical_only`, paginasi default `20`), sinkronisasi `create_manual_stock_in` ke `MasterItem`, serta endpoint baru `GET /api/v1/inventory/stock-cards` dan `GET /api/v1/inventory/stock-cards/export-pdf`.
- `backend/tests/verify_task_88a.py` — Script verifikasi otonom sinkronisasi stok transaksi, paginasi `20` item, counter stok kritis (`< 10`), ekspor PDF terkelompok >20 item, proteksi HPP RBAC, & isolasi `tenant_id`.
- `docs/PROGRESS.md` — Pencatatan progres modul `TASK_88A`.

## [Check & Balance]
- Memastikan kontrak lama `GET /api/v1/inventory/movements` (`limit`, `missing_hpp`, `verify_task_31a.py`, `verify_task_32b.py`, `verify_task_43a.py`) dan alur registrasi item otomatis `TASK_78A` (`verify_task_78a.py`) tetap 100% kompatibel tanpa regresi.
- Seluruh tipe anotasi Python mematuhi standar Python 3.9 (`Optional`, `List`, `Dict`) dan seluruh nilai uang memakai `Decimal(18,2)` (`ROUND_HALF_UP`).

## [Implementasi]
1. Mengaudit aliran stok keluar/masuk dari `POS` (`create_pos_sale`), `CustomerInvoice` (`invoice_service.py`), `Manual Stock-In`, dan `Stock Opname`, lalu menambal gap sinkronisasi pemotongan stok gudang parsial dan registrasi kanonis `MasterItem` pada stok masuk manual.
2. Menyusun agregator `compute_tenant_stock_cards` dengan isolasi ketat `tenant_id` & validasi cabang `404` lintas tenant, paginasi default `page_size=20`, penghitung stok kritis (`stok < 10`), daftar kelompok kategori, serta filter `q`/`category`/`critical_only`.
3. Membangun `generate_grouped_stock_cards_a4_pdf` murni Python ukuran A4 dengan header formal Tema Biru Kolam, pengelompokan item per kategori beserta subtotal unit & nilai persediaan, serta penyamaran HPP otomatis saat `can_view_cost=False`.

## [Verifikasi Lokal]
- `py39-check`: `PY39_UNION_BAD=0 []` (PASS).
- `py_compile`: seluruh file backend terdampak terkompilasi bersih (PASS).
- `venv\Scripts\python.exe tests\verify_task_88a.py`: `ALL TASK_88A CHECKS PASSED!` (PASS).
- `venv\Scripts\python.exe tests\verify_task_78a.py` & `tests\verify_task_31a.py`: regresi 100% lulus (PASS).
