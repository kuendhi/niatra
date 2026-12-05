# TASK_05C — Frontend POS Sales-First (Ultra-Compact Barlow), Struk Thermal/WA & Penggudangan

## [Scope]
- Tambahkan gaya cetak thermal `@media print` dan `overscroll-behavior` pada [frontend/src/index.css](file:///f:/xampp/htdocs/niatra/frontend/src/index.css) serta `overscroll-contain` pada [frontend/src/components/BottomSheetModal.tsx](file:///f:/xampp/htdocs/niatra/frontend/src/components/BottomSheetModal.tsx).
- Buat layanan API POS, Penggudangan, UUID idempoten (`generateClientRequestId`), dan jembatan Android (`triggerReceiptPrint`) di [frontend/src/services/posService.ts](file:///f:/xampp/htdocs/niatra/frontend/src/services/posService.ts).
- Buat komponen pratinjau struk thermal (`58mm`/`80mm`) + kirim WhatsApp + modal QRIS besar di [frontend/src/components/pos/ReceiptPreviewModal.tsx](file:///f:/xampp/htdocs/niatra/frontend/src/components/pos/ReceiptPreviewModal.tsx).
- Buat halaman Kasir POS Sales-First (`/app/pos`) di [frontend/src/pages/PosCashierPage.tsx](file:///f:/xampp/htdocs/niatra/frontend/src/pages/PosCashierPage.tsx) dan halaman Penggudangan (`/app/inventory`) di [frontend/src/pages/InventoryPage.tsx](file:///f:/xampp/htdocs/niatra/frontend/src/pages/InventoryPage.tsx).
- Hubungkan rute dan navigasi Sidebar PC + Bottom Nav HP + Dashboard di [frontend/src/App.tsx](file:///f:/xampp/htdocs/niatra/frontend/src/App.tsx), [frontend/src/components/AppShell.tsx](file:///f:/xampp/htdocs/niatra/frontend/src/components/AppShell.tsx), dan [frontend/src/pages/DashboardPage.tsx](file:///f:/xampp/htdocs/niatra/frontend/src/pages/DashboardPage.tsx).

## [Check & Balance]
- Gunakan seluruh endpoint TASK_05B (`/api/v1/pos/bootstrap`, `/api/v1/pos/sales`, `/api/v1/inventory/movements`, `/api/v1/inventory/stock-in`).
- Patuhi Tema Biru Kolam Ikan (`docs/THEME_BIRU_KOLAM.md`), font `Barlow`, skala HP Ultra-Compact (`padding: 8px`, `gap: 6px`), warna sukses BIRU `#0A6EBD`, tanpa hijau emerald.
- Sembunyikan total kolom HPP & biaya modal apabila `can_view_cost == false`.

## [Implementasi]
1. Implementasikan `posService.ts` dengan tipe ketat, penghitungan desimal aman tanpa galat float JS, `generateClientRequestId()`, dan `triggerReceiptPrint()`.
2. Implementasikan `ReceiptPreviewModal.tsx` (`58mm`/`80mm`, logo, DOA footer, Cetak, WA, Transaksi Baru) dan `QrisDisplayModal`.
3. Implementasikan `PosCashierPage.tsx` (Tab Kasir: Input Langsung / Katalog, Pembeli collapsible, chip Ongkir non-pajak & Packing, PPN PKP, sticky bar HP di atas bottom nav, Bottom-Sheet pembayaran, modal struk otomatis; Tab Riwayat Nota).
4. Implementasikan `InventoryPage.tsx` (Kartu Stok + badge Gudang Default + masking biaya `!can_view_cost` + Bottom-Sheet Stok Masuk).
5. Perbarui `AppShell.tsx`, `App.tsx`, dan `DashboardPage.tsx`.

## [Verifikasi Lokal]
- Jalankan `npm run build` di `frontend/` (pastikan bebas error TypeScript & `sourcemap: false`).
- Uji UI langsung di browser pada viewport HP (`375px`) dan PC (`1280px`): transaksi Input Langsung dengan Ongkir + Packing, pratinjau struk/WA/Cetak, pergerakan `auto_in`/`sale_out` di `/app/inventory`, serta login akun Seller (`can_view_cost = false`) untuk memverifikasi HPP tersembunyi.
- Perbarui `docs/PROGRESS.md`.

## [Deploy]
- Belum `git push` pada tahap ini (push dilakukan setelah TASK_05D selesai).
