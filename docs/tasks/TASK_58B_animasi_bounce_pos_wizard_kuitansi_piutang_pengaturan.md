# TASK_58B — Animasi Bounce Ringan pada POS, Wizard Penjualan, Kuitansi/Tagihan, Piutang/KOL & Pengaturan/Pembayaran

## [Scope]
- `docs/tasks/TASK_58B_animasi_bounce_pos_wizard_kuitansi_piutang_pengaturan.md`
- **POS & Struk:** `frontend/src/pages/PosCashierPage.tsx`, `frontend/src/components/pos/ReceiptPreviewModal.tsx`
- **Wizard Penjualan:** `frontend/src/components/wizard/WizardShell.tsx`, `frontend/src/pages/wizard/SaleWizardPage.tsx`
- **Kuitansi/Tagihan & Modal:** `frontend/src/pages/finance/CustomerInvoicesPage.tsx`, `frontend/src/components/invoices/PriceEstimatePrintModal.tsx`, `frontend/src/components/invoices/InvoiceA4PrintModal.tsx`
- **Piutang/KOL:** `frontend/src/pages/finance/ReceivablesPage.tsx`, `frontend/src/pages/finance/ReceivablePayPage.tsx`, `frontend/src/pages/customers/CustomerReceivablesPage.tsx`
- **Pengaturan & Pembayaran:** `frontend/src/components/PaymentChannelInfoBox.tsx`, `frontend/src/pages/settings/SettingsHubPage.tsx`, `frontend/src/pages/settings/SettingsPaymentPage.tsx`, `frontend/src/pages/settings/SettingsProfilePage.tsx`, `frontend/src/pages/settings/SettingsAddonsPage.tsx`, `frontend/src/pages/settings/integrations/IntegrationPaymentPage.tsx`, `frontend/src/components/settings/integrations/PaymentGatewaysPanel.tsx`
- `docs/PROGRESS.md`

## [Check & Balance]
- Hanya `transform` & `opacity` dari utilitas `TASK_58A` (`.anim-bounce-btn`, `.anim-bounce-card`, `.anim-panel-enter`), tanpa animasi serentak pada baris item/tabel panjang, tanpa request server baru, patuh penuh Tema Biru Kolam `Barlow` & `min-h-[44px]`.

## [Implementasi]
1. Pasang `.anim-bounce-btn`, `.anim-bounce-card`, & `.anim-panel-enter` pada tombol aksi utama, kartu header/panel, modal/drawer, serta pilihan metode bayar di POS, Wizard Penjualan, Kuitansi/Tagihan, Piutang/KOL, & Pengaturan/Pembayaran.
2. Biarkan baris daftar panjang (tabel transaksi/item) tetap bebas animasi masuk serentak demi menjaga scroll mulus di HP/WebView Android.

## [Verifikasi Lokal]
- `npm run build` di `frontend/` (`tsc -b && vite build`), `MAP_COUNT=0`, `dist/version.json`.
- `manage_task list` mengonfirmasi nol daemon aktif.

## [Deploy]
- Update `docs/PROGRESS.md`, `git commit`, `git push origin main`.
