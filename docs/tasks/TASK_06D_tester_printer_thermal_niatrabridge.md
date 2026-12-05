# TASK_06D — Tester Koneksi Printer Thermal di Pengaturan Struk & Sinkronisasi NiatraBridge

## [Scope]
- `frontend/src/utils/androidBridge.ts` (kontrak TypeScript `Window.NiatraBridge`, `Window.onNiatraPrinterResult`, `isAndroidHybridApp`, `getAndroidPrinterInfo`, `runAndroidThermalTest`, `sendReceiptToAndroidPrinter`, toast biru kolam).
- `frontend/src/services/posService.ts` (perbarui `triggerReceiptPrint` memakai `sendReceiptToAndroidPrinter` saat Android Hybrid + fallback `window.print()` di browser biasa).
- `frontend/src/components/pos/ReceiptPreviewModal.tsx` (terima feedback async ping/status cetak Android di modal struk).
- `frontend/src/components/settings/PosReceiptSettingsTab.tsx` (panel **Tester Koneksi Printer Thermal** di halaman `/app/settings/pos-tax` tepat di bawah Live Preview Struk).
- `docs/PROGRESS.md` (status `TASK_06D` selesai & daftar file aktif).

## [Check & Balance]
- Pengaturan PKP/Non-PKP, NPWP, PPN %, PPh Final UMKM %, Live Preview Struk, dan POS checkout tetap berjalan normal tanpa perubahan API backend.
- Kontrak payload `sendReceiptToAndroidPrinter` selaras 100% dengan `EscPosFormatter.kt` dan `NiatraBridge.kt` di proyek Android.

## [Implementasi]
1. `androidBridge.ts` membungkus panggilan bridge Android dengan `try/catch` aman dan timeout 15 detik agar tombol tidak pernah macet.
2. `PosReceiptSettingsTab.tsx` (`/app/settings/pos-tax`) menambahkan kartu **Tester Koneksi Printer Thermal** di bawah/berdampingan Live Preview Struk, mendeteksi mode Android Hybrid secara dinamis (`isAndroidHybridApp`), menampilkan info printer terdeteksi (`getAndroidPrinterInfo`), tombol `Tes Ping & Cetak Struk Uji` (`42–44px`), loading `"Mengirim ping bangun ke printer..."`, kartu sukses biru kolam `#D9F0FB` / `#0A6EBD` (`Ping: XX ms`), kartu gagal `#FEE2E2` / `#EF4444`, serta fallback `Tes Cetak via Browser` (`window.print()`) di browser biasa.

## [Verifikasi Lokal]
- `tsc --noEmit` & `npm run build` lulus tanpa error (`sourcemap: false`).
- Uji halaman `/app/settings/pos-tax` pada `375x812` & `1280x800` + simulasi `window.NiatraBridge` di browser.

## [Deploy]
- `git add .`, `git commit`, dan `git push origin main`.
