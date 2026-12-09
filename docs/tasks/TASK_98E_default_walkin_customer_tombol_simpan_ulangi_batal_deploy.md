# TASK_98E — Pop-Up/Dialog Suara Penjualan Hari Ini: Default Walk-in Customer, Tombol "Simpan", Ulangi Rekaman & Batal Kembali ke Dashboard + Auto-Deploy

## [Scope]
- `backend/app/services/ai_sale_voice_service.py`:
  - Menetapkan konstanta `DEFAULT_VOICE_CUSTOMER_NAME = "Walk-in Customer"` pada alur ekstraksi suara Penjualan Hari Ini.
  - Jika nama pembeli tidak disebut oleh admin pada rekaman/teks suara, sistem otomatis mengisi `customer_name = "Walk-in Customer"` (sekaligus mengizinkan penggantian ke nama asli bila admin menyebut nama pembeli pada giliran lanjutan) dan menambahkan fallback pencocokan item ketika kata kunci `"beli"`/`"item"` tidak terucap.
- `frontend/src/components/VoiceMicButton.tsx`:
  - Menambahkan props `stopSignal?: number` & `restartSignal?: number` beserta helper `discardAndStopListening()` agar tombol **Ulangi Rekaman** maupun **Batal / Kembali ke Dashboard** menghentikan sesi mic aktif secara bersih tanpa mengirim/menumpuk transkrip interim.
- `frontend/src/components/dashboard/VoiceSaleAgentModal.tsx`:
  - Menetapkan default `EMPTY_DRAFT.customer_name = "Walk-in Customer"` agar tampil langsung dan ikut dikirim saat penyimpanan bila nama pembeli tidak disebut.
  - Mengganti label tombol aksi utama *"Kirim ke AI"* menjadi **`Simpan`** (`Menyimpan...`) dan label mic aktif menjadi **`Berhenti & Simpan`**.
  - Menambahkan tombol **`Ulangi Rekaman`** (`min-h-[46px]`, menghentikan mic aktif, membersihkan isian/transkrip sementara, & mulai rekam ulang dari awal) serta tombol **`Batal / Kembali ke Dashboard`** (`min-h-[46px]`, menghentikan mic aktif, membuang seluruh draf sementara tanpa memanggil penyimpanan DB/stok/piutang/SAK, menutup modal, dan memastikan rute kembali ke Dashboard `/app`).
- `backend/tests/verify_task_98e.py`:
  - Verifikasi end-to-end `TestClient` untuk default `Walk-in Customer`, penggantian ke nama asli di giliran lanjutan, presisi `Decimal(18,2)`, jurnal SAK seimbang (`Debit == Credit`), dan isolasi `tenant_id`.

## [Check & Balance]
- Seluruh fitur POS, Wizard Penjualan manual, Anti-Rugi 2%, Buat Kuitansi, Piutang/KOL, tombol bulat merah `MIC` (`TASK_98C`), pemicu izin mic langsung (`TASK_98D`), dan `verify_task_98a.py` tetap berjalan normal tanpa regresi.

## [Verifikasi Lokal]
- `PY39_COMPILE_OK BINOP_OR=0` pada `ai_sale_voice_service.py`, `ai_sale_voice_schema.py`, dan `verify_task_98e.py`.
- `verify_task_98e.py` (`ALL TASK_98E CHECKS PASSED!`) & regresi `verify_task_98a.py` (`ALL TASK_98A CHECKS PASSED!`).
- `npm run build` di `frontend/` (`BUILD_EXIT=0`, `MAP_COUNT=0`, `HAS_VERSION=True`).
- `manage_task(list)`: nol background daemon aktif.

## [Deploy]
- Commit dan push ke `origin/main` untuk auto-deploy ke shared hosting.
