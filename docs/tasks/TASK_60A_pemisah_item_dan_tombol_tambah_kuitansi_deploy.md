# TASK_60A — Pemisah & Jarak Antar Item yang Jelas + Tombol Tambah Baris Item Menonjol di Buat Tagihan Baru / Kuitansi Multiple Item + Auto-Deploy

## [Scope]
- `frontend/src/components/invoices/InvoiceItemsEditor.tsx` — Komponen rincian multiple item bersama untuk halaman penuh Buat Tagihan / Kuitansi (`CustomerInvoicesPage.tsx`) dan Buat Kuitansi Cepat Dashboard (`DashboardInvoiceSection.tsx`).
- `docs/PROGRESS.md`

## [Check & Balance]
- Mempertahankan `data-testid="invoice-add-item-row-btn"` dan `data-testid="invoice-draft-row-{n}"` beserta seluruh callback stok, `SmartItemNameInput` (tanpa `overflow-hidden` agar dropdown tidak terpotong), `VoiceMicButton`, `RupiahInput`, & masking `canViewCost`.
- Tema Biru Kolam (`Barlow`, `#0A6EBD`, `#063A5E`, `#2EC5E6`, `#E6F4FB`, kartu `#FFFFFF`, teks `#0B2A3F`) & tombol aksi minimal `48px`.

## [Implementasi]
1. Membungkus daftar item dalam area latar pemisah lembut `#E6F4FB/70` dengan jarak antar item lega (`gap-4`), setiap item berada di kartu putih terpisah (`border-2 border-[#BFE0F5]`, bayangan lembut) dan memiliki header pita atas ber-lencana tegas **`Item 1`**, **`Item 2`**, dst. (`bg-[#063A5E] text-white`) plus subtotal langsung.
2. Membuat tombol **Tambah Baris Item** menonjol penuh (`min-h-[48px]`, latar `#0A6EBD` -> `#063A5E` saat hover, lencana ikon `+` `#2EC5E6`, `.anim-bounce-btn`) tepat di bawah daftar item agar langsung terlihat setelah mengisi item terakhir, disertai tombol cepat di header atas.

## [Verifikasi Lokal]
- `npm run build` di `frontend/` (`tsc -b && vite build`, `MAP_COUNT=0`, `dist/version.json`).
- Nol daemon latar belakang aktif (`manage_task` `list`).

## [Deploy]
- Update `docs/PROGRESS.md`, `git add .`, `git commit -m "feat(invoices): make multi-item row spacing clear and highlight add-item button on invoice creation form (TASK_60A)"`, `git push origin main`.
