# LAPORAN AUDIT LOADING ONLINE — Penyebab Aplikasi Terasa Lambat (Cek & Laporkan Saja)

- **Tanggal audit:** 13 Desember 2026
- **Mode:** read-only. Tidak ada kode aplikasi yang diubah, tidak ada `git commit/push`, tidak ada dev server daemon yang dijalankan.
- **Metode:** (1) inspeksi statis konfigurasi & kode frontend/backend/hosting di repo, (2) pengukuran HTTP online terbatas tanpa login ke `https://nuhago.id/niatra` (aset statis, health, dan respons 401 dashboard — tidak memakai kredensial produksi), (3) ukuran hasil build lokal `frontend/dist` dari konfigurasi yang sama dengan produksi.
- **Batas laporan:** timing endpoint terautentikasi produksi (mis. owner-summary sebagai owner) tidak diukur karena tidak memakai sesi produksi; bagian yang berasal dari kode ditandai sebagai *indikasi kode*, sedangkan angka timing/sizes ditandai *terukur*.

---

## Ringkasan Eksekutif

Loading lambat **bukan dari satu penyebab tunggal**. Bukti terkuat menunjuk ke kombinasi tiga hal:

1. **Bundle frontend satu file raksasa tanpa code-splitting** — pengunjung mengunduh & menjalankan seluruh aplikasi (67 halaman) di kunjungan pertama, termasuk halaman Super Admin/keuangan yang tidak dibuka. (*Terukur*)
2. **"Badai request" saat aplikasi dibuka** — setelah `/auth/me`, aplikasi menembak ±10 request pre-warm cache offline secara paralel, termasuk endpoint terberat, lalu dashboard memanggil sebagian endpoint yang sama untuk kedua kalinya. (*Indikasi kode kuat*)
3. **Endpoint ringkasan dashboard menghitung ulang analitik seluruh riwayat setiap kali dipanggil, tanpa cache server** — biayanya tumbuh mengikuti umur & volume data tenant. (*Indikasi kode kuat*)

Di atas itu ada **lonjakan cold-start sesekali** (terukur: health 0,13 dtk normal, sesekali ±0,98 dtk) yang konsisten dengan daur ulang worker Passenger di shared hosting — bukan kesalahan kode semata, tetapi memperparah dua hal di atas karena request yang datang bersamaan ikut mengantre di worker yang sedang start.

Kabar baiknya: jalur statis (HTML/CSS/JS) **sudah ter-cache immutable dan ter-gzip oleh LiteSpeed** dengan benar, koneksi dari jaringan pengukur cepat (±40 mdtk), dan middleware keamanan per-request tergolong ringan. Jadi masalahnya terutama **volume kerja aplikasi**, bukan jaringan dasar atau keamanan.

---

## 1) Kategori: Frontend & Request Awal

### 1.1 Bundle satu file untuk semua halaman (*penyebab utama kunjungan pertama*)
- `frontend/src/App.tsx` mengimpor statis **66 file halaman** (`import { ...Page } from './pages...'`) — pencarian `React.lazy`/`Suspense` di `App.tsx` dan `DashboardPage.tsx` menghasilkan **0**.
- `vite.config.ts` tidak punya `manualChunks`/code-splitting; build menghasilkan chunk utama + chunk scanner:
  | Berkas (build lokal) | Ukuran mentah | Ukuran gzip |
  |---|---|---|
  | `assets/index-*.js` | 2.064 KB | 491 KB |
  | `assets/esm-*.js` (scanner ZXing) | 445 KB | 114 KB |
  | `assets/index-*.css` | 98 KB | 17 KB |
  | total `dist/` tanpa APK | ±2.973 KB | — |
