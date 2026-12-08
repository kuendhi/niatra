# TASK_98C — Tombol Bulat Merah "MIC" (Aksen Modern/Realistik) di Sisi Kanan Baris Wizard & Auto-Rekam Saat Modal Terbuka (Bila API LLM Sudah Terisi) + Auto-Deploy

## [Scope]
- `frontend/src/components/VoiceMicButton.tsx`:
  - Ekstraksi `startListening` dari `handleToggle` serta penambahan prop opsional `autoStartSignal?: number` yang memicu start mikrofon otomatis **satu kali** setiap kali sinyal dinaikkan (hanya saat `!disabled && !isListening`), tanpa mengulang loop bila izin ditolak.
- `frontend/src/components/dashboard/VoiceSaleAgentModal.tsx`:
  - Penambahan prop opsional `initialAiStatus?: VoiceSaleStatusResponseDto | null` hasil pra-cek dari kartu wizard agar status koneksi AI langsung terbaca begitu modal terbuka (menjaga kedekatan gestur klik untuk izin mikrofon), tetap disinkronkan di latar belakang lewat `getVoiceSaleStatus(user?.branch_id)`.
  - Saat modal terbuka dan `aiStatus.is_connected === true` serta belum `savedResult`, memicu `micAutoStartSignal` satu kali agar perekaman suara langsung aktif otomatis (`auto-record`), sementara tombol Stop & koreksi teks tetap tersedia.
  - Saat API LLM belum terisi (`is_connected === false`), tidak menyalakan mikrofon dan menampilkan panduan jelas beserta tautan langsung ke `/app/settings/integrations/ai` atau `/app/wizard/sale`.
- `frontend/src/components/dashboard/DailyWizardCard.tsx`:
  - Pra-cek `getVoiceSaleStatus(user?.branch_id)` saat kartu `canSale` dimuat (tanpa membocorkan API key).
  - Mengganti banner lebar *"Catat Pakai Suara AI"* dengan **tombol bulat merah `MIC`** (`data-testid="wizard-btn-voice-sale"`, `h-[54px] w-[54px] rounded-full`) di sisi kanan baris **Ada Penjualan Hari Ini?** memakai gradien merah modern/realistik + kilau spekular atas + bayangan taktil halus & halo merah lembut, menjaga kartu wizard tetap ringkas dan Tema Biru Kolam tetap konsisten.

## [Check & Balance]
- Endpoint backend `GET /api/v1/wizard/voice-sale/status` & `POST /api/v1/wizard/voice-sale/turn` (`TASK_98A`) tidak diubah dan tetap menjaga isolasi `tenant_id`, 5 data wajib saja, Anti-Rugi 2%, dan Auto-Journal SAK.
- Alur wizard manual (`Mulai Catat ->` ke `/app/wizard/sale`, `Buka Kasir Lengkap` ke `/app/pos`) dan kartu **Mau Catat Pengeluaran?** tetap utuh.

## [Verifikasi Lokal]
- `Set-Location F:\xampp\htdocs\niatra\frontend; npm run build`: lulus (`BUILD_EXIT=0`, `MAP_COUNT=0`, `HAS_VERSION=True`, `492 modules transformed`, built in `8.07s`).
- `manage_task(list)`: nol background daemon (`uvicorn`/`vite`) aktif.

## [Deploy]
- Commit dan push ke `origin/main` untuk memicu auto-deploy ke cPanel via GitHub Actions.
