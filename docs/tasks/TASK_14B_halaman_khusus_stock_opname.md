# TASK_14B — Halaman Baru Khusus Stock Opname Terkoneksi Multi-Add-On & Sinkronisasi Keuangan

## [Scope]
- Backend Model & Migrasi Idempoten:
  - `backend/app/models/stock_opname.py` (`StockOpnameSession`, `StockOpnameItem`)
  - `backend/app/models/__init__.py` & `backend/app/core/init_db.py`
- Backend Schemas, Service SAK, & Controller:
  - `backend/app/schemas/stock_opname_schema.py`
  - `backend/app/services/accounting_service.py` (`post_stock_opname_journal`)
  - `backend/app/services/stock_opname_service.py`
  - `backend/app/controllers/stock_opname_controller.py` (`/api/v1/stock-opname/{sources,"",{public_id}}`)
  - `backend/app/main.py`
- Frontend Halaman Penuh & Navigasi:
  - `frontend/src/services/stockOpnameService.ts`
  - `frontend/src/pages/inventory/StockOpnamePage.tsx` (`/app/stock-opname` — form hitung fisik ramah petani + riwayat accordion per hari & per item log)
  - `frontend/src/App.tsx`, `frontend/src/components/AppShell.tsx`, `frontend/src/components/MobileBottomNavModal.tsx`, `frontend/src/pages/settings/SettingsHubPage.tsx`, `frontend/src/pages/InventoryPage.tsx`
- Uji & Dokumentasi:
  - `backend/tests/verify_task_14b.py`, `docs/PROGRESS.md`, `docs/tasks/TASK_14B_halaman_khusus_stock_opname.md`

## [Check & Balance]
- Nol perubahan merusak pada POS, Wizard, ataupun Rekap AI.
- Seluruh perhitungan selisih (`diff_qty = physical_qty - system_qty`) & nilai keuangan memakai `Decimal` / `Decimal(18,2)`.
- Python 3.9 Strict typing (`Optional`, `List`, `Dict`), isolasi `tenant_id` mutlak, & masking HPP (`can_view_cost`).

## [Implementasi]
1. Membuat tabel `stock_opname_sessions` & `stock_opname_items` secara idempoten.
2. Menyediakan endpoint `/api/v1/stock-opname/sources`, `POST /api/v1/stock-opname`, dan `GET /api/v1/stock-opname` yang mengagregasi stok gudang + add-on aktif, memperbarui stok riil, serta mencatat Jurnal Penyesuaian SAK (`6101 / 1104` atau `1104 / 4109`) seimbang otomatis.
3. Membangun halaman penuh `/app/stock-opname` (`StockOpnamePage.tsx`) bertema Biru Kolam dengan alur simpel + riwayat ber-accordion per hari dan per item log (judul saja saat tertutup).

## [Verifikasi Lokal]
- Pengecekan Python 3.9 syntax & `py_compile` tanpa error.
- `python app/core/init_db.py` 2x berturut-turut idempoten.
- `python tests/verify_task_14b.py` dan `verify_task_14a.py` lulus 100%.
- `npx tsc --noEmit` & `npm run build` lulus (`sourcemap: false`, `dist/version.json`).

## [Deploy]
- Commit perubahan & `git push origin main`.
