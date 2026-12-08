# TASK_98B — Tombol Suara Besar di Wizard Penjualan Hari Ini & Dialog Agen AI Suara (Tanya 5 Data Wajib Saja, Auto-Save Saat Lengkap) + Auto-Deploy

## [Scope]
- `frontend/src/services/aiVoiceSaleService.ts` — DTO & klien API `getVoiceSaleStatus` (`GET /api/v1/wizard/voice-sale/status`) serta `submitVoiceSaleTurn` (`POST /api/v1/wizard/voice-sale/turn`).
- `frontend/src/components/VoiceMicButton.tsx` — Menambahkan prop opsional `hero`, `dataTestId`, dan `onListeningChange` untuk mode tombol mikrofon besar (`min-h-[52px]`, Tema Biru Kolam) dengan dukungan Android Native Speech Bridge & Web Speech API tanpa merusak seluruh pemanggil existing.
- `frontend/src/components/dashboard/VoiceSaleAgentModal.tsx` — Pop-up dialog agen AI suara Tema Biru Kolam: memeriksa sambungan API AI Pengaturan (arahan jelas ke `/app/settings/integrations/ai` bila belum terhubung), menampilkan status langsung **5 data wajib saja** (`Nama Pembeli`, `Nama Item`, `Jumlah Item`, `HPP`, `Harga Jual`), perekaman suara otomatis -> teks + opsi koreksi ketik cepat (`min-h-[46px]`), tanya balik singkat hanya untuk data wajib yang kurang hingga lengkap, auto-save saat 5 data lengkap, & kartu konfirmasi sukses beserta penyegaran dashboard.
- `frontend/src/components/dashboard/DailyWizardCard.tsx` & `frontend/src/pages/DashboardPage.tsx` — Menambahkan tombol suara menyolok **`Catat Pakai Suara AI`** (`min-h-[48px]`) tepat pada baris wizard **Ada Penjualan Hari Ini?** beserta callback `onSaleRecorded` untuk menyegarkan ringkasan dashboard secara langsung.

## [Check & Balance]
- Fitur manual **Mulai Catat ->** (`/app/wizard/sale`), **Buka Kasir Lengkap** (`/app/pos`), `VoiceMicButton` pada halaman lain, serta seluruh halaman Dashboard tetap utuh (zero regression).
- Seluruh elemen mengikuti **Tema Biru Kolam** (`Barlow`, `#0A6EBD`, `#063A5E`, `#2EC5E6`, `#E6F4FB`, `#FFFFFF`, `#0B2A3F`) tanpa hijau emerald/emas/neon/dark-mode.

## [Implementasi]
1. Membuat `aiVoiceSaleService.ts` untuk terhubung ke endpoint `TASK_98A`.
2. Memperluas `VoiceMicButton.tsx` dan membangun `VoiceSaleAgentModal.tsx` untuk dialog suara multi-giliran 5 field wajib & auto-save.
3. Memasang tombol suara besar pada kartu wizard Penjualan Hari Ini di `DailyWizardCard.tsx` dan menyambungkan refresh dashboard di `DashboardPage.tsx`.

## [Verifikasi Lokal]
- `cd F:\xampp\htdocs\niatra\frontend && npm run build` (`tsc -b && vite build`) -> `BUILD_EXIT=0`, `MAP_COUNT=0`, `HAS_VERSION=True`.
- Nol background daemon (`uvicorn`/`vite`).

## [Deploy]
- Memperbarui `docs/PROGRESS.md` (`TASK_98A` & `TASK_98B` `SELESAI (Auto-Deploy)`).
- Commit seluruh perubahan `TASK_98A`–`TASK_98B` dan `git push origin main`.
