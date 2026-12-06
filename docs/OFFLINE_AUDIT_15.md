# OFFLINE_AUDIT_15 — Audit Total Kesiapan Online/Offline Niatra

Audit seluruh rute frontend (`frontend/src/pages/**`) dan controller backend (`backend/app/controllers/**`) sebagai acuan `TASK_15A`, `TASK_15B`, dan `TASK_15C`.

---

## 1. Status Penyimpanan Lokal ("XAMPP Lokal di HP") & Autentikasi
- **Wrapper Android Hybrid (`NiatraBridge`):** menyediakan brankas login offline native, penyimpanan cache key-value terisolasi `tenant_id` (`putLocalCache`/`getLocalCache`/`clearTenantLocalCache`), antrean kronologis `enqueueOfflineAction`, status jaringan real-time `niatra-network-change`, & printer thermal Bluetooth.
- **Fallback WebView / Browser (`localOfflineStore.ts`):**
  - **Brankas Login Offline:** PBKDF2-SHA256 (`100.000` iterasi + salt acak `16` byte, tanpa pernah menyimpan password plain-text) dengan kunci identitas terisolasi `tenant_id`.
  - **Cache Lokal per Tenant:** namespace `smart_search_items`, `inventory_stock`, `customers_kol`, `vendor_settings`, `cash_summary`, `pos_bootstrap`, `offline_receipts`.
  - **Antrean Mutasi (`outbox_queue`):** idempoten memakai `client_request_id` berstatus `PENDING` -> `SYNCING` -> `SYNCED` / `AUTH_REQUIRED` / `CONFLICT` / `FAILED`.

---

## 2. Matriks Kesiapan Halaman Frontend (`50` Halaman)

### Kelompok A — Siap Penuh Online & Offline (`TASK_15A`)
| Rute | Halaman | Baca Offline | Tulis / Antre Offline | Catatan Teknis |
| :--- | :--- | :---: | :---: | :--- |
| `/login` | `LoginPage.tsx` | Ya | Ya (Sesi Lokal) | Login online simpan vault PBKDF2 + Android bridge; login offline pakai vault terisolasi `tenant_id`. |
| `/app/sync-queue` | `SyncQueuePage.tsx` | Ya | Ya (Retry / Sync) | Monitor cache lokal, status sinyal, & antrean keluar saat sinyal kembali. |
| `/app/pos` | `PosCashierPage.tsx` | Ya (Bootstrap) | Ya (`pos_sale`) | Cache katalog, pengaturan struk, Smart Search item/pelanggan, lookup stok lokal (`TASK_15A`), cetak thermal `OFFLINE-*`. |
| `/app/wizard/sale` | `SaleWizardPage.tsx` | Ya (Bootstrap) | Ya (`pos_sale`) | Wizard 3 langkah terpandu menyimpan antrean `pos_sale` offline. |
| `/app/finance/expenses/new` | `ExpenseCreatePage.tsx` | Ya (Fallback Kategori) | Ya (`operational_expense`) | Antre pengeluaran offline idempoten. |
| `/app/wizard/expense` | `ExpenseWizardPage.tsx` | Ya (Fallback Kategori) | Ya (`operational_expense`) | Wizard pengeluaran offline idempoten. |
| `/app/finance/incomes/new` | `IncomeCreatePage.tsx` | Ya (Fallback Kategori) | Ya (`operational_income`) | Antre pemasukan offline idempoten. |
| `/app/wizard/income` | `IncomeWizardPage.tsx` | Ya (Fallback Kategori) | Ya (`operational_income`) | Wizard pemasukan offline idempoten. |
| `/app/finance/receivables/:publicId/pay` | `ReceivablePayPage.tsx` | Parsial | Ya (`receivable_payment`) | Antre cicilan piutang offline idempoten. |

