# TASK_78B — UX Input Barang Baru di POS, Invoice & Kuitansi + Kesiapan Pakai Ulang / Outlet Baru + Auto-Deploy

## [Scope]
- `frontend/src/services/masterItemService.ts`
- `frontend/src/services/posService.ts`
- `frontend/src/services/invoiceService.ts`
- `frontend/src/components/SmartItemNameInput.tsx`
- `frontend/src/components/invoices/InvoiceItemsEditor.tsx`
- `frontend/src/pages/finance/CustomerInvoicesPage.tsx`
- `frontend/src/components/dashboard/DashboardInvoiceSection.tsx`
- `frontend/src/pages/PosCashierPage.tsx`
- `frontend/src/pages/wizard/SaleWizardPage.tsx`
- `docs/PROGRESS.md`

## [Check & Balance]
- Memastikan layanan backend `TASK_78A` (`auto_item_registry_service.py`) menerima `item_code`, `barcode`, dan `unit_label` opsional dari POS, Wizard Penjualan, Invoice, dan Kuitansi Cepat tanpa merusak validasi Anti-Rugi 2%, Perkiraan Harga non-SAK (`isEstimateMode`), Terima Bayar Cepat, Stock Opname, maupun isolasi `tenant_id`.
- Mematuhi 100% Tema Biru Kolam Ikan (`Barlow`, `#0A6EBD`, `#063A5E`, `#2EC5E6`, `#E6F4FB`, `#FFFFFF`, `#0B2A3F`) & area sentuh minimal `min-h-[44px]` pada HP.

## [Implementasi]
1. **Sinkronisasi Event Lookup & Hint Barang Baru (`masterItemService.ts`, `SmartItemNameInput.tsx`, `posService.ts`, `invoiceService.ts`):**
   - Menambahkan event `MASTER_ITEMS_MUTATED_EVENT` (`notifyMasterItemsMutated()`) ketika POS (`createPosSale` online), Invoice/Kuitansi (`createCustomerInvoice`), atau Master Barang (`createMasterItem`, `updateMasterItem`, `importMasterItemsExcel`) berhasil disimpan agar autocomplete langsung menyegarkan daftar barang dari server.
   - Menambahkan dukungan `showAutoSaveNewHint` & `autoSaveHintText` pada `SmartItemNameInput.tsx` menggunakan `masterSettledQuery` dan pengecekan kecocokan Master/Gudang sehingga tampil indikator ringkas Tema Biru Kolam Ikan ketika pengguna mengetik nama barang baru.
2. **Invoice, Kuitansi & Perkiraan Harga (`InvoiceItemsEditor.tsx`, `CustomerInvoicesPage.tsx`, `DashboardInvoiceSection.tsx`):**
   - Memperbaiki perilaku `onChange` pada baris Barang (`goods`) agar tidak lagi menyetel `stockBadge` saat baru mengetik 2 huruf (sehingga deteksi stok gudang & pencarian Master Barang kembali aktif normal).
   - Menghubungkan `onSelectMasterItem` di `InvoiceItemsEditor.tsx` sehingga memilih item Master (termasuk item yang dibuat oleh transaksi sebelumnya atau outlet lain dalam vendor yang sama) otomatis mengisi `itemName`, `unit`, `unitPriceInput`, `unitCostInput` (bila `canViewCost`), `itemCode`, dan `barcode`.
   - Mengaktifkan `showAutoSaveNewHint` khusus pada mode transaksi nyata (`!isEstimateMode` & `row.itemType === 'goods'`), sedangkan Perkiraan Harga tetap non-gudang.
3. **POS Kasir & Wizard Penjualan (`PosCashierPage.tsx`, `SaleWizardPage.tsx`):**
   - Menambahkan input `Satuan` (`directUnit` / `row.unitLabel`, default `pcs` dengan saran `pcs/ekor/kg/sak/botol/pack/unit`) yang rapi dan nyaman disentuh di layar HP, serta mengirim `unit_label`, `barcode`, dan `item_code` ke backend.
   - Memungkinkan scan barcode yang belum terdaftar langsung dipakai untuk mendaftarkan barang baru lewat tombol **Pakai Kode untuk Barang Baru** (`min-h-[44px]`), menyimpan barcode tersebut agar bisa langsung di-scan ulang pada transaksi berikutnya maupun oleh outlet baru.

## [Verifikasi Lokal]
- Cek Python 3.9 strict (`PY39_UNION_BAD=0`).
- Jalankan `npm run build` di `frontend/` (`tsc -b && vite build`), cek `MAP_COUNT=0` dan `dist/version.json`.
- Pastikan tidak ada background daemon (`uvicorn`/`vite`) yang masih berjalan.

## [Deploy]
- Commit dan push ke `origin main` untuk auto-deploy ke server produksi.
