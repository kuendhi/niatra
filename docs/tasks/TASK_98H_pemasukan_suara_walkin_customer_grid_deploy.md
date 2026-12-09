# TASK_98H — Input Mic Suara Wizard Pemasukan Hari Ini (Default Walk-in Customer, Pencocokan Customer ~80–90% & Grid 1 Baris "Simpan", "Ulangi", "Batal") + Auto-Deploy

## `[Scope]`
- **Backend:**
  - `backend/app/schemas/ai_income_voice_schema.py`: Skema Python 3.9 strict untuk permintaan/respon agen suara **Pemasukan Hari Ini** (`payer_name`, `customer_public_id`, `customer_matched`, `customer_similarity_pct`, `title`, `amount` `Decimal(18,2)` penolakan `float`, `category_account_code`).
  - `backend/app/services/ai_income_voice_service.py`: Layanan `get_voice_income_status` & `process_voice_income_turn` (memakai API AI Pengaturan tenant/outlet, extractor deterministik Indonesia, berbagi pakai `_resolve_tenant_customer_match` berisolasi `tenant_id` untuk mencocokkan nama customer `>= 80%` sambil mengabaikan sapaan *pak/bu/mas/mbak/cak/ning*, default `Walk-in Customer` bila tidak menyebut nama, serta auto-save via `create_operational_income` ke pembukuan & jurnal SAK).
  - `backend/app/controllers/ai_income_voice_controller.py` & `backend/app/main.py`: Endpoint `GET/POST /api/v1/wizard/voice-income/{status,turn}` dengan JWT + CSRF + RBAC `finance_sak.create_edit` + Rate Limiter.
- **Frontend:**
  - `frontend/src/services/aiVoiceIncomeService.ts`: Klien API & helper pencocokan pratinjau customer `extractSpokenIncomeCustomerPreview` & `matchTenantCustomerByName`.
  - `frontend/src/components/dashboard/VoiceIncomeAgentModal.tsx`: Pop-up dialog suara **Pemasukan Hari Ini** bertema Biru Kolam dengan rekam otomatis saat API LLM aktif, pratinjau live 3 data (`Nama Customer` + lencana `DB XX%`, `Keterangan Pemasukan`, `Nominal Uang`), serta 1 baris grid 3 kolom (`grid-cols-3 gap-2`, `min-h-[46px]`): **`Simpan`**, **`Ulangi`**, dan **`Batal`**.
  - `frontend/src/components/dashboard/DailyWizardCard.tsx`: Mengekstrak komponen bersama `CircularRedMicButton` dan menempatkan tombol bulat merah **`MIC`** di sisi kanan baris **Ada Pemasukan Hari Ini?**.

## `[Verifikasi Lokal]`
- Python 3.9 AST (`PY39_CHECK_OK BINOP_OR=0`).
- `backend/tests/verify_task_98h.py`: `ALL TASK_98H CHECKS PASSED!` (default `Walk-in Customer`, pencocokan DB `Budi Santoso` dari `"Pembayar Pak Budi Santosa"` sebelum Simpan, nama baru `< 80%` dipakai, presisi `Decimal(18,2)`, & isolasi lintas `tenant_id`).
- Regresi `backend/tests/verify_task_98g.py`: `ALL TASK_98G CHECKS PASSED!`.
- `npm run build` di `frontend/`: lulus (`BUILD_EXIT=0`, `MAP_COUNT=0`, `HAS_VERSION=True`, `DAEMONS=0`).

## `[Deploy]`
- Commit & push ke `origin/main` untuk auto-deploy ke server online.
