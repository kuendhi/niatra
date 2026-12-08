# TASK_87A — Paginasi 20 Item per Halaman & Accordion Ringkas (Nama, Sisa Hutang / Total Transaksi, Jatuh Tempo + Tombol Profil & Riwayat) pada Detail Piutang Pelanggan + Auto-Deploy

## [Scope]
- Backend Controllers & Schemas:
  - `backend/app/controllers/customer_controller.py` — Menambahkan parameter paginasi `page` (default `1`) dan `page_size` (default `20`, maks `200`) pada `GET /api/v1/customers/receivables` beserta `total_orders` di tiap item debitur, pembulatan aman halaman saat melampaui `total_pages`, dan isolasi `tenant_id` ketat.
  - `backend/app/schemas/customer_recurring_schema.py` — Menambahkan `total_orders` pada `CustomerReceivableDetailRow` serta `page`, `page_size`, dan `total_pages` pada `CustomerReceivablesResponse`.
- Frontend Services & Pages:
  - `frontend/src/services/customerService.ts` — Menambahkan parameter & fallback paginasi offline `page` / `page_size` (`20`) pada `getCustomerReceivables` beserta tipe `page`, `page_size`, `total_pages`, dan `total_orders`.
  - `frontend/src/pages/customers/CustomerReceivablesPage.tsx` —
    1. Mengubah kartu debitur menjadi *accordion* tertutup bawaan: kepala ringkas hanya menampilkan **Nama**, **Sisa Hutang** (atau **Total Transaksi**), dan **Jatuh Tempo** (`min-h-[48px]`), sedangkan **tombol `Profil`** dan **tombol `Riwayat`** (`min-h-[44px]`) selalu tampil di luar lipatan accordion.
    2. Menyembunyikan badge KOL, info kontak, rincian nota belum lunas, uraian item, tombol `Bayar`, serta aksi `Cetak A4` / `Cetak Thermal` / `Kirim WA` (`min-h-[44px]`) di dalam isi accordion.
    3. Menambahkan navigasi paginasi 20 item per halaman (**Sebelumnya** / **Berikutnya** `min-h-[44px]`, info `Halaman X dari Y`), dan otomatis kembali ke halaman `1` saat filter status, cabang, atau kata kunci berubah.
  - `frontend/src/pages/customers/CustomerDetailPage.tsx` — Menambahkan `id="riwayat"` dan scroll otomatis ke `#riwayat` saat tombol **Riwayat** diklik.
- Testing & Verifikasi:
  - `backend/tests/verify_task_87a.py`

## [Check & Balance]
- Ringkasan keuangan global outlet/vendor, grafik KOL, nota A4/thermal/WA, maupun isolasi `tenant_id` tetap utuh dan akurat.
- Patuh Python 3.9 strict (`Optional[...]`, `List[...]`, `Dict[...]`), `Decimal(18,2)`, dan Tema Biru Kolam (`Barlow`, `#0A6EBD`, `#063A5E`, `#2EC5E6`, `#E6F4FB`).

## [Verifikasi Lokal]
- `PY39_UNION_BAD=0 []` & `py_compile` -> OK
- `venv\Scripts\python.exe tests\verify_task_87a.py` -> `VERIFY_TASK_87A_OK` (25 debitur terpaginasi `20` item di hal. 1 & `5` item di hal. 2, pencarian akurat, out-of-range aman, & isolasi `tenant_id`).
- Regresi `verify_task_86a.py` & `verify_task_85a.py` -> Lulus 100%.
- `npm run build` (`tsc -b && vite build`) di `frontend/` -> `BUILD_EXIT=0`, `MAP_COUNT=0`, `HAS_VERSION_JSON=True`.

## [Deploy]
- `git add .`
- `git commit -m "feat(receivables): add 20-item pagination and compact accordion with quick profile and history buttons (TASK_87A)"`
- `git push origin main`
