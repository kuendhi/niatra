# PROGRESS.md — Niatra (Check & Balance)

## Status Task
- **TASK_01:** SELESAI (Terkoneksi GitHub) — Setup Pondasi, Keamanan Dasar, XAMPP, & GitHub Auto-Deploy (`https://github.com/kuendhi/niatra.git`).
- **TASK_02:** SELESAI — Auth Bank-Grade, Panel Super Admin (Vendor & Sewa), Multi-Tenant, Cabang, & Kolam/Gudang.
- **TASK_02B:** SELESAI — Penyesuaian `sys.path` pada `backend/app/core/init_db.py` untuk eksekusi langsung di Shared Hosting & lokal.
- **TASK_02C:** SELESAI — Kompatibilitas Python 3.9 (`Optional`/`Union`) pada seluruh kode backend.
- **TASK_03A:** SELESAI — Kunci Tema Biru Kolam Ikan (`docs/THEME_BIRU_KOLAM.md`), token CSS, navigasi `AppShell` (Sidebar PC + Bottom Nav HP), modal `BottomSheetModal`, & penyelarasan seluruh halaman existing.
- **TASK_03B:** SELESAI — Backend Katalog Koi (WebP `< 150 KB` + validasi link video) & API Publik Marketplace Privasi 2 Lapis.
- **TASK_03C:** SELESAI — Frontend Katalog Koi ERP (`/app/koi`), Marketplace Publik (`/marketplace`), & auto-deploy ke Shared Hosting.
- **TASK_04A:** SELESAI — Perampingan font `Barlow` (`400–800`) dan skala HP Ultra-Compact (`8px` padding, `46px` header, `52px` bottom nav, `6px` gap) di seluruh UI serta dokumentasi `THEME_BIRU_KOLAM.md` & `GEMINI.md`.
- **TASK_04B:** SELESAI — Backend Halaman Pengaturan (`tenant_settings`, `payment_accounts`, upload Logo & QRIS WebP `< 150 KB`, pajak `Decimal`, multi-rekening, & manajemen tim RBAC).
- **TASK_04C:** SELESAI — Frontend Halaman Pengaturan terpadu (`/app/settings`) dengan 5 Tab Horizontal Sticky (`Profil & Marketplace`, `Cabang & Kolam`, `Kasir & Struk` + Live Mini Receipt Preview, `Pembayaran & Kas`, `Tim & Akses`) & auto-deploy ke Shared Hosting.
- **TASK_04D:** SELESAI — Backend Integrasi Vendor (`crypto_vault.py` Fernet + masking, 4 tabel integrasi terenkripsi, 6 preset LLM AI, SMTP Email, 4 Payment Gateway Indonesia, 3 WA Gateway Indonesia, anti-SSRF whitelist, & tester koneksi).
- **TASK_04E:** SELESAI — Frontend Tab 6 **Integrasi** pada `/app/settings` (4 Sub-Pill: `AI (LLM)`, `Email (SMTP)`, `Payment Gateway`, `WhatsApp` lengkap dengan tombol Tester) & auto-deploy ke Shared Hosting.
- **TASK_04F:** SELESAI — Backend Operasional Pengaturan (`tenant_message_templates`, `tenant_shipping_rates`, `tenant_packing_fees` `DECIMAL(18,2)`, & Backup Ekspor CSV aman anti-formula injection).
- **TASK_04G:** SELESAI — Frontend Tab **Operasional** pada `/app/settings` (3 Sub-Pill: `Template Pesan` + chip variabel & pratinjau, `Ekspedisi & Packing`, `Backup Data` CSV mandiri) & auto-deploy ke Shared Hosting.
- **HOTFIX Subpath Live (`nuhago.id/niatra`):** Perbaikan `API_BASE` (`/niatra/api`) di `api.ts`, `resolveMediaUrl` di `media.ts`, fallback SPA `.htaccess`, & inisialisasi `a2wsgi` fork-safe per-PID + normalisasi `SCRIPT_NAME` di `passenger_wsgi.py`.
- **TASK_04H:** SELESAI — Audit & perbaikan broken image WebP (Logo Farm, QRIS, Foto Koi): `UPLOAD_ROOT` absolut berbasis `Path(__file__).resolve()`, route media aman `/api/uploads/{filepath:path}` & `/uploads/{filepath:path}` (`Content-Type: image/webp`), `resolveMediaUrl()` tunggal berbasis `getApiBaseUrl()` (`/niatra/api`), Logo Farm di Header/Sidebar, & cache-buster pasca-upload.

