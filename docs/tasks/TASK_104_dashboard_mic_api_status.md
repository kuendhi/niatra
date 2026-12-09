# TASK_104_DASHBOARD_MIC_API_STATUS — Tombol Mic Abu-Abu Saat API Belum Terisi + Catatan Singkat Ramah Petani di Dashboard + Auto-Deploy

## [Scope]
- Backend Service & Tests:
  - `backend/app/services/ai_recap_service.py`
  - `backend/tests/verify_task_104.py`
- Frontend Components:
  - `frontend/src/components/CircularRedMicButton.tsx`
  - `frontend/src/components/VoiceMicButton.tsx`
  - `frontend/src/components/dashboard/DailyWizardCard.tsx`
  - `frontend/src/components/dashboard/DashboardInvoiceSection.tsx`
  - `frontend/src/components/dashboard/VoiceSaleAgentModal.tsx`
  - `frontend/src/components/dashboard/VoiceIncomeAgentModal.tsx`
  - `frontend/src/components/dashboard/VoiceExpenseAgentModal.tsx`
  - `frontend/src/components/dashboard/VoiceQuickReceiptAgentModal.tsx`

## [Check & Balance]
- Memastikan seluruh wizard POS, Pemasukan, Pengeluaran, & Buat Kuitansi Cepat, API AI status terisolasi `tenant_id`, dan build produksi Vite tetap berjalan tanpa regresi.
- Kepatuhan Python 3.9 ketat (`Optional`, `List`, `Dict`, `Tuple`, nol union `|`) dan Tema Biru Kolam (`Barlow`, `#0A6EBD`, `#063A5E`, `#2EC5E6`, `#E6F4FB`, `#FFFFFF`, `#0B2A3F`).

## [Implementasi]
1. Menguatkan `resolve_tenant_ai_credentials` (`ai_recap_service.py`) agar API key berupa spasi kosong ditolak (`is_connected=False`) serta menyederhanakan pesan menjadi bahasa petani (*"Isi kunci API dulu di pengaturan agar fitur suara dan AI bisa dipakai."*).
2. Menambahkan properti `disabled` pada `CircularRedMicButton.tsx` sehingga saat API AI belum terisi/aktif, tombol *mic* di Dashboard (`DailyWizardCard.tsx` & `DashboardInvoiceSection.tsx`) berubah menjadi **abu-abu (nonaktif)** dan menampilkan catatan singkat di bawahnya: *"Isi kunci API dulu di pengaturan agar mic ini bisa dipakai."* dengan tautan langsung ke `/app/settings/integrations/ai` untuk peran yang berhak.
3. Merapikan alur penutupan modal suara (`VoiceMicButton.tsx` & 4 modal suara Dashboard) agar tombol **Simpan**, **Ulangi**, **Batal**, dan **Selesai & Tutup** langsung menghentikan perekaman, membatalkan *race* izin/timer menggantung, dan mengembalikan tampilan ke Dashboard secara bersih.

## [Verifikasi Lokal]
- Cek sintaks Python 3.9 AST (`BINOP_OR=0`) dan jalankan `backend/tests/verify_task_104.py` pada MariaDB sementara port `3307` (uji isolasi `tenant_id`, whitespace key rejection, & status AI aktif vs kosong).
- Jalankan `npm run build` di `frontend/` (`BUILD_EXIT=0`, `MAP_COUNT=0`, `HAS_VERSION=True`, `DAEMONS=0`).

## [Deploy]
- Perbarui `docs/PROGRESS.md`, pastikan `.env` tidak ikut ter-track dan tidak ada background daemon, lalu commit & `git push origin main`.
