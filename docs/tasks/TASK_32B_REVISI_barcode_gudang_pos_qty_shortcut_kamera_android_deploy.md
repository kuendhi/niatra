# TASK_32B_REVISI — Ikon Barcode Opsional di Gudang, Kursor POS di Input Jumlah (Qty) + Chip Pintasan Keyboard Cepat ke Search & Scan + Kamera Webcam Kecil & Android Scanner + Auto-Deploy

## [Scope]
### 1. Backend (Python 3.9 Strict, `Decimal(18,2)`, Tenant Isolation)
- `backend/app/models/master_item.py`: Tambah kolom `barcode: Mapped[Optional[str]]` (`String(80)`) & `barcode_format: Mapped[Optional[str]]` (`String(30)`) + indeks komposit `(tenant_id, barcode)`.
- `backend/app/models/koi_item.py`: Tambah kolom `barcode: Mapped[Optional[str]]` (`String(80)`) & `barcode_format: Mapped[Optional[str]]` (`String(30)`) + indeks komposit `(tenant_id, barcode)`.
- `backend/app/core/init_db.py`: Tambah `_ensure_phase32b_barcode_columns()` agar kolom & indeks `barcode` / `barcode_format` terpasang idempoten di MySQL lokal maupun produksi.
- `backend/app/services/barcode_service.py` *(baru)*:
  - Normalisasi string barcode aman (`normalize_barcode_code`).
  - Detektor format otomatis `detect_barcode_format(code)` (`EAN-13`, `EAN-8`, `UPC-A`, `CODE-128`, `QR`, `CUSTOM`).
  - Pencarian lookup barcode terisolasi `tenant_id` di `MasterItem` aktif & `KoiItem` tersedia (termasuk pencocokan fallback `item_code`/`sku`), mengembalikan flag `duplicate_barcode: bool` bila ada >1 item berbagi kode.
- `backend/app/schemas/master_item_schema.py` & `backend/app/controllers/master_item_controller.py`:
  - Ekspos `barcode` dan `barcode_format` pada `MasterItemResponse`, `MasterItemLookupItem`, `MasterItemCreateRequest`, `MasterItemUpdateRequest`, dan sertakan kecocokan `MasterItem.barcode` pada `/api/v1/master-items/lookup` & list.
- `backend/app/schemas/pos_schema.py` & `backend/app/controllers/pos_controller.py`:
  - `GET /api/v1/pos/barcode-lookup?code=...`: Lookup cepat barcode untuk Kasir POS (mengembalikan `code`, `detected_format`, `duplicate_barcode`, `matches`).
  - `PATCH /api/v1/inventory/movements/{public_id}/barcode`: Simpan/hapus barcode & format dari ikon Barcode opsional di Gudang, sinkron ke `KoiItem` / `MasterItem` (membuat `MasterItem` otomatis bila belum ada agar langsung terbaca di Kasir POS), lengkap dengan Audit Log.
  - Perkaya `InventoryMovementResponse` dengan `barcode` dan `barcode_format` hasil resolusi `KoiItem` / `MasterItem`.