- Terukur di produksi: JS utama terunduh **505.584 byte (gzip)**. Di koneksi pengukur selesai 0,3 dtk, tetapi di HP petani dengan jaringan seluler lemah + CPU kelas bawah, **mengunduh ±500 KB, mendekompresi, lalu mem-parse/menjalankan 2,1 MB JavaScript untuk semua halaman** adalah biaya terbesar kunjungan pertama. Kunjungan berikutnya tertolong cache `immutable, max-age=31536000` (terukur ada), jadi keluhan "lama" paling terasa pada: pertama buka, setelah deploy (hash baru), dan HP yang cache-nya dibersihkan/sesi WebView baru.
- Halaman terberat ikut terbawa: `PosCashierPage.tsx` ±3.144 baris, `CustomerInvoicesPage.tsx` ±2.417 baris, dll. — semuanya dalam bundle yang sama.

### 1.2 Badai request saat aplikasi dibuka (pre-warm cache offline)
Fungsi `warmTenantOfflineCache()` (`frontend/src/utils/localOfflineStore.ts:779`) dipanggil segera setelah profil dimuat (`authStore.tsx:160`, juga setelah login) dan menjalankan **hingga 10 GET paralel**:
`/v1/pos/bootstrap`, `/v1/customers/suggestions?limit=50`, `/v1/customers?page_size=100`, `/v1/customers/receivables?status=all`, `/v1/inventory/stock-lookup?limit=100`, `/v1/stock-opname/sources`, `/v1/dashboard/owner-summary`, `/v1/reports/cash-flow`, `/v1/finance/analytics-report?page=1&page_size=20`, `/v1/ai-recaps?limit=90`, `/v1/reports/tax-summary`.
Bersamaan dengan itu dashboard sendiri memanggil lagi:
- `GET /v1/dashboard/owner-summary` (DashboardPage) — **duplikat** dari pre-warm,
- `getCustomerReceivables({status:'all'})` (OldestReceivablesCard) — **duplikat** dari pre-warm receivables,
- `getAiRecapStatus()` (AiRecapDashboardCard),
- plus `/v1/auth/me` di awal dan `syncBiometricDeviceBinding` sesudahnya.

Total kasar **±13–14 request API pada pembukaan dashboard**, beberapa di antaranya agregasi berat (lihat §2), sebagian terhitung **dua kali**. Di hosting dengan worker terbatas, request yang terlihat pengguna harus antre/token berebut dengan pre-warm yang tidak terlihat — inilah pola klasik "spinner lama padahal servernya cepat untuk satu request".

### 1.3 Aset & font pendukung
- Font **Barlow dimuat dari Google Fonts** (`frontend/index.html:17-20`, stylesheet eksternal + 2 preconnect). Ada `display=swap` sehingga teks tidak terblokir lama, tetapi tetap satu request eksternal tambahan yang bergantung jaringan/DNS pihak ketiga.
- Logo `logo-niatra.png` **±170 KB** (PNG) muncul sebagai splash/header, dan file yang sama terduplikat sebagai `logo_tr_kecil.png` di root `dist/` — kecil dibanding JS, tetapi tidak gratis di kunjungan pertama.
- Tidak ditemukan polling `version.json` di `frontend/src` (hanya penanda deploy) — bukan penyebab.
- Splash screen inline di `index.html` sudah baik (tampilan langsung), sehingga yang lambat adalah waktu sampai data pertama tampil, bukan halaman kosong.

---

## 2) Kategori: Backend, Query & Database

### 2.1 Endpoint ringkasan dashboard adalah titik terberat (dipanggil dua kali saat start)
`build_owner_dashboard_summary()` (`backend/app/services/dashboard_service.py`) menyusun ±15 query jendela 7 hari (POS, pemasukan/pengeluaran operasional, tagihan rutin, pajak, pembayaran piutang, tagihan pelanggan, HPP) **ditambah dua agregasi seluruh-riwayat**:
- `get_customer_invoice_summary()` (baris 613) memuat **semua** `CustomerInvoice` milik tenant ke memori + baris jurnal kas bulan berjalan.
- `build_finance_analytics_report(..., days="all", page_size=10)` (baris 619) memuat **seluruh katalog `KoiItem` tenant** (`finance_analytics_service.py:106`) dan **seluruh riwayat penjualan/item** untuk membuat wadah Analisa vs Retur — setiap kali dashboard dibuka.

