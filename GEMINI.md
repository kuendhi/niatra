# GEMINI.md — Master Rules & Autonomous Protocol (NIATRA)

## 1. Identitas Proyek & Workspace
- **Nama Aplikasi:** Niatra (SaaS POS, ERP, Marketplace 2 Lapis, & Akuntansi SAK Khusus Petani Ikan Koi).
- **Workspace Lokal:** `F:\xampp\htdocs\niatra` (XAMPP Windows).
- **Target Pengguna:** Petani ikan koi awam (UI wajib super simpel, mobile-first, tombol besar, bahasa sehari-hari, dibantu Asisten AI di backend).
- **Target Hosting:** Shared Hosting (cPanel/Plesk dengan Setup Python App + Static Frontend di `public_html`), auto-deploy via GitHub Actions.

## 2. Tech Stack & Struktur Folder (Gaya Laravel/CodeIgniter)
- **Frontend:** TypeScript + React (Vite) + Tailwind CSS -> build menjadi file statis (0 beban RAM server). Standar visual dikunci pada `docs\THEME_BIRU_KOLAM.md` (**Tema Biru Kolam Ikan**, font utama `Barlow`, & skala HP Ultra-Compact `360–767px`).
- **Backend:** Python 3.11+ (FastAPI + `a2wsgi` atau Flask native CloudLinux Passenger) + SQLAlchemy + Pydantic.
- **Database:** MySQL / MariaDB (XAMPP lokal -> Shared Hosting).
- **Struktur Direktori Wajib di `F:\xampp\htdocs\niatra`:**
  ```text
  F:\xampp\htdocs\niatra\
  ├── GEMINI.md                    # Master rules ini (jangan dihapus)
  ├── docs\
  │   ├── PROGRESS.md              # Log status modul selesai & daftar file aktif (Check & Balance)
  │   ├── THEME_BIRU_KOLAM.md      # Sumber kebenaran tunggal UI Tema Biru Kolam Ikan
  │   └── tasks\                   # Kumpulan TASK_01.md, TASK_02.md, dst.
  ├── backend\
  │   ├── app\
  │   │   ├── controllers\         # Route handlers (API Privat ERP & API Publik Marketplace terpisah)
  │   │   ├── services\            # Logika bisnis, Auto-Journal SAK, AI Agent Guardrails
  │   │   ├── models\              # SQLAlchemy ORM models
  │   │   ├── schemas\             # Pydantic request/response filter ketat
  │   │   └── middlewares\         # Auth, RBAC, Tenant Guard, Rate Limiter, Audit Log
  │   ├── passenger_wsgi.py        # Entry point Shared Hosting
  │   └── requirements.txt
  ├── frontend\
  │   └── src\
  │       ├── pages\
  │       ├── components\
  │       ├── services\
  │       ├── stores\
  │       └── types\
  └── .github\workflows\deploy.yml # Auto-deploy ke Shared Hosting
  ```

## 3. Standar Fitur Inti Niatra
- **Multi-Tenant & Hierarki:** `1 SaaS -> Banyak Tenant -> Banyak Cabang -> Banyak Kolam/Gudang`.
- **Operasional Koi & Jasa:** Katalog Koi (1 foto wajib, maks 4 foto opsional kompresi server-side WebP <150 KB + 1 link video YouTube/medsos lazy-load), POS Penjualan, Pengolahan Kolam, Pembelian & Stok Pakan, Sewa Kolam, Jasa Pembuatan Kolam, Jasa Karantina, Jasa Keeping, Absensi, & Penggajian.
- **Marketplace Privasi 2 Lapis:**
  - Lapis 1 (Tenant): `is_public_marketplace` (default `FALSE`).
  - Lapis 2 (Item/Jasa): `is_listed_online` (default `FALSE`).
  - Endpoint publik wajib mengunci: `tenant.is_public_marketplace = TRUE AND item.is_listed_online = TRUE AND item.status = 'TERSEDIA'`. Dilarang mengirim HPP/harga modal/data internal ke publik.
- **Akuntansi SAK Otomatis:** Semua nominal uang wajib `Decimal(18,2)` di Python dan `DECIMAL(18,2)` di MySQL (dilarang keras memakai `float`). Setiap transaksi memicu Auto-Journal Engine (Debit-Kredit seimbang otomatis ke Jurnal Umum, Buku Besar, Laba Rugi, Neraca, Arus Kas).