## Tabel Database Aktif (`niatra_db`)
- `tenants` — Data farm/vendor, kontrol masa sewa (`subscription_plan`, `subscription_status`, `subscription_start_at`, `subscription_expires_at`, `max_branches`), profil (`farm_address`, `logo_path`), dan saklar marketplace Lapis 1 (`is_public_marketplace`, `store_slug`, `store_whatsapp`, `store_city`).
- `tenant_settings` — Pengaturan kasir, pajak (`Decimal(5,2)`), kertas struk (`58mm`/`80mm`), catatan DOA, metode bayar, dan `qris_image_path`.
- `payment_accounts` — Multi-rekening bank tujuan transfer milik tenant (`public_id`, `bank_name`, `account_number`, `account_holder`, `is_active`).
- `tenant_ai_providers` — Multi-provider LLM AI per tenant (`gemini`, `openai`, `anthropic`, `groq`, `deepseek`, `openrouter`) dengan `api_key_enc` Fernet.
- `tenant_email_settings` — Konfigurasi SMTP email per tenant dengan `smtp_password_enc` Fernet.
- `tenant_payment_gateways` — Payment Gateway Indonesia (`midtrans`, `xendit`, `duitku`, `tripay`) dengan `api_key_enc`, `client_key_enc`, & `webhook_secret_enc` Fernet.
- `tenant_whatsapp_gateways` — WhatsApp Gateway Indonesia (`fonnte`, `wablas`, `starsender`) dengan `api_token_enc` & `secret_key_enc` Fernet.
- `tenant_message_templates` — Template pesan WA/Email otomatis per tenant (`receipt_paid`, `debt_reminder`, `shipping_info`, `order_confirm`).
- `tenant_shipping_rates` — Tarif dasar ekspedisi pengiriman koi (`bus`, `kereta`, `kargo_udara`, `kurir_lokal`, `ambil_farm`, `DECIMAL(18,2)`).
- `tenant_packing_fees` — Biaya paket box styrofoam & oksigen (`DECIMAL(18,2)`).
- `koi_items` — Katalog ikan koi per tenant/cabang/kolam (`cost_price` privat, `sell_price`, `promo_price`, `Decimal(18,2)`, `is_listed_online` Lapis 2, `video_url`).
- `koi_media` — Foto koi terkompresi WebP `< 150 KB` (maks 4 foto/ikan).
- `branches` — Cabang farm milik tenant (`tenant_id`, `is_main`).
- `ponds_warehouses` — Daftar kolam koi & gudang pakan per cabang (`type`: `KOLAM`/`GUDANG`, `status`: `AKTIF`/`PERBAIKAN`/`NONAKTIF`).
- `users` — Akun user (`superadmin`, `owner`, `branch_admin`, `staff`) dengan sandi Argon2id.
- `refresh_tokens` — Penyimpanan refresh token SHA-256 + `token_family` untuk rotation & deteksi reuse attack.
- `audit_logs` — Jejak audit immutable untuk aksi Super Admin & mutasi tenant.