Tidak ditemukan cache server sama sekali (pencarian `lru_cache|redis|memcache|cachetools` di backend = **0**). Artinya biaya endpoint ini **tumbuh mengikuti umur bisnis**, bukan periode tampilannya. Karena pre-warm juga memanggilnya, biaya itu dibayar **dua kali per sesi** sebelum pengguna melihat angka.

### 2.2 Indeks & pola query
- Kolom tanggal utama sudah terindeks: `sales_transactions.sale_date`, `operational_incomes.income_date`, `operational_expenses.expense_date`, `recurring_invoices.issue_date`, `customer_invoice_payments.payment_date`. Filter `tenant_id` terindeks via mixin. Fondasi ini sehat.
- Celah yang ditemukan: **`audit_logs.created_at` tidak terindeks** (model audit_log) — relevan untuk endpoint log aktivitas Super Admin TASK_125 yang memfilter+mengurutkan berdasarkan `created_at`; dan **`receivable_payments.payment_date` tidak terindeks**. Dampak saat ini kecil, tetapi tumbuh seiring baris log/pembayaran.
- Sebagian agregasi memakai jendela UTC longgar lalu dikelompokkan ulang di Python — aman secara hasil, tetapi membaca baris ekstra di tepi jendela (wajar & terbatas).

### 2.3 Pool koneksi & proses sinkron dalam request
- `core/database.py`: `pool_pre_ping=True`, `pool_recycle=1800`, ukuran pool default SQLAlchemy per proses. Di Passenger, **setiap worker punya pool sendiri** — burst 10 request paralel × beberapa worker dapat mendekati batas koneksi MySQL shared hosting. Bukan penyebab tunggal, tetapi memperparah antrean saat badai request §1.2.
- Pekerjaan sinkron berat di dalam request (mengikat worker selama berjalan): pembuatan **PDF A4 pure-Python** (laporan praktis/keuangan/stok), ekspor CSV, re-encode gambar **Pillow ke WebP**, dan panggilan keluar **penyedia AI**. Semuanya benar secara fungsi, tetapi pada hosting 1–few worker, satu ekspor PDF saat jam ramai dapat membuat request lain menunggu.

---

## 3) Kategori: Kapasitas Hosting

### 3.1 Bukti terukur online (tanpa login)
| Ukuran | Hasil |
|---|---|
| `version.json` / `index.html` | 0,12–0,17 dtk (statis cepat) |
| `GET /api/v1/health` hangat | ±0,13 dtk berulang |
| `GET /api/v1/health` pertama diamati | 0,88 dtk |
| `GET /api/v1/health` setelah jeda 8 dtk (urutan 1-2-3) | 0,12 dtk → **0,98 dtk** → 0,13 dtk |
| `GET /api/v1/dashboard/owner-summary` tanpa login (401) | ±0,13 dtk hangat |
| JS utama (gzip, benar-benar terkompresi di kawat) | 505.584 byte, 0,31 dtk di jaringan pengukur |
| Header aset | `Cache-Control: immutable` + `Content-Encoding: gzip` (LiteSpeed) — sudah benar |