### Kelompok B — Peningkatan Cache & Sinkronisasi Real-Time `TASK_15B` (Selesai untuk Fokus Utama Operasional)
| Rute | Halaman | Status Akhir | Implementasi `TASK_15B` / `TASK_15C` |
| :--- | :--- | :---: | :--- |
| `/app`, `/app/dashboard` | `DashboardPage.tsx` | Selesai (`TASK_15B`) | Baca snapshot `cash_summary::owner_summary` offline + listener rekoneksi/sync otomatis. |
| `/app/pos`, `/app/wizard/sale` | `PosCashierPage.tsx`, `SaleWizardPage.tsx` | Selesai (`TASK_15A/B`) | Mode offline aktif di Android Hybrid & browser HP, struk `offline_receipts`, auto-upsert saran member. |
| `/app/customers`, `/app/customers/new`, `/:publicId/edit` | `CustomersPage.tsx`, `CustomerFormPage.tsx` | Selesai (`TASK_15B`) | Cache daftar `customers_kol::list_default` + antrean idempoten `POST/PUT /api/v1/customers` (`client_request_id`). |
| `/app/customers/:publicId` | `CustomerDetailPage.tsx` | Selesai (`TASK_15B`) | Cache detail & edit profil offline + listener rekoneksi/sync real-time. |
| `/app/customers/receivables` | `CustomerReceivablesPage.tsx` | Selesai (`TASK_15B`) | Cache rekap piutang KOL 1–5 + filter lokal offline + auto-refresh pasca sync. |
| `/app/stock-opname` | `StockOpnamePage.tsx` | Selesai (`TASK_15C`) | Cache sumber stok & riwayat opname + antre sesi opname idempoten (`client_request_id`) + accordion per hari/sesi. |
| `/app/inventory`, `/app/koi`, `/app/branches`, `/app/ponds` | `InventoryPage.tsx`, `KoiCatalogPage.tsx`, `BranchesPage.tsx`, `PondsPage.tsx` | Parsial / Lookup Lokal | Lookup stok gudang/panen ter-cache di POS (`stock_lookup`); CRUD penuh master tetap disarankan online. |

### Kelompok C — Peningkatan Cache Keuangan, Pajak, Analitik & Rekap AI `TASK_15C`
| Rute | Halaman | Status Akhir | Implementasi `TASK_15C` |
| :--- | :--- | :---: | :--- |
| `/app/finance/cash-flow` | `CashFlowPage.tsx` | Selesai (`TASK_15C`) | Cache `cash_flow` per periode + fallback offline + auto-reload saat sync selesai. |
| `/app/finance/tax` | `TaxReportPage.tsx` | Selesai (`TASK_15C`) | Cache `tax_summary`, antre konfirmasi bayar pajak + bukti `<= 200 KB` base64 -> WebP idempoten saat offline (`client_request_id`). |
| `/app/finance/analytics-report` | `AnalyticsReportPage.tsx` | Selesai (`TASK_15C`) | Cache analitik item/pelanggan & grafik kartu untuk baca offline + auto-reload saat online. |
| `/app/ai-recaps` | `AiRecapLogPage.tsx` | Selesai (`TASK_15C`) | Cache status, daftar & detail log rekap AI offline (accordion per hari/item tetap utuh), tombol generate AI memberi tahu kebutuhan internet aktif. |

### Kelompok D — Online-Only by Design (Butuh Koneksi Server / Pihak Ketiga)
- **Publik & Landing:** `HomePage.tsx`, `MarketplacePage.tsx`, `NotFoundPage.tsx`.
- **Panel Super Admin & Pengaturan Sensitif:** `SuperAdminPage.tsx`, `AccountProfilePage.tsx`, `TenantSettingsPage.tsx`, `SettingsHubPage.tsx`, `Settings{Profile,Branches,PosTax,Payment,Team,Rbac,Addons,Templates,ShippingPacking,Backup}Page.tsx`.
- **Integrasi Eksternal & AI Generator:** `Integration{Ai,Email,Payment,Whatsapp}Page.tsx`, generate insight LLM baru (`POST /api/v1/ai-recaps/generate`), & ekspor file CSV.

---

## 3. Inventaris Controller Backend (`21` File)
- **Auth & Akun (`auth_controller`, `account_controller`):** Cookie HttpOnly + refresh rotation (`remember_me` 30 hari) & login vault PBKDF2-SHA256 terisolasi `tenant_id`.
- **Operasional, Pelanggan & Stock Opname (`pos_controller`, `stock_opname_controller`, `customer_controller`, `koi_controller`, `branch_controller`, `pond_controller`):** Idempoten via `client_request_id` pada `POST /api/v1/pos/sales`, `POST /api/v1/customers`, dan `POST /api/v1/stock-opname`.
- **Keuangan, Pajak & Laporan (`finance_controller`, `recurring_controller`, `reports_controller`, `dashboard_controller`):** `POST /api/v1/finance/{expenses,incomes,receivables/*/pay}` dan `POST /api/v1/finance/tax/{tax_id}/pay` (idempoten `client_request_id` + decode bukti bayar base64 ke WebP `<= 200 KB`).
- **Online-Only Server Side (`ai_recap_controller` generate, `integrations_controller`, `operations_controller`, `media_controller`, `settings_controller`, `rbac_addons_controller`, `tenant_controller`, `superadmin_controller`, `marketplace_public_controller`, `health_controller`).**