### 2. Frontend (`Tema Biru Kolam`, `Barlow`, `min-h-[44px]`, Native `<dialog>`)
- `frontend/src/utils/barcodeFormat.ts` *(baru)*: Deteksi & label ramah petani (`EAN-13`, `EAN-8`, `UPC-A`, `Code 128`, `QR Code`, `Kode Produk`) serta sanitasi teks hasil scan.
- `frontend/src/utils/androidBridge.ts`: Tambah kontrak `window.NiatraBridge.canScanBarcode`, `startBarcodeScanner`, dan listener `niatra-barcode-result` (`canUseAndroidBarcodeScanner()`, `requestAndroidBarcodeScan()`).
- `frontend/src/components/BarcodeCameraScannerModal.tsx` *(baru)*: Modal `<dialog>` native ringkas yang memilih native scanner Android bila berada di WebView Android, atau preview webcam kompak (`16:9` kecil) berbasis `BarcodeDetector` (1D & QR) di browser desktop/HP, lengkap dengan pesan izin kamera ditolak / perangkat tanpa kamera + input fallback ketik kode manual.
- `frontend/src/services/posService.ts` & `frontend/src/services/masterItemService.ts`: API `lookupPosBarcode`, `updateInventoryMovementBarcode`, dan field `barcode` / `barcode_format`.
- `frontend/src/pages/InventoryPage.tsx`: Tambah ikon Barcode opsional berukuran ringkas (`min-h-[40px]`/`44px`) di setiap kartu stok tanpa menumpuk form terbuka; mengetuk ikon membuka dialog ringkas input / scan kamera + preview format terdeteksi.
- `frontend/src/pages/MasterItemsPage.tsx`: Tampilkan & izinkan edit `barcode` / `barcode_format` saat accordion item dibuka.
- `frontend/src/components/SmartItemNameInput.tsx`: Tambah `inputRef` forwarding + tombol ikon kamera kecil opsional di ujung input pencarian serta hook `onEnterWithoutSelection` untuk scan keyboard/HID langsung.
- `frontend/src/pages/PosCashierPage.tsx`:
  - Fokus awal otomatis di `Smart Search`.
  - Input angka `Qty` langsung dapat diketik pada baris item aktif keranjang (plus tombol `-` / `+`), otomatis terfokus & terseleksi (`.focus()` + `.select()`) saat item baru masuk agar kasir bisa langsung ketik angka (misal `4`).
  - Re-scan barcode yang sama langsung menambah qty `+1` dan mempertahankan fokus/seleksi pada input `Qty` aktif.
  - Tekan `Enter` di input `Qty` langsung mengembalikan fokus ke `Smart Search`.
  - Chip pintasan keyboard mudah dibaca & bisa diklik/tap: `Alt+S • Cari/Search` & `Alt+B • Scan Barcode/QR` (dengan proteksi agar angka `0–9` pada input tidak pernah dibajak).
  - Pemilih item ringkas bila backend mengembalikan `duplicate_barcode: true`.

### 3. Android Kotlin (`C:\Users\SERVER-MIDA-I\AndroidStudioProjects\niatra`)
- `gradle/libs.versions.toml` & `app/build.gradle.kts`: Tambah `CameraX` (`camera-camera2`, `camera-lifecycle`, `camera-view`) & `ML Kit Barcode Scanning` (`com.google.mlkit:barcode-scanning`). Bumper `versionCode = 5`, `versionName = "1.0.4"`.
- `NiatraBridge.kt` & `MainActivity.kt`: Tambah `@JavascriptInterface fun canScanBarcode()` dan `startBarcodeScanner(requestId: String)` dengan layar overlay pemindai CameraX + ML Kit responsif (1D & QR), meminta izin kamera jika belum aktif, auto-lock pada hasil pertama lalu menutup kamera bersih dan mengirim event `niatra-barcode-result`.
- Rebuild APK & salin ke `frontend/public/downloads/niatra.apk` (perbarui label ukuran MB di `HomePage.tsx` jika berubah).

## [Check & Balance]
- Fitur existing yang wajib tetap utuh (`Zero-Regression`):
  - Auto-Journal SAK & `Decimal(18,2)` pada transaksi POS & Gudang (`pos_controller.py`, `accounting_service.py`).
  - Isolasi `tenant_id` mutlak melalui `require_user_tenant_id` dan `TenantScopedRepository`.
  - Anti-Rugi >= 2% di POS dan accordion + Quick HPP di `/app/inventory` & `/app/master-items`.
  - Jembatan cetak thermal, GPS, voice, dan login sidik jari di `NiatraBridge.kt` / `androidBridge.ts`.

## [Verifikasi Lokal]
- AST check Python 3.9 strict (`0` pelanggaran sintaks union/type 3.10+).
- Jalankan `python backend/tests/verify_task_32b.py` untuk menguji migrasi barcode, deteksi format, lookup normal & `duplicate_barcode`, update barcode di `/inventory/movements/{id}/barcode`, isolasi lintas tenant, dan audit log.
- Uji build Android (`.\gradlew.bat --no-daemon assembleDebug testDebugUnitTest`).
- Uji build Vite (`npm run build` di `frontend/`, cek `MAP_COUNT=0` & `dist/version.json`).

## [Deploy]
- Pastikan 0 background daemon berjalan (`manage_task`), update `docs/PROGRESS.md`, `git status` bersih dari `.env`, commit dan `git push origin main`.
