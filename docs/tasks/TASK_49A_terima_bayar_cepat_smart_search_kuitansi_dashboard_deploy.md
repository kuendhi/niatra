# TASK_49A — Aksi "Terima Bayar Cepat" + Smart Search Nama Daftar Kuitansi ke Alur Pembayaran di Card Buat Kuitansi Cepat Dashboard + Auto-Deploy

## [Scope]
- `frontend/src/components/dashboard/DashboardInvoiceSection.tsx`
  - Tambah tombol **`Terima Bayar`** (`min-h-[44px]`) berdampingan dengan `+ Buat Kuitansi` dan `Daftar Kuitansi →` pada card **Buat Kuitansi Cepat**.
  - Tambah panel ringkas **Smart Search** berbasis daftar kuitansi tenant aktif (`/v1/invoices`), auto-focus saat dibuka, prioritas kuitansi belum lunas/sisa tagihan di atas, lengkap dengan info ringkas nomor kuitansi, tanggal, & sisa nominal.
- `frontend/src/pages/finance/CustomerInvoicesPage.tsx`
  - Tangani query `?pay=<public_id>` (plus fast-path `location.state.quickPayInvoice`) untuk langsung membuka modal/bottom-sheet pembayaran kuitansi yang dipilih dan membuka accordion hari + baris kuitansi terkait.
- `docs/PROGRESS.md`

## [Check & Balance]
- Tidak mengubah kontrak API backend, fitur POS, Wizard Penjualan, Anti-Rugi 2%, Buat Kuitansi, maupun isolasi `tenant_id` JWT aktif.
- Menjaga aturan urutan React Hooks (seluruh `useState`/`useRef`/`useEffect`/`useMemo` dideklarasikan sebelum early return).
- Tema Biru Kolam (`Barlow`, `#0A6EBD`, `#063A5E`, `#2EC5E6`, `#E6F4FB`, `#0B2A3F`).

## [Implementasi]
1. Tambah state, auto-focus ref, fetch `/v1/invoices` (`limit=200` + debounced query), dan smart ranking prioritas belum lunas (`status !== 'paid' && remaining_amount > 0`) maksimal 8 item ringkas di `DashboardInvoiceSection.tsx`.
2. Arahkan klik item ke `/app/invoices?pay=<public_id>` dengan `quickPayInvoice` state.
3. Buka otomatis `openPayModal` & accordion pada `CustomerInvoicesPage.tsx` saat `?pay=` hadir lalu bersihkan query parameter.

## [Verifikasi Lokal]
- `npm run build` di `frontend/` (`tsc -b && vite build`, `MAP_COUNT=0`, `dist/version.json`).
- Nol background daemon (`uvicorn`/`vite`).

## [Deploy]
- Update `docs/PROGRESS.md`, commit & push ke `origin main`.
