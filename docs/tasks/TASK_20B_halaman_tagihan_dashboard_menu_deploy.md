# TASK_20B — Halaman Tagihan Pelanggan (Cetak A4 & Thermal, Kirim WA), Indikator & Wizard di Dashboard, Menu Utama + Floating Menu + Auto-Deploy

## [Scope]
- `frontend/src/services/invoiceService.ts` — Layanan klien `/api/v1/invoices/*`, cache offline fallback, kalkulasi & formatter pesan WhatsApp resmi (`buildInvoiceWhatsappUrl`), serta builder struk thermal Bluetooth Android (`buildInvoiceThermalReceiptPayload`).
- `frontend/src/components/invoices/InvoiceA4PrintModal.tsx` — Preview & cetak Invoice A4 ber-Kop Vendor/Outlet lengkap QR kode nomor tagihan, Terbilang Rupiah, sumber stok/aset, status lunas/belum lunas, serta mode Thermal `58mm`/`80mm` (Android bridge & browser print).
- `frontend/src/pages/finance/CustomerInvoicesPage.tsx` — Halaman penuh `/app/invoices`: auto-member (`SmartCustomerNameInput` + `GpsAddressCaptureButton`), pilihan Satu Kali / Rutin (`weekly`/`monthly`/`quarterly`/`semi_annual`/`annual`/`custom`), multi-baris item barang/jasa dengan deteksi stok `>= 2` karakter (`SmartItemNameInput`), catatan suara (`VoiceMicButton`), tombol proses tagihan rutin jatuh tempo, modal pelunasan bertahap -> lunas selesai, serta daftar riwayat **accordion per hari** & **accordion per item tagihan** (tertutup default).
- `frontend/src/components/dashboard/DashboardInvoiceSection.tsx`, `frontend/src/pages/DashboardPage.tsx`, & `frontend/src/components/dashboard/DailyWizardCard.tsx` — Pemicu otomatis tagihan rutin tanpa cron saat buka Dashboard, 5 kartu indikator tagihan (rutin aktif, jumlah, total nominal, sudah lunas/selesai, belum lunas), Wizard Tagihan Cepat 3 langkah di Dashboard, serta pintasan menu.
- `frontend/src/App.tsx`, `frontend/src/components/AppShell.tsx`, `frontend/src/components/MobileBottomNavModal.tsx`, & `frontend/src/pages/settings/SettingsHubPage.tsx` — Rute `/app/invoices`, menu **Tagihan** di Sidebar PC, Grid 5 Kolom Mobile, Hub Pengaturan, dan **Menu Melayang Cepat (*Floating Quick Menu*)** di HP & PC.
- `docs/PROGRESS.md`.

## [Verifikasi Lokal & Deploy]
- `npm run build` (`tsc -b && vite build`) lulus 0 error, `MAP_COUNT=0`, `dist/version.json` tersedia.
- 0 proses daemon latar belakang aktif.
- Commit & push ke `origin main` untuk auto-deploy.
