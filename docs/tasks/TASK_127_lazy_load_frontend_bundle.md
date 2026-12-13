# TASK_127_LAZY_LOAD_FRONTEND_BUNDLE — Lazy-Loading Halaman & Chunking Vite

## [Scope]
- `frontend/src/App.tsx`: 62 dari 66 halaman diubah menjadi `React.lazy` per rute; Home/Login/Dashboard/404 tetap eager. `Suspense` fallback skeleton + error boundary tombol muat ulang.
- `frontend/vite.config.ts`: `manualChunks` vendor-react & vendor-barcode.
- Docs: file ini, entri `docs/PROGRESS.md`, dan laporan audit TASK_126 (`docs/LAPORAN_AUDIT_LOADING_ONLINE.md`, dibuat pada mode cek-saja tanpa commit — kini ikut ter-commit oleh `git add .` task ini).

## [Check & Balance]
- Seluruh 66 import halaman terverifikasi named-export cocok dengan file sumber; tidak ada rute yang dihapus/diubah path-nya, guard `ProtectedRoute` (role + add-on) tetap membungkus rute lazy dengan persis seperti sebelumnya.
- Dua halaman ber-props wajib/pilihan (`LegalDocumentPage` dengan `initialDoc`, `RecurringScheduleFormPage` dengan `fixedType`) memakai `lazy()` eksplisit agar tipe props terjaga (percobaan helper generik gagal di kedua halaman ini saat `tsc` — diperbaiki, bukan workaround runtime).
- `sourcemap: false`, terser, proteksi frontend, dan konfigurasi `.htaccess`/cache tidak diubah.

## [Implementasi]
1. `App.tsx`: helper `lazyNamedPage(factory, pick)` untuk halaman tanpa props; template route identik. Fallback muat chunk: layar Biru Kolam dengan `CardLoadingSkeleton` ("Memuat halaman..."). Gagal muat chunk (mis. aset deploy berganti saat sesi lama terbuka) ditangkap `ChunkErrorBoundary` dengan tombol **Muat Ulang Halaman** `min-h-[48px]` yang memuat ulang aplikasi.
2. `vite.config.ts`: `manualChunks: { vendor-react: [react, react-dom, react-router-dom], vendor-barcode: [@zxing/browser, @zxing/library, qrcode] }` — library scanner/QR kini chunk tersendiri yang hanya terunduh saat halaman pemakai scanner dibuka.

## Hasil Ukuran (build lokal, sebelum → sesudah)
| Air | Sebelum | Sesudah |
|---|---|---|
| Entry `index-*.js` | 2.064 KB mentah / 491 KB gzip | **775 KB mentah / 210 KB gzip** |
| Chunk scanner | menyatu di entry (esm 445 KB) | `vendor-barcode` 481 KB / 126 KB gzip, lazy |
| Jumlah chunk JS | 2 | **86** (per halaman + vendor) |
| Estimasi awal (entry+vendor-react+css gzip) | ±622 KB | **±245 KB** |

## [Verifikasi Lokal]
- [x] `npm run build` di `frontend/`: `tsc -b && vite build` lulus 100% (setelah perbaikan tipe 2 halaman ber-props), `MAP_COUNT=0` (`sourcemap: false` tetap), chunk per halaman terbit rapi, `dist/version.json` baru.
- [x] Tidak ada daemon `uvicorn`/`vite` tertinggal (port 8000/5173 bebas; tidak ada dev server yang dijalankan).
- [x] Tidak ada file `.py` yang diubah pada task ini (aturan Python 3.9 & Decimal tidak terpicu).

## [Deploy]
- `git add .` → commit `perf(frontend-lazy): apply route/page lazy-loading and chunking to reduce initial bundle load on mobile (TASK_127)` → `git push origin main` (GitHub Actions auto-deploy ke cPanel). Catatan: sesi lama yang sedang terbuka saat deploy akan diarahkan boundary muat-ulang bila chunk-nya sudah tidak ada.
