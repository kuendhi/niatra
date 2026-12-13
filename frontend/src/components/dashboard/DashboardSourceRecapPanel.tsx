import { useState } from 'react'
import { type DashboardOwnerSummaryDto } from '../../services/dashboardService'
import { formatTanggalHariId } from '../../utils/dateId'
import { formatRupiah } from '../../utils/formatters'
import { CardLoadingSkeleton } from '../CardLoadingSkeleton'

interface DashboardSourceRecapPanelProps {
  summary: DashboardOwnerSummaryDto | null
  loading?: boolean
  pendingCount?: number
  locked?: boolean
}

function SourceRows({
  periodSuffix,
  posIncome,
  wizardIncome,
  invoiceIncome,
  posExpense,
  wizardExpense,
  invoiceExpense,
}: {
  periodSuffix: string
  posIncome?: string
  wizardIncome?: string
  invoiceIncome?: string
  posExpense?: string
  wizardExpense?: string
  invoiceExpense?: string
}) {
  const rows: Array<{ label: string; value?: string; kind: 'in' | 'out' }> = [
    { label: `Pemasukan POS${periodSuffix}`, value: posIncome, kind: 'in' },
    { label: `Pemasukan Wizard${periodSuffix}`, value: wizardIncome, kind: 'in' },
    { label: `Pemasukan Kuitansi / Tagihan${periodSuffix}`, value: invoiceIncome, kind: 'in' },
    { label: `Pengeluaran POS${periodSuffix}`, value: posExpense, kind: 'out' },
    { label: `Pengeluaran Wizard${periodSuffix}`, value: wizardExpense, kind: 'out' },
    { label: `Pengeluaran Kuitansi / Tagihan${periodSuffix}`, value: invoiceExpense, kind: 'out' },
  ]
  return (
    <ul className="mt-1.5 space-y-1">
      {rows.map((row) => (
        <li
          key={row.label}
          className="flex items-center justify-between gap-2 text-[12px] font-semibold text-[#0B2A3F]"
        >
          <span>{row.label}</span>
          <span
            className={
              row.kind === 'in' ? 'font-extrabold text-[#0A6EBD]' : 'font-extrabold text-[#B45309]'
            }
          >
            {formatRupiah(row.value || '0')}
          </span>
        </li>
      ))}
    </ul>
  )
}

