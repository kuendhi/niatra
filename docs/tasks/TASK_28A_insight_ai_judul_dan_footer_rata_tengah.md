# TASK_28A — Persingkat Judul Card Jadi "Insight AI Harian" & Rapikan Footer Rata Tengah ("Niatra by AI Lab Blitar" + "Website: www.aplikasi.cv" + Link Legal) + Auto-Deploy

## [Scope]
- `frontend/src/components/dashboard/AiRecapDashboardCard.tsx`
- `frontend/src/components/PublicLegalFooter.tsx` (baru, helper komponen footer legal rata tengah bebas duplikasi)
- `frontend/src/pages/HomePage.tsx`
- `frontend/src/pages/LoginPage.tsx`
- `frontend/src/pages/MarketplacePage.tsx`
- `frontend/src/components/AppShell.tsx`
- `docs/PROGRESS.md`

## [Check & Balance]
- Tidak mengubah rute URL publik/terproteksi (`/`, `/login`, `/marketplace`, `/terms-and-conditions`, `/terms-of-service`, `/app/dashboard`, `/app/ai-recaps`), tidak mengubah kontrak API backend, logika accordion & kuota AI (`AiRecapDashboardCard.tsx`), maupun isolasi `tenant_id`.
- Tetap mempertahankan `data-testid="home-link-tc"`, `data-testid="home-link-tos"`, `data-testid="login-link-tc"`, `data-testid="login-link-tos"`, serta area sentuh ramah HP (`min-h-[44px]`).
- Mematuhi `docs/THEME_BIRU_KOLAM.md` (`Barlow`, `#063A5E`, `#0A6EBD`, `#0B2A3F`, `#E6F4FB`, `#FFFFFF`, bebas emerald/gold/dark-mode).

## [Implementasi]
1. **Persingkat Judul Card AI Dashboard (`AiRecapDashboardCard.tsx`):**
   - Mengubah heading `<h2>` dari `Insight AI Harian, Belanja Aman & Ekspansi` menjadi **`Insight AI Harian`** tanpa mengubah fungsi dua tombol/accordion insight di dalamnya.
2. **Komponen Footer Rata Tengah Ringkas (`PublicLegalFooter.tsx` + Pemasangan):**
   - Membuat komponen bersama `PublicLegalFooter` dengan tata letak rata tengah (`flex flex-col items-center justify-center text-center`) dan dua varian (`card` untuk halaman publik & `inline` untuk footer non-print di `AppShell.tsx`).
   - Menampilkan **`Ketentuan Resmi & Dukungan Niatra`**, identitas **`Niatra by AI Lab Blitar`** • **`Website:` [`www.aplikasi.cv`](https://www.aplikasi.cv)** (`target="_blank" rel="noopener noreferrer"`), serta **`Terms & Conditions`** dan **`Terms of Service`** sebagai tautan `<Link>` bersih tanpa kotak/border tombol tebal (`min-h-[44px]` tetap terjaga).
   - Mengganti blok footer lama pada `HomePage.tsx`, `LoginPage.tsx`, `MarketplacePage.tsx`, dan `AppShell.tsx` dengan `<PublicLegalFooter />`.

## [Verifikasi Lokal]
- Jalankan `npm run build` (`tsc -b && vite build`) di `frontend/` hingga bebas error TypeScript, `MAP_COUNT=0` (`sourcemap: false`), dan `dist/version.json` terbentuk.
- Pastikan tidak ada daemon background berjalan via `manage_task`.

## [Deploy]
- Perbarui `docs/PROGRESS.md`, jalankan `git status` (pastikan `.env` tidak ikut ter-track), lalu `git add .`, `git commit -m "refactor(ui): shorten daily AI insight card title to Insight AI Harian and center compact footer with Niatra by AI Lab Blitar and www.aplikasi.cv (TASK_28A)"`, dan `git push origin main`.
