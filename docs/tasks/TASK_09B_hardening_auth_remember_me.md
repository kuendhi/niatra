# TASK_09B — Hardening Keamanan Login, Tombol Kembali ke Landing Page & Remember Me Aman

## [Scope]
- `backend/app/models/refresh_token.py` — Tambah kolom `remember_me` (`Boolean`, default `False`) untuk menjaga durasi sesi rotasi refresh token.
- `backend/app/core/init_db.py` — Tambah `_ensure_phase9b_columns()` idempoten (`refresh_tokens.remember_me`).
- `backend/app/schemas/auth_schema.py` — Tambah `remember_me: bool = False` pada `LoginRequest`.
- `backend/app/middlewares/auth_guard.py` — Parameter `refresh_max_age_seconds` pada `set_auth_cookies` (2592000s / 30 hari jika `remember_me=True`, 86400s / 1 hari jika `False`; `httponly=True`, `secure=is_production`, `samesite="strict"`).
- `backend/app/controllers/auth_controller.py` — Lockout gagal login IP + identifier lowercase (maks 5 kali / 15 menit -> HTTP 429 + `Retry-After`), pesan error generik anti-enumeration + dummy Argon2id timing guard, tolak `!is_active` hanya setelah sandi valid, rotasi `remember_me` di `/refresh`, audit log `login_success`, `login_failed`, `login_rate_limited`, & Python 3.9 strict (`Dict[str, str]`).
- `backend/tests/verify_task_09b.py` — Pengujian otomatis backend (`remember_me`, 429 lockout + `Retry-After`, anti-enumeration, Python 3.9 check).
- `frontend/src/stores/authStore.tsx` — Dukungan parameter `rememberMe` pada `login()`.
- `frontend/src/pages/LoginPage.tsx` — Tombol `← Kembali ke Beranda` ke `/`, `<form method="post" autoComplete="on">` dengan `name="username"`, `autoComplete="username"`, `autoComplete="current-password"`, tombol lihat sandi, checkbox `Ingat akun saya (tetap masuk)` (`niatra_remember_pref` & `niatra_last_login_identity` tanpa password), tombol `Ganti akun / Hapus tersimpan`, proteksi open-redirect ketat (`/app/*`), serta spinner `Memeriksa...`.

## [Check & Balance]
- Endpoint `/api/v1/auth/me`, `/api/auth/me`, `/api/auth/refresh`, `/api/auth/logout`, `/superadmin`, RBAC, dan integrasi WebView Android (`NiatraBridge`) tidak diubah kontraknya.
- Seluruh file Python tetap patuh Python 3.9 strict (`Optional[...]`, `Dict[...]`, `List[...]`).
- `verify_task_02.py` tetap lulus 100%.

## [Implementasi]
1. Hardening Backend (`auth_schema.py`, `refresh_token.py`, `init_db.py`, `auth_guard.py`, `auth_controller.py`).
2. Update Frontend (`authStore.tsx`, `LoginPage.tsx`) sesuai Tema Biru Kolam & font `Barlow`.
3. Verifikasi lokal (`verify_task_09b.py`, `verify_task_02.py`, `tsc --noEmit`, `vite build`, dan browser E2E di `360x800` & `1280x800`).

## [Verifikasi Lokal]
- Cek sintaks Python 3.9 bebas union type syntax `|`.
- Jalankan `verify_task_09b.py` & `verify_task_02.py`.
- Cek `npm run build` (`sourcemap: false`, 0 `.map`).
- Uji browser: kembali ke beranda, remember-me tanpa password di storage, dan proteksi `?redirect=https://evil.com`.

## [Deploy]
- Update `docs/PROGRESS.md`, lalu `git add .`, `git commit`, dan `git push origin main`.
