# TASK_79A — Instalasi & Aktivasi Plugin Akselerator `agy-fast` untuk Google Antigravity

## [Scope]
- `C:\Users\SERVER-MIDA-I\.gemini\config\plugins\agy-fast` (instalasi plugin global dari `https://github.com/INK-Q/agy-fast`)
- `C:\Users\SERVER-MIDA-I\.gemini\config\plugins\agy-fast\rules\AGENTS.local.md` (selaras `GEMINI.md`, gitignored)
- `docs/PROGRESS.md`

## [Check & Balance]
- Nol perubahan pada `backend/app/` maupun `frontend/src/` proyek Niatra.
- Tidak menyimpan rahasia/token atau memodifikasi manual `config.json` host Antigravity.

## [Implementasi]
1. Memastikan prasyarat `Node.js v26.13.1` (`>= 20`), `npm 11.20.0`, & `git` tersedia.
2. Mengkloning resmi `https://github.com/INK-Q/agy-fast` (`v0.3.4`) ke `C:\Users\SERVER-MIDA-I\.gemini\config\plugins\agy-fast` dan menjalankan `scripts/install.mjs install`.
3. Menambahkan aturan lokal `rules/AGENTS.local.md` (`trigger: always_on`, gitignored) yang menyelaraskan alur `agy-fast` dengan `GEMINI.md` (`Python 3.9 strict`, `Decimal(18,2)`, isolasi `tenant_id`, tema Biru Kolam, & nol daemon latar belakang).

## [Verifikasi Lokal]
- `install.mjs install`: `INSTALL_EXIT=0`.
- `install.mjs doctor` & `status`: `DOCTOR_EXIT=0`, MCP server `fast` aktif (`5/5` tools eager: `batch_search`, `apply_edits`, `read_slices`, `quick_outline`, `run_checks`), `SessionStart` hook OK (`199ms`), serta uji `node dist/mcp-server.mjs --cli --help` berjalan normal.
- Nol background daemon aktif (`manage_task` -> kosong).