## Endpoint API Aktif
- `GET /api/health` — Cek kesehatan aplikasi & koneksi database MySQL.
- `POST /api/auth/login` — Login Argon2id + cookie `HttpOnly` + kunci masa sewa (rate-limit 5/menit).
- `POST /api/auth/refresh` — Refresh token rotation + deteksi reuse attack.
- `POST /api/auth/logout` — Revoke token family & hapus cookie sesi.
- `GET /api/auth/me` — Profil user aktif beserta ringkasan masa sewa tenant.
- `GET /api/superadmin/tenants` — Daftar semua vendor & status sewa (`superadmin`).
- `POST /api/superadmin/tenants` — Buat vendor baru + cabang utama + akun owner secara atomik (`superadmin`).
- `PATCH /api/superadmin/tenants/{public_id}` — Perpanjang sewa, suspend/aktifkan, ubah kuota cabang (`superadmin`).
- `POST /api/superadmin/tenants/{public_id}/reset-owner-password` — Reset sandi owner vendor (`superadmin`).
- `GET /api/tenant/settings`, `PATCH /api/tenant/settings` — Pengaturan toko & saklar marketplace Lapis 1 (`owner`).
- `GET /api/branches`, `POST /api/branches`, `PATCH /api/branches/{public_id}`, `DELETE /api/branches/{public_id}` — Manajemen cabang farm sesuai kuota `max_branches`.
- `GET /api/ponds-warehouses`, `POST /api/ponds-warehouses`, `PATCH /api/ponds-warehouses/{public_id}`, `DELETE /api/ponds-warehouses/{public_id}` — Manajemen kolam koi & gudang per cabang.
- `GET/POST /api/v1/koi`, `GET/PUT/DELETE /api/v1/koi/{public_id}`, `PATCH /api/v1/koi/{public_id}/toggle-online` — CRUD Katalog Koi ERP & saklar tampil online Lapis 2.
- `POST /api/v1/koi/{public_id}/media`, `DELETE /api/v1/koi/{public_id}/media/{media_id}` — Upload foto WebP (`< 150 KB`) & hapus media.
- `GET/PATCH /api/v1/tenant/marketplace-settings` — Pengaturan toko & saklar Marketplace Lapis 1.
- `GET/PUT /api/v1/settings/profile`, `POST /api/v1/settings/logo` — Profil usaha, marketplace Lapis 1, & upload logo WebP `< 150 KB`.
- `GET/PUT /api/v1/settings/pos`, `POST /api/v1/settings/qris` — Pengaturan pajak `Decimal`, struk (`58mm`/`80mm`), metode bayar, & upload QRIS WebP `< 150 KB`.
- `GET/POST /api/v1/settings/bank-accounts`, `PUT/DELETE /api/v1/settings/bank-accounts/{public_id}` — CRUD multi-rekening bank tenant.
- `GET/POST /api/v1/settings/team`, `PATCH /api/v1/settings/team/{public_id}` — Manajemen staf & RBAC (`owner`/`superadmin`).
- `GET/PUT/POST /api/v1/settings/integrations/ai` (+ `/{provider_code}`, `/{provider_code}/test`) — Multi-LLM AI vendor dengan enkripsi Fernet & tes koneksi anti-SSRF.
- `GET/PUT/POST /api/v1/settings/integrations/email` (+ `/test`) — Konfigurasi SMTP vendor & tes kirim email.
- `GET/PUT/POST /api/v1/settings/integrations/payment` (+ `/{provider_code}`, `/{provider_code}/test`) — Payment Gateway Indonesia (`midtrans`, `xendit`, `duitku`, `tripay`) + `callback_url`.
- `GET/PUT/POST /api/v1/settings/integrations/whatsapp` (+ `/{provider_code}`, `/{provider_code}/test`) — WhatsApp Gateway Indonesia (`fonnte`, `wablas`, `starsender`) & tes kirim WA.
- `GET/PUT /api/v1/settings/operations/templates` (+ `/{template_code}`) — Preset & edit template pesan WA/Email otomatis.
- `GET/POST/PUT/DELETE /api/v1/settings/operations/shipping` (+ `/{public_id}`) — CRUD ekspedisi koi & tarif dasar `Decimal`.
- `GET/POST/PUT/DELETE /api/v1/settings/operations/packing` (+ `/{public_id}`) — CRUD biaya packing styrofoam & oksigen `Decimal`.
- `GET /api/v1/settings/operations/export/{dataset}` — Backup CSV mandiri (`koi`, `branches_ponds`, `shipping_packing`, `transactions`) khusus `owner` dengan UTF-8 BOM & anti-CSV Formula Injection.
- `GET /api/public/marketplace/items`, `GET /api/public/marketplace/items/{public_id}` — API Publik Marketplace (tanpa login, filter mutlak Lapis 1 + Lapis 2 + stok tersedia, tanpa `cost_price`).

