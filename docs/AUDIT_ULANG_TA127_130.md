# AUDIT ULANG TA 127–130 — Cek Ulang Lazy-Load, Pre-Warm/Dedupe, Cache/Index/Gzip & Cold-Start/Rate-Limit

- **Tanggal:** 13 Desember 2026 · **Mode:** fokus cek & laporkan; dua bug nyata diperbaiki langsung (ditandai FIX), sisanya catatan risiko untuk dibahas.
- **Bukti:** diff commit `1cd1abc` (127), `923dde9` (128), `a98f5c5` (129), `26253ab` (130); build frontend; `verify_task_129.py` + `verify_task_130.py` sekali jalan; uji delete/update invalidation ad-hoc (SQLite); inspeksi proyek Android Kotlin `MainActivity.kt`/`WebVersionSyncManager.kt`.

## Status per Task

### TA 127 — Lazy-Loading & Chunking: **AMAN dengan satu catatan (sudah diperbaiki)**
- 72 path rute identik sebelum/sesudah (diff path = kosong), 66 named-export terverifikasi cocok, build bersih. Guard role/add-on tetap membungkus rute lazy yang sama.
- **F1 — Risiko SEDANG (FIX di audit ini): celah offline halaman lazy.** Tidak ada service worker; chunk lazy hanya masuk cache HTTP WebView setelah halamannya dikunjungi online sekali. Android (`WebVersionSyncManager`) membersihkan cache HTTP setiap build web baru, sehingga skenario "install/update → langsung offline → buka POS/Wizard pertama kali" akan gagal memuat chunk (tombol *Muat Ulang* pada boundary juga tidak menolong offline). Perilaku pra-127 tidak punya celah ini karena semua halaman dalam satu bundle.
  - **Perbaikan:** `CriticalChunkPrefetcher` di `App.tsx` — setelah sesi siap & online, saat idle (fallback 2,5 dtk, maks 4 dtk) memuat chunk inti yang paling dibutuhkan offline: POS, 3 Wizard, Kuitansi/Invoice. Halaman lain tetap lazy murni (butuh satu kunjungan online; dicatat sebagai batasan yang disadari).
- Catatan rendah: `ChunkErrorBoundary` membungkus semua rute, sehingga error render halaman apa pun kini tampil sebagai "Halaman belum bisa dimuat + Muat Ulang" (sebelumnya layar kosong). Untuk bug halaman yang deterministik, tombol itu akan mengulang kegagalan — trade-off yang dapat diterima; pantau keluhan pengguna.

### TA 128 — Pre-Warm Throttle & Dedupe Dashboard: **AMAN dengan satu catatan (sudah diperbaiki)**
- Rantai mount dashboard terverifikasi: mount awal boleh reuse cache segar <45 dtk / in-flight; semua jalur sesudah perubahan (Segarkan, event online/sync, mutasi wizard/kuitansi/pelanggan) mem-force refresh. Halaman Detail Piutang: reload event & tombol muat ulang mem-force; reuse dibatasi halaman 1 tanpa q/cabang sehingga paginasi & filter server tetap benar.
- **F2 — Risiko RENDAH–SEDANG (FIX di audit ini): race ganti akun pada pre-warm tertunda.** Pre-warm yang dijadwalkan idle memakai profil/tenant yang ditangkap saat login; bila pengguna logout lalu login akun lain dalam jendela tunda (±3 dtk), job dapat menulis hasil fetch (cookie akun baru) ke kunci cache tenant lama.
  - **Perbaikan:** `executeWarmJobs` kini memverifikasi `niatra_active_tenant_id` masih sama dengan tenant terjadwal sebelum menulis apa pun; bila berbeda, pre-warm dibatalkan diam-diam.
- Residu yang disadari: pre-warm yang tertunda tetap berjalan di latar setelah dashboard selesai memuat sendiri (bukan simultan lagi) — total request sesi bisa serupa, tetapi tidak lagi berebut di detik pertama.

