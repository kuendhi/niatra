# TASK_98I — Input Mic Suara Catatan Pengeluaran (Tombol Bulat Merah MIC, Auto-Rekam, Pencocokan Penerima/Vendor & Grid 1 Baris "Simpan", "Ulangi", "Batal") + Auto-Deploy

## `[Scope]`
- **Backend:**
  - `backend/app/schemas/ai_expense_voice_schema.py`: Skema Python 3.9 strict agen suara **Catatan Pengeluaran** (`title`, `amount` `Decimal(18,2)` penolakan `float`, `category_account_code`, `expense_date`, `recipient_name`, `recipient_public_id`, `recipient_matched`, `recipient_similarity_pct`, `notes`).
  - `backend/app/services/ai_expense_voice_service.py`: Layanan `get_voice_expense_status` & `process_voice_expense_turn` (API AI Pengaturan tenant/outlet, inferensi kategori SAK `6101..6108` & `2103`, pencocokan penerima/vendor/karyawan DB `tenant_id` `>= 80%` sambil mengabaikan sapaan *pak/bu/mas/mbak/cak/ning* via `_compute_name_similarity_ratio`, tanpa memaksa jika tidak disebut, serta auto-save ke `create_operational_expense` + Jurnal SAK).
  - `backend/app/controllers/ai_expense_voice_controller.py` & `backend/app/main.py`: Endpoint `GET/POST /api/v1/wizard/voice-expense/{status,turn}` dengan JWT + CSRF + RBAC `finance_sak.create_edit` + Rate Limiter.
- **Frontend:**
  - `frontend/src/services/aiVoiceExpenseService.ts`: Klien API, label singkat kategori SAK, dan pratinjau penerima (`extractSpokenExpenseRecipientPreview`, `matchTenantCustomerByName`).
  - `frontend/src/components/dashboard/VoiceExpenseAgentModal.tsx`: Pop-up suara **Catatan Pengeluaran** bertema Biru Kolam dengan auto-rekam & transkrip real-time saat LLM aktif, 4 kartu ringkasan (`Keperluan Pengeluaran`, `Nominal Uang`, `Kategori Biaya`, `Penerima / Vendor` + lencana `DB XX%`), serta 1 baris grid 3 kolom (`grid-cols-3 gap-2`, `min-h-[46px]`): **`Simpan`**, **`Ulangi`**, dan **`Batal`**.
  - `frontend/src/components/dashboard/DailyWizardCard.tsx`: Memasang `CircularRedMicButton` di sisi kanan baris **Mau Catat Pengeluaran?** lengkap dengan precheck status LLM.

## `[Verifikasi Lokal]`
- Python 3.9 AST (`PY39_CHECK_OK BINOP_OR=0`).
- `backend/tests/verify_task_98i.py`: `ALL TASK_98I CHECKS PASSED!` (ekstraksi kategori `6102`/`6106`, pencocokan vendor DB `"Toko Pakan Makmur"` dari `"Toko Pakan Makmu"` sebelum Simpan, presisi `Decimal(18,2)`, dan isolasi `tenant_id`).
- Regresi `backend/tests/verify_task_98h.py`: `ALL TASK_98H CHECKS PASSED!`.
- `npm run build` di `frontend/`: lulus (`BUILD_EXIT=0`, `MAP_COUNT=0`, `HAS_VERSION=True`, `DAEMONS=0`).

## `[Deploy]`
- Commit & push ke `origin/main` untuk auto-deploy ke server online.
