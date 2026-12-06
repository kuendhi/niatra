# TASK_17B — Implementasi Mic Suara & Capture GPS ke Seluruh Form Hasil Audit + Auto-Deploy

## [Scope]
- Seluruh 22 field `voice_note` pada `docs/AUDIT_MIC_GPS_17.md`: `PosCashierPage`, `InventoryPage`, `PondsPage`, `KoiCatalogPage`, `StockOpnamePage`, `CustomerFormPage`, `CustomerDetailPage`, `ExpenseCreatePage`, `IncomeCreatePage`, `ReceivablePayPage`, `RecurringInvoicePayPage`, `RecurringScheduleFormPage`, `TaxReportPage`, `SettingsBranchesPage`, `SettingsTemplatesPage`, `SettingsShippingPackingPage`, `BranchPondSettingsTab`, `PosReceiptSettingsTab`, `MessageTemplatesPanel`, dan `ShippingPackingPanel`.
- Seluruh field alamat aktif `gps_address` pada `docs/AUDIT_MIC_GPS_17.md`: `SaleShippingSection` (bersama `PosCashierPage` & `SaleWizardPage`), `PosCashierPage`, `CustomerFormPage`, `CustomerDetailPage`, `BranchesPage`, `SettingsBranchesPage`, `SettingsProfilePage`, `BranchPondSettingsTab`, dan `ProfileSettingsTab`.
- Pembaruan status akhir `docs/AUDIT_MIC_GPS_17.md` (`32/32` `done`, `0` `pending`), `docs/PROGRESS.md`, verifikasi `npm run build`, dan `git push origin main` untuk auto-deploy.

## [Check & Balance]
- Memastikan validasi form, `maxLength`, status `disabled` RBAC/owner (`canEdit`, `canCreateEdit`, `isOwner`), alur simpan/validasi transaksi, serta `tenant_id` tidak diubah sama sekali.
- Tata letak mobile `360–375px` maupun PC `1280px+` tetap rapi (`flex-col gap-1.5`, tombol jempol `min-h-[44px]`) sesuai `docs/THEME_BIRU_KOLAM.md`.

## [Implementasi]
1. Memasang `VoiceMicButton` pada semua 22 input catatan/keterangan/deskripsi dengan pemotongan aman sesuai `maxLength` masing-masing field.
2. Memasang `GpsAddressCaptureButton` pada semua field alamat aktif dengan mempertahankan teks ketikan petani secara non-destruktif.
3. Mengubah seluruh status baris di `docs/AUDIT_MIC_GPS_17.md` menjadi `done` dan memperbarui `docs/PROGRESS.md`.

## [Verifikasi Lokal & Deploy]
- `npm run build` (`tsc -b && vite build`) di `frontend/` lulus 0 error, `MAP_COUNT=0`, `dist/version.json` tersedia.
- Nol daemon background berjalan.
- Commit & push ke `origin main`.
