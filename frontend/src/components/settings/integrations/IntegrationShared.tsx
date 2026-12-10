import { useRef, useState, type ReactNode } from 'react'
import { AccessGuardNotice } from '../../AccessGuardNotice'
import { AppShell } from '../../AppShell'
import { CardLoadingSkeleton } from '../../CardLoadingSkeleton'
import { useAuth } from '../../../stores/authStore'
import { readClipboardTextForPaste } from '../../../utils/androidBridge'
import { SettingsFeedbackBanner, SettingsPageHeader } from '../SettingsPageHeader'

interface SecretInputProps {
  label: string
  value: string
  onChange: (next: string) => void
  hasStored: boolean
  maskedValue: string
  placeholder?: string
  maxLength?: number
  showPasteButton?: boolean
  pasteTestId?: string
  inputTestId?: string
  disabled?: boolean
}

export function SecretInput({
  label,
  value,
  onChange,
  hasStored,
  maskedValue,
  placeholder = 'Masukkan kunci rahasia...',
  maxLength = 500,
  showPasteButton = true,
  pasteTestId,
  inputTestId,
  disabled = false,
}: SecretInputProps) {
  const [visible, setVisible] = useState(false)
  const [pasting, setPasting] = useState(false)
  const [pasteNote, setPasteNote] = useState<{ type: 'ok' | 'err'; text: string } | null>(null)
  const inputRef = useRef<HTMLInputElement | null>(null)

  async function handlePasteClick() {
    if (disabled || pasting) return
    setPasting(true)
    setPasteNote(null)
    try {
      const res = await readClipboardTextForPaste()
      if (res.ok && res.text) {
        const cleaned = res.text.trim().slice(0, maxLength)
        onChange(cleaned)
        setPasteNote({ type: 'ok', text: 'Kunci API sudah ditempel.' })
        return
      }
      inputRef.current?.focus()
      if (typeof window !== 'undefined' && typeof window.requestAnimationFrame === 'function') {
        window.requestAnimationFrame(() => inputRef.current?.focus())
      }
      if (res.reason === 'empty') {
        setPasteNote({
          type: 'err',
          text: 'Belum ada tulisan yang disalin di HP. Salin dulu kunci API, lalu tekan Tempel atau ketuk tahan kotak di atas untuk menempel.',
        })
      } else {
        setPasteNote({
          type: 'err',
          text: 'HP menolak tempel otomatis. Tekan ulang tombol Tempel atau ketuk tahan kotak API Key di atas untuk menempel tanpa mengetik satu per satu.',
        })
      }
    } finally {
      setPasting(false)
    }
  }

  return (
    <div>
      <div className="mb-1 flex items-center justify-between gap-2">
        <label className="text-[12px] font-bold text-[var(--blue-navy-text)]">{label}</label>
        {hasStored && (
          <span className="pond-meta font-semibold text-[var(--blue-pond)]">
            Tersimpan: {maskedValue || '••••••••'}
          </span>
        )}
      </div>
      <div className="flex items-stretch gap-1.5">
        <div className="relative flex min-w-0 flex-1 items-center">
          <input
            ref={inputRef}
            type={visible ? 'text' : 'password'}
            value={value}
            maxLength={maxLength}
            autoComplete="off"
            autoCorrect="off"
            autoCapitalize="none"
            spellCheck={false}
            data-allow-paste={!disabled ? 'true' : undefined}
            data-testid={inputTestId}
            disabled={disabled}
            onChange={(e) => {
              onChange(e.target.value)
              if (pasteNote) setPasteNote(null)
            }}
            placeholder={
              disabled
                ? 'Terkunci — pesan & aktifkan Add-On terlebih dahulu'
                : hasStored
                  ? `${maskedValue || '••••••••'} (kosongkan jika tetap)`
                  : placeholder
            }
            className="pond-input min-h-[44px] w-full select-text pr-16 pl-3 text-[13px] font-medium disabled:cursor-not-allowed disabled:bg-[#F1F6FA] disabled:text-[#64748B]"
          />
          <button
            type="button"
            disabled={disabled}
            onClick={() => setVisible((prev) => !prev)}
            aria-label={visible ? `Sembunyikan ${label}` : `Tampilkan ${label}`}
            className="z-10 absolute right-1.5 h-[32px] rounded-[8px] border border-[var(--border)] bg-[var(--blue-water-bg-2)] px-2 text-[11px] font-bold text-[var(--blue-pond)] hover:bg-[var(--aqua-soft)] disabled:cursor-not-allowed disabled:opacity-45"
          >
            {visible ? 'Tutup' : 'Lihat'}
          </button>
        </div>
        {showPasteButton && (
          <button
            type="button"
            disabled={disabled || pasting}
            data-testid={pasteTestId}
            onClick={() => void handlePasteClick()}
            className="anim-bounce-btn inline-flex min-h-[44px] shrink-0 items-center justify-center gap-1 rounded-[12px] border border-[#0A6EBD] bg-[#EFF8FD] px-3 text-[12px] font-extrabold text-[#063A5E] hover:bg-[#D9F0FB] disabled:cursor-not-allowed disabled:opacity-50"
          >
            <svg
              aria-hidden="true"
              viewBox="0 0 24 24"
              className="h-4 w-4 shrink-0"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.1"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <rect x="8" y="2" width="8" height="4" rx="1" />
              <path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2" />
            </svg>
            <span>{pasting ? '...' : 'Tempel'}</span>
          </button>
        )}
      </div>
      {pasteNote && (
        <p
          role="status"
          className={`mt-1 text-[11px] font-semibold leading-snug ${
            pasteNote.type === 'ok' ? 'text-[#0A6EBD]' : 'text-[#B45309]'
          }`}
        >
          {pasteNote.text}
        </p>
      )}
    </div>
  )
}

