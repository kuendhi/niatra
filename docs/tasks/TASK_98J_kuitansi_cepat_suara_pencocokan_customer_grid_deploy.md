# TASK_98J — Pelajari Dulu Struktur & Form Wizard Buat Kuitansi Cepat, Lalu Buat Alur Mic / Suara-ke-Teks + Auto-Deploy

## `[Tahap 1 — Pemetaan Struktur & Field Form Wizard Buat Kuitansi Cepat]`
Hasil audit `frontend/src/components/dashboard/DashboardInvoiceSection.tsx`, `backend/app/schemas/invoice_schema.py` (`CustomerInvoiceCreate`), dan `backend/app/services/invoice_service.py` (`create_customer_invoice`):
- **Field Wajib:**
  - Identitas Pelanggan (`customer_name` min 2 huruf / `customer_id` / `customer_whatsapp` min 6 digit) -> untuk alur suara cepat, bila tidak disebut menggunakan *default* `Walk-in Customer` (`>= 2` huruf), bila disebut dicocokkan ke DB `Customer` (`>= 80%`) atau memakai nama ucapan.
  - Minimal 1 item (`items`): `item_name` (min 2 huruf, wajib), `qty` (`Decimal > 0`, *default* `1.00`), `unit` (*default* `'unit'` atau terdeteksi seperti `paket`/`ekor`/`pcs`), dan `unit_price` (`Decimal(18,2)` sehingga total `> Rp 0`, wajib).
- **Field Opsional & Default Form:**
  - `billing_mode` (*default* `'one_time'`, otomatis `'recurring'` jika menyebut `rutin`/`bulanan`/`mingguan`/`tahunan`), `recurring_frequency`, `due_date`, `item_type` (`'goods'|'service'|'other'`), `initial_paid_amount` (*default* `'0.00'`, mendukung nominal DP atau `"lunas"` = penuh), `payment_method` (*default* `'cash'`), `notes`.

## `[Tahap 2 — Scope Implementasi Alur Suara]`
- **Backend:**
  - `backend/app/schemas/ai_quick_receipt_voice_schema.py`, `backend/app/services/ai_quick_receipt_voice_service.py`, `backend/app/controllers/ai_quick_receipt_voice_controller.py`, & `backend/app/main.py`: Endpoint `/api/v1/wizard/voice-quick-receipt/{status,turn}` memakai `_require_invoice_permission("create_edit")`, ekstraksi suara tepat sesuai field Wizard Kuitansi Cepat, pencocokan DB `Customer` `>= 80%` berisolasi `tenant_id` (`_resolve_tenant_customer_match`), default `Walk-in Customer`, presisi `Decimal(18,2)`, dan simpan atomik via `create_customer_invoice` (Auto-Member + Jurnal SAK).
- **Frontend:**
  - `frontend/src/components/CircularRedMicButton.tsx`: Komponen bersama tombol bulat merah **`MIC`** dipakai ulang di `DailyWizardCard.tsx` dan `DashboardInvoiceSection.tsx`.
  - `frontend/src/services/aiVoiceQuickReceiptService.ts` & `frontend/src/components/dashboard/VoiceQuickReceiptAgentModal.tsx`: Pop-up suara **Buat Kuitansi Cepat** dengan auto-rekam real-time saat LLM aktif, kartu pratinjau field kuitansi + lencana `DB XX%`, serta 1 baris grid 3 kolom (`grid-cols-3 gap-2`, `min-h-[46px]`): **`Simpan`**, **`Ulangi`**, dan **`Batal`**.

## `[Verifikasi Lokal]`
- Python 3.9 AST (`PY39_CHECK_OK BINOP_OR=0`).
- `backend/tests/verify_task_98j.py`: `ALL TASK_98J CHECKS PASSED!` (default `Walk-in Customer`, pencocokan `"Pak Budi Santosa"` -> DB `"Budi Santoso"` + `customer_public_id` & billing `recurring` sebelum Simpan, `"lunas"` -> `status == "paid"`, `Decimal(18,2)`, dan isolasi lintas `tenant_id`).
- Regresi `backend/tests/verify_task_98i.py`: `ALL TASK_98I CHECKS PASSED!`.
- `npm run build` di `frontend/`: lulus (`BUILD_EXIT=0`, `MAP_COUNT=0`, `HAS_VERSION=True`).
