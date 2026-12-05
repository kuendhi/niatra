import type { CreditLevel } from '../services/customerService'
import { formatRupiah } from '../utils/formatters'

export interface CreditStatusLike {
  total_orders?: number
  total_debt?: string | number | null
  total_pos_debt?: string | number | null
  unpaid_orders_count?: number
  nearest_due_date?: string | null
  max_overdue_days?: number
  days_until_due?: number | null
  credit_status?: string
  credit_badge?: string
  credit_label?: string
  credit_level?: CreditLevel
}

export function formatDueDateShort(isoDate: string | null | undefined): string {
  if (!isoDate) return '-'
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(isoDate.trim())
  if (!m) return isoDate
  return `${m[3]}/${m[2]}/${m[1]}`
}

export function formatDueStatusText(
  dueDate: string | null | undefined,
  maxOverdueDays = 0,
  daysUntilDue?: number | null,
): string {
  if (!dueDate && maxOverdueDays <= 0) return 'Belum ada tanggal jatuh tempo'
  const dateLabel = formatDueDateShort(dueDate)
  if (maxOverdueDays > 0) {
    return `Lewat ${maxOverdueDays} hari dari jatuh tempo ${dateLabel}`
  }
  if (typeof daysUntilDue === 'number') {
    if (daysUntilDue === 0) return `Jatuh tempo hari ini (${dateLabel})`
    if (daysUntilDue > 0) return `Jatuh tempo ${dateLabel} (${daysUntilDue} hari lagi)`
  }
  return `Jatuh tempo ${dateLabel}`
}

export function CustomerCreditBadge({
  credit,
  compact = false,
}: {
  credit: CreditStatusLike | null | undefined
  compact?: boolean
}) {
  if (!credit || !credit.credit_status) return null
  const status = credit.credit_status
  const level = credit.credit_level || 'normal'
  const badge = credit.credit_badge || status

  if (status === 'NEW' && compact) return null

  let palette = 'border border-[#D6EBF7] bg-[#EFF8FD] text-[#063A5E]'
  if (level === 'critical' || status === 'KOL_5') {
    palette = 'border border-[#DC2626] bg-[#DC2626] text-white'
  } else if (level === 'danger' || status === 'KOL_3' || status === 'KOL_4') {
    palette = 'border border-[#DC2626]/60 bg-[#FEE2E2] text-[#DC2626]'
  } else if (
    level === 'warning' ||
    status === 'KOL_1' ||
    status === 'KOL_2' ||
    status === 'OVERDUE_SOFT'
  ) {
    palette = 'border border-[#D97706]/50 bg-[#FEF3C7] text-[#D97706]'
  } else if (status === 'ACTIVE_DEBT') {
    palette = 'border border-[#D97706]/40 bg-[#FEF3C7]/70 text-[#B45309]'
  } else if (level === 'recommended' || status === 'RECOMMENDED') {
    palette = 'border border-[#0A6EBD]/40 bg-[#E6F4FB] text-[#0A6EBD]'
  }

  return (
    <span
      className={`pond-chip inline-flex items-center font-extrabold ${palette} ${
        compact ? 'px-1.5 py-0.5 text-[9.5px]' : 'px-2 py-0.5 text-[10px]'
      }`}
    >
      {badge}
    </span>
  )
}

