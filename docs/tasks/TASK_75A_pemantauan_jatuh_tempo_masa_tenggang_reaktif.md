# TASK_75A — Pemantauan Jatuh Tempo Tagihan + Masa Tenggang + Auto-Disable Login & Auto-Reaktif Setelah Bayar

## [Scope]
- **Backend:**
  - `backend/app/models/tenant.py`: menambahkan `grace_period_days` (`default=3`) & `billing_amount` (`Numeric(18,2)`, `default=0.00`).
  - `backend/app/models/tenant_entitlement.py`: menambahkan model `TenantBillingPayment` (`tenant_billing_payments`) untuk arsip bukti konfirmasi pembayaran sewa.
  - `backend/app/core/init_db.py`: migrasi idempoten `_ensure_phase75a_billing_grace_columns()`.
  - `backend/app/services/billing_lifecycle_service.py`: logika `evaluate_tenant_billing_status`, `sync_tenant_auto_disable_if_past_grace`, `resolve_tenant_due_amount`, `confirm_tenant_billing_payment`, & `build_due_monitoring_payload` (`Decimal(18,2)` tanpa `float`).
  - `backend/app/middlewares/auth_guard.py`: pembaruan `assert_tenant_subscription_active` agar login tetap diizinkan selama `grace_period` dan otomatis menonaktifkan tenant (`subscription_status='EXPIRED'`, `is_active=False`, commit DB sebelum `403`, cabut refresh token) setelah melewati masa tenggang.
  - `backend/app/schemas/auth_schema.py`, `backend/app/controllers/auth_controller.py`: mengekspos status masa tenggang & pemberitahuan non-panik di `TenantSummary` (`/v1/auth/login`, `/v1/auth/me`, `/v1/auth/refresh`).
  - `backend/app/schemas/superadmin_schema.py`, `backend/app/controllers/superadmin_controller.py`: endpoint `GET /api/superadmin/billing-due-monitoring`, `PATCH /api/superadmin/tenants/{public_id}/grace-period`, dan `POST /api/superadmin/tenants/{public_id}/confirm-payment` (RBAC `superadmin`, CSRF, Audit Log, isolasi `tenant_id`).
  - `backend/tests/verify_task_75a.py`: uji otomatis seluruh siklus hidup penagihan.
- **Frontend:**
  - `frontend/src/types/niatra.ts`, `frontend/src/services/superadminPackageService.ts`
  - `frontend/src/pages/SuperAdminDueMonitoringPage.tsx` (`/superadmin/due-monitoring`)
  - `frontend/src/App.tsx`, `frontend/src/components/AppShell.tsx`, `frontend/src/components/MobileBottomNavModal.tsx`, `frontend/src/pages/SuperAdminPage.tsx`, `frontend/src/pages/SuperAdminModeAddonsPage.tsx`.

## [Check & Balance]
- Seluruh endpoint & perilaku vendor yang masih aktif (`AKTIF`, masa aktif > 7 hari) dan superadmin tidak terganggu; kontrak paket/add-on `TASK_59A`, `TASK_74A`, `TASK_74B` tetap berjalan normal.
- Python 3.9 strict (`Optional[...]`, `List[...]`, `Dict[...]`), nominal uang `Decimal(18,2)`.

## [Implementasi]
1. Kelompokkan pemantauan jatuh tempo vendor di Superadmin (`/superadmin/due-monitoring`):
   - **Segera Jatuh Tempo** (`due_soon`, 1–7 hari lagi)
   - **Dalam Masa Tenggang** (`grace_period`, lewat jatuh tempo namun masih dalam `grace_period_days`, default 3 hari)
   - **Lewat Tenggang / Nonaktif** (`expired_disabled`, login otomatis terblokir & status `EXPIRED`)
2. Tampilkan judul vendor, outlet, sisa hari / sisa masa tenggang, & nominal tagihan `Decimal(18,2)` secara ringkas di kartu HP (`min-height: 44px–48px`) dengan detail & form konfirmasi bayar terlipat.
3. Konfirmasi pembayaran di Superadmin otomatis memperpanjang masa aktif sewa, mengubah `subscription_status='AKTIF'`, mengaktifkan kembali `is_active=True`, menyinkronkan add-on mode usaha, dan memulihkan akses login owner/karyawan seketika.
4. Tampilkan banner ramah petani di `AppShell` saat akun vendor berada pada status **Segera Jatuh Tempo** atau **Dalam Masa Tenggang**.

## [Verifikasi Lokal]
- AST Python 3.9 check (`PY39_UNION_BAD=0`) + `py_compile`.
- `backend/tests/verify_task_75a.py` + regresi `verify_task_74b.py` & `verify_task_74a.py`.
- `npm run build` di `frontend/` (`BUILD_EXIT=0`, `MAP_COUNT=0`, `dist/version.json`).
- Nol daemon latar belakang aktif (`uvicorn`/`vite`).

## [Deploy]
- Commit: `feat(billing): add due-date monitoring with grace period auto-disable login and auto-reactivation on payment (TASK_75A)` & `git push origin main`.