## 4. Standar Keamanan Bank-Grade & Anti-AI Hacking
- **Frontend Shield (Anti-Intip):** Nonaktifkan klik kanan, pintasan DevTools (`F12`, `Ctrl+Shift+I/J/C`, `Ctrl+U`), set `build.sourcemap = false`, dan aktifkan obfuscation pada build produksi Vite.
- **Autentikasi & Sesi:** Password wajib Argon2id. Access Token (JWT 15 menit) wajib di cookie `HttpOnly; Secure; SameSite=Strict` + Refresh Token Rotation + proteksi CSRF + RBAC ketat (`superadmin`, `owner`, `branch_admin`, `staff`).
- **Isolasi Tenant Mutlak (Anti-IDOR):** Semua query database wajib melewati base repository yang memaksa `WHERE tenant_id = session_tenant_id`. Dilarang mengambil `tenant_id` dari input request. Gunakan UUID/ULID sebagai public ID.
- **Anti-AI Recon & Scraping:** Terapkan adaptive rate limiting, strict security headers (`CSP`, `HSTS`, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`), dan siapkan hook Cloudflare Turnstile untuk login/publik.
- **Upload Aman & Audit Trail:** Validasi magic bytes (MIME asli), re-encode via Pillow ke WebP, acak nama file. Catat semua perubahan data keuangan ke tabel `audit_logs` (immutable: user, waktu, IP, before/after).
- **Keamanan Asisten AI Petani:** Agen AI backend dilarang mengeksekusi raw SQL. Wajib memakai whitelist function-calling tervalidasi Pydantic, lock `tenant_id` dari server, dan tombol konfirmasi eksplisit petani sebelum menyimpan transaksi.
- **Rahasia:** Dilarang hardcode password/API key/secret di kode. Wajib pakai `.env` (masuk `.gitignore`) dan GitHub Secrets.

## 5. Protokol Otonom Pembuatan & Eksekusi MD (Wajib Dipatuhi)
Setiap kali pengguna meminta melanjutkan proyek, menambah fitur, atau memperbaiki bug, jalankan siklus berikut secara otonom:

### Langkah A — Check & Balance (Zero-Regression)
1. Baca `docs\PROGRESS.md` dan daftar file di `docs\tasks\` serta kode existing di `backend\` dan `frontend\`.
2. Petakan tabel DB, endpoint API, dan komponen UI yang sudah aktif.
3. **Aturan Mutlak:** Dilarang menghapus, merusak, atau mengubah kontrak API/skema tabel fitur yang sudah berjalan di luar ruang lingkup task.

### Langkah B — Pembuatan / Penambahan `TASK_XX.md` Otonom
1. Jika belum ada `TASK_XX.md` untuk pekerjaan saat ini, buat file baru berurutan di `docs\tasks\TASK_XX_<nama_singkat>.md` (misal: `TASK_01_setup_base.md`, `TASK_02_auth_tenant.md`).
2. **Kapasitas Optimal & Hemat Token:** Padatkan maksimal 1–2 sub-modul yang saling berkaitan erat dalam satu `TASK_XX.md` agar tidak terjadi halusinasi. Jika permintaan besar, pecah otomatis menjadi beberapa `TASK_XX.md` berurutan dan eksekusi satu per satu.
3. Setiap `TASK_XX.md` wajib berisi:
   - `[Scope]` Target file yang dibuat/diubah.
   - `[Check & Balance]` File existing yang dicek dan tidak boleh rusak.
   - `[Implementasi]` Langkah teknis terukur (DB, Backend, Frontend, Security).
   - `[Verifikasi Lokal]` Checklist tes di XAMPP lokal.
   - `[Deploy]` Instruksi Git Push (hanya di akhir grup task).

### Langkah C — Eksekusi, Verifikasi XAMPP, & Update Progres
1. Kerjakan kode di `F:\xampp\htdocs\niatra` sesuai `TASK_XX.md`.
2. Lakukan uji mandiri di lingkungan XAMPP lokal (pastikan migrasi MySQL sukses, backend Python jalan tanpa error, build Vite sukses tanpa error TypeScript, dan cek isolasi `tenant_id`).
3. Perbarui `docs\PROGRESS.md` dengan ringkasan modul yang baru selesai, endpoint baru, dan tabel baru.

### Langkah D — Git Push (Hanya di Akhir Grup MD)
1. Jangan melakukan `git push` di setiap sub-langkah kecil.
2. Setelah seluruh checklist verifikasi lokal pada grup `TASK_XX.md` lulus 100%, jalankan `git status`, pastikan `.env` tidak ikut ter-track, lalu lakukan `git add .`, `git commit -m "feat(niatra): selesaikan TASK_XX - <ringkasan>"`, dan `git push origin main` agar GitHub Actions otomatis men-deploy ke Shared Hosting.

## 6. Arsitektur Modular Layanan, POS Sales-First & Custom RBAC
1. **Pembagian Layanan Modular (Core vs Add-On):**
   - **Paket Utama (Core — `core_erp`):** Manajemen Pelaporan Keuangan SAK, POS Sales-First (penjualan langsung HPP/HET/ongkir + jual Koi/produk), Penggudangan (otomatis & opsional), 1 Cabang Utama (*include*), dan Laporan Pajak (Switch PKP / Non-PKP).
   - **Add-On Berbayar (Feature-Flagged):** Multi-Cabang (`multi_branch` — cabang ke-2 dst.), Manajemen Kolam & Budidaya Koi (`pond_management`), Marketplace Publik (`public_marketplace`), dan AI Assistant Petani (`ai_assistant`).
2. **Alur POS Sales-First & Gudang Fallback:**
   - User dapat langsung menginput penjualan (item terjual, HPP, HET, tujuan, ongkir) tanpa wajib input gudang dulu; sistem otomatis membukukan pergerakan barang ke **Gudang Default (Fallback Warehouse)** dan langsung menjurnal ke SAK. Input stok gudang konvensional tetap didukung secara opsional.
3. **Custom RBAC Auto-Save per Vendor:**
   - Setiap vendor bebas membuat peran kustom (misal `Accounting`, `Seller`, `Admin Kolam`) dan mengatur akses per halaman serta izin khusus melihat HPP (`can_view_cost`) secara auto-save.
4. **Arsitektur Halaman Penuh (Page-First, Anti Tab/Modal Berlebihan):**
   - Untuk seluruh pengembangan fitur saat ini dan selanjutnya, setiap laporan, daftar operasional, maupun form input utama WAJIB dibuat sebagai **halaman terpisah (dedicated route & file halaman tersendiri)** agar ruang pengembangan per halaman maksimal dan rapi. DILARANG menumpuk banyak modul dalam tab atau memaksa form kompleks masuk ke dalam modal/Bottom-Sheet kecuali benar-benar terpaksa (konfirmasi singkat, preview QRIS/Struk).

## ATURAN ANTI-HANGING, HARD TIMEOUT & CLEANUP DAEMON
1. **Batas Waktu Keras (Hard Timeout 10–15 Menit):**
   - Setiap satu tahap verifikasi, pengujian, atau perintah terminal memiliki batas waktu **ideal maksimal 10 menit** dan **batas keras absolut 15 menit**.
   - Jika sebuah langkah/tool gagal, macet, atau tidak kunjung selesai mendekati 10 menit (maksimal 15 menit): **WAJIB OTOMATIS STOP / KILL proses tersebut**, DILARANG menunggu tanpa batas.
2. **Alternatif Otomatis (Zero-Blocking) Saat Uji Browser Gagal:**
   - Jika uji browser Chrome gagal karena `DevToolsActivePort` / Remote Debugging tidak aktif atau error lingkungan browser: **JANGAN berhenti menunggu pengguna menyalakan Remote Debugging secara manual**.
   - Segera beralih ke **alternatif otomatis tanpa blokir** (pilih yang tercepat):
     1. Verifikasi backend via script Python / `pytest` / `TestClient` (tanpa perlu daemon lama) dan verifikasi frontend via `npm run build` (`tsc` + Vite build) + cek bundle statis.
     2. Jika perlu uji halaman, gunakan pengecekan HTTP ringan sekali jalan (`curl` / Python `urllib` dengan timeout <= 15 detik), atau lewati uji UI interaktif Chrome dengan mencatatnya singkat di laporan akhir.
3. **Larangan Mutlak Meninggalkan Background Daemon Hidup:**
   - DILARANG membiarkan `uvicorn`, `vite`, atau server dev lainnya tetap berjalan di `Background Tasks` saat sesi berakhir atau saat meminta konfirmasi pengguna.
   - Setiap kali menyalakan server sementara untuk uji lokal, WAJIB bungkus dengan mekanisme `try ... finally` / cleanup eksplisit agar proses server selalu dimatikan kembali sebelum menyelesaikan task.


