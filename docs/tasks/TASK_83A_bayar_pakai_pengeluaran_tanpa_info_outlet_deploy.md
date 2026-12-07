# TASK_83A — Penyempurnaan Pilihan "Bayar Pakai" (Mode Pembayaran Keluar Tanpa Info Rekening/QRIS/Gateway Milik Outlet) di Halaman Catat Pengeluaran + Auto-Deploy

## [Scope]
- Frontend Pages:
  - `frontend/src/pages/wizard/ExpenseWizardPage.tsx` — Mengubah label menjadi **Bayar Pakai** untuk seluruh kelompok menu pengeluaran (`Setor Titipan Ongkir`, `Pengeluaran Umum Lainnya`, & seluruh kategori pengeluaran lainnya), menghapus tampilan/pemilihan rekening outlet (`getPosBootstrap`, `payment_accounts`, `selectedAccountId`), mengirim `payment_account_public_id: null`, menambahkan informasi ringkas mode keluar tanpa rekening/QRIS outlet, serta menyediakan input opsional **Catatan / Tujuan Pembayaran (Opsional)**.
  - `frontend/src/pages/finance/ExpenseCreatePage.tsx` — Mengubah label `Dibayar Dari` menjadi **Bayar Pakai**, menghapus daftar **Rekening Sumber Transfer** milik outlet/vendor dan `getPosBootstrap`, mengirim `payment_account_public_id: null`, menambahkan info ringkas mode pembayaran keluar tanpa rekening/QRIS outlet, serta memperjelas placeholder catatan opsional.
- Testing & Verifikasi:
  - `backend/tests/verify_task_83a.py` — Script uji `TestClient` untuk mencatat pengeluaran (`2103` Setor Titip Ongkir, `6101` Pengeluaran Umum Lainnya, `6102`/`6104` Semua Pengeluaran Lain) memakai mode `cash`, `transfer`, `qris`, `payment_gateway` tanpa rekening outlet (`payment_account_id is None`), presisi `Decimal(18,2)`, anti-float `422`, keseimbangan jurnal SAK (`1101`/`1102`), `AuditLog`, dan isolasi `tenant_id`.

## [Check & Balance]
- Halaman pemasukan/POS/invoice/piutang (`PosCashierPage.tsx`, `SaleWizardPage.tsx`, `CustomerInvoicesPage.tsx`, `ReceivablePayPage.tsx`, `RecurringInvoicePayPage.tsx`) yang menampilkan rekening/QRIS/gateway **penerimaan** milik outlet tetap utuh tanpa perubahan.
- Backend `finance_controller.py`, `finance_schema.py`, `accounting_service.py`, dan `payment_method_service.py` tetap utuh dan sudah memetakan `cash -> 1101` serta `transfer`/`qris`/`payment_gateway -> 1102` secara seimbang tanpa mewajibkan `payment_account_id`.

## [Implementasi]
1. Menghapus pemuatan & tampilan pilihan rekening outlet di `ExpenseWizardPage.tsx` dan `ExpenseCreatePage.tsx` serta menyeragamkan label **Bayar Pakai** (`Tunai`, `Transfer Bank`, `QRIS`, `Payment Gateway`) berheight minimal `44px`–`46px` dalam Tema Biru Kolam.
2. Menyediakan kolom catatan/tujuan singkat opsional di `ExpenseWizardPage.tsx` & `ExpenseCreatePage.tsx` tanpa memaksa detail rekening/QRIS/gateway tujuan.
3. Menyusun & menjalankan `backend/tests/verify_task_83a.py` plus build produksi Vite (`npm run build`).

## [Verifikasi Lokal]
- `PY39_UNION_BAD=0 []` & `py_compile` -> OK
- `venv\Scripts\python.exe tests\verify_task_83a.py` -> `VERIFY_TASK_83A_OK`
- `npm run build` (`tsc -b && vite build`) -> `BUILD_EXIT=0 MAP_COUNT=0 HAS_VERSION_JSON=True`

## [Deploy]
- `git add .`
- `git commit -m "fix(expenses): treat transfer bank, qris, and payment gateway as payment modes without outlet/vendor account details (TASK_83A)"`
- `git push origin main`
