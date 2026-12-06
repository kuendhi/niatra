# TASK_15A — Audit Total Kesiapan Online/Offline, Penyimpanan Internal Android (Ala XAMPP) & Login Online/Offline

## [Scope]
- `docs/OFFLINE_AUDIT_15.md` [NEW] — Peta audit menyeluruh 50 file halaman frontend & 21 controller backend beserta status kesiapan online/offline dan pembagian batas `TASK_15A` / `TASK_15B` / `TASK_15C`.
- `backend/app/services/inventory_service.py` — Perbaikan `lookup_stock_items` agar kueri kosong (`q=""`) mengembalikan item stok gudang & hasil panen untuk pre-warm cache offline perangkat (`len(cleaned) == 1` tetap kosong).
- `backend/app/controllers/pos_controller.py` — Penyesuaian batas `limit` `GET /api/v1/inventory/stock-lookup` hingga `200` agar pre-warm stok offline dapat memuat daftar stok lebih lengkap.
- `frontend/src/utils/localOfflineStore.ts` — Pre-warm `/v1/inventory/stock-lookup?q=&limit=100` terisolasi `tenant_id` dan tambahan `searchOfflineStockLookupCache()` untuk pencarian stok lokal saat offline.
- `frontend/src/services/posService.ts` — Fallback otomatis `lookupWarehouseAndHarvestStock` ke cache stok lokal `inventory_stock::stock_lookup` saat offline atau jaringan terputus.
- `frontend/src/stores/authStore.tsx` — Penambahan `sessionNeedsReauth` dan penjagaan sesi offline agar rekoneksi otomatis dengan HTTP `401` (cookie kedaluwarsa) tidak menendang user keluar dari halaman kerja sebelum mereka selesai.
- `frontend/src/pages/LoginPage.tsx` — Fallback dari `verifyAndroidOfflineLogin` ke Web PBKDF2-SHA256 vault (`verifyWebOfflineLogin`), tampilan info jumlah akun siap offline, banner pembaruan sesi (`sessionNeedsReauth`), dan izin tetap membuka `/login` ketika `sessionNeedsReauth === true`.
- `frontend/src/components/AppShell.tsx` — Tampilan konsisten lencana Online/Offline/Antrean di HP & PC serta banner ramah petani saat `sessionNeedsReauth` atau mode offline aktif.
- `docs/PROGRESS.md` — Update status selesai `TASK_15A` dan daftar file aktif.

## [Check & Balance]
- Fitur existing yang diverifikasi tetap berjalan tanpa regresi:
  - Autentikasi Argon2id, HttpOnly cookie + CSRF + lockout (`backend/app/controllers/auth_controller.py`).
  - Kontrak `Window.NiatraBridge` (`frontend/src/utils/androidBridge.ts`) & penyimpanan vault PBKDF2-SHA256 `100.000` iterasi tanpa plaintext password (`frontend/src/utils/localOfflineStore.ts`).
  - Halaman antrean sinkronisasi (`frontend/src/pages/SyncQueuePage.tsx`) dan `syncStore.tsx`.
  - Modul Core ↔ Add-On POS & Stock Opname (`TASK_14A`, `TASK_14B`).
- Batas ruang lingkup: Sinkronisasi lanjutan halaman operasional (`TASK_15B`) dan cache ringkasan laporan keuangan (`TASK_15C`) TIDAK dikerjakan di `TASK_15A`.

## [Implementasi]
1. Inventarisasi seluruh halaman UI & endpoint API ke dalam `docs/OFFLINE_AUDIT_15.md`.
2. Perbaiki pre-warm `inventory_stock::stock_lookup` di backend (`inventory_service.py`, `pos_controller.py`) dan frontend (`localOfflineStore.ts`, `posService.ts`) agar pencatatan POS Sales-First tetap mendeteksi stok lokal saat HP tanpa sinyal.
3. Jaga kelangsungan kerja user offline di `authStore.tsx`, `LoginPage.tsx`, dan `AppShell.tsx`:
   - Sesi offline tidak hilang mendadak ketika internet kembali namun server merespons `401`.
   - Login offline mendukung fallback ke Web PBKDF2 vault pada Android Hybrid maupun browser HP.
   - Banner dan tombol sentuh `min-h-[44px]` Tema Biru Kolam memandu petani saat mode offline atau perlu login ulang.

## [Verifikasi Lokal]
- Backend Python 3.9 syntax/AST check + `py_compile` + `TestClient` uji endpoint `/api/v1/inventory/stock-lookup?q=&limit=100` (termasuk isolasi `tenant_id`).
- Uji regresi `tests/verify_task_14a.py` dan `tests/verify_task_14b.py`.
- Frontend TypeScript (`npx tsc --noEmit`) & Vite production build (`npm run build` dengan `MAP_COUNT = 0`).
- Zero background daemon (`uvicorn`/`vite` mati).

## [Deploy]
- Dilanjutkan ke `TASK_15B` dan `TASK_15C` sesuai peta audit `docs/OFFLINE_AUDIT_15.md`.
