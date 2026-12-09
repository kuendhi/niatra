# TASK_101 — Cetak Langsung ke Printer Thermal Tanpa Preview dari Log Transaksi / Cetak Struk (Bridge Android Kotlin) + Auto-Deploy

## [Scope]
- Android Kotlin (`C:\Users\SERVER-MIDA-I\AndroidStudioProjects\niatra`):
  - `app/src/main/java/com/posyantekdes/niatra/printer/ThermalPrinterManager.kt`
  - `app/src/main/java/com/posyantekdes/niatra/printer/EscPosFormatter.kt`
  - `app/src/main/java/com/posyantekdes/niatra/bridge/NiatraBridge.kt`
- Frontend TypeScript (`f:/xampp/htdocs/niatra/frontend/src`):
  - `utils/androidBridge.ts`
  - `services/posService.ts`
  - `components/wizard/WizardShell.tsx`
  - `components/pos/ReceiptPreviewModal.tsx`
  - `pages/PosCashierPage.tsx`
  - `pages/wizard/SaleWizardPage.tsx`
- APK Publik: `frontend/public/downloads/niatra.apk`
- Dokumentasi: `docs/PROGRESS.md`

## [Check & Balance]
- Fitur POS, Wizard Penjualan 3 langkah, Anti-Rugi 2%, Buat Kuitansi, Perkiraan Harga, Terima Bayar Cepat, Piutang/KOL, Rekap AI, Stock Opname, Proposal, Laporan Keuangan/SAK, dan isolasi `tenant_id` tetap utuh.
- Driver cetak thermal eksisting (`ReceiptPreviewModal`, `CustomerDetailPage`, `CustomerReceivablesPage`, `InvoiceA4PrintModal`, `ThermalPrinterTesterCard`) tetap berfungsi tanpa regresi.

## [Implementasi]
1. **Frontend Log Struk & Wizard Penjualan Tanpa Preview (`androidBridge.ts`, `posService.ts`, `PosCashierPage.tsx`, `SaleWizardPage.tsx`, `WizardShell.tsx`):**
   - Menambahkan helper bersama `buildThermalReceiptPayloadFromSale` dan `triggerDirectThermalPrintNoPreview` yang membungkus payload dengan `tenant_id` aktif dan flag `direct_no_preview: true`, lalu mengirim langsung ke `window.NiatraBridge.printReceiptDirect` / `printReceipt` tanpa membuka modal preview atau dialog cetak browser.
   - Mendukung query param `?tab=history` di `PosCashierPage.tsx` pada tab **`Log Struk / Riwayat`**, serta menambahkan tombol sentuh nyaman **`Cetak Thermal Langsung`** (`min-h-[44px]`) langsung di tiap kartu transaksi untuk mencetak seketika tanpa membuka detail/preview.
   - Menambahkan pintasan **`Log Struk`** (`/app/pos?tab=history`) di header `WizardShell.tsx` dan kartu selesai `SaleWizardPage.tsx`, serta mengubah tombol utama menjadi **`Cetak Thermal Langsung`** (`triggerDirectThermalPrintNoPreview`).
2. **Android Kotlin Auto-Reconnect & Direct Bridge (`ThermalPrinterManager.kt`, `EscPosFormatter.kt`, `NiatraBridge.kt`):**
   - Menambahkan `@JavascriptInterface fun printReceiptDirect(receiptJson: String)` (disatukan dengan `printReceipt`) dengan validasi isolasi `tenant_id` terhadap `OfflineAuthVault.getActiveTenantId()`, pemicu izin Bluetooth native otomatis jika status `'prompt'`, serta penyertaan `invoice_number` pada callback hasil `window.onNiatraPrinterResult` + Toast.
   - Memperketat `ThermalPrinterManager` dengan `printLock` anti-tabrakan klik ganda, pencarian kandidat printer berurutan (*last MAC* -> IMAGING -> kata kunci thermal -> SPP UUID), dan **`printWithAutoReconnect`** (tutup soket terputus, tunggu 400ms, reconnect RFCOMM + wake ping, dan kirim ulang ESC/POS bytes secara otomatis).
   - Memformat qty desimal secara presisi di `EscPosFormatter.kt` memakai `BigDecimal`.

## [Verifikasi Lokal]
- `gradlew.bat testDebugUnitTest assembleDebug --no-daemon` di proyek Kotlin -> `BUILD SUCCESSFUL`, lalu salin `app-debug.apk` ke `frontend/public/downloads/niatra.apk`.
- `npm run build` di `frontend/` -> `BUILD_EXIT=0`, `MAP_COUNT=0`, `dist/version.json` terbarui, dan `DAEMONS=0`.

## [Deploy]
- `git add .`
- `git commit -m "feat(thermal-print): add direct no-preview thermal printer action in receipt log with Android Kotlin bridge (TASK_101)"`
- `git push origin main`