interface IntegrationOwnerShellProps {
  appTitle: string
  appSubtitle: string
  headerTitle: string
  headerSubtitle: string
  feedback: { type: 'ok' | 'err'; text: string } | null
  loading?: boolean
  loadingText?: string
  children: ReactNode
}

export function IntegrationOwnerShell({
  appTitle,
  appSubtitle,
  headerTitle,
  headerSubtitle,
  feedback,
  loading = false,
  loadingText = 'Menyiapkan konfigurasi integrasi...',
  children,
}: IntegrationOwnerShellProps) {
  const { user } = useAuth()
  const isOwner = user?.role === 'owner'

  return (
    <AppShell title={appTitle} subtitle={appSubtitle}>
      <div className="flex flex-col gap-[8px] lg:gap-4">
        <SettingsPageHeader title={headerTitle} subtitle={headerSubtitle} />

        {!isOwner ? (
          <AccessGuardNotice
            badgeText="Khusus Pemilik (Owner)"
            title="Akses Integrasi Terbatas"
            message="Hanya Owner Farm yang berhak melihat, menyimpan, atau menguji kredensial integrasi vendor."
          />
        ) : (
          <>
            <SettingsFeedbackBanner feedback={feedback} />
            {loading ? (
              <div className="grid grid-cols-1 gap-[8px] lg:grid-cols-2 lg:gap-4">
                <CardLoadingSkeleton variant="detail" label={loadingText} />
                <CardLoadingSkeleton variant="detail" label="Menyiapkan status koneksi..." />
              </div>
            ) : (
              children
            )}
          </>
        )}
      </div>
    </AppShell>
  )
}

export function TestStatusBadge({
  status,
  latencyMs,
}: {
  status: string | null
  latencyMs?: number | null
}) {
  if (!status) return null
  const isOk = status === 'success'
  return (
    <span
      className={`pond-chip pond-meta px-2 py-0.5 font-bold ${
        isOk
          ? 'bg-[var(--blue-pond)] text-white'
          : 'bg-[var(--danger-bg)] text-[var(--danger)]'
      }`}
    >
      {isOk
        ? `Berhasil${typeof latencyMs === 'number' && latencyMs > 0 ? ` · ${latencyMs} ms` : ''}`
        : 'Gagal'}
    </span>
  )
}

export function TestMessageBox({
  status,
  message,
  latencyMs,
}: {
  status: string | null
  message: string | null
  latencyMs?: number | null
}) {
  if (!message) return null
  const isOk = status === 'success'
  return (
    <div
      className={`pond-meta rounded-[10px] border px-2.5 py-1.5 font-semibold ${
        isOk
          ? 'border-[var(--blue-pond)]/30 bg-[var(--aqua-soft)] text-[var(--blue-deep)]'
          : 'border-[var(--danger)]/35 bg-[var(--danger-bg)] text-[var(--danger)]'
      }`}
    >
      {message}
      {typeof latencyMs === 'number' && latencyMs > 0 ? ` (${latencyMs} ms)` : ''}
    </div>
  )
}
