# TASK_107 — Tombol "Tempel" Mudah Untuk Pengguna Awam HP di Form API Key Tiap LLM (WebView Kotlin + Browser)

## [Scope]
- `C:\Users\SERVER-MIDA-I\AndroidStudioProjects\niatra\app\src\main\java\com\posyantekdes\niatra\bridge\NiatraBridge.kt`
- `frontend/src/utils/androidBridge.ts`
- `frontend/src/components/settings/integrations/IntegrationShared.tsx`
- `frontend/src/components/settings/integrations/AiIntegrationsPanel.tsx`
- `frontend/src/pages/settings/integrations/IntegrationAiPage.tsx`
- `frontend/src/pages/settings/SettingsProfilePage.tsx`
- `frontend/public/downloads/niatra.apk` (sinkronisasi APK Android pasca-update bridge clipboard)
- `docs/PROGRESS.md`

## [Check & Balance]
- Mempertahankan penuh alur penyimpanan & verifikasi kunci API AI/LLM yang ada pada `/app/settings/integrations/ai` (`IntegrationAiPage.tsx`, `AiIntegrationsPanel.tsx`, `IntegrationShared.tsx`) maupun `SettingsProfilePage.tsx` tanpa mengubah kontrak API backend (`integrations_controller.py`, `settings_controller.py`) maupun isolasi `tenant_id`.
- Memastikan seluruh fungsi WebView bridge existing (`NiatraBridge.kt` dan `androidBridge.ts` untuk izin waterfall, thermal printer ESC/POS, berbagi/unduh PDF, dan rekaman suara) tetap utuh tanpa regresi.
- Kepatuhan Tema Biru Kolam Ikan (`Barlow`, `#0A6EBD`, `#063A5E`, `#2EC5E6`, `#E6F4FB`, `#FFFFFF`, `#0B2A3F`) dan area sentuh tombol mobile-first minimal `44px`.

## [Implementasi]
1. **Android Kotlin Bridge Clipboard (`NiatraBridge.kt`):**
   - Menambahkan `android.content.ClipboardManager`, `CountDownLatch`/`TimeUnit`, metode `@JavascriptInterface fun readClipboardText(): String` dan `@JavascriptInterface fun getClipboardText(): String` serta helper thread-safe `readPrimaryClipboardTextInternal()` di main looper untuk membaca teks utama clipboard Android (`{"ok": true, "text": "..."}` atau `{"ok": false, "reason": "empty"|"blocked"}`).
2. **Frontend Clipboard Helper (`androidBridge.ts`):**
   - Mendeklarasikan `readClipboardText?: () => string` dan `getClipboardText?: () => string` pada `Window.NiatraBridge`.
   - Mengekspor `ClipboardReadResult` dan `readClipboardTextForPaste()` yang memprioritaskan `NiatraBridge` saat berjalan di WebView Android, lalu jatuh ke `navigator.clipboard.readText()` di browser modern, melakukan `.trim()`, dan membedakan status `'empty'`, `'blocked'`, atau `'unsupported'`.
3. **Tombol "Tempel" Ramah Ibu Jari HP di Semua Form API Key LLM:**
   - Memperbarui `SecretInput` di `IntegrationShared.tsx` (`showPasteButton = true`, `min-h-[44px]`, `inputRef`, `pasteTestId`, `inputTestId`) untuk memangkas spasi/baris baru, menampilkan umpan balik ramah petani `"Kunci API sudah ditempel."`, serta memfokuskan input dan memberi pesan singkat saat clipboard kosong atau diblokir.
   - Menghubungkan properti tombol tempel di `AiIntegrationsPanel.tsx` dan `IntegrationAiPage.tsx` (termasuk preset chip `gemini-3.5-flash-lite` dan kontrol `min-h-[44px]`).
   - Menambahkan tombol `Tempel` (`settings-ai-key-paste-btn`, `min-h-[44px]`), `aiKeyInputRef`, dan pesan status tempel pada form `API Key Vendor` (`settings-ai-key-input`) di `SettingsProfilePage.tsx`.

## [Verifikasi Lokal]
- Android Kotlin: `.\gradlew.bat testDebugUnitTest assembleDebug --no-daemon` di `C:\Users\SERVER-MIDA-I\AndroidStudioProjects\niatra` lulus dan menyalin `app-debug.apk` ke `frontend/public/downloads/niatra.apk`.
- Frontend: `npm run build` (`tsc -b && vite build`) di `frontend/` lulus (`BUILD_EXIT=0`, `MAP_COUNT=0`, `HAS_VERSION=True`, `DAEMONS=0`).

## [Deploy]
- Setelah `docs/PROGRESS.md` diperbarui dan `.env` dipastikan tidak ikut ter-track, jalankan `git add .`, `git commit -m "feat(ai-settings-ux): add one-tap Tempel button for LLM API key inputs with Android Kotlin clipboard bridge fallback (TASK_107)"`, dan `git push origin main`.
