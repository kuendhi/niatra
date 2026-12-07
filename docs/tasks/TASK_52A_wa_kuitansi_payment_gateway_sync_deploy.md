# TASK_52A — Kirim Ringkasan Tagihan/Kuitansi + Info Pembayaran (QRIS, Transfer & Payment Gateway Existing) via WhatsApp dari Daftar & Detail Kuitansi + Sinkronisasi Menyeluruh

## [Scope]
- **Backend:**
  - `backend/app/schemas/auth_schema.py`, `backend/app/schemas/settings_schema.py`, `backend/app/schemas/pos_schema.py`: tambah `ActivePaymentGatewaySummary` (non-rahasia) & daftar `active_payment_gateways` pada `TenantSummary`, `ProfileSettingsResponse`, serta `PosBootstrapResponse`.
  - `backend/app/services/integration_tester.py` (atau helper bersama): `get_active_payment_gateway_summaries()` memakai preset resmi `PAYMENT_GATEWAY_PRESETS` tanpa membocorkan credential terenkripsi.
  - `backend/app/controllers/auth_controller.py`, `backend/app/controllers/settings_controller.py`, `backend/app/controllers/pos_controller.py`: sinkronkan `active_payment_gateways` ke `/api/auth/me`, `/api/v1/settings/profile`, dan `/api/v1/pos/bootstrap`.
- **Frontend:**
  - `frontend/src/types/niatra.ts`, `frontend/src/services/posService.ts`: tambah tipe `ActivePaymentGatewaySummary` & sinkron ke `TenantSummary`, `ProfileSettings`, `PosBootstrapDto`.
  - `frontend/src/pages/settings/SettingsProfilePage.tsx`, `frontend/src/components/settings/ProfileSettingsTab.tsx`, `frontend/src/pages/settings/integrations/IntegrationPaymentPage.tsx`: tampilkan status Payment Gateway aktif bersama QRIS & rekening outlet serta panggil `refreshUser()` saat gateway disimpan.
  - `frontend/src/components/PaymentChannelInfoBox.tsx`: patuhi 100% `THEME_BIRU_KOLAM.md` (`#0A6EBD`/`#063A5E`/`#E6F4FB`, bebas hijau emerald) + tampilkan status Payment Gateway aktif di POS, Wizard, Kuitansi, Piutang, & Tagihan Tetap.
  - `frontend/src/services/invoiceService.ts`, `frontend/src/pages/finance/CustomerInvoicesPage.tsx`, `frontend/src/components/invoices/InvoiceA4PrintModal.tsx`, `frontend/src/components/dashboard/DashboardInvoiceSection.tsx`, `frontend/src/pages/finance/InvoiceA4Page.tsx`: tambah & tingkatkan tombol **Kirim WhatsApp** (`min-height: 44px`, `https://wa.me/...`) dari daftar kuitansi (aksi cepat & panel terbuka) dan detail kuitansi lengkap dengan rincian tagihan, pembayaran, sisa/titipan `Decimal(18,2)`, rekening transfer, QRIS, serta Payment Gateway aktif.

## [Check & Balance]
- Fitur existing POS, Wizard Penjualan, Anti-Rugi 2%, Kuitansi & Perkiraan Harga (`TASK_23A`–`TASK_51A`), Payment Gateway (`IntegrationPaymentPage`), dan laporan SAK tidak boleh regresi.
- Credential rahasia Payment Gateway (`api_key_enc`, `client_key_enc`, `webhook_secret_enc`) tetap terenkripsi dan tidak pernah dikirim ke endpoint non-owner atau WhatsApp.

## [Implementasi]
1. Ekspos ringkasan non-rahasia Payment Gateway aktif di `/auth/me`, `/v1/settings/profile`, dan `/v1/pos/bootstrap`.
2. Sinkronkan info Payment Gateway aktif bersama QRIS & Rekening Transfer di `PaymentChannelInfoBox` & Pengaturan Profil.
3. Lengkapi builder pesan WhatsApp kuitansi dengan rincian item, total, terbayar, sisa/titipan, rekening transfer, QRIS, & info Payment Gateway aktif.
4. Pasang tombol `Kirim WA` / `Kirim WhatsApp` (`min-h-[44px]`, Tema Biru Kolam) pada daftar kuitansi & detail/modal kuitansi.

## [Verifikasi Lokal]
- Cek sintaks Python 3.9 strict (`Optional[...]`, `List[...]`) & `py_compile`.
- Jalankan `backend/tests/verify_task_52a.py` + `verify_task_51a.py` & `verify_task_50a.py`.
- Jalankan `npm run build` di `frontend/` (`tsc -b && vite build`, `MAP_COUNT=0`, `dist/version.json`).

## [Deploy]
- Pastikan 0 daemon aktif, perbarui `docs/PROGRESS.md`, lalu commit & push `origin main`.
