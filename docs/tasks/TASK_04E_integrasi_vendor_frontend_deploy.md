# TASK_04E — Frontend Tab 6 Integrasi (AI LLM, Email, Payment & WA Gateway) & Auto-Deploy

## [Scope]
File yang dibuat / diubah:
- `frontend/src/types/niatra.ts` — Kontrak TypeScript untuk Integrasi (`AiProviderItem`, `EmailSettingItem`, `PaymentGatewayItem`, `WhatsappGatewayItem`, `IntegrationTestResult`).
- `frontend/src/components/settings/IntegrationsTab.tsx` — Tab ke-6 pada `/app/settings` dengan 4 sub-pill horizontal (`30px`, `.no-scrollbar`) dan kontrol akses khusus `owner`.
- `frontend/src/components/settings/integrations/` — Sub-panel modular:
  - `AiIntegrationsPanel.tsx` (6 LLM multi-provider, model edit, password show/hide, Aktif/Utama, Simpan & Tes Koneksi + latensi ms)
  - `EmailIntegrationPanel.tsx` (SMTP 2 kolom Host/Port, TLS/SSL/None, Username/Pass, Pengirim, Uji Kirim Email)
  - `PaymentGatewaysPanel.tsx` (Midtrans, Xendit, Duitku, Tripay: Sandbox/Production, Keys masked, URL Callback siap salin, Aktif/Utama, Simpan & Tes)
  - `WhatsappGatewaysPanel.tsx` (Fonnte, Wablas, Starsender: Token/Secret/Base URL/Pengirim, Aktif/Utama, Simpan & Panel Uji Kirim WA)
- `frontend/src/pages/TenantSettingsPage.tsx` — Tambah tab ke-6 `Integrasi` di bar tab horizontal sticky tanpa merusak 5 tab existing.
- `docs/PROGRESS.md` — Tandai `TASK_04D` dan `TASK_04E` selesai.

## [Check & Balance]
- Seluruh 5 tab existing di `TenantSettingsPage.tsx` tetap berfungsi penuh (zero-regression).
- Tema Biru Kolam Ikan (sukses = BIRU `#0A6EBD` / `--aqua-soft`), font `Barlow`, dan skala HP Ultra-Compact (`8px` padding, `6px` gap).

## [Verifikasi Lokal & Deploy]
- `npm run build` di `frontend/` -> `0` error TypeScript, `0` file `.map`.
- Tes browser (`375x812` & `1280x800`) pada Tab Integrasi dan keempat sub-tab (simpan + klik tombol Tester).
- Update `docs/PROGRESS.md`, lalu `git add .`, `git commit -m "feat(niatra): vendor integrations for multi-llm, smtp, id payment & wa gateways with testers (TASK_04D-E)"`, dan `git push origin main`.
