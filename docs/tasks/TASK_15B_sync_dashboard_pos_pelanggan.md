# TASK_15B — Sinkronisasi Real-Time Online/Offline Halaman Dashboard, POS, Wizard, Pelanggan & Piutang

## [Scope]
- `backend/app/models/customer_recurring.py` — Penambahan kolom idempoten `client_request_id` (`VARCHAR(64) NULL`, terindeks) pada model `Customer`.
- `backend/app/core/init_db.py` — Penambahan `_ensure_phase15b_columns()` yang dijalankan pada `run_migrations()` untuk memastikan kolom & indeks `customers.client_request_id` terbentuk idempoten.
- `backend/app/schemas/customer_recurring_schema.py` — Penambahan `client_request_id` opsional pada `CustomerCreate` & `CustomerUpdate`.
- `backend/app/controllers/customer_controller.py` — Idempotensi `POST /api/v1/customers` berdasarkan `(tenant_id, client_request_id)` sehingga retry sinkronisasi offline tidak menggandakan data pelanggan maupun gagal `400`.
- `frontend/src/utils/androidBridge.ts` — Penambahan tipe antrean `'customer_create'` dan `'customer_update'` pada `OfflineSyncActionType`.
- `frontend/src/utils/localOfflineStore.ts` — Pre-warm daftar pelanggan default (`customers_kol::list_default`) dan rekap piutang (`customers_kol::receivables_default`) saat login/rekoneksi.
- `frontend/src/services/dashboardService.ts` — Cache baca `cash_summary::owner_summary` per tenant/cabang saat offline atau putus jaringan serta helper `readCachedDashboardOwnerSummary()`.
- `frontend/src/services/posService.ts` — Pembukaan mode offline POS & Wizard untuk Android Hybrid maupun browser HP (`getPosBootstrap`, `createPosSale`, `getPosSales`, `getPosSaleDetail`), penyimpanan struk tertunda (`offline_receipts::pos_sales`), pembersihan struk setelah sinkronisasi, & auto-upsert saran member offline.
- `frontend/src/services/customerService.ts` — Cache baca daftar pelanggan, detail pelanggan, & rekap piutang KOL (`customers_kol`) dengan filter lokal saat offline, serta antrean tulis idempoten `createCustomer` / `updateCustomer` saat offline.
- `frontend/src/stores/syncStore.tsx` — Pembersihan `offline_receipts` tersinkron & refresh saran member otomatis saat `niatra-sync-status` melaporkan item tersinkron.
- `frontend/src/pages/DashboardPage.tsx`, `frontend/src/pages/PosCashierPage.tsx`, `frontend/src/pages/wizard/SaleWizardPage.tsx`, `frontend/src/pages/customers/CustomersPage.tsx`, `frontend/src/pages/customers/CustomerDetailPage.tsx`, `frontend/src/pages/customers/CustomerReceivablesPage.tsx`, `frontend/src/pages/customers/CustomerFormPage.tsx` — Listener real-time (`online`, `niatra-network-change`, `niatra-sync-status`, `CUSTOMERS_UPDATED_EVENT`) & indikator status sinkronisasi Biru Kolam ramah petani (`min-h-[44px]`).
- `docs/PROGRESS.md` — Update status selesai `TASK_15B` & daftar dokumentasi.

## [Check & Balance]
- Fitur existing yang dijaga tanpa regresi:
  - Idempotensi `POST /api/v1/pos/sales` (`client_request_id`), auto-member pembeli, opsi pengiriman/ongkir/packing, DP/tempo & jatuh tempo, serta antiloss (`pos_controller.py`).
  - Laporan piutang & kolektibilitas KOL 1–5 (`customer_credit_service.py`), halaman keuangan/pajak/analitik/rekap AI/Stock Opname (disiapkan untuk `TASK_15C`).
  - Brankas login offline PBKDF2-SHA256 & banner `sessionNeedsReauth` (`TASK_15A`).

## [Implementasi]
1. Tambah idempotensi `client_request_id` pada tabel & API `POST /api/v1/customers`.
2. Aktifkan fallback cache + outbox idempoten di `dashboardService.ts`, `posService.ts`, dan `customerService.ts` agar bekerja baik di Android Hybrid maupun browser HP.
3. Pasang listener sinkronisasi otomatis + banner status & tombol `Segarkan` ramah petani (`min-h-[44px]`) di halaman Dashboard, Kasir POS, Wizard Penjualan, Pelanggan, Detail Pelanggan, Form Pelanggan, dan Detail Piutang.

## [Verifikasi Lokal]
- `init_db.py` 2x idempoten + AST check Python 3.9 strict.
- Uji `TestClient` idempotensi `POST /api/v1/customers` (replay `client_request_id`) & `POST /api/v1/pos/sales` (auto-member + shipping + DP/tempo + replay `client_request_id` + isolasi `tenant_id`).
- Regresi `tests/verify_task_11a.py`, `tests/verify_task_11d.py`, & `tests/verify_task_14a.py`.
- Frontend `tsc -b && vite build` (`MAP_COUNT=0`, `dist/version.json`) & nol daemon berjalan.

## [Deploy]
- Menunggu penyelesaian `TASK_15C` sesuai batas lingkup seri `TASK_15`.
