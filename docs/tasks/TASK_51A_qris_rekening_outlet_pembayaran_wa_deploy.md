# TASK_51A — Pengaturan QRIS & Rekening Transfer di Outlet/Vendor (Tanpa Halaman Baru) + Tampilan Otomatis & Kirim WhatsApp di Semua Alur Pembayaran

## [Scope]
- **Backend:**
  - `backend/app/models/tenant.py`: tambah kolom `bank_name`, `bank_account_number`, `bank_account_holder`.
  - `backend/app/core/init_db.py`: migrasi kolom idempoten `_ensure_phase51a_tenant_bank_columns()`.
  - `backend/app/schemas/auth_schema.py`, `backend/app/schemas/settings_schema.py`, `backend/app/schemas/pos_schema.py`: tambah field opsional `qris_image_url`, `bank_name`, `bank_account_number`, `bank_account_holder`.
  - `backend/app/controllers/auth_controller.py`, `backend/app/controllers/settings_controller.py`, `backend/app/controllers/pos_controller.py`: sinkronisasi info QRIS & rekening utama outlet/vendor ke `/auth/me`, `/v1/settings/profile`, `/v1/settings/qris`, dan `/v1/pos/bootstrap` (tetap menjaga `PaymentAccount` multi-rekening existing).
- **Frontend:**
  - `frontend/src/types/niatra.ts`, `frontend/src/services/posService.ts`: perbarui kontrak TypeScript profil tenant & POS bootstrap.
  - `frontend/src/pages/settings/SettingsProfilePage.tsx`, `frontend/src/components/settings/ProfileSettingsTab.tsx`: tambah unggah/pratinjau gambar QRIS (WebP via `/v1/settings/qris`) & input Nama Bank, Nomor Rekening, Atas Nama di pengaturan Outlet/Vendor existing (tanpa halaman/route baru).
  - `frontend/src/components/PaymentChannelInfoBox.tsx`: komponen terpadu Tema Biru Kolam untuk menampilkan gambar QRIS otomatis & kartu rekening transfer (`Nama Bank`, `No. Rekening`, `a.n.`), tombol Salin No. Rekening (`min-h-[44px]`), dan tombol 1-ketuk **Kirim ke WhatsApp** (`min-h-[44px]`).
  - Integrasi `PaymentChannelInfoBox` pada: `PosCashierPage.tsx`, `SaleWizardPage.tsx`, `CustomerInvoicesPage.tsx`, `DashboardInvoiceSection.tsx`, `ReceivablePayPage.tsx`, dan `RecurringInvoicePayPage.tsx`.

## [Check & Balance]
- Fitur existing `/app/settings/profile`, `/app/settings/payment-methods`, multi-rekening `PaymentAccount`, POS Kasir (`PosCashierPage.tsx`), Wizard Penjualan (`SaleWizardPage.tsx`), Kuitansi & Perkiraan Harga (`CustomerInvoicesPage.tsx`), Dashboard (`DashboardInvoiceSection.tsx`), Pelunasan Piutang (`ReceivablePayPage.tsx`), serta Tagihan Tetap (`RecurringInvoicePayPage.tsx`) wajib tetap berjalan 100% tanpa merusak kontrak API atau kolom database existing.
- Tidak menambah halaman/route settings baru.

## [Implementasi]
1. Tambah kolom bank di `Tenant` dan migrasi idempoten `init_db()`.
2. Sinkronkan `bank_*` dan `qris_image_url` ke endpoint profil, session `/auth/me`, dan `/pos/bootstrap` serta sinkronisasi rekening utama di `payment_accounts`.
3. Perbarui `SettingsProfilePage.tsx` & `ProfileSettingsTab.tsx` dengan kontrol QRIS upload (`validate_and_save_branding_webp` via Pillow) & form rekening transfer outlet.
4. Bangun komponen `PaymentChannelInfoBox.tsx` dan pasang di seluruh alur pembayaran (QRIS, Transfer Bank, termasuk DP/Tempo jika memilih QRIS/Transfer).

## [Verifikasi Lokal]
- Cek sintaks Python 3.9 strict & `py_compile` semua file `.py` yang diubah.
- Jalankan `backend/tests/verify_task_51a.py` + regression checks (`init_db()` idempoten, upload QRIS magic-bytes & Pillow WebP, isolasi tenant, sync bank -> `PaymentAccount` -> `/auth/me` -> `/pos/bootstrap`).
- Jalankan `npm run build` di `frontend/` (`tsc -b && vite build`, `MAP_COUNT=0`, `dist/version.json`).
- Pastikan nol background daemon aktif.

## [Deploy]
- Update `docs/PROGRESS.md`, pastikan `.env` tidak ter-track, lalu `git add .`, `git commit`, dan `git push origin main`.
