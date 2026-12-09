# TASK_100D — Log Proposal Paginasi 10 Item Per Halaman + Tombol Edit, Hapus & Ekspor PDF Langsung di Tiap Item + Auto-Deploy

## `[Scope]`
- **Frontend:** `frontend/src/pages/proposals/ProposalsPage.tsx`
  - Memperbarui bagian **Log & Daftar Proposal** dengan indikator rentang item (`Menampilkan X–Y dari Z proposal (10 item/halaman)`) dan paginasi tetap `per_page=10` per halaman.
  - Menambahkan tombol navigasi halaman yang nyaman di layar HP (`min-h-[44px]`, `Sebelumnya`, tombol nomor halaman aktif/nonaktif dengan jendela 5 halaman, dan `Berikutnya`) serta penyesuaian mundur halaman otomatis saat menghapus item terakhir pada suatu halaman.
  - Menyempurnakan bar aksi di **setiap item proposal** menjadi grid 3 tombol responsif (`grid-cols-3` di HP sempit, `sm:flex` di layar lebar, `min-h-[44px]`):
    - **`Edit`**: Memuat detail proposal ke editor dan langsung mengaktifkan mode *auto-save*.
    - **`Ekspor PDF`**: Mengekspor proposal item tersebut ke PDF profesional/modern (`buildProposalA4PdfBlob`) dan menyimpannya ke folder perangkat (`Download/Niatra` di Android Kotlin atau folder Unduhan browser).
    - **`Hapus`**: Konfirmasi inline singkat (`Ya, Hapus` / `Batal`), lalu menghapus proposal dan menyegarkan log/paginasi tanpa merusak data lain.

## `[Check & Balance]`
- Isolasi `tenant_id` mutlak di `backend/app/services/proposal_service.py` (`list_proposals`, `get_proposal_detail`, `delete_proposal`) tetap terjaga tanpa perubahan kontrak API.
- Fitur POS, Wizard Penjualan, Anti-Rugi 2%, Buat Kuitansi, Perkiraan Harga, Terima Bayar Cepat, Piutang/KOL, Rekap AI, Stock Opname, dan Laporan Keuangan/SAK tetap nol-regresi.
- Tema Biru Kolam (`Barlow`, `#0A6EBD`, `#063A5E`, `#2EC5E6`, `#E6F4FB`, `#FFFFFF`, `#0B2A3F`) tetap konsisten.

## `[Verifikasi Lokal]`
- `npm run build` (`tsc -b && vite build`) di `frontend/`: lulus (`BUILD_EXIT=0`, `MAP_COUNT=0`, `HAS_VERSION=True`).
- Pemeriksaan Python 3.9 syntax & tidak adanya daemon aktif (`uvicorn`/`vite`/`mysqld`).

## `[Deploy]`
- Commit seluruh rangkaian `TASK_100A–100D` (memastikan `.env` tidak ikut ter-track) dan jalankan `git push origin main`.
