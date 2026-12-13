# TASK_131_AUDIT_ULANG_TA127_130 — Cek Ulang TA127–130 + Perbaikan Dua Bug Nyata

## [Scope]
- Laporan: `docs/AUDIT_ULANG_TA127_130.md` (status per task, temuan berisiko, rekomendasi).
- Perbaikan F1 (frontend): `frontend/src/App.tsx` — `CriticalChunkPrefetcher` memuat chunk inti offline (POS, 3 Wizard, Kuitansi/Invoice) saat idle setelah sesi siap & online.
- Perbaikan F2 (frontend): `frontend/src/utils/localOfflineStore.ts` — guard tenant aktif pada awal `executeWarmJobs` membatalkan pre-warm tertunda bila akun sudah berganti.

## [Check & Balance]
- Diff-route TA127 terverifikasi: 72 path identik sebelum/sesudah; jalur WebView Android (`LOAD_DEFAULT` online, `LOAD_CACHE_ELSE_NETWORK` offline, pembersihan cache HTTP tiap build baru oleh `WebVersionSyncManager`) menjadi dasar temuan F1.
- Cache TA129 diuji untuk jalur delete/update (belum tercakup verify129): invalidasi bekerja tanpa error detached-instance.
- Perbaikan tidak mengubah endpoint, kontrak API, kunci cache, atau perilaku online selain prefetch idle tambahan & guard tenant.

## [Verifikasi Lokal]
- [x] `verify_task_129.py` → `ALL_PASS`; `verify_task_130.py` → `ALL_PASS`; union-type Python 3.10+ = 0.
- [x] `npm run build` → lulus 100%, `MAP_COUNT=0`, `dist/version.json` baru.
- [x] Uji ad-hoc SQLite delete/update invalidasi cache: lulus (segar pasca-commit, tanpa error).
- [x] Nol daemon `uvicorn`/`vite`; tidak ada perubahan `.py` pada perbaikan F1/F2 (frontend saja).

## [Deploy]
- `git add .` → commit `fix(audit-131): prefetch critical lazy chunks for offline and guard deferred warm-up tenant switch (TASK_131)` → `git push origin main` (GitHub Actions auto-deploy).
