# TASK_98G — Pencocokan Otomatis Nama Pembeli ke Database Pelanggan (~80–90% Mirip) Pada Input Suara Penjualan Hari Ini + Auto-Deploy

## `[Scope]`
- **Backend:**
  - `backend/app/services/customer_service.py`: Menambahkan `"walk-in customer"` dan `"walk in customer"` ke `GENERIC_BUYER_NAMES` agar pembeli default `Walk-in Customer` tidak membuat duplikat/record palsu di master `customers`.
  - `backend/app/schemas/ai_sale_voice_schema.py`: Menambahkan `customer_public_id`, `customer_matched`, dan `customer_similarity_pct` pada `VoiceSaleDraftState` (Python 3.9 strict).
  - `backend/app/services/ai_sale_voice_service.py`:
    - Menambahkan `_normalize_name_for_similarity` (menghapus tanda baca, merapikan huruf kecil, & mengabaikan sapaan umum seperti *pak/bu/mas/mbak/cak/ning*), `_compute_name_similarity_ratio` (`SequenceMatcher` + variasi urutan kata dengan ambang `>= 0.80` / ~80–90%+), serta `_resolve_tenant_customer_match` berisolasi mutlak `Customer.tenant_id == tenant_id`.
    - Memperkuat pola ekstraksi nama pembeli di `_parse_voice_fields_deterministic` (mendukung awal kalimat `"Budi Santosa beli..."` maupun `"pembeli Pak Budi Santosa"`).
    - Memprioritaskan nama & `customer_public_id` pelanggan database yang cocok sebelum disimpan otomatis via `create_pos_sale`; bila tidak menyebut nama tetap `Walk-in Customer`; bila menyebut nama baru `< 80%` memakai nama ucapan user.
- **Frontend:**
  - `frontend/src/services/aiVoiceSaleService.ts`: Menambahkan field `customer_public_id`, `customer_matched`, `customer_similarity_pct` dan helper `computeCustomerSimilarity`, `extractSpokenCustomerPreview`, & `matchTenantCustomerByName` (`threshold = 0.80`).
  - `frontend/src/components/dashboard/VoiceSaleAgentModal.tsx`: Mengambil cache/saran pelanggan tenant aktif saat modal terbuka (`readCachedCustomerSuggestions`/`refreshCustomerSuggestionsCache`), memicu pencocokan live di pop-up sebelum tombol **Simpan** ditekan, mengganti `Walk-in Customer` + menampilkan lencana `DB XX%` di kartu **Nama Pembeli** saat cocok `>= 80%`.

## `[Verifikasi Lokal]`
- Python 3.9 AST & syntax (`PY39_CHECK_OK BINOP_OR=0`).
- `backend/tests/verify_task_98g.py`: `ALL TASK_98G CHECKS PASSED!` (menguji default `Walk-in Customer`, pencocokan ~80–90%+ dengan sapaan ke pelanggan DB sebelum `Simpan`, nama baru `< 80%` tetap dipakai, presisi `Decimal(18,2)`, dan isolasi lintas `tenant_id`).
- Regresi `backend/tests/verify_task_98e.py`: `ALL TASK_98E CHECKS PASSED!`.
- `npm run build` di `frontend/`: lulus (`BUILD_EXIT=0`, `MAP_COUNT=0`, `HAS_VERSION=True`).

## `[Deploy]`
- Commit & push ke `origin/main` untuk auto-deploy ke server online.
