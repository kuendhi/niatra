# TASK_10A — Smart Search Autocomplete Input Penjualan Langsung (List Batch 1 Flat — Lokal Saja)

## [Scope]
- `frontend/src/data/directSaleItemSuggestions.ts`: array master `BATCH_01_ITEMS` (flat, tanpa pengelompokan kategori) dan utilitas penggabung/deduplikasi `DIRECT_SALE_ITEM_SUGGESTIONS: string[]`.
- `frontend/src/components/SmartItemNameInput.tsx`: autocomplete client-side 0ms (pemicu >= 2 karakter, multi-kata case-insensitive + ranking prioritas, maks 9 saran, highlight biru kolam `#0A6EBD`, `bg-[#E6F4FB]` aktif, border `#D2E8F5`, free-text allowed, keyboard Arrow/Enter/Escape, & klik luar).
- `frontend/src/pages/PosCashierPage.tsx` (mode Input Langsung) & `frontend/src/pages/wizard/SaleWizardPage.tsx` (Langkah 1 tiap baris item).
- `docs/PROGRESS.md` (status lokal menunggu batch berikutnya sebelum push).

## [Check & Balance]
- Mode Katalog/Gudang tidak diubah.
- Zero-regression pada Anti-Rugi 2% (`TASK_09G`), `RupiahInput` & lampiran WebP (`TASK_09F`), & `OfflineSyncQueue`.
- Tidak menjalankan `git push` pada task ini sesuai instruksi.
