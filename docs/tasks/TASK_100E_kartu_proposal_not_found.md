# TASK_100E — Audit & Perbaikan Tulisan Merah "Not Found" di Kartu Proposal + Auto-Deploy

## [Scope]
- `frontend/src/services/proposalService.ts`
- `frontend/src/pages/proposals/ProposalsPage.tsx`
- `backend/app/services/proposal_service.py`
- `backend/tests/verify_task_100e.py`
- `docs/PROGRESS.md`

## [Check & Balance]
- `frontend/src/services/api.ts`: `API_BASE` sudah memuat `/api` (`${APP_BASE}/api`), sehingga seluruh panggilan `apiRequest(path)` harus memakai path `/v1/...` (bukan `/api/v1/...`).
- Fitur POS, Wizard Penjualan, Anti-Rugi 2%, Buat Kuitansi, Perkiraan Harga, Terima Bayar Cepat, Piutang/KOL, Rekap AI, Stock Opname, Laporan Keuangan/SAK, serta isolasi `tenant_id` tetap utuh tanpa regresi.

## [Implementasi]
1. **Perbaikan Prefix Path `proposalService.ts`:** Mengubah seluruh pemanggilan `apiRequest` dari `/api/v1/proposals*` menjadi `/v1/proposals*` agar tidak menghasilkan `/api/api/v1/proposals` yang memicu respons FastAPI 404 `{"detail": "Not Found"}` dan memunculkan kotak error merah `"Not Found"` di halaman & kartu Proposal.
2. **Penanganan Error Ramah Petani & Fallback Kartu di `ProposalsPage.tsx`:** Menambahkan helper `formatProposalFriendlyError` agar error 404/teks mentah `"Not Found"` tidak pernah dicetak ke kartu UI, menjaga fallback aman pada `items`, `status`, dan `pdf_template`, serta memperbarui daftar saat detail proposal tidak tersedia.
3. **Hardening Relasi Anak Opsional di `proposal_service.py`:** Memastikan `list_proposals`, `get_proposal_detail`, dan `update_proposal` menangani relasi anak opsional kosong/yatim (`branch_id` lama terhapus, `created_by` kosong, atau `items` kosong) dengan aman dan tetap mengunci isolasi `tenant_id` serta `Decimal(18,2)`.

## [Verifikasi Lokal]
- Cek sintaks Python 3.9 (AST check bebas `X | Y` PEP 604 union syntax).
- Jalankan `backend/tests/verify_task_100e.py` pada MariaDB sementara (`port=3307`) dengan pembersihan otomatis.
- Jalankan `npm run build` di `frontend/` (`sourcemap: false`, `dist/version.json` terbarui).

## [Deploy]
- `git add .`
- `git commit -m "fix(proposal-card): resolve per-card Not Found text and safely handle missing child/relation data (TASK_100E)"`
- `git push origin main`
