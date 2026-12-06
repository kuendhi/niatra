# TASK_18A — Halaman Publik Terms & Conditions dan Terms of Service (Tanpa Login, Siap Google Play Store) + Tautan Footer/Login + Auto-Deploy

## [Scope]
- `frontend/src/pages/LegalDocumentPage.tsx` — Halaman publik statis bebas autentikasi untuk `/terms-and-conditions` dan `/terms-of-service` dengan navigator silang mulus, standar Tema Biru Kolam (`min-h-[44px]`), transparansi izin Google Play Store (Mikrofon/Input Suara, Lokasi/GPS, Kamera & Galeri Media, Penyimpanan Lokal Offline), kebijakan penghapusan akun/data, serta identitas & kontak dukungan resmi (`Andi Setiawan`, `AI Lab Blitar / Abadi Innovation Lab Blitar`, `Jalan Abadi RT 3 RW 8 Dusun Kuwut, Desa Kemloko, Kabupaten Blitar 66181`, Email `quendhi@gmail.com`, WhatsApp `085646555212` / `https://wa.me/6285646555212`).
- `frontend/src/App.tsx` — Pendaftaran rute publik terbuka `/terms-and-conditions` dan `/terms-of-service` di luar `<ProtectedRoute>`.
- `frontend/src/pages/LoginPage.tsx`, `frontend/src/pages/HomePage.tsx`, `frontend/src/pages/MarketplacePage.tsx`, & `frontend/src/components/AppShell.tsx` — Pemasangan tautan legal publik ramah sentuh (`min-h-[44px]`) sebelum login maupun di dalam aplikasi.
- `docs/PROGRESS.md` — Pencatatan `TASK_18A` selesai beserta daftar file aktif.

## [Check & Balance]
- Memastikan halaman legal tidak memanggil endpoint privat tenant maupun membocorkan data internal apa pun.
- Menjaga alur login (`LoginPage.tsx`), marketplace publik (`MarketplacePage.tsx`), serta navigasi sidebar/bottom-nav (`AppShell.tsx`) tidak mengalami regresi.

## [Verifikasi Lokal & Deploy]
- `npm run build` (`tsc -b && vite build`) di `frontend/` lulus 0 error, `MAP_COUNT=0`, `dist/version.json` terbarui.
- 0 proses daemon latar belakang aktif.
- Commit & push ke `origin main` untuk auto-deploy.