## Daftar File Aktif
- **Root & CI/CD:** `GEMINI.md`, `.gitignore`, `.github/workflows/deploy.yml`
- **Dokumentasi:** `docs/PROGRESS.md`, `docs/THEME_BIRU_KOLAM.md`, `docs/tasks/TASK_01_setup_base_dan_deploy.md`, `docs/tasks/TASK_02_auth_superadmin_tenant_kolam.md`, `docs/tasks/TASK_03A_tema_biru_kolam.md`, `docs/tasks/TASK_03B_katalog_koi_marketplace_api.md`, `docs/tasks/TASK_03C_katalog_koi_frontend_marketplace_deploy.md`, `docs/tasks/TASK_04A_font_barlow_ultra_compact.md`, `docs/tasks/TASK_04B_pengaturan_backend.md`, `docs/tasks/TASK_04C_pengaturan_frontend_deploy.md`, `docs/tasks/TASK_04D_integrasi_vendor_backend.md`, `docs/tasks/TASK_04E_integrasi_vendor_frontend_deploy.md`, `docs/tasks/TASK_04F_operasional_pengaturan_backend.md`, `docs/tasks/TASK_04G_operasional_pengaturan_frontend_deploy.md`, `docs/tasks/TASK_04H_audit_broken_image.md`
- **Backend (`backend/`):**
  - `backend/requirements.txt`, `backend/.env.example`, `backend/passenger_wsgi.py`
  - `backend/app/main.py`
  - `backend/app/core/config.py`, `backend/app/core/crypto_vault.py`, `backend/app/core/database.py`, `backend/app/core/init_db.py`
  - `backend/app/models/{tenant,tenant_setting,tenant_integration,tenant_operation,payment_account,branch,pond_warehouse,koi_item,koi_media,user,refresh_token,audit_log}.py`
  - `backend/app/schemas/{auth_schema,superadmin_schema,tenant_schema,branch_schema,pond_schema,koi_schema,marketplace_schema,settings_schema,integrations_schema,operations_schema}.py`
  - `backend/app/middlewares/{security,auth_guard}.py`
  - `backend/app/services/{security_utils,audit_service,media_service,integration_tester}.py`
  - `backend/app/controllers/{health,auth,superadmin,tenant,branch,pond,koi,settings,integrations,operations,marketplace_public}_controller.py`
  - `backend/tests/{verify_task_02,verify_task_03b,verify_task_04b,verify_task_04d,verify_task_04f,verify_task_04h}.py`
- **Frontend (`frontend/`):** `public/.htaccess`, `vite.config.ts`, `index.html`
  - `main.tsx`, `App.tsx`, `index.css`, `vite-env.d.ts`
  - `utils/{securityShield,formatters,media}.ts`, `types/niatra.ts`, `services/api.ts`, `stores/authStore.tsx`, `components/{ProtectedRoute,AppShell,BottomSheetModal}.tsx`, `components/settings/{ProfileSettingsTab,BranchPondSettingsTab,PosReceiptSettingsTab,PaymentCashSettingsTab,TeamAccessSettingsTab,IntegrationsTab,OperationsTab}.tsx`, `components/settings/integrations/{IntegrationShared,AiIntegrationsPanel,EmailIntegrationPanel,PaymentGatewaysPanel,WhatsappGatewaysPanel}.tsx`, `components/settings/operations/{MessageTemplatesPanel,ShippingPackingPanel,BackupExportPanel}.tsx`
  - `pages/{HomePage,LoginPage,SuperAdminPage,DashboardPage,TenantSettingsPage,BranchesPage,PondsPage,KoiCatalogPage,MarketplacePage}.tsx`
