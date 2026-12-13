# LAPORAN CEK REKAP GABUNGAN VENDOR — Diagnosis Pemasukan Hari Ini Belum Tampil di Kartu Dashboard

- **Tanggal:** 13 Desember 2026 · **Mode:** cek & laporkan saja — tidak ada kode aplikasi yang diubah, tidak ada commit/push.
- **Gejala yang diselidiki:** pemasukan hari ini (POS/Wizard/tagihan/kuitansi) diduga belum muncul pada kartu *Pemasukan Hari Ini* dan panel *Total Gabungan Hari Ini* di dashboard vendor.
- **Metode:** penelusuran kode `dashboard_service` → `DashboardPage`/`DashboardSourceRecapPanel` → sumber POS/Wizard/invoice → frontend wizard & cache, ditambah satu uji SQLite sekali jalan (skrip sementara, sudah dihapus; tidak ada daemon tertinggal). Tidak memakai kredensial/data produksi — kesimpulan tentang data vendor tertentu tetap perlu dicocokkan dengan jam kejadian (lihat §5).

---

## Ringkasan Diagnosis (peringkat kemungkinan)

| # | Kemungkinan penyebab | Kemungkinan | Bukti |
|---|---|---|---|
| 1 | **Generator tagihan rutin memakai tanggal UTC** — tagihan jatuh tempo hari ini (WIB) belum diterbitkan pada pukul 00:00–06:59 WIB | **Tinggi** (pada jendela dini hari) | Probe: simulasi pukul 03:00 WIB → `generated: 0`, `processed_as_of` = kemarin (UTC) |
| 2 | **Transaksi tercatat offline belum tersinkron** saat dashboard dibuka — angka dashboard adalah angka server, antrean lokal belum termasuk | **Sedang** | Auto-sync debounce 650 mdtk + cooldown 12 dtk (`syncStore.tsx:65-66,238-259`); dashboard reload force — *setelah* sync selesai via event `niatra-sync-status` |
| 3 | **Tampilan awal dari cache lama + jendela segar bertumpuk** — angka lama terlihat sebentar/tepat setelah transaksi | **Sedang–rendah (transien)** | Dashboard di-*paint* dari cache localStorage umur berapa pun lalu diganti hasil fetch (`DashboardPage.tsx:52`); reuse segar FE 45 dtk (TASK_128) + cache BE 20 dtk (TASK_129) |
| 4 | **Hal yang memang sengaja tidak dihitung** disalahartikan sebagai hilang: tambah modal (3101), retur POS, Perkiraan Harga non-SAK | Rendah (sesuai desain) | Filter `category != 3101`, `transaction_kind != return` di `dashboard_service.py`; estimasi di tabel terpisah |
| 5 | **Peran staf tanpa izin `finance_sak.view`** melihat kartu Rp0 padahal data ada | Rendah (owner tidak terdampak: bypass owner di `access.ts:82`) | `DashboardPage` tidak memuat ringkasan bila `!canViewFinance` |
| 6 | **POS dini hari salah tanggal** — **terbukti bukan penyebab** | — | Probe: penjualan 01:30 WIB terhitung hari ini dengan benar |

## 1) Peta Jalur Data “Pemasukan Hari Ini”

Endpoint: `GET /api/v1/dashboard/owner-summary` (`dashboard_controller.py` → `build_owner_dashboard_summary`, tenant dari sesi JWT via `require_user_tenant_id`, cabang opsional). “Hari ini” = kalender **WIB** (`_wib_today()`). Kartu *Pemasukan Hari Ini* dan panel gabungan memakai field yang sama: `today_income_total` = POS + Wizard + Kuitansi/Tagihan (TA123), tanpa menghitung ulang di frontend.

| Sumber | Tabel & syarat | Tanggal yang dibandingkan |
|---|---|---|
| POS (kasir + Wizard Jual) | `sales_transactions`, `transaction_kind != return`, nilai `grand_total` (akrual penuh, tempo pun dihitung hari ini) | `sale_date` (datetime UTC) → dikonversi ke tanggal WIB di Python; jendela query longgar ±1 hari lalu disaring persis per tanggal WIB |
| Wizard / pemasukan lain | `operational_incomes`, `category != 3101` (modal pemilik dikecualikan) | `income_date` (`date`) == hari WIB |
| Tagihan pelanggan (sekali + rutin) | `customer_invoices`, `status != cancelled`, nilai `total_amount` **saat terbit** (bukan saat lunas) | `invoice_date` == hari WIB |
| Tagihan rutin keuangan | `recurring_invoices` (`income`), `status != cancelled`, `grand_total` saat terbit | `issue_date` == hari WIB |

Frontend kartu tidak menghitung/menyaring sendiri — bila angka kartu salah, sumbernya hampir selalu respons API, cache, atau data memang belum ada di server pada saat diminta.

## 2) Temuan Utama: Batas Hari UTC pada Generator & Default Tanggal

Beberapa layanan backend memakai **`utcnow().date()`** sebagai “hari ini”, padahal pengguna Indonesia berada di WIB (UTC+7). Pada pukul **00:00–06:59 WIB**, tanggal UTC masih kemarin. Lokasi terdampak langsung pada pemasukan hari ini:

