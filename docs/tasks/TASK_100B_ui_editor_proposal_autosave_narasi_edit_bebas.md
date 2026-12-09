# TASK_100B — UI Editor Add-On Proposal / Penawaran: Auto-Save Saat Edit & Narasi/Ilustrasi/Alasan AI Bisa Diedit Bebas

## [Scope]
- `frontend/src/services/proposalService.ts`:
  - DTO dan service API `/api/v1/proposals` (`listProposals`, `getProposalDetail`, `createProposal`, `updateProposal`, `deleteProposal`, `generateProposalAiNarrative`) dengan string desimal `toFixed(2)` bebas `float` JSON serta notifikasi `notifyMasterItemsMutated()` otomatis saat item barang baru tersinkron.
- `frontend/src/pages/proposals/ProposalsPage.tsx`:
  - Halaman penuh Proposal / Penawaran (Tema Biru Kolam: `Barlow`, `#0A6EBD`, `#063A5E`, `#2EC5E6`, `#E6F4FB`, area sentuh `min-h-[44px]`–`48px`):
    - **Auto-Save Debounced (~1100ms)** dengan status langsung (*"Menyimpan otomatis..."*, *"Tersimpan otomatis (HH:mm)"*, *"Perubahan belum tersimpan"*, & *"Simpan Sekarang"*), menjaga perubahan terbaru tanpa bentrok saat mengetik.
    - **Daftar Item Barang & Jasa** dalam kartu bertumpuk ramah HP (`Barang` vs `Jasa`, autocomplete `SmartItemNameInput` dari Master Barang & Gudang, indikator auto-sync ke Master & Gudang outlet, `VoiceMicButton`, `RupiahInput`, jumlah, satuan, subtotal, & total otomatis).
    - **Generator & Editor Narasi AI Siap Edit:** tombol **Susun / Perbarui Narasi AI** mengisi penjabaran **Kenapa**, **Bagaimana**, **Apa**, **Ilustrasi Singkat Item & Jasa**, dan daftar **Alasan Masuk Akal Menerima Tawaran** (masing-masing kolom langsung bisa diketik/diedit/ditambah/dihapus bebas dan disinkronkan auto-save tanpa ditimpa diam-diam).
    - **Daftar Proposal Tersimpan** berpaginasi `per_page=10` dengan pencarian, filter status, **Buka & Edit**, serta konfirmasi hapus 2 klik.
- `frontend/src/App.tsx`, `frontend/src/components/AppShell.tsx`, `frontend/src/components/MobileBottomNavModal.tsx`, `frontend/src/pages/finance/CustomerInvoicesPage.tsx`:
  - Mendaftarkan rute `/app/proposals`, menambahkan menu **Proposal / Penawaran** di sidebar PC & menu seluler, serta menaruh tautan pintas bersih di halaman `Buat Kuitansi & Tagihan` tanpa mengubah perilaku kuitansi existing.

## [Check & Balance]
- Fitur `Buat Kuitansi`, `Perkiraan Harga`, `POS`, `Wizard Penjualan`, `Anti-Rugi 2%`, & `Laporan Keuangan/SAK` tetap utuh 100%.

## [Verifikasi Lokal]
- `Set-Location F:\xampp\htdocs\niatra\frontend; npm run build`: lulus (`BUILD_EXIT=0`, `MAP_COUNT=0`, `HAS_VERSION=True`, `494 modules transformed`, built in `7.78s`).
- `manage_task(list)`: nol background daemon (`uvicorn`/`vite`) aktif.
