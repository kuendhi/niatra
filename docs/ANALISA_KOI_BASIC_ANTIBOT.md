# Analisa Menu Koi di Paket Basic & Sisi Anti-Bot (`TASK_110`)

## 1. Aturan Paket `BASIC` vs Menu / Halaman Koi
- **Sumber Katalog Paket (`backend/app/services/package_catalog_service.py`):**
  - `PLAN_RUNTIME_ADDONS["BASIC"] = {"core_erp"}` (Kasir POS, Keuangan SAK, Penggudangan/Master Barang, 1 Cabang Utama, Pajak PKP/UMKM, RBAC Kustom).
  - `PLAN_RUNTIME_ADDONS["BISNIS"] = {"core_erp", "multi_branch", "public_marketplace", "ai_assistant", "proposal"}`.
  - Add-on **`pond_management`** (*Manajemen Kolam Ikan & Karantina* / budidaya koi) **tidak termasuk** di Paket `BASIC` maupun `BISNIS`; fitur tersebut hanya aktif pada Paket `TANI_BUDIDAYA` (Pro) atau jika vendor membeli/mengaktifkan Add-On `pond_management` secara terpisah.
- **Temuan Celah Sebelum `TASK_110`:**
  1. `AppShell.tsx`, `MobileBottomNavModal.tsx`, dan `DashboardPage.tsx` hanya memeriksa `isModuleVisibleForBusinessMode(..., 'koi_catalog')` (dan `inventory`), belum memeriksa `hasAddon('pond_management')` pada menu `/app/koi`. Akibatnya, akun Paket `BASIC` masih melihat menu **Koi**.
  2. `KoiCatalogPage.tsx` langsung memanggil `GET /api/v1/koi` tanpa memblokir akses UI saat add-on `pond_management` tidak aktif.
  3. `backend/app/controllers/koi_controller.py` belum menyertakan `Depends(require_addon("pond_management"))` pada rute `/api/v1/koi*`, sehingga panggilan API langsung oleh client/script terautentikasi di Paket `BASIC` tetap lolos (`200 OK`).

## 2. Analisa Sisi Anti-Bot & Penyelarasan Guard
- **Apakah aturan *anti-bot* menyebabkan menu Koi muncul di Paket `BASIC`?**
  **Tidak.** Pemunculan menu Koi murni berasal dari konfigurasi guard frontend (`AppShell`, `MobileBottomNavModal`, `DashboardPage`, `KoiCatalogPage`) yang sebelumnya belum mengikat `pond_management`.
- **Temuan Celah & Risiko Sisi Anti-Bot:**
  1. Sebelum `TASK_110`, `backend/app/middlewares/security.py` baru mengaktifkan `SlowAPIMiddleware`, `SecurityHeadersMiddleware`, dan `CSRFMiddleware`, tetapi belum memiliki header `X-Robots-Tag` pada endpoint `/api/*` maupun middleware pendeteksi scanner/scraper otomatis & probing file sensitif (`/.env`, `/.git`, `/wp-login.php`).
  2. Tanpa `require_addon("pond_management")` di `/api/v1/koi*`, bot atau script terautentikasi di Paket `BASIC` dapat melakukan *API scraping / privilege bypass* ke `/api/v1/koi` meskipun menu UI sudah disembunyikan.
- **Perbaikan & Penyelarasan yang Diterapkan:**
  - Mengikat menu & halaman `/app/koi` pada `hasAddon('pond_management')` (`AppShell.tsx`, `MobileBottomNavModal.tsx`, `DashboardPage.tsx`, `KoiCatalogPage.tsx`) dengan pesan `AccessGuardNotice` ramah petani dan tautan ke `/app/settings/addons`.
  - Mengunci seluruh endpoint `/api/v1/koi*` (`koi_controller.py`) dengan `Depends(require_addon("pond_management"))` + isolasi `tenant_id` (sambil mempertahankan `/api/v1/tenant/marketplace-settings` tetap berfungsi untuk paket yang memakai marketplace).
  - Menambahkan `AntiBotReconMiddleware` + header `X-Robots-Tag: noindex, nofollow, noarchive` (`security.py`) dan `frontend/public/robots.txt` agar scanner/scraper berbahaya dan probing jalur sensitif langsung ditolak `403`, sementara browser sah, aplikasi Android `NiatraAndroidHybrid`, *health check*, dan `TestClient` tetap berjalan normal tanpa gangguan.

## 3. Temuan Audit Lanjutan & Pengetatan (`TASK_114`)
- **Status `/superadmin/packages` (`/niatra/superadmin/packages`):**
  - *Route* `App.tsx` sudah dibungkus `ProtectedRoute allowedRoles={['superadmin']}` (mengalihkan non-superadmin ke `/app` & tamu ke `/login`), dan backend `/api/superadmin/packages*` + `/api/superadmin/addons-catalog*` terkunci `Depends(require_roles("superadmin"))`.
  - Diperkuat lagi dengan guard tingkat komponen di `SuperAdminPackagesPage.tsx` (`user?.role === 'superadmin'`) sebelum `loadCatalog()` berjalan.
- **Temuan Celah Baru `/app/koi` Pada Paket `BASIC`:**
  1. Saat Super Admin membuat vendor Paket `BASIC` (atau mengganti mode usaha ke `koi_farm`/`nila_farm`), `superadmin_controller.py` memanggil `sync_addons_with_business_mode(..., enable_recommended=True)` yang langsung menyalakan `pond_management` gratis meskipun paket langganannya hanya `BASIC`.
  2. `ProtectedRoute` pada `/app/koi` & `/app/ponds` belum menahan add-on sebelum komponen halaman dimuat (`PondsPage.tsx` juga memanggil `/api/ponds-warehouses` sebelum guard notice).
  3. `AntiBotReconMiddleware`, `X-Robots-Tag`, dan `robots.txt` belum mencakup varian subpath `/niatra/api` & `/superadmin`.
- **Perbaikan `TASK_114`:**
  - `business_mode_service.py` + `package_catalog_service.py` (`get_plan_included_runtime_addons`): rekomendasi add-on mode usaha kini hanya aktif otomatis bila tercakup di paket langganan (`TANI_BUDIDAYA`) atau memiliki masa aktif berbayar (`expires_at > now`).
  - `ProtectedRoute.tsx` + `App.tsx` (`requiredAddon="pond_management"`), `PondsPage.tsx`, `SuperAdminPackagesPage.tsx`, `security.py`, dan `robots.txt` dirapikan & diuji lewat `verify_task_114.py`.