export function CustomerCreditBanner({
  credit,
  customerName,
  testId = 'customer-credit-banner',
}: {
  credit: CreditStatusLike | null | undefined
  customerName?: string | null
  testId?: string
}) {
  if (!credit || !credit.credit_status || credit.credit_status === 'NEW') {
    return null
  }

  const status = credit.credit_status
  const rawDebt = credit.total_debt ?? credit.total_pos_debt ?? '0.00'
  const debtNum = Number(rawDebt || 0)
  const overdueDays = credit.max_overdue_days ?? 0
  const dueText = formatDueStatusText(
    credit.nearest_due_date,
    overdueDays,
    credit.days_until_due,
  )

  const isSevere = status === 'KOL_3' || status === 'KOL_4' || status === 'KOL_5'
  const isWarning =
    status === 'KOL_1' || status === 'KOL_2' || status === 'OVERDUE_SOFT'
  const isActiveDebt = status === 'ACTIVE_DEBT' && debtNum > 0
  const isRecommended = status === 'RECOMMENDED' && debtNum <= 0

  if (isSevere) {
    return (
      <div
        role="alert"
        data-testid={testId}
        className="niatra-kol-alert-danger mt-2 rounded-[12px] border-2 border-[#DC2626] bg-[#FEE2E2] p-2.5 text-[#7F1D1D]"
      >
        <div className="flex items-start gap-2">
          <svg
            aria-hidden="true"
            viewBox="0 0 24 24"
            className="mt-0.5 h-5 w-5 shrink-0 text-[#DC2626]"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.4"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="m10.29 3.86-8.48 14.14A2 2 0 0 0 3.53 21h16.94a2 2 0 0 0 1.72-3L13.71 3.86a2 2 0 0 0-3.42 0Z" />
            <path d="M12 9v4" />
            <path d="M12 17h.01" />
          </svg>
          <div className="min-w-0 flex-1">
            <p className="text-[12.5px] font-extrabold uppercase tracking-wide text-[#DC2626]">
              PERINGATAN KERAS: {credit.credit_label || credit.credit_badge}
            </p>
            <p className="mt-0.5 text-[12px] font-bold text-[#0B2A3F]">
              {customerName ? `${customerName} · ` : ''}Sisa Hutang:{' '}
              <span className="text-[#DC2626]">{formatRupiah(rawDebt)}</span>
            </p>
            <p className="mt-0.5 text-[11px] font-bold text-[#991B1B]">{dueText}</p>
            <p className="mt-1 rounded-[8px] bg-white/80 px-2 py-1 text-[11px] font-extrabold text-[#DC2626]">
              Disarankan transaksi TUNAI / LUNAS di muka.
            </p>
          </div>
        </div>
      </div>
    )
  }

  if (isWarning) {
    return (
      <div
        role="alert"
        data-testid={testId}
        className="niatra-kol-alert-warning mt-2 rounded-[12px] border border-[#D97706] bg-[#FEF3C7] p-2.5 text-[#78350F]"
      >
        <div className="flex items-start gap-2">
          <svg
            aria-hidden="true"
            viewBox="0 0 24 24"
            className="mt-0.5 h-5 w-5 shrink-0 text-[#D97706]"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.2"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <circle cx="12" cy="12" r="10" />
            <path d="M12 8v4l2.5 2.5" />
          </svg>
          <div className="min-w-0 flex-1">
            <p className="text-[12px] font-extrabold uppercase text-[#D97706]">
              {credit.credit_label || credit.credit_badge}
            </p>
            <p className="mt-0.5 text-[12px] font-bold text-[#0B2A3F]">
              {customerName ? `${customerName} · ` : ''}Sisa Hutang:{' '}
              <span className="text-[#B45309]">{formatRupiah(rawDebt)}</span>
            </p>
            <p className="mt-0.5 text-[11px] font-semibold text-[#92400E]">{dueText}</p>
          </div>
        </div>
      </div>
    )
  }

  if (isActiveDebt) {
    return (
      <div
        data-testid={testId}
        className="mt-2 rounded-[12px] border border-[#D97706]/50 bg-[#EFF8FD] p-2.5 text-[#0B2A3F]"
      >
        <p className="text-[11.5px] font-extrabold text-[#B45309]">
          ADA PIUTANG BERJALAN · Sisa {formatRupiah(rawDebt)}
        </p>
        <p className="mt-0.5 text-[11px] font-semibold text-[#063A5E]">{dueText}</p>
      </div>
    )
  }

  if (isRecommended) {
    return (
      <div
        data-testid={testId}
        className="niatra-kol-alert-recommended mt-2 rounded-[12px] border border-[#0A6EBD] p-2.5 text-[#063A5E]"
      >
        <div className="flex items-start gap-2">
          <svg
            aria-hidden="true"
            viewBox="0 0 24 24"
            className="mt-0.5 h-5 w-5 shrink-0 text-[#0A6EBD]"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.3"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M12 2l2.9 6.26L22 9.27l-5 4.87L18.18 22 12 18.56 5.82 22 7 14.14 2 9.27l7.1-1.01L12 2z" />
          </svg>
          <div className="min-w-0 flex-1">
            <p className="text-[12px] font-extrabold text-[#0A6EBD]">
              Pelanggan Sangat Direkomendasikan
            </p>
            <p className="mt-0.5 text-[11px] font-semibold text-[#063A5E]">
              Riwayat pembayaran lancar / selalu tunai &amp; menguntungkan ({credit.total_orders ?? 1}{' '}
              transaksi lunas).
            </p>
          </div>
        </div>
      </div>
    )
  }

  return null
}