### 3.2 Interpretasi yang hati-hati
- Pola "cepat, sesekali melonjak ±1 dtk bahkan untuk health tanpa DB, lalu cepat lagi" **konsisten** dengan worker Python yang mulai ulang (recycle/idle) di Passenger/LiteSpeed: request pertama ke worker baru membayar import aplikasi (32 controller + seluruh service) dan **auto-migrate startup** (`auto_migrate.py` + 36 fungsi `_ensure_phase*` di `init_db.py` 1.371 baris, dikunci GET_LOCK MySQL per worker). Ini *indikasi kuat*, bukan bukti mutlak — kepastiannya ada di log LiteSpeed/Passenger hosting (di luar repo).
- Repo **tidak memuat konfigurasi server** (jumlah worker, batas CPU/entry-process CloudLinux, batas koneksi MySQL, lokasi datacenter) — besarnya kuota hosting **tidak dapat disimpulkan dari repo** dan wajib dicek di panel cPanel/LiteSpeed sebelum menyimpulkan "server kurang besar".
- Latensi jaringan dasar dari pengukur kecil (±40 mdtk connect), tetapi jaringan HP pengguna bervariasi jauh; pengukuran ini **tidak** mewakili jaringan operator di lokasi petani.

---

## 4) Kategori: Lapis Keamanan & Middleware

Secara umum **bukan biang utama**, dengan dua catatan interaksi:

- **Per request terautentikasi**: decode JWT (murah) + `SELECT user` + `SELECT tenant` + evaluasi masa sewa di memori (tulis hanya saat transisi kedaluwarsa — `billing_lifecycle_service.py:159`), khusus non-owner ditambah query izin efektif (`get_effective_permissions`) pada endpoint `require_permission`. Owner/superadmin melewati query izin. Biaya ini 2–4 query kecil per request — terasa hanya karena jumlah request awalnya besar (§1.2).
- **Rate limiter 60/menit per IP** (`config.py:31`, SlowAPI in-memory per worker): pada pembukaan aplikasi ±13 request + navigasi berikutnya dapat mendekati batas, terutama bila banyak pengguna berbagi satu IP (WiFi cabang/NAT operator). Dampaknya bukan lambat halus, melainkan **429 sesekali** yang tampak seperti loading gagal/berputar. Status limiter per-worker juga membuat batas efektif tidak seragam antar-worker. *Perlu verifikasi di log produksi apakah ada 429.*
- CSRF double-submit, pemindaian anti-bot (daftar UA/path), dan security headers adalah pemeriksaan string/cookie murah — tidak ada bukti menjadikannya bottleneck.
- **Tidak ada `GZipMiddleware` di aplikasi FastAPI** (grep = 0). Aset statis terbukti ter-gzip oleh LiteSpeed, tetapi JSON API (payload dashboard/analytics/daftar pelanggan) bergantung pada apakah LiteSpeed mengompresi respons dinamis — **belum terverifikasi** karena butuh sesi login; kandidat pemeriksaan lanjutan yang murah.
- `.htaccess` repo tidak memuat directive kompresi/expires sendiri — mengandalkan default LiteSpeed (terbukti bekerja untuk aset statis), bukan masalah.

---

## Daftar Titik Paling Dicurigai (peringkat bukti)

| # | Titik | Bukti | Keyakinan |
|---|---|---|---|
| 1 | Bundle tunggal 2,1 MB mentah / ±505 KB gzip, 66 halaman statis, 0 lazy-load | Terukur (dist + curl produksi) | **Tinggi** — dominan di kunjungan pertama & HP lemah |
| 2 | Badai pre-warm ±10 request paralel setelah login, termasuk endpoint berat, sebagian duplikat dengan dashboard | Kode: `localOfflineStore.ts:779`, `authStore.tsx:160`, DashboardPage mount effects | **Tinggi** — memperlambat data pertama tampil |
| 3 | `owner-summary` menghitung analytics seluruh riwayat + semua tagihan tenant setiap panggilan, tanpa cache; dipanggil 2× saat start | Kode: `dashboard_service.py:613,619`, `finance_analytics_service.py:106` | **Tinggi** untuk dashboard; memburuk seiring data |
| 4 | Cold-start worker Passenger (import + auto-migrate 36 fase per worker) | Terukur: lonjakan 0,88–0,98 dtk sesekali; Kode: `passenger_wsgi.py`, `auto_migrate.py`, `init_db.py` | **Sedang–tinggi** untuk keluhan "kadang lama kadang cepat" |
| 5 | Kuota worker/CPU/koneksi MySQL shared hosting | Tidak ada di repo; pola lonjakan konsisten | **Sedang** — wajib cek panel hosting |
| 6 | JSON API tanpa gzip di lapisan aplikasi | Kode: tidak ada GZipMiddleware; statis terbukti gzip di LiteSpeed | Rendah–sedang, belum terverifikasi untuk respons login |
| 7 | Rate limit 60/mnt/IP berinteraksi dengan burst + IP bersama | Kode: `config.py:31` | Rendah–sedang; cek log 429 produksi |
| 8 | Indeks kurang: `audit_logs.created_at`, `receivable_payments.payment_date` | Model | Rendah saat ini, tumbuh seiring waktu |
| 9 | Font Google Fonts eksternal + logo PNG 170 KB | `index.html`, ukuran dist | Rendah |

