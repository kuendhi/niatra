# TASK_71A — Smoke-Test & Verifikasi Deploy Mode Usaha, Add-On & Paket di Lingkungan Online

## [Scope]
- `backend/tests/verify_task_71a.py`: suite smoke-test terpadu pasca `TASK_59A` & `TASK_67A–70A` untuk memverifikasi:
  - Kesiapan artefak produksi `frontend/dist/` (`version.json`, `.htaccess` SPA fallback, `index.html`, `0` file `*.map` / `sourcemap: false`, tanpa URL localhost).
  - Kesehatan layanan (`GET /api/v1/health`), proteksi autentikasi (`401` anonim), RBAC (`superadmin` vs `owner` vs `staff` `403`), serta kunci anti-IDOR `tenant_id`.
  - Konsistensi paket & katalog add-on (`GET /api/superadmin/packages`, `Decimal(18,2)` pricing, `POST /api/superadmin/tenants/{id}/apply-package`).
  - Sinkronisasi seluruh 5 Mode Usaha (`koi_farm`, `nila_farm`, `palawija_farm`, `grocery_store`, `general`) terhadap `/api/v1/settings/addons` (`is_relevant_for_mode`, `is_effectively_active`), `/api/v1/addons/registry` (`pond_cultivation` vs `land_orchard`), & `/api/v1/settings/rbac/roles` (`addon_active`), serta pembuatan vendor baru `grocery_store` dengan paket `TANI_BUDIDAYA`.
- Live remote smoke-test read-only terhadap `https://nuhago.id/niatra/version.json` dan `https://nuhago.id/niatra/api/v1/health`.

## [Verifikasi Lokal & Online]
- AST Python 3.9 (`PY39_UNION_BAD=0 []`) & `py_compile`: Lulus.
- `backend/tests/verify_task_71a.py`: Lulus 100%.
- Remote `https://nuhago.id/niatra/version.json`: Tersedia (`build_id: 20261207110632-zofva4zy`, `built_at: 2026-12-07T11:06:32.312Z`).
- Remote `https://nuhago.id/niatra/api/v1/health`: `{"status":"ok","service":"niatra","app":"Niatra"}`.
- Nol daemon latar belakang aktif (`uvicorn`/`vite`).
