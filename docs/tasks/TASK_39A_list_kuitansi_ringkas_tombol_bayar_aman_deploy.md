# TASK_39A — List Kuitansi/Tagihan Ringkas (Nama & Total) + Posisi Tombol Bayar Aman di Atas Menu Bawah + Auto-Deploy

## [Scope]
- `frontend/src/pages/finance/CustomerInvoicesPage.tsx`
- `frontend/src/components/BottomSheetModal.tsx`
- `frontend/src/components/invoices/InvoiceA4PrintModal.tsx`
- `frontend/src/components/AppShell.tsx`
- `frontend/src/index.css`
- `docs/PROGRESS.md`

## [Check & Balance]
- Halaman `/app/invoices` (`CustomerInvoicesPage.tsx`), `MobileBottomNavModal.tsx`, `AppShell.tsx`, dan `BottomSheetModal.tsx` sudah aktif.
- Masalah yang ditemukan saat audit kode:
  1. Pada baris accordion tertutup di `CustomerInvoicesPage.tsx`, `invoice_no`, `customer_name`, `total_amount`, dan badge status ditumpuk dalam satu baris sehingga sesak dan terpotong di layar HP (`360–375px`).
  2. `BottomSheetModal` memakai `z-50`, sementara `MobileBottomNavModal` `<nav>` memakai `z-[60]`, sehingga modal pembayaran (`Konfirmasi Pembayaran`) dan area bawah halaman (`pb-[68px]` tanpa `env(safe-area-inset-bottom)`) tertutup oleh menu bawah di HP.
- Kontrak API, logika SAK, anti-rugi 2%, fitur impor, dan isolasi `tenant_id` tidak diubah (zero-regression).

## [Implementasi]
1. **Ringkas Baris Kuitansi Tertutup (`CustomerInvoicesPage.tsx`):**
   - Baris tertutup cukup menampilkan **nama pelanggan/anggota**, **total nominal**, serta titik penanda status & ikon panah accordion ringkas (`▲`/`▼`).
   - Nomor kuitansi (`invoice_no`) dan badge status lengkap ditampilkan di bagian atas panel accordion ketika dibuka.
2. **Posisi Tombol Bayar Aman di Atas Menu Bawah:**
   - Naikkan lapisan `BottomSheetModal` dan `InvoiceA4PrintModal` ke `z-[70]` (di atas `MobileBottomNavModal` `z-[60]`) dengan padding aman `env(safe-area-inset-bottom)` serta tinggi tombol `Konfirmasi Pembayaran` `min-h-[48px]`.
   - Tambahkan ruang aman bawah pada `AppShell.tsx` (`pb-[calc(96px+env(safe-area-inset-bottom,0px))]`), `index.css` (`scroll-padding-bottom`), dan daftar kuitansi di `CustomerInvoicesPage.tsx`.
   - Tempatkan tombol utama **`Bayar / Lunasi`** (`min-h-[46px]`) di posisi jelas pada bagian atas panel kuitansi yang terbuka sehingga langsung terjangkau di layar HP dan tidak pernah tertutup menu bawah.

## [Verifikasi Lokal]
- `npx tsc --noEmit` dan `npm run build` di `frontend/` lulus 100% tanpa error TypeScript.
- Cek `dist/` tanpa file `.map` (`sourcemap: false`) dan `dist/version.json` terbarui.
- Pastikan tidak ada daemon `uvicorn`/`vite` yang berjalan.

## [Deploy]
- Update `docs/PROGRESS.md` dan push ke `origin main`.