---

## Rekomendasi Pemeriksaan & Tindakan Lanjutan (untuk dibahas — belum dieksekusi)

### Diperiksa dulu (murah, tanpa ubah kode)
1. Panel cPanel/LiteSpeed: jumlah worker & frekuensi recycle Passenger, waktu startup aplikasi, batas entry-process/CPU CloudLinux, dan log error/lambat pada jam keluhan.
2. Log produksi: hitung kemunculan **429** (rate limit) dan distribusi waktu respons endpoint `owner-summary`, `analytics-report`, `pos/bootstrap` bila tersedia di log.
3. Uji dari jaringan & HP yang sama dengan pengguna (bukan jaringan pengukur): catat waterfall browser — pisahkan waktu unduh JS vs parse/execute vs API pertama.
4. Uji satu endpoint terautentikasi dengan header `Accept-Encoding: gzip` memakai sesi owner resmi untuk memastikan JSON ikut terkompresi LiteSpeed atau tidak.

### Kandidat perbaikan frontend (setelah diskusi)
5. Code-splitting per route (`React.lazy` untuk grup halaman berat: Super Admin, Keuangan, POS/Wizard) + pisahkan chunk scanner/QR; target: JS awal < ±350 KB gzip.
6. Ringankan & jadwalkan ulang pre-warm: jalankan **setelah** dashboard tampil (mis. idle), urutkan prioritas (bootstrap POS & ringkasan dulu, sisanya menyusul), dan **hilangkan duplikat** — hasil pre-warm `owner-summary`/receivables dipakai ulang oleh dashboard (satu panggilan per sesi).

### Kandidat perbaikan backend (setelah diskusi)
7. Pisahkan jalur cepat dashboard (angka inti) dari wadah analytics (endpoint sekunder lazy di bawah lipatan), dan/atau cache in-process singkat per tenant untuk `owner-summary`/analytics; batasi jendela analytics dashboard dari `days=all` menjadi jendela wajar.
8. Pertimbangkan `GZipMiddleware` (atau pastikan LiteSpeed mengompresi JSON) dan indeks tambahan `audit_logs.created_at`, `receivable_payments.payment_date` lewat mekanisme migrasi idempoten project yang ada.

### Yang sebaiknya tidak disalahkan tanpa bukti lanjutan
- Jaringan dasar server dan kompresi aset statis terbukti cepat/benar; middleware keamanan tergolong ringan; tidak ditemukan polling berlebih di frontend.

---

*Catatan penutup: laporan ini sengaja tidak mengubah kode apa pun. Setiap rekomendasi di atas perlu dibahas dan diprioritaskan dulu (mis. mulai dari pengukuran login nyata + log hosting), baru dibuatkan task perbaikan terpisah.*

---

## TASK_130 — Tindak Lanjut Cold-Start & Rate Limit (13 Desember 2026)