export function DashboardSourceRecapPanel({
  summary,
  loading = false,
  pendingCount = 0,
  locked = false,
}: DashboardSourceRecapPanelProps) {
  const [openToday, setOpenToday] = useState(false)
  const [openWeek, setOpenWeek] = useState(false)

  if (loading && !summary) {
    return <CardLoadingSkeleton variant="detail" label="Menghitung rincian per sumber..." />
  }
  if (locked) {
    return (
      <section
        data-testid="dashboard-source-recap-locked"
        aria-label="Rincian per Sumber Terkunci"
        className="pond-card anim-panel-enter p-3 lg:p-4"
      >
        <p className="text-[13.5px] font-extrabold text-[#063A5E]">
          Rincian per Sumber &amp; Rekap Gabungan
        </p>
        <p className="mt-1.5 inline-flex min-h-[44px] items-center rounded-[11px] bg-[#FEF3C7] px-3 text-[12px] font-extrabold text-[#92400E]">
          Terkunci — peran Anda tidak membuka laporan keuangan. Hubungi owner untuk membuka aksesnya.
        </p>
      </section>
    )
  }

  if (!summary) {
    return null
  }

  const weekStartLabel = summary.week_start_date
    ? formatTanggalHariId(summary.week_start_date)
    : 'Senin'
  const weekNet =
    Number(summary.week_income_total || 0) - Number(summary.week_expense_total || 0)
  const todayNet =
    Number(summary.today_income_total || 0) - Number(summary.today_expense_total || 0)

  return (
    <section
      data-testid="dashboard-source-recap"
      aria-label="Rincian per Sumber dan Rekap Gabungan"
      className="pond-card anim-panel-enter p-3 lg:p-4"
    >
      <p className="text-[13.5px] font-extrabold text-[#063A5E]">
        Rincian per Sumber &amp; Rekap Gabungan
      </p>

      <div className="mt-2 border-t border-[#063A5E]/10 pt-2">
        <p className="text-[12px] font-bold text-[#0B2A3F]">
          Total Gabungan Hari Ini &bull; Masuk{' '}
          <span className="font-extrabold text-[#0A6EBD]">
            {formatRupiah(summary.today_income_total || '0')}
          </span>{' '}
          &bull; Keluar{' '}
          <span className="font-extrabold text-[#B45309]">
            {formatRupiah(summary.today_expense_total || '0')}
          </span>{' '}
          &bull; Selisih{' '}
          <span
            className={`font-extrabold ${todayNet < 0 ? 'text-[#DC2626]' : 'text-[#063A5E]'}`}
          >
            {todayNet < 0 ? '-' : ''}
            {formatRupiah(String(Math.abs(todayNet)))}
          </span>
        </p>
        {pendingCount > 0 && (
          <p
            data-testid="dashboard-pending-offline-note"
            className="mt-1.5 rounded-[10px] bg-[#FEF3C7] px-2.5 py-2 text-[12px] font-bold text-[#92400E]"
          >
            + {pendingCount} transaksi antrean offline menunggu disinkronkan (belum masuk angka
            di atas).
          </p>
        )}
        <button
          type="button"
          onClick={() => setOpenToday((prev) => !prev)}
          aria-expanded={openToday}
          className="anim-bounce-btn mt-1.5 flex min-h-[44px] w-full items-center justify-between rounded-[12px] bg-[#E6F4FB] px-3 text-left text-[12px] font-extrabold text-[#0A6EBD]"
        >
          <span>{openToday ? 'Tutup rincian hari ini' : 'Lihat rincian hari ini per sumber'}</span>
          <span aria-hidden="true">{openToday ? '▲' : '▼'}</span>
        </button>
        {openToday && (
          <SourceRows
            periodSuffix=""
            posIncome={summary.today_income_pos}
            wizardIncome={summary.today_income_wizard}
            invoiceIncome={summary.today_income_invoice}
            posExpense={summary.today_expense_pos}
            wizardExpense={summary.today_expense_wizard}
            invoiceExpense={summary.today_expense_invoice}
          />
        )}
      </div>

      <div className="mt-2 border-t border-[#063A5E]/10 pt-2">
        <p className="text-[12px] font-bold text-[#0B2A3F]">
          Total Gabungan Minggu Ini ({weekStartLabel} – Hari Ini) &bull; Masuk{' '}
          <span className="font-extrabold text-[#0A6EBD]">
            {formatRupiah(summary.week_income_total || '0')}
          </span>{' '}
          &bull; Keluar{' '}
          <span className="font-extrabold text-[#B45309]">
            {formatRupiah(summary.week_expense_total || '0')}
          </span>{' '}
          &bull; Selisih{' '}
          <span className={`font-extrabold ${weekNet < 0 ? 'text-[#DC2626]' : 'text-[#063A5E]'}`}>
            {weekNet < 0 ? '-' : ''}
            {formatRupiah(String(Math.abs(weekNet)))}
          </span>
        </p>
        <button
          type="button"
          onClick={() => setOpenWeek((prev) => !prev)}
          aria-expanded={openWeek}
          className="anim-bounce-btn mt-1.5 flex min-h-[44px] w-full items-center justify-between rounded-[12px] bg-[#E6F4FB] px-3 text-left text-[12px] font-extrabold text-[#0A6EBD]"
        >
          <span>{openWeek ? 'Tutup rincian minggu ini' : 'Lihat rincian minggu ini per sumber'}</span>
          <span aria-hidden="true">{openWeek ? '▲' : '▼'}</span>
        </button>
        {openWeek && (
          <SourceRows
            periodSuffix=" Minggu Ini"
            posIncome={summary.week_income_pos}
            wizardIncome={summary.week_income_wizard}
            invoiceIncome={summary.week_income_invoice}
            posExpense={summary.week_expense_pos}
            wizardExpense={summary.week_expense_wizard}
            invoiceExpense={summary.week_expense_invoice}
          />
        )}
      </div>
    </section>
  )
}
