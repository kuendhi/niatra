# TASK_18B — Footer Card Kecil Rata Tengah di Landing Page ("Ketentuan Resmi & Dukungan Niatra") + Perbaikan Identitas & Website `www.aplikasi.cv` + Auto-Deploy

## [Scope]
- `frontend/src/pages/HomePage.tsx` (plus penyelarasan di `frontend/src/pages/LoginPage.tsx` & `frontend/src/pages/MarketplacePage.tsx`) — Card footer kecil rata tengah (`mx-auto w-full max-w-xl text-center items-center justify-center`) dengan judul **`Ketentuan Resmi & Dukungan Niatra`**, identitas **`Dikembangkan oleh AI Lab Blitar / Abadi Innovation Lab Blitar • Support: quendhi@gmail.com • Website: www.aplikasi.cv`** (tautan aman `mailto:quendhi@gmail.com` & `https://www.aplikasi.cv`), serta dua tautan publik **`Terms & Conditions`** (`/terms-and-conditions`) dan **`Terms of Service`** (`/terms-of-service`) berukuran sentuh `min-h-[44px]`.
- `frontend/src/pages/LegalDocumentPage.tsx` — Menambahkan **`Website: www.aplikasi.cv`** (`https://www.aplikasi.cv`) pada kartu identitas resmi & footer kontak di halaman Terms & Conditions maupun Terms of Service.
- `docs/PROGRESS.md` — Pencatatan penyelesaian `TASK_18B`.

## [Verifikasi Lokal & Deploy]
- `npm run build` (`tsc -b && vite build`) lulus 0 error, `MAP_COUNT=0`, `dist/version.json` terbarui.
- 0 proses daemon latar belakang aktif.
- Commit & push ke `origin main` untuk auto-deploy.
