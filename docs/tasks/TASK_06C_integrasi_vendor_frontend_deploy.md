# TASK_06C — Frontend 4 Halaman Terpisah Integrasi Vendor (AI, Email, Payment, WA) & Auto-Deploy

## [Scope]
- `frontend/src/services/integrationService.ts` (service TypeScript ketat untuk AI, Email SMTP, Payment Gateway, & WhatsApp Gateway).
- `frontend/src/pages/settings/integrations/IntegrationAiPage.tsx` (`/app/settings/integrations/ai`).
- `frontend/src/pages/settings/integrations/IntegrationEmailPage.tsx` (`/app/settings/integrations/email`).
- `frontend/src/pages/settings/integrations/IntegrationPaymentPage.tsx` (`/app/settings/integrations/payment`).
- `frontend/src/pages/settings/integrations/IntegrationWhatsappPage.tsx` (`/app/settings/integrations/whatsapp`).
- `frontend/src/components/settings/integrations/IntegrationShared.tsx` (dukungan opsional latensi `ms` pada `TestStatusBadge`).
- `frontend/src/App.tsx` & `frontend/src/components/AppShell.tsx` (routing 4 halaman integrasi + tautan Sidebar PC khusus Owner).
- `docs/PROGRESS.md` (status selesai `TASK_06A`, `TASK_06B`, `TASK_06C` & daftar file aktif).

## [Check & Balance]
- Endpoint backend dari `TASK_06A` (`/api/v1/settings/integrations/{ai,email,payment,whatsapp}`) tidak diubah.
- Komponen `SettingsPageHeader` & `SettingsFeedbackBanner` dari `TASK_06B` digunakan ulang secara konsisten.
- 10 halaman Pengaturan lainnya (`TASK_06B`), `SettingsHubPage`, POS, Keuangan SAK, Katalog Koi, Marketplace, & Super Admin tidak boleh terganggu.

## [Implementasi]
1. **Service `integrationService.ts`:** Bungkus `getAiProviders`, `saveAiProvider`, `testAiProvider`, `getEmailSettings`, `saveEmailSettings`, `testEmailSettings`, `getPaymentGateways`, `savePaymentGateway`, `testPaymentGateway`, `getWhatsappGateways`, `saveWhatsappGateway`, `testWhatsappGateway` memakai `apiRequest`.
2. **4 Halaman Penuh Page-First (`owner` only dengan kartu info ringkas jika diakses non-owner):**
   - `IntegrationAiPage.tsx`: Grid 1 kolom HP / 2 kolom PC untuk 6 LLM preset, edit Nama Model, API Key masked show/hide, status badge (`Utama` `#063A5E`, `Aktif`/`Berhasil` `#0A6EBD` + latensi ms, `Gagal` `#EF4444` + pesan), Aktifkan, Jadikan Utama, Simpan (`42px`), Tes Koneksi AI (`42px`).
   - `IntegrationEmailPage.tsx`: Form SMTP (Host + Port 2 kolom, Enkripsi TLS/SSL/None, Username, Password masked, Nama & Email Pengirim, Aktifkan, Simpan `42px`) + kartu Uji Kirim Email di bawahnya.
   - `IntegrationPaymentPage.tsx`: Grid 1 kolom HP / 2 kolom PC untuk Midtrans, Xendit, Duitku, Tripay (Sandbox/Production, Merchant Code, Server/Client/Webhook Secret masked, URL Callback read-only + tombol Salin bertoast biru kolam, Aktif/Utama, Simpan `42px`, Tes Koneksi `42px`).
   - `IntegrationWhatsappPage.tsx`: Grid 1 kolom HP / 2 kolom PC untuk Fonnte, Wablas (+ Secret Key & Base URL), Starsender (API Token masked, Nomor Pengirim, Aktif/Utama, Simpan `42px`, dan Uji Kirim WA `42px`).
3. **Navigasi & Tema:** Daftarkan 4 rute di `App.tsx`, tambahkan link Integrasi pada submenu Sidebar PC `Pengaturan` khusus `owner` di `AppShell.tsx`, pastikan font `Barlow`, Tema Biru Kolam, skala HP ultra-compact (`padding 8px`, `gap 6px`, tombol utama `42–44px`), dan nol warna hijau/emas/neon/gelap.

## [Verifikasi Lokal]
- `tsc --noEmit` & `npm run build` (`sourcemap: false`) lulus tanpa error.
- Uji browser lokal XAMPP pada `375x812` dan `1280x800`: buka `/app/settings/integrations/{ai,email,payment,whatsapp}`, cek default model AI, uji simpan + masking pasca-reload, uji tombol Tester tanpa error 500, cek guard non-owner / Sidebar PC, & pastikan 0 horizontal overflow / console error.

## [Deploy]
- Bersihkan tenant uji & matikan server dev lokal.
- Perbarui `docs/PROGRESS.md` lalu jalankan `git status`, `git add .`, `git commit`, dan `git push origin main`.
