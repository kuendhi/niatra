# TASK_19A — Jadikan `logo_tr_kecil.png` sebagai Ikon Utama Aplikasi (Web & Android Kotlin) + Animasi Logo untuk Loading & Indikator Proses + Auto-Deploy

## [Scope]
- `frontend/src/assets/logo-niatra.png` & `frontend/public/logo_tr_kecil.png` — Salinan aset logo resmi dari sumber `C:\Users\SERVER-MIDA-I\OneDrive\Design\Website\Niatra\bahan\logo_tr_kecil.png` agar terbundel penuh untuk produksi & mode offline.
- `frontend/index.html` — Pengaturan favicon & `apple-touch-icon` memakai `%BASE_URL%logo_tr_kecil.png`.
- `frontend/src/index.css` — Penambahan `@keyframes niatraLogoFloat` & `niatraLogoRing` (GPU-friendly + dukungan `prefers-reduced-motion: reduce`).
- `frontend/src/components/NiatraLogoLoader.tsx` — Komponen reusable `NiatraBrandMark` & `NiatraLogoLoader` (`xs`/`sm`/`md`/`lg`).
- `frontend/src/components/CardLoadingSkeleton.tsx`, `frontend/src/components/ProtectedRoute.tsx`, `frontend/src/components/AppShell.tsx`, `frontend/src/pages/HomePage.tsx`, `frontend/src/pages/LoginPage.tsx`, `frontend/src/pages/MarketplacePage.tsx`, `frontend/src/pages/LegalDocumentPage.tsx`, & `frontend/src/pages/SyncQueuePage.tsx` — Pemasangan ikon utama Niatra & indikator proses/loading berlogo animasi.
- `docs/PROGRESS.md` — Pencatatan penyelesaian `TASK_19A`.

## [Check & Balance]
- Memeriksa tidak adanya folder proyek native Android Kotlin di dalam workspace `F:\xampp\htdocs\niatra` (`C:\Users\SERVER-MIDA-I\AndroidStudioProjects\niatra` berada di luar workspace repo).
- Tidak mengubah kontrak API backend, skema DB, alur akuntansi SAK, maupun isolasi `tenant_id`.

## [Verifikasi Lokal & Deploy]
- `npm run build` (`tsc -b && vite build`) lulus 0 error, `MAP_COUNT=0`, `dist/version.json` & `dist/logo_tr_kecil.png` tersedia, dan `<link rel="icon">` di `dist/index.html` menunjuk ke `/niatra/logo_tr_kecil.png`.
- 0 proses daemon latar belakang aktif.
- Commit & push ke `origin main` untuk auto-deploy.
