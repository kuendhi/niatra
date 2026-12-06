import { useState, type ReactNode } from 'react'
import { AccessGuardNotice } from '../../AccessGuardNotice'
import { AppShell } from '../../AppShell'
import { CardLoadingSkeleton } from '../../CardLoadingSkeleton'
import { useAuth } from '../../../stores/authStore'
import { SettingsFeedbackBanner, SettingsPageHeader } from '../SettingsPageHeader'

interface SecretInputProps {
  label: string
  value: string
  onChange: (next: string) => void
  hasStored: boolean
  maskedValue: string
  placeholder?: string
  maxLength?: number
}

export function SecretInput({
  label,
  value,
  onChange,
  hasStored,
  maskedValue,
  placeholder = 'Masukkan kunci rahasia...',
  maxLength = 500,
}: SecretInputProps) {
  const [visible, setVisible] = useState(false)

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
      <div className="relative flex items-center">
        <input
          type={visible ? 'text' : 'password'}
          value={value}
          maxLength={maxLength}
          onChange={(e) => onChange(e.target.value)}
          placeholder={
            hasStored ? `${maskedValue || '••••••••'} (kosongkan jika tetap)` : placeholder
          }
          className="pond-input w-full pr-14 pl-3 text-[13px] font-medium"
        />
        <button
          type="button"
          onClick={() => setVisible((prev) => !prev)}
          aria-label={visible ? `Sembunyikan ${label}` : `Tampilkan ${label}`}
          className="absolute right-1.5 h-[28px] rounded-[8px] border border-[var(--border)] bg-[var(--blue-water-bg-2)] px-2 text-[11px] font-bold text-[var(--blue-pond)] hover:bg-[var(--aqua-soft)]"
        >
          {visible ? 'Tutup' : 'Lihat'}
        </button>
      </div>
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
