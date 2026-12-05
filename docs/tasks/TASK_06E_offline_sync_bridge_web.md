# TASK_06E — Integrasi Web POS & Keuangan ke OfflineSyncQueue Android, Cache Bootstrap & Halaman Antrean Sinkronisasi

## [Scope]
- `frontend/src/utils/androidBridge.ts` (kontrak lengkap `NiatraBridge` sync, validasi `/api/v1/`, `isDeviceOffline`, `isNetworkDisconnectError`, `enqueueAndroidOfflineAction`, `getAndroidSyncQueue`, `getAndroidPendingSyncCount`, `triggerAndroidManualSync`, `retryAndroidFailedSyncItem`, toast Biru Kolam).
- `frontend/src/stores/syncStore.tsx` (React Context `SyncProvider` & `useSyncStatus`, listener `niatra-network-change`/`niatra-sync-status`/`online`/`offline`, toast sukses `#0A6EBD`).
- `frontend/src/stores/authStore.tsx` (simpan `niatra_active_tenant_id` untuk isolasi cache bootstrap offline per tenant).
- `frontend/src/services/posService.ts`, `frontend/src/services/financeService.ts`, `frontend/src/components/pos/ReceiptPreviewModal.tsx`, `frontend/src/pages/PosCashierPage.tsx`, `frontend/src/pages/finance/{ReceivablePayPage,ExpenseCreatePage}.tsx`.
- `frontend/src/components/AppShell.tsx` (badge antrean compact `28px` di header HP & sidebar PC saat Android Hybrid).
- `frontend/src/pages/SyncQueuePage.tsx` & `frontend/src/App.tsx` (rute `/app/sync-queue` berarsitektur Page-First & `<SyncProvider>`).
- `docs/PROGRESS.md`.

## [Check & Balance]
- Perilaku online normal di browser PC/HP biasa tetap 100% identik tanpa menyentuh backend.
- Error validasi HTTP `400/422` atau `401/403` TIDAK dianggap putus jaringan oleh `isNetworkDisconnectError`.
- Kontrak payload `pos_sale`, `receivable_payment`, & `operational_expense` membawa `client_request_id` UUID yang cocok dengan `OfflineSyncWorker.kt`.

## [Verifikasi Lokal & Deploy]
- `tsc --noEmit` & `npm run build` lulus tanpa error (`sourcemap: false`).
- Uji simulasi browser (`375px` & `1280px`) di XAMPP lokal dengan mock `window.NiatraBridge` offline untuk POS + Modal Struk + Cetak Thermal, Bayar Piutang, Catat Biaya, badge header, dan halaman `/app/sync-queue`.
- Update `docs/PROGRESS.md` & push ke `origin/main`.
