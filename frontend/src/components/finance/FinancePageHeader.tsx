import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { getDatePresetRange } from '../../services/financeService'

interface FinancePageHeaderProps {
  title: string
  subtitle?: string
  backTo?: string
  backLabel?: string
  dateMode?: 'range' | 'as_of' | 'none'
  startDate?: string
  endDate?: string
  asOfDate?: string
  onDateRangeChange?: (start: string, end: string) => void
  onAsOfDateChange?: (asOf: string) => void
  onExportCsv?: () => void
  exportingCsv?: boolean
  exportLabel?: string
  onExportPdf?: () => void
  exportingPdf?: boolean
  exportPdfLabel?: string
  allowAllTime?: boolean
  primaryAction?: ReactNode
}

export function FinancePageHeader({
  title,
  subtitle,
  backTo = '/app/finance',
  backLabel = 'Kembali',
  dateMode = 'none',
  startDate = '',
  endDate = '',
  asOfDate = '',
  onDateRangeChange,
  onAsOfDateChange,
  onExportCsv,
  exportingCsv = false,
  exportLabel = 'Unduh CSV',
  onExportPdf,
  exportingPdf = false,
  exportPdfLabel = 'Cetak PDF (A4)',
  allowAllTime = false,
  primaryAction,
}: FinancePageHeaderProps) {
  function applyPreset(preset: 'all_time' | 'today' | 'this_month' | 'last_month') {
    if (!onDateRangeChange) return
    if (preset === 'all_time') {
      onDateRangeChange('', '')
      return
    }
    const range = getDatePresetRange(preset)
    onDateRangeChange(range.startDate, range.endDate)
  }

  const isAllTimeActive = allowAllTime && !startDate && !endDate

  return (
    <section className="pond-card anim-panel-enter flex flex-col gap-2 p-2.5 lg:p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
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

        <div className="flex flex-wrap items-center gap-1.5">
          {onExportPdf && (
            <button
              type="button"
              data-testid="finance-export-pdf-btn"
              disabled={exportingPdf}
              onClick={onExportPdf}
              className="pond-btn-primary anim-bounce-btn inline-flex min-h-[44px] items-center gap-1.5 px-3.5 text-[12.5px] font-extrabold disabled:opacity-60"
            >
              <svg
                aria-hidden="true"
                viewBox="0 0 24 24"
                className="h-4 w-4 shrink-0"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.2"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  d="M7 17H5a2 2 0 0 1-2-2v-4a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v4a2 2 0 0 1-2 2h-2M7 9V4h10v5M7 14h10v6H7v-6Z"
                />
              </svg>
              <span>{exportingPdf ? 'Menyiapkan PDF A4...' : exportPdfLabel}</span>
            </button>
          )}
          {onExportCsv && (
            <button
              type="button"
              disabled={exportingCsv}
              onClick={onExportCsv}
              className="pond-btn-secondary anim-bounce-btn min-h-[44px] px-3 text-[12px] disabled:opacity-55"
            >
              {exportingCsv ? 'Mengunduh...' : exportLabel}
            </button>
          )}
          {primaryAction}
        </div>
      </div>

      {dateMode === 'range' && onDateRangeChange && (
        <div className="flex flex-wrap items-center justify-between gap-1.5 border-t border-[var(--border-soft)] pt-2">
          <div className="flex flex-wrap items-center gap-1">
            {allowAllTime && (
              <button
                type="button"
                data-testid="finance-preset-all-time"
                onClick={() => applyPreset('all_time')}
                className={`pond-chip anim-bounce-btn min-h-[34px] border px-2.5 text-[11px] font-bold ${
                  isAllTimeActive
                    ? 'border-[#0A6EBD] bg-[#0A6EBD] text-white'
                    : 'border-[var(--border)] bg-[var(--blue-water-bg-2)] text-[var(--blue-deep)] hover:bg-[var(--aqua-soft)]'
                }`}
              >
                Semua Data
              </button>
            )}
            <button
              type="button"
              onClick={() => applyPreset('today')}
              className="pond-chip anim-bounce-btn min-h-[34px] border border-[var(--border)] bg-[var(--blue-water-bg-2)] px-2.5 text-[11px] font-bold text-[var(--blue-deep)] hover:bg-[var(--aqua-soft)]"
            >
              Hari Ini
            </button>
            <button
              type="button"
              onClick={() => applyPreset('this_month')}
              className="pond-chip anim-bounce-btn min-h-[34px] border border-[var(--border)] bg-[var(--blue-water-bg-2)] px-2.5 text-[11px] font-bold text-[var(--blue-deep)] hover:bg-[var(--aqua-soft)]"
            >
              Bulan Ini
            </button>
            <button
              type="button"
              onClick={() => applyPreset('last_month')}
              className="pond-chip anim-bounce-btn min-h-[34px] border border-[var(--border)] bg-[var(--blue-water-bg-2)] px-2.5 text-[11px] font-bold text-[var(--blue-deep)] hover:bg-[var(--aqua-soft)]"
            >
              Bulan Lalu
            </button>
          </div>
          <div className="grid w-full grid-cols-2 gap-1.5 sm:w-auto sm:flex sm:items-center">
            <input
              type="date"
              aria-label="Dari Tanggal"
              value={startDate}
              onChange={(e) => onDateRangeChange(e.target.value, endDate)}
              className="pond-input min-h-[36px] px-2 text-[12px]"
            />
            <input
              type="date"
              aria-label="Sampai Tanggal"
              value={endDate}
              onChange={(e) => onDateRangeChange(startDate, e.target.value)}
              className="pond-input min-h-[36px] px-2 text-[12px]"
            />
          </div>
        </div>
      )}

      {dateMode === 'as_of' && onAsOfDateChange && (
        <div className="flex flex-wrap items-center justify-between gap-1.5 border-t border-[var(--border-soft)] pt-2">
          <span className="pond-meta font-bold text-[var(--text-muted)]">
            Posisi Neraca Per Tanggal:
          </span>
          <input
            type="date"
            aria-label="Per Tanggal"
            value={asOfDate}
            onChange={(e) => onAsOfDateChange(e.target.value)}
            className="pond-input min-h-[36px] px-2.5 text-[12px]"
          />
        </div>
      )}
    </section>
  )
}