### TA 129 — Cache Ringkasan, Indeks & Gzip: **AMAN**
- Kunci cache mengikat `tenant_id|cabang|can_view_cost|tanggal` (terbukti di verify: varian cost terpisah, invalidasi tenant-1 tidak menyentuh tenant-2). Invalidation juga terbukti untuk **update** dan **delete** (uji ad-hoc SQLite di luar verify129: update grand_total → segar; delete → segar 0, tanpa error detached-instance).
- `Decimal(18,2)` tidak berubah — cache hanya menyimpan objek respons hasil hitung lama.
- GZip: terkonfirmasi Starlette mengeksklusi tipe biner (`image/*`, font, `text/event-stream`/SSE, zip) sehingga streaming & gambar aman; PDF (>1 KB) ikut terkompresi tetapi transparan bagi fetch/browser (termasuk jembatan unduhan Android). Tidak ada jalur SSE di aplikasi saat ini.
- Residu disadari: antar-worker Passenger, invalidasi hanya terjadi pada proses yang mengeksekusi mutasi; worker lain menunggu TTL 20 dtk. Batas ini disengaja & singkat;.txt bila keluhan data basi lintas-worker muncul, naikkan ke invalidasi berbasis versi (lihat rekomendasi).

### TA 130 — Cold-Start Sentinel & Rate Limit: **AMAN dengan catatan**
- Sentinel menutup seluruh artefak skema saat ini; jalur lama (GET_LOCK → migrasi penuh) utuh bila sentinel kurang/gagal probe, dan `force=True` tetap melewatinya. Worker pertama pasca-deploy ber-skema-baru memang tetap membayar migrasi penuh — itu inheren.
- **F3 — Risiko RENDAH (catatan, belum diubah): fase migrasi masa depan.** Fast-path hanya seaman daftar sentinel; fase data-only yang ditambahkan tanpa artefak sentinel baru akan terlewat di DB existing. Sudah ada peringatan keras di kode dan dokumen task; rekomendasi tambahan di bawah.
- Rate limit efektif adalah **per proses worker** (limiter in-memory SlowAPI), sehingga batas efektif per IP = batas × jumlah worker — perilaku lama sebelum 130, bukan regresi. Yang perlu dipastikan di panel hanya: nilai `RATE_LIMIT_DEFAULT` di `.env` server produksi (deploy tidak menimpa `.env`) — sudah masuk checklist `LAPORAN_AUDIT_LOADING_ONLINE.md`.

## Ringkasan Uji Ulang (sekali jalan, tanpa daemon)
- `verify_task_129.py` → `ALL_PASS` · `verify_task_130.py` → `ALL_PASS` · union-type Python 3.10+ pada file terkait = **0**.
- `npm run build` → lulus 100% (`tsc` bersih, `MAP_COUNT=0`, `version.json` baru) setelah dua perbaikan di atas.
- Uji tambahan delete/update invalidasi cache (ad-hoc SQLite): update & delete ter-commit menginvalidasi dan terbaca segar, tanpa error.

## Rekomendasi Lanjutan (urutan prioritas, belum dieksekusi)
1. **Sentinel versi eksplisit:** ganti/tambah daftar sentinel dengan pembanding versi skema (mis. hitung artefak semua fase dalam satu fungsi yang dipanggil `run_migrations` juga) agar fase baru tidak bisa lupa mendaftar.
2. **Prefetch offline lebih luas (opsional):** bila keluhan "halaman tidak bisa dibuka offline" muncul untuk halaman non-inti, tambahkan daftar prefetch idle yang sama (atau service worker precache) — keputusan produk karena menambah unduhan awal.
3. **Pantauan produksi:** hitung 429 & waktu respons `owner-summary` di log LiteSpeed 1–2 minggu pasca 127–130; cek `SHOW INDEX FROM audit_logs` & nilai env server sesuai checklist laporan audit loading.
4. **Invalidasi lintas-worker (hanya bila terbukti perlu):** token versi ringkasan berbasis `MAX(id)` tabel terkait atau stamp DB, menggantikan pengandalan TTL 20 dtk antar-worker.
