# TASK_122S — Sinkron Online↔Lokal Realtime (Master dari Online) & Publish via GitHub Actions

## [Scope]
- `backend/scripts/sync_online_db_restore.py` (baru): mekanisme resmi menimpa DB lokal dengan dump master online secara aman (validasi dump → backup lokal otomatis → drop semua tabel target → impor dump → ringkasan tabel/baris).
- `docs/PROGRESS.md`: entri status TASK_122.
- File ini (`docs/tasks/TASK_122_sync_online_master_dan_publish_aksi.md`).

## [Check & Balance]
- Kode lokal sudah identik dengan `origin/main` (`git rev-list --left-right --count HEAD...origin/main` = `0 0` sebelum task ini) — tidak ada kontrak API/skema yang diubah oleh task ini.
- Produksi `https://nuhago.id/niatra` sehat sebelum task: `GET /api/v1/health` ok, `GET /api/health` database connected, `version.json` build `20261210072116-rvgga9la` (= kode TASK_121 terakhir).
- DB lokal `niatra_db` SEBELUM task: 50 tabel, 51.520 baris (didominasi `master_items` 50.519). Backup penuh dibuat dulu ke luar repo (mysqldump 14,02 MB) sebelum mekanisme timpa diuji.
- GitHub Actions (`.github/workflows/deploy.yml`) hanya men-deploy KODE via FTP (frontend `dist/` + `backend/` tanpa `.env`/`venv`). Ia TIDAK bisa menarik DB produksi turun ke lokal (sekret tidak dapat dibaca kembali, MySQL shared hosting umumnya localhost-only) — karena itu jalur DB-master-online adalah dump cPanel → restore lokal, bukan Actions.

## [Implementasi]
1. **Kode (dua arah, realtime ala Git):** lokal ↔ GitHub `origin/main` via `git fetch/pull/push`. Push ke `main` memicu GitHub Actions: build Vite (Node 20) → FTP deploy ke `nuhago.id/niatra` (cPanel) → sentuh `backend/tmp/restart.txt` (Passenger restart) → auto-migrate startup dengan MySQL Advisory Lock.
2. **Data (master = online):** export DB produksi dari cPanel (phpMyAdmin Export SQL atas `niatra_db`, atau SSH `mysqldump niatra_db`), letakkan `.sql` di lokal, lalu jalankan:
   `backend\venv\Scripts\python.exe backend\scripts\sync_online_db_restore.py --dump <file-online.sql> --confirm-overwrite`
   Script mewajibkan `--confirm-overwrite`, selalu membuat backup DB lokal ke `backend/tmp/niatra_local_backup_before_online_sync_<UTC>.sql` sebelum menimpa, memvalidasi isi dump (CREATE TABLE/INSERT), dan membaca semua parameter koneksi dari `backend/.env` (tanpa hardcode kredensial).
3. **Data online yang dapat diakses tanpa login** (sesuai desain privasi 2 lapis): `GET /api/public/marketplace/items` — per 2026-12-13 berisi 2 item publik dari store `Ai Lab Blitar`. HPP/data internal memang tidak pernah diekspos publik; dump DB penuh tetap dari cPanel.
4. **Batas jujur "realtime":** MySQL shared hosting tidak mendukung replikasi dua arah ke localhost; sinkronisasi terjadi per-peristiwa (dump→restore untuk data; commit→Actions untuk kode), bukan streaming realtime. DB lokal yang ditimpa master online akan menyimpang lagi begitu ada transaksi lokal/produksi baru sampai dump berikutnya.

## [Verifikasi Lokal]
- [x] Backup lokal penuh sebelum uji timpa: mysqldump 14,02 MB sukses.
- [x] Uji mekanisme restore end-to-end pada DB scratch `niatra_sync_scratch`: restore dump → 50 tabel, **TOTAL BARIS 51.520 = persis sumber**, lalu DB scratch di-drop (hanya `niatra`, `niatra_db` yang tersisa).
- [x] `verify_task_121.py` (test task terakhir: sinkron AI per-vendor Super Admin) lulus.
- [x] `npm run build` frontend sukses (`tsc -b && vite build`, `sourcemap:false`, `dist/version.json` terbit, `MAP_COUNT=0`).
- [x] Download data online publik terverifikasi: marketplace produksi = 2 item.

## [Deploy]
- Commit perubahan task ini (script + docs) → `git push origin main` → GitHub Actions build & FTP deploy otomatis.
- Bukti publish terverifikasi dari luar: `GET https://nuhago.id/niatra/version.json` berubah `build_id`/`built_at` dari build sebelumnya, dan `GET /api/v1/health` tetap `{"status":"ok",...}`.
- Langkah yang masih manual dari pemilik (tidak bisa oleh Actions/agent): export dump DB produksi di cPanel phpMyAdmin lalu jalankan perintah restore di atas bila ingin isi lokal persis sama dengan master online saat ini.
