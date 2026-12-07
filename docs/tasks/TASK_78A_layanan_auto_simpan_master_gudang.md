# TASK_78A — Layanan Backend Auto-Simpan Barang Baru ke Master & Gudang Vendor/Outlet (POS, Invoice & Kuitansi)

## [Scope]
- **Backend Service Terpusat:**
  - `backend/app/services/auto_item_registry_service.py`: menyediakan `resolve_or_register_master_item`, `has_warehouse_item_record`, & `ensure_transaction_item_registered` (Python 3.9 strict, `Decimal(18,2)` `ROUND_HALF_UP`, isolasi mutlak `tenant_id`, anti-duplikasi berbasis `(tenant_id, normalized_name)`, cadangan `barcode`/`item_code`, & safe concurrent savepoint).
  - Menangani pengisian harga HPP/HET atau kode barang yang masih `0.00`/kosong pada `MasterItem` lama tanpa menggandakan entri.
- **Skema & Integrasi Alur Transaksi:**
  - `backend/app/schemas/pos_schema.py` (`PosSaleItemCreate`) & `backend/app/schemas/invoice_schema.py` (`CustomerInvoiceItemInput`): menambahkan field opsional `item_code`, `barcode`, & `unit_label`.
  - `backend/app/controllers/pos_controller.py` (`create_pos_sale`): memanggil `ensure_transaction_item_registered` untuk setiap item `direct` setelah validasi anti-rugi & jurnal SAK sukses, serta mencatat `auto_registered_master_items` pada `AuditLog`.
  - `backend/app/services/invoice_service.py` (`_resolve_warehouse_and_process_item` untuk `create_customer_invoice` — tagihan sekali bayar, kuitansi rutin, & impor CSV/XLSX): memanggil `ensure_transaction_item_registered` untuk item barang non-katalog sebelum cek & mutasi gudang outlet (`deduct_warehouse` atau `created_warehouse_asset`).
- **Uji Otomatis:**
  - `backend/tests/verify_task_78a.py`.

## [Verifikasi Lokal]
- AST Python 3.9 (`PY39_UNION_BAD=0`) + `py_compile`.
- `backend/tests/verify_task_78a.py` + regresi `verify_task_{31a,30a}.py`.
- Nol daemon latar belakang aktif (`uvicorn`/`vite`).
