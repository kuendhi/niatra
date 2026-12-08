# TASK_84A — Rapikan & Kompakkan Tampilan Halaman Kasir POS (Accordion Pengiriman, Keterangan Singkat, Tombol Singkat, Shortcut Ringkas, Pelanggan Umum di Atas & Ikon QR) + Auto-Deploy

## [Scope]
- Frontend Pages:
  - `frontend/src/pages/PosCashierPage.tsx` —
    1. Memindahkan blok **Pelanggan Umum** (`Pembeli & Tujuan`, tombol `Ubah` `min-h-[44px]`, editor `SmartCustomerNameInput`/`No. WhatsApp`/`Alamat GPS`, & `CustomerCreditBanner`) ke posisi paling atas tepat di bawah keterangan pada card **Kasir POS Penjualan**.
    2. Meringkas keterangan panjang di card paling atas menjadi kalimat pendek ramah petani (`Jual cepat & katalog, stok & catatan otomatis.`).
    3. Mempersingkat label tombol aksi mode input menjadi **Jual Langsung** & **Scan Stok Gudang** dalam grid 2 kolom berheight nyaman disentuh (`min-h-[44px]`).
    4. Menghapus tampilan *chip* `Alt+S` (`Cari`), `Alt+B` (`Scan Kamera`), dan `Enter di Qty` dari baris label *Smart Search* agar lebih ringkas & hemat ruang di layar HP (listener shortcut keyboard tetap aktif secara diam-diam).
    5. Mengganti ikon kamera pada tombol `pos-open-camera-btn` (`min-h-[44px] min-w-[44px]`) dengan ikon **QR** tanpa mengubah fungsi *scanner*.
    6. Membungkus `<SaleShippingSection />` di dalam *collapsible accordion* (`pos-shipping-accordion-btn`, `min-h-[44px]`, tertutup secara bawaan saat awal/reset transaksi) dengan ringkasan status pengiriman singkat agar kasir tidak perlu banyak *scroll*.

## [Check & Balance]
- Seluruh logika keranjang, Anti-Rugi 2%, perhitungan desimal/PPN, *Smart Search* barang baru/master/stok gudang, lookup barcode/QR, pembayaran (`Tunai`/`Transfer Bank`/`QRIS`/`Payment Gateway`/`Tempo`), `PaymentChannelInfoBox`, struk thermal/WA/PDF A4, serta isolasi `tenant_id` tetap utuh 100%.
- Patuh Tema Biru Kolam Ikan (`Barlow`, `#0A6EBD`, `#063A5E`, `#2EC5E6`, `#E6F4FB`).

## [Verifikasi Lokal]
- `npm run build` (`tsc -b && vite build`) di `frontend/` -> `BUILD_EXIT=0`, `MAP_COUNT=0`, `HAS_VERSION_JSON=True`.
- Nol background daemon aktif.

## [Deploy]
- `git add .`
- `git commit -m "feat(pos): compact POS layout with shipping accordion, concise labels, top walk-in customer, and QR icon (TASK_84A)"`
- `git push origin main`