Sudah dieksekusi pada TASK_127–129 dan TASK_130 (bukan lagi sekadar kandidat):

- **Bundle frontend:** lazy-load per rute + manualChunks (TASK_127) — muatan awal terukur turun ±622 KB → ±245 KB gzip.
- **Pre-warm & duplikasi:** pre-warm pasca-login ditunda ke waktu idle dan dibatasi 2 request paralel; `owner-summary`/receivables di-dedupe (in-flight + cache segar 45 dtk) (TASK_128).
- **Cache & indeks & gzip:** cache ringkasan per tenant TTL 20 dtk dengan invalidasi otomatis pasca-commit, indeks `ix_audit_logs_created_at`, dan `GZipMiddleware` JSON (TASK_129) — semuanya terverifikasi live di produksi.
- **Cold-start (TASK_130):** `run_safe_startup_migration()` kini memeriksa **sentinel kelengkapan skema** (12 tabel + 5 kolom + 2 indeks terakhir dari seluruh fase migrasi, hanya baca `information_schema`) sebelum jalur lama. Bila lengkap, migrasi penuh 36 fase dilewati dan hanya sinkron Super Admin yang berjalan; bila ada yang kurang, perilaku lama tetap berjalan persis (GET_LOCK MySQL → `init_db()` penuh → lepas lock). Setiap fase `_ensure_phase*` baru **wajib** menambahkan artefaknya ke daftar sentinel (`_SENTINEL_TABLES/_COLUMNS/_INDEXES` di `auto_migrate.py`), jika tidak fast-path dapat melewatkannya. Catatan: worker pertama sesudah deploy tetap membayar migrasi penuh bila skema memang berubah — fast-path menolong worker-worker berikutnya dan restart rutin tanpa perubahan skema.
- **Rate limit (TASK_130):** batas umum dinaikkan `60/minute` → **`180/minute`** per IP (`RATE_LIMIT_DEFAULT` di `config.py` + `.env.example`). Limit ketat per endpoint **tidak berubah** (auth 15–60/menit sesuai endpoint, lockout brute-force 5× gagal/15 menit di lapisan auth, voice AI 30/menit, rekonsiliasi SAK 10/menit, health & marketplace publik tetap 60/menit per endpoint, anti-bot UA/path tetap aktif). Tujuan: burst normal pengguna sah (buka dashboard ±13 request, lanjut halaman POS/keuangan) tidak mudah menyentuh 429, sementara scraping/abuse massal tetap terhenti jauh sebelum volume berbahaya. **Penting:** bila `.env` server produksi mengeset `RATE_LIMIT_DEFAULT` sendiri, nilai server itulah yang berlaku (deploy tidak menimpa `.env`) — wajib dicek.

### Yang masih perlu dilihat langsung di panel cPanel/LiteSpeed (belum bisa dari repo)
1. **Worker Passenger:** jumlah proses, interval recycle, dan timestamp startup di log LiteSpeed — korelasikan dengan lonjakan ±0,98 dtk pada pengukuran audit awal.
2. **Kuota CloudLinux:** batas entry-process, CPU, dan memori akun hosting; apakah CPU throttle aktif pada jam ramai.
3. **MySQL:** `max_connections` terpakai vs batas, slow query log (targetkan `owner-summary`, analytics, activity-log), dan pastikan `SHOW INDEX FROM audit_logs` menampilkan `ix_audit_logs_created_at` di produksi.
4. **Log 429:** hitung kemunculan HTTP 429 pada access log sebelum/sesudah TASK_130 untuk memastikan tidak ada lagi 429 palsu pada pengguna sah, dan tidak ada lonjakan abuse.
5. **Env server:** nilai `RATE_LIMIT_DEFAULT` dan `AUTO_MIGRATE_ON_STARTUP` pada `.env` produksi cPanel (sesuaikan dengan default baru: 180/minute, auto-migrate tetap hidup agar fase baru terdeteksi sentinel-nya).
