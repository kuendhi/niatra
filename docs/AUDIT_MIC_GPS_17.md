# AUDIT_MIC_GPS_17 — Audit Menyeluruh Field Keterangan & Alamat (`TASK_17A` -> `TASK_17B`)

Hasil pemindaian total seluruh halaman di `frontend/src/pages/**` dan komponen di `frontend/src/components/**` agar **nol field lolos** saat pemasangan masal pada `TASK_17B`.

- Total Terdeteksi: **`32` field aktif/terkait** (`22` field `voice_note` + `10` field `gps_address`).
- Status Komponen Inti (`TASK_17A`): `VoiceMicButton.tsx` dan `GpsAddressCaptureButton.tsx` selesai dibangun.
- Status Pemasangan (`TASK_17B`): **100% SELESAI (`32/32` `done`, `0` `pending`)**.

---

## 1. Daftar Field Keterangan / Catatan / Deskripsi / Alasan (`voice_note`) — `22` Field

| No | Nama File / Halaman | Nama Field / Label (`state` / `id`) | Jenis | Baris | Status (`TASK_17B`) |
| :-- | :--- | :--- | :---: | :---: | :---: |
| 1 | `pages/PosCashierPage.tsx` | Catatan nota (`notes`) | `voice_note` | 961 | `done` |
| 2 | `pages/InventoryPage.tsx` | Catatan stok masuk (`notesInput`) | `voice_note` | 444 | `done` |
| 3 | `pages/PondsPage.tsx` | Catatan kolam/gudang (`pond_notes` / `notes`) | `voice_note` | 389 | `done` |
| 4 | `pages/KoiCatalogPage.tsx` | Catatan / Keterangan Ikan (`koi_desc` / `description`) | `voice_note` | 957 | `done` |
| 5 | `pages/inventory/StockOpnamePage.tsx` | Catatan sesi Stock Opname (`notes`) | `voice_note` | 783 | `done` |
| 6 | `pages/customers/CustomerFormPage.tsx` | Catatan Member / Pelanggan (`cust-notes` / `notes`) | `voice_note` | 255 | `done` |
| 7 | `pages/customers/CustomerDetailPage.tsx` | Catatan Member / Pelanggan (`det-notes` / `notes`) | `voice_note` | 682 | `done` |
| 8 | `pages/finance/ExpenseCreatePage.tsx` | Keterangan / Catatan Pengeluaran (`exp-notes` / `notes`) | `voice_note` | 392 | `done` |
| 9 | `pages/finance/IncomeCreatePage.tsx` | Keterangan / Catatan Pemasukan (`inc-notes` / `notes`) | `voice_note` | 420 | `done` |
| 10 | `pages/finance/ReceivablePayPage.tsx` | Catatan Pembayaran Piutang (`pay-notes` / `notes`) | `voice_note` | 253 | `done` |
| 11 | `pages/finance/RecurringInvoicePayPage.tsx` | Catatan Pembayaran Tagihan Rutin (`pay-rec-notes` / `paymentNotes`) | `voice_note` | 236 | `done` |
| 12 | `pages/finance/RecurringScheduleFormPage.tsx` | Deskripsi Jadwal Rutin (`rec-desc` / `description`) | `voice_note` | 349 | `done` |
| 13 | `pages/finance/TaxReportPage.tsx` | Catatan / Nomor NTPN Bayar Pajak (`paymentNotes`) | `voice_note` | 500 | `done` |
| 14 | `pages/settings/SettingsBranchesPage.tsx` | Catatan Kolam/Unit (`pondNotes`) | `voice_note` | 532 | `done` |
| 15 | `pages/settings/SettingsTemplatesPage.tsx` | Isi Pesan Template WA/Email (`bodyText`) | `voice_note` | 241 | `done` |
| 16 | `pages/settings/SettingsShippingPackingPage.tsx` | Catatan Wilayah Ekspedisi (`regionNote`) | `voice_note` | 354 | `done` |
| 17 | `pages/settings/SettingsShippingPackingPage.tsx` | Catatan Kapasitas Packing (`capacityNote`) | `voice_note` | 516 | `done` |
| 18 | `components/settings/BranchPondSettingsTab.tsx` | Catatan Kolam Tab Pengaturan (`pondNotes`) | `voice_note` | 619 | `done` |
| 19 | `components/settings/PosReceiptSettingsTab.tsx` | Catatan Header Struk (`headerNote`) | `voice_note` | 342 | `done` |
| 20 | `components/settings/PosReceiptSettingsTab.tsx` | Footer / Catatan Doa Bawah Struk (`footerNote`) | `voice_note` | 357 | `done` |
| 21 | `components/settings/operations/MessageTemplatesPanel.tsx` | Isi Template Pesan Panel Operasi (`bodyText`) | `voice_note` | 267 | `done` |
| 22 | `components/settings/operations/ShippingPackingPanel.tsx` | Catatan Wilayah & Kapasitas Packing (`regionNote`, `capacityNote`) | `voice_note` | 455, 525 | `done` |

*(Catatan: `pages/wizard/SaleWizardPage.tsx`, `ExpenseWizardPage.tsx`, dan `IncomeWizardPage.tsx` dipertahankan ringkas 3 langkah sesuai desain mobile-first; alamat pengiriman di `SaleWizardPage.tsx` otomatis mewarisi `GpsAddressCaptureButton` lewat komponen `SaleShippingSection.tsx`.)*

---

## 2. Daftar Field Alamat (`gps_address`) — `10` Field

| No | Nama File / Halaman | Nama Field / Label (`state` / `id`) | Jenis | Baris | Status (`TASK_17B`) |
| :-- | :--- | :--- | :---: | :---: | :---: |
| 1 | `components/SaleShippingSection.tsx` | Alamat Pengiriman Bersama (dipakai di `PosCashierPage` & `SaleWizardPage`) (`shippingAddress`) | `gps_address` | 472 | `done` |
| 2 | `pages/PosCashierPage.tsx` | Alamat Pembeli / Kirim di Panel Pembeli (`shippingAddress`) | `gps_address` | 1429 | `done` |
| 3 | `pages/customers/CustomerFormPage.tsx` | Alamat Pelanggan (`cust-address` / `address`) | `gps_address` | 241 | `done` |
| 4 | `pages/customers/CustomerDetailPage.tsx` | Alamat Pelanggan (`det-address` / `address`) | `gps_address` | 667 | `done` |
| 5 | `pages/BranchesPage.tsx` | Alamat Cabang (`branch_address` / `address`) | `gps_address` | 243 | `done` |
| 6 | `pages/settings/SettingsBranchesPage.tsx` | Alamat Cabang Halaman Penuh (`branchAddress`) | `gps_address` | 341 | `done` |
| 7 | `pages/settings/SettingsProfilePage.tsx` | Alamat Lengkap Farm/Vendor Halaman Penuh (`farmAddress`) | `gps_address` | 294 | `done` |
| 8 | `components/settings/BranchPondSettingsTab.tsx` | Alamat Cabang Tab Pengaturan (`branchAddress`) | `gps_address` | 502 | `done` |
| 9 | `components/settings/ProfileSettingsTab.tsx` | Alamat Lengkap Farm Tab Pengaturan (`farmAddress`) | `gps_address` | 234 | `done` |
| 10 | `pages/settings/SettingsPosTaxPage.tsx` | Pengaturan Struk Alamat Outlet (read-only display merujuk profil farm `SettingsProfilePage`) | `gps_address` | — | `done` |
