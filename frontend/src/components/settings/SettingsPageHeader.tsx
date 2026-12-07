import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'

interface SettingsPageHeaderProps {
  title: string
  subtitle?: string
  backTo?: string
  backLabel?: string
  rightSlot?: ReactNode
}

export function SettingsPageHeader({
  title,
  subtitle,
  backTo = '/app/settings',
  backLabel = 'Kembali',
  rightSlot,
}: SettingsPageHeaderProps) {
  return (
    <section className="pond-card anim-panel-enter flex flex-wrap items-center justify-between gap-2 p-2.5 lg:p-4">
      <div className="flex min-w-0 items-center gap-2">
        <Link
          to={backTo}
          className="anim-bounce-btn inline-flex min-h-[36px] shrink-0 items-center rounded-[10px] border border-[var(--border)] bg-[var(--blue-water-bg-2)] px-2.5 text-[11.5px] font-bold text-[var(--blue-deep)] hover:bg-[var(--aqua-soft)]"
        >
          &larr; {backLabel}
        </Link>
        <div className="min-w-0">
          <h1 className="pond-h1 text-[var(--blue-navy-text)]">{title}</h1>
          {subtitle && (
            <p className="pond-meta text-[var(--text-muted)]">{subtitle}</p>
          )}
        </div>
      </div>

      {rightSlot && <div className="flex flex-wrap items-center gap-1.5">{rightSlot}</div>}
    </section>
  )
}

export function SettingsFeedbackBanner({
  feedback,
}: {
  feedback: { type: 'ok' | 'err'; text: string } | null
}) {
  if (!feedback) return null
  return (
    <div
      role="status"
      aria-live="polite"
      className={`pond-body rounded-[14px] border p-2.5 font-semibold ${
        feedback.type === 'ok'
          ? 'border-[var(--blue-pond)]/30 bg-[var(--aqua-soft)] text-[var(--blue-deep)]'
          : 'border-[var(--danger)]/35 bg-[var(--danger-bg)] text-[var(--danger)]'
      }`}
    >
      {feedback.text}
    </div>
  )
}
