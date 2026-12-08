# TASK_98A — Backend Agen AI Suara Wizard Penjualan Hari Ini (API Pengaturan Outlet/Vendor, 5 Field Wajib & Auto-Save)

## [Scope]
- `backend/app/schemas/ai_sale_voice_schema.py` — Skema Pydantic `VoiceSaleDraftState`, `VoiceSaleConversationTurn`, `VoiceSaleAgentRequest`, `VoiceSaleStatusResponse`, dan `VoiceSaleAgentResponse` berbasis Python 3.9 typing ketat dan presisi `Decimal(18,2)` (`ROUND_HALF_UP`, menolak `float`/`bool`).
- `backend/app/services/ai_sale_voice_service.py` — Layanan `get_voice_sale_status` & `process_voice_sale_turn` yang membaca API AI Pengaturan outlet/vendor aktif via `resolve_tenant_ai_credentials` (terisolasi `tenant_id`, tanpa membocorkan API key mentah), mengekstrak & menggabungkan percakapan suara bertahap memakai LLM penyedia aktif + pengaman parser Indonesia (`_parse_voice_fields_deterministic`), menegakkan **aturan 5 data wajib saja** (`nama pembeli`, `nama item`, `jumlah item`, `HPP`, `harga jual`) tanpa menanyakan field opsional lain, serta menyimpan transaksi otomatis ke POS / stok / piutang / SAK via `create_pos_sale` saat seluruh 5 data wajib lengkap.
- `backend/app/controllers/ai_sale_voice_controller.py` & `backend/app/main.py` — Endpoint `GET /api/v1/wizard/voice-sale/status` & `POST /api/v1/wizard/voice-sale/turn` dengan JWT Auth, CSRF, RBAC (`pos.create_edit`), Rate Limiter (`30/minute`), `resolve_tenant_branch`, dan validasi Anti-Rugi 2%.
- `backend/tests/verify_task_98a.py` — Skrip verifikasi mandiri sekali jalan.

## [Check & Balance]
- Mengandalkan `resolve_tenant_ai_credentials` & `_call_external_llm` (`ai_recap_service.py`) serta `create_pos_sale` (`pos_controller.py`) sehingga perhitungan HPP/subtotal/pajak, Gudang Fallback, Auto-Create Pelanggan, Auto-Journal SAK, RBAC `can_view_cost`, dan `AuditLog` (`POS_SALE_CREATE`) tetap seragam tanpa duplikasi atau regresi.

## [Implementasi]
1. Membuat skema `ai_sale_voice_schema.py` dengan penolakan `float` dan kuantisasi `Decimal("0.01")`.
2. Membuat layanan `ai_sale_voice_service.py` dengan penggabungan draft multi-giliran, pertanyaan klarifikasi ramah petani hanya untuk 5 field wajib yang kurang, penjagaan Anti-Rugi 2%, dan penyimpanan otomatis atomik saat lengkap.
3. Mengekspos endpoint terproteksi `/api/v1/wizard/voice-sale/{status,turn}` di `ai_sale_voice_controller.py` & mendaftarkannya ke `main.py`.

## [Verifikasi Lokal]
- `PY39_ANNOTATION_UNION_BAD=0` dan `py_compile`.
- `python tests/verify_task_98a.py` -> `ALL TASK_98A CHECKS PASSED!`.
- Regresi `python tests/verify_task_94a.py` -> `ALL TASK_94A CHECKS PASSED!`.
- Nol background daemon (`uvicorn`/`vite`).
