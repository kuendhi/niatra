# TASK_12E — Log Rekap AI Ber-Accordion per Hari & per Item Log (Tampil Judul Saja saat Tertutup) + Aturan Kesederhanaan Petani

## [Scope]
- `frontend/src/pages/AiRecapLogPage.tsx`:
  - Kelompokkan riwayat log rekap AI berdasarkan `recap_date` terurut hari terbaru di atas.
  - Accordion 2 lapis (keduanya tertutup default):
    1. **Accordion per Hari:** saat tertutup tampil judul hari + lencana jumlah log.
    2. **Accordion per Item Log:** saat tertutup tampil **judul log-nya saja** (`Rekap Kegiatan Harian — Ke-X` atau `Belanja Aman & Ekspansi — Ke-X`); rincian insight, batas belanja, strategi, saran petani, & tombol **Cetak Kertas A4** baru tampil saat diketuk.
  - Pertahankan tombol insight terpisah hemat token, filter jenis (`Semua`, `Rekap Harian`, `Belanja & Ekspansi`), area sentuh minimum `42px–50px`, dan auto-buka hasil baru saat generate dari halaman ini.
- `docs/PROGRESS.md`:
  - Tambahkan pedoman permanen **Aturan Kesederhanaan Petani (`Petani Simple First`)** dan tandai `TASK_12E` selesai.

## [Verifikasi Lokal]
- `npx tsc --noEmit` & `npm run build` di `frontend/` (`MAP_COUNT=0`, `dist/version.json`).
- Nol background daemon aktif.

## [Deploy]
- Git commit & `git push origin main`.