- `invoice_service.py:1763` — cutoff generator tagihan rutin pelanggan (`next_run_date <= cutoff`). Tagihan yang jatuh tempo **hari ini WIB** tidak diterbitkan sampai pukul 07:00 WIB → pemasukan tagihan hari ini **memang belum ada** di dashboard pada dini hari.
- `recurring_service.py:184,292` — pola yang sama untuk tagihan rutin keuangan (pemasukan & pengeluaran rutin).
- Default tanggal lain dengan pola sama (berdampak bila payload tidak mengisi tanggal): `invoice_service.py:947` (tanggal terbit invoice), `:1229` (tanggal bayar), `stock_opname_service.py:550`, `price_estimate_service.py:101`, `proposal_service.py:360`, `tax_record_service.py:38,204`. Wizard/manual di frontend umumnya mengirim tanggal perangkat (lokal), sehingga jalur UI utama tidak selalu kena — jalur API/voice/default yang kena.

**Bukti probe (SQLite, sekali jalan):**
- Penjualan POS pukul **01:30 WIB** hari ini (tersimpan 18:30 UTC kemarin) → terhitung benar sebagai hari ini (`50000.00`). Jalur POS **bukan** penyebab.
- Simulasi pukul 03:00 WIB pada `process_due_recurring_invoices` (template `next_run_date` = hari ini WIB) → `generated_count: 0`, `processed_as_of` = tanggal UTC kemarin. **Reproduksi langsung temuan #1.**

## 3) Temuan Kedua: Antrean Offline Belum Masuk Angka Server

- POS/Wizard/kuitansi yang dicatat offline masuk antrean lokal (`flushBrowserOutbox`) dan **belum** menjadi baris server sampai sinkronisasi jalan. Dashboard membaca angka server, jadi transaksi offline-dicatat hari ini tidak muncul sampai tersinkron.
- Auto-sync memang terjadwal saat sesi siap/event jaringan, tetapi dengan **debounce 650 mdtk dan cooldown 12 detik** (`syncStore.tsx:65-66`), plus di Android sinkronisasi berjalan lewat jembatan native. Bila vendor membuka dashboard dalam jendela itu (atau antrean gagal/butuh login ulang), angka hari ini tertinggal. Setelah sync selesai, dashboard menerima event `niatra-sync-status` dan memuat ulang secara force — jadi gejalanya “telat muncul”, bukan hilang permanen.
- Petunjuk lapangan: bila kartu *Antrean (N)* pada dashboard > 0, itulah penjelasan paling mungkin.

## 4) Temuan Ketiga: Tiga Lapisan Cache Bertumpuk (transien, terukur bounds-nya)

1. **Paint awal:** `DashboardPage` langsung menampilkan cache localStorage ringkasan **umur berapa pun** (desain offline-first), lalu menggantinya saat fetch selesai. Bila fetch gagal, angka lama tetap tampil disertai pesan error.
2. **Reuse segar frontend (TA128):** mount awal memakai cache <45 detik bila ada.
3. **Cache backend (TA129):** TTL 20 detik per tenant; invalidasi otomatis hanya pada proses yang mengeksekusi mutasi — pada Passenger multi-worker, request dashboard berikutnya bisa jatuh ke worker lain yang cache-nya belum terinvalidasi (maks ±20 dtk).
Gabungan terburuk ±65 detik angka lama sesudah transaksi barusan — cukup terasa pada pemeriksaan cepat, tetapi selalu sembuh sendiri; bukan penyebab “sepanjang hari tidak berubah”.

## 5) Yang Bukan Penyebab (terverifikasi) & Cara Membedakan di Lapangan

- POS pukul 00:00–06:59 WIB **benar** masuk hari ini (probe §2). Filter turunan `OperationalIncome/Expense`, `CustomerInvoice`, `RecurringInvoice` terhadap tanggal WIB juga benar secara query.
- Isolasi tenant pada endpoint dan kunci cache (TASK_122/123/129 terverifikasi ulang di audit TA131) tidak menunjukkan kebocoran/pencampuran antarvendor.
- Untuk membedakan penyebab pada kasus nyata vendor, cocokkan tiga hal: **(a) jam kejadian** (00:00–06:59 WIB → curiga #1), **(b) badge Antrean > 0** (→ #2), **(c) bandingkan kartu dengan halaman asal** (Riwayat POS/Pemasukan/Kuitansi hari ini): bila halaman asal sudah ada tapi kartu belum, dan kejadiannya >1 menit lalu dengan antrean 0, baru curigai lapisan cache (#3) — coba tombol **Segarkan** (force) sebagai pembeda cepat.

## 6) Usulan Perbaikan Paling Aman (untuk task berikutnya, belum dieksekusi)

1. **Satu helper “hari ini WIB” backend** (`wib_today()` terpusat) menggantikan semua default `utcnow().date()` di layanan tanggal-bisnis: `invoice_service` (terbit/bayar/cutoff rutin), `recurring_service`, `tax_record_service`, `stock_opname_service`, `price_estimate_service`, `proposal_service`. Perubahan murni zona waktu, tanpa mengubah skema/nominal; verifikasi ulang probe dini hari wajib masuk `verify_task` berikutnya.
2. **Indikator antrean pada kartu pemasukan:** tampilkan chip kecil “+ N transaksi antrean belum tersinkron” di samping kartu bila `pendingCount > 0`, agar selisih angka offline tidak disalahartikan sebagai data hilang.
3. **Persempit jendela reuse saat ada antrean:** panggil `forceRefresh` pada mount dashboard bila `pendingCount > 0` setelah sync selesai (jalur event sudah force; pastikan mount sesudah sync juga tidak tertahan reuse 45 dtk).
4. **Label terkunci untuk peran tanpa izin:** kartu ringkasan bagi staf tanpa `finance_sak.view` menampilkan “Terkunci” alih-alih Rp0 (selaras pola kartu Laporan Praktis).

---

*Catatan penutup: sesuai mode task ini, tidak ada kode aplikasi yang diubah dan tidak ada push. Laporan ini menjadi dasar task perbaikan terpisah bila ingin mengeksekusi §6.*
