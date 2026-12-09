# TASK_100A — Backend Add-On Proposal / Penawaran: Auto-Save, Auto-Sync Master & Gudang Outlet/Vendor, serta AI Narasi & Alasan Penerimaan Tawaran

## [Scope]
- `backend/app/models/proposal.py` & `backend/app/models/__init__.py`:
  - Menambahkan tabel terisolasi `tenant_id`: `proposals` (`proposal_no`, `branch_id`, `title`, penerima, tanggal, status `draft|sent|accepted|archived`, `why_text`, `how_text`, `what_text`, `illustration_summary`, `acceptance_reasons_json`, `closing_notes`, `total_amount` `Numeric(18,2)`, `ai_generated_at`, `last_autosaved_at`) dan `proposal_items` (`item_type` `goods|service`, `master_item_public_id`, `qty`, `unit`, `unit_price`, `subtotal` `Numeric(18,2)`, `sync_status`) kompatibel MySQL/SQLite.
- `backend/app/schemas/proposal_schema.py`:
  - Validasi Pydantic Python 3.9 strict (`Optional[...]`, `List[...]`), penolakan `float` (`_reject_float_money`), presisi `Decimal(18,2)` (`ROUND_HALF_UP`), payload `ProposalSavePayload`, `ProposalAiGeneratePayload`, serta skema respons lengkap dengan `ProposalSyncSummary` dan `SignerInfoResponse`.
- `backend/app/services/proposal_service.py`:
  - CRUD + Auto-Save `list_proposals` (`per_page=10` default, paginasi & filter terisolasi `tenant_id`), `create_proposal`, `update_proposal`, `get_proposal_detail`, `delete_proposal`, serta `AuditLog` (`proposal_created`, `proposal_updated`, `proposal_deleted`).
  - Auto-Sync otomatis item **barang** (`item_type == "goods"`) yang belum ada di `MasterItem` pusat maupun gudang outlet (`PondWarehouse`) melalui `ensure_transaction_item_registered` (`warehouse_movement_handled=False`, `qty=0`, `total_cost=0.00`, `source_tag="auto_proposal"`, non-SAK/non-penjualan), sementara item **jasa** (`service`) tetap terpisah tanpa masuk gudang.
  - Generator AI `generate_proposal_ai_narrative`: memanfaatkan API AI Pengaturan tenant via `resolve_tenant_ai_credentials` (tanpa membocorkan API key maupun HPP/margin internal), lengkap dengan *fallback* bahasa Indonesia praktis bila API AI belum disetel/sibuk, mengembalikan penjabaran **Kenapa/Bagaimana/Apa**, **ilustrasi item & jasa**, dan **3–5 alasan masuk akal menerima tawaran** dalam format siap edit untuk auto-save.
- `backend/app/controllers/proposal_controller.py` & `backend/app/main.py`:
  - Endpoint `/api/v1/proposals` (`GET`, `POST`, `POST /generate-narrative`, `GET/{public_id}`, `PUT/PATCH/{public_id}`, `DELETE/{public_id}`) dengan JWT + CSRF + RBAC + Rate Limiter + isolasi `tenant_id` (`404` lintas tenant/cabang).
- `backend/tests/verify_task_100a.py`: skrip uji terintegrasi `TestClient` (auto-save, `Decimal(18,2)`, auto-sync master & gudang, generator narasi AI & fallback tanpa HPP/secret bocor, paginasi 10 item/halaman, audit logs, dan isolasi `tenant_id`).

## [Check & Balance]
- Fitur POS, Wizard Penjualan, Anti-Rugi 2%, Buat Kuitansi, Perkiraan Harga, Stock Opname, & Pembukuan SAK tetap utuh (proposal tidak membuat transaksi penjualan atau jurnal SAK sebelum dikonversi menjadi nota resmi).

## [Verifikasi Lokal]
- Cek sintaks Python 3.9 strict: `PY39_COMPILE_OK BINOP_OR=0` pada seluruh file baru & yang diubah.
- `verify_task_100a.py` (`ALL TASK_100A CHECKS PASSED!`), regresi `verify_task_94a.py` (`ALL TASK_94A CHECKS PASSED!`), & `verify_task_98e.py` (`ALL TASK_98E CHECKS PASSED!`) lulus pada instance uji MariaDB 10.4.32 terisolasi (auto-migrate sukses, tanpa meninggalkan proses daemon aktif).
