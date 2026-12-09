# TASK_107B — Pastikan Form API Key LLM Bisa Ditempel Manual & Via Tombol Tempel di HP (Cek Blokir Event/WebView)

## [Scope]
- `frontend/src/utils/securityShield.ts`
- `frontend/src/index.css`
- `frontend/src/components/settings/integrations/IntegrationShared.tsx`
- `frontend/src/pages/settings/SettingsProfilePage.tsx`
- `C:\Users\SERVER-MIDA-I\AndroidStudioProjects\niatra\app\src\main\java\com\posyantekdes\niatra\MainActivity.kt`
- `C:\Users\SERVER-MIDA-I\AndroidStudioProjects\niatra\app\src\main\java\com\posyantekdes\niatra\bridge\NiatraBridge.kt`
- `frontend/public/downloads/niatra.apk`
- `docs/PROGRESS.md`

## [Check & Balance]
- Mempertahankan Frontend Shield (Anti-Intip) pada halaman non-input (`contextmenu` tetap dicegah di luar elemen input serta `F12`, `Ctrl+Shift+I/J/C`, `Ctrl+U` tetap terkunci) tanpa mematikan fitur POS, Wizard, Anti-Rugi 2%, Kuitansi, Piutang, AI Rekap, Stock Opname, Laporan Keuangan/SAK, maupun isolasi `tenant_id`.
- Memastikan seluruh tombol, ukuran sentuh (`min-h-[44px]`), warna Tema Biru Kolam (`Barlow`, `#0A6EBD`, `#063A5E`, `#2EC5E6`, `#E6F4FB`, `#FFFFFF`, `#0B2A3F`), dan bridge WebView Kotlin tetap bekerja penuh.

## [Implementasi]
1. **Buka Blokir Tekan-Lama / Paste Manual (`securityShield.ts` & `index.css`):**
   - Menambahkan pengecekan `isEditableEventTarget(event.target)` (`input`, `textarea`, `select`, `[contenteditable]`, `[data-allow-paste="true"]`) di `securityShield.ts` agar event `contextmenu` / tekan lama menu **Tempel (Paste)** bawaan HP tidak ikut terblokir pada mode produksi.
   - Menambahkan `user-select: text`, `-webkit-user-select: text`, dan `-webkit-touch-callout: default` pada `.pond-input` di `index.css`.
2. **Konfigurasi WebView & Clipboard Android Kotlin (`MainActivity.kt` & `NiatraBridge.kt`):**
   - Mengunci properti `WebView` (`isFocusable = true`, `isFocusableInTouchMode = true`, `isLongClickable = true`, `isHapticFeedbackEnabled = true`, `setOnLongClickListener(null)`) di `createConfiguredWebView` agar menu tekan-lama WebView selalu aktif untuk menempel di input.
   - Menyempurnakan `readPrimaryClipboardTextInternal()` di `NiatraBridge.kt` agar membedakan status `"blocked"` vs `"empty"` secara akurat dan aman membaca teks clipboard (`coerceToText` + `item.text`).
3. **Rapikan Tombol `Tempel` & Panduan Saat Auto-Paste Ditolak (`IntegrationShared.tsx` & `SettingsProfilePage.tsx`):**
   - Menambahkan atribut ramah input kunci (`select-text`, `autoCorrect="off"`, `autoCapitalize="none"`, `spellCheck={false}`, `data-allow-paste="true"`) tanpa ada `onPaste`/`onContextMenu`/`onTouchStart` pemblokir.
   - Memfokuskan ulang kotak input (`focus()` + `requestAnimationFrame`) dan menampilkan pesan bahasa Indonesia ramah petani apabila HP menolak tempel otomatis agar pengguna tinggal menekan tombol `Tempel` atau mengetuk-tahan kotak input untuk menempel langsung tanpa mengetik satu per satu.

## [Verifikasi Lokal]
- Android Kotlin: `.\gradlew.bat testDebugUnitTest assembleDebug --no-daemon` lulus dan menyalin `app-debug.apk` ke `frontend/public/downloads/niatra.apk`.
- Frontend: `npm run build` (`tsc -b && vite build`) di `frontend/` lulus (`BUILD_EXIT=0`, `MAP_COUNT=0`, `HAS_VERSION=True`, `DAEMONS=0`).

## [Deploy]
- Memperbarui `docs/PROGRESS.md` lalu `git add .`, `git commit -m "fix(ai-settings-paste): ensure manual paste works on LLM API key inputs and improve fallback guidance when auto-paste is blocked (TASK_107B)"`, dan `git push origin main`.
