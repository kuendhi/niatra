# TASK_92B — UI Edit Invoice/Tagihan di `/app/invoices` (Terkunci Jika Ada DP/Cicilan/Lunas) + Verifikasi & Auto-Deploy

## [Scope]
- `frontend/src/services/invoiceService.ts` — Menambahkan `can_edit`/`edit_blocked_reason` pada `CustomerInvoiceDto`, tipe `CustomerInvoiceUpdatePayload`, helper `isCustomerInvoiceEditable`, serta `updateCustomerInvoice` (`PUT /api/v1/invoices/{public_id}` dengan cache/stok sync trigger).
- `frontend/src/components/invoices/InvoiceEditModal.tsx` — Modal/bottom-sheet edit invoice ramah HP berstandar Tema Biru Kolam (pengeditan pelanggan, WA, tanggal tagihan, jatuh tempo, mode satu kali/rutin, item barang/jasa via `InvoiceItemsEditor`, dan catatan suara/teks; menolak edit jika sudah ada DP/cicilan/lunas).
- `frontend/src/pages/finance/CustomerInvoicesPage.tsx` — Penambahan tombol **Edit Invoice (Belum Ada Pembayaran)** (`min-h-[44px]`) saat invoice `unpaid` & `paid_amount == 0`, serta tombol terdisabled **Edit Terkunci (Sesuai SAK)** lengkap dengan keterangan alasan penguncian saat invoice sudah lunas atau sudah ada DP/cicilan; penyegaran otomatis daftar, saran pelanggan, piutang, dan pembukuan SAK pasca-simpan.

## [Check & Balance]
- Fitur buat kuitansi/perkiraan harga, impor massal CSV/XLSX/JSON, cetak A4/Thermal, kirim WA, bayar DP/cicilan/lunas/kelebihan bayar, maupun halaman POS & laporan lainnya tidak berubah kontrak.
- 100% Tema Biru Kolam Ikan (`Barlow`, `#0A6EBD`, `#063A5E`, `#2EC5E6`, `#E6F4FB`, `#FFFFFF`, `#0B2A3F`; bebas emerald, emas, neon, atau dark mode).

## [Implementasi]
1. Tambahkan `CustomerInvoiceUpdatePayload`, `isCustomerInvoiceEditable`, dan `updateCustomerInvoice` di `invoiceService.ts`.
2. Buat komponen `InvoiceEditModal.tsx` menggunakan `BottomSheetModal`, `SmartCustomerNameInput`, `InvoiceItemsEditor`, dan `VoiceMicButton`.
3. Pasang aksi Edit / Terkunci di kartu detail `CustomerInvoicesPage.tsx` serta muat ulang daftar invoice setelah simpan berhasil.

## [Verifikasi Lokal]
- `npm run build` (`tsc -b && vite build`) di `frontend/` — **PASS** (`BUILD_EXIT=0`, `MAP_COUNT=0`, `HAS_VERSION=True`).
- Nol daemon latar belakang (`uvicorn`/`vite`).

## [Deploy]
- `git add .`
- `git commit -m "feat(invoices): allow editing unpaid invoices without payments while locking paid/DP/partial invoices for SAK sync (TASK_92A-92B)"`
- `git push origin main`
