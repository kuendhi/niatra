import { useCallback, useEffect, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { AccessGuardNotice } from '../AccessGuardNotice'
import { AppShell } from '../AppShell'
import { CardLoadingSkeleton } from '../CardLoadingSkeleton'
import { FinancePageHeader } from './FinancePageHeader'
import {
  billingCycleLabel,
  generateRecurringNow,
  getRecurringInvoices,
  getRecurringSchedules,
  toggleRecurringSchedule,
  type RecurringInvoiceDto,
  type RecurringInvoiceStatus,
  type RecurringScheduleDto,
  type RecurringScheduleType,
} from '../../services/recurringService'
import { exportFinancialReportPdf } from '../../services/financeService'
import { useAccess } from '../../utils/access'
import { showNiatraToast } from '../../utils/androidBridge'
import { formatTanggalId } from '../../utils/dateId'
import { formatRupiah } from '../../utils/formatters'
import { getStaggerStyle } from '../../utils/staggerAnimation'

interface RecurringLedgerBoardProps {
  mode: RecurringScheduleType
}

export function RecurringLedgerBoard({ mode }: RecurringLedgerBoardProps) {
  const { canAccess } = useAccess()
  const canView = canAccess('finance_sak', 'view')
  const canEdit = canAccess('finance_sak', 'create_edit')
  const location = useLocation()
  const flashSuccess = (location.state as { successMessage?: string } | null)?.successMessage || ''

  const isIncome = mode === 'income'
  const [schedules, setSchedules] = useState<RecurringScheduleDto[]>([])
  const [invoices, setInvoices] = useState<RecurringInvoiceDto[]>([])
  const [totalUnpaid, setTotalUnpaid] = useState('0.00')
  const [totalPaid, setTotalPaid] = useState('0.00')
  const [newlyGenerated, setNewlyGenerated] = useState(0)
  const [statusFilter, setStatusFilter] = useState<'all' | RecurringInvoiceStatus>('all')
  const [loading, setLoading] = useState(true)
  const [exportingPdf, setExportingPdf] = useState(false)
  const [busyId, setBusyId] = useState<string | null>(null)
  const [noticeMsg, setNoticeMsg] = useState(flashSuccess)
  const [errorMsg, setErrorMsg] = useState('')

  const loadBoard = useCallback(async () => {
    if (!canView) return
    setLoading(true)
    setErrorMsg('')
    try {
      const schedRes = await getRecurringSchedules(mode, { include_inactive: true })
      const invRes = await getRecurringInvoices({
        invoice_type: mode,
        status: statusFilter === 'all' ? undefined : statusFilter,
      })
      setSchedules(schedRes.items)
      setNewlyGenerated(schedRes.unpaid_summary.newly_generated_count)
      setInvoices(invRes.items)
      setTotalUnpaid(invRes.total_unpaid)
      setTotalPaid(invRes.total_paid)
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : `Gagal memuat data ${isIncome ? 'pemasukan tetap' : 'pengeluaran tetap'}.`,
      )
    } finally {
      setLoading(false)
    }
  }, [canView, isIncome, mode, statusFilter])

  useEffect(() => {
    void loadBoard()
  }, [loadBoard])

  async function handleToggle(publicId: string) {
    if (!canEdit || busyId) return
    setBusyId(publicId)
    setErrorMsg('')
    try {
      await toggleRecurringSchedule(publicId)
      await loadBoard()
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal mengubah status jadwal.')
    } finally {
      setBusyId(null)
    }
  }

  async function handleGenerateNow(publicId: string) {
    if (!canEdit || busyId) return
    setBusyId(publicId)
    setErrorMsg('')
    setNoticeMsg('')
    try {
      const inv = await generateRecurringNow(publicId)
      setNoticeMsg(`Tagihan ${inv.invoice_number} (${inv.period_label}) berhasil diterbitkan.`)
      await loadBoard()
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal menerbitkan tagihan periode ini.')
    } finally {
      setBusyId(null)
    }
  }

  async function handleExportPdf() {
    if (exportingPdf) return
    setExportingPdf(true)
    setErrorMsg('')
    try {
      const reportType = isIncome ? 'recurring_incomes' : 'recurring_expenses'
      const mode = await exportFinancialReportPdf(reportType, {
        status: statusFilter === 'all' ? undefined : statusFilter,
      })
      showNiatraToast(
        mode === 'android_bridge' || mode === 'android_url'
          ? `File ${pageTitle} PDF (A4) telah dikirim ke Aplikasi Android.`
          : `Laporan ${pageTitle} PDF (A4) siap dicetak/disimpan.`,
        'info',
      )
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : `Gagal membuat file PDF ${pageTitle} A4.`)
    } finally {
      setExportingPdf(false)
    }
  }

  const pageTitle = isIncome ? 'Pemasukan Tetap' : 'Pengeluaran Tetap'
  const pageSubtitle = isIncome
    ? 'Opsional — cocok untuk perawatan kolam rutin, sewa, atau jasa berlangganan yang ditagihkan otomatis.'
    : 'Opsional — cocok untuk langganan aplikasi, sewa tempat, gaji tetap, atau internet bulanan.'
  const createTo = isIncome
    ? '/app/finance/recurring-incomes/new'
    : '/app/finance/recurring-expenses/new'
  const createLabel = isIncome
    ? '+ Buat Jadwal Pemasukan Tetap'
    : '+ Buat Jadwal Pengeluaran Tetap'

  return (
    <AppShell title={pageTitle} subtitle={isIncome ? 'Tagihan Pelanggan Rutin' : 'Biaya Berulang Rutin'}>
      {!canView ? (
        <AccessGuardNotice
          badgeText="Akses Terbatas"
          title={`Menu ${pageTitle} Tidak Dibuka`}
          message="Peran akun Anda belum memiliki izin melihat Keuangan & SAK."
        />
      ) : (
        <div className="flex flex-col gap-[8px] lg:gap-4">
          <FinancePageHeader
            title={isIncome ? 'Pemasukan Tetap (Tagihan Pelanggan)' : 'Pengeluaran Tetap (Tagihan Rutin)'}
            subtitle={pageSubtitle}
            onExportPdf={() => void handleExportPdf()}
            exportingPdf={exportingPdf}
            primaryAction={
              canEdit ? (
                <Link
                  to={createTo}
                  className="pond-btn-primary anim-bounce-btn inline-flex min-h-[42px] items-center justify-center px-3.5 text-[12.5px]"
                >
                  {createLabel}
                </Link>
              ) : undefined
            }
          />

          {(noticeMsg || newlyGenerated > 0) && (
            <div className="rounded-[12px] border border-[var(--blue-pond)]/35 bg-[var(--aqua-soft)] px-3 py-2 text-[12px] font-semibold text-[var(--blue-deep)]">
              {noticeMsg || `${newlyGenerated} tagihan periode jatuh tempo baru diterbitkan otomatis.`}
            </div>
          )}

          {errorMsg && (
            <div className="rounded-[12px] border border-[var(--danger)]/35 bg-[var(--danger-bg)] px-3 py-2 text-[12px] font-semibold text-[var(--danger)]">
              {errorMsg}
            </div>
          )}

          {/* Ringkasan Tagihan */}
          <section className="anim-panel-enter grid grid-cols-2 gap-[6px] lg:gap-4">
            <div className="pond-card p-2.5 lg:p-4">
              <p className="pond-meta font-semibold text-[var(--text-muted)]">
                Belum Lunas ({invoices.filter((i) => i.status === 'unpaid').length})
              </p>
              <p className="mt-0.5 text-[16px] font-extrabold text-[#EF4444] lg:text-[22px]">
                {loading ? (
                  <span className="pond-shimmer mt-1 inline-block h-5 w-28 rounded-[6px]" aria-label="Menghitung belum lunas..." />
                ) : (
                  formatRupiah(totalUnpaid)
                )}
              </p>
            </div>
            <div className="pond-card p-2.5 lg:p-4">
              <p className="pond-meta font-semibold text-[var(--text-muted)]">
                Sudah Lunas ({invoices.filter((i) => i.status === 'paid').length})
              </p>
              <p className="mt-0.5 text-[16px] font-extrabold text-[#0A6EBD] lg:text-[22px]">
                {loading ? (
                  <span className="pond-shimmer mt-1 inline-block h-5 w-28 rounded-[6px]" aria-label="Menghitung sudah lunas..." />
                ) : (
                  formatRupiah(totalPaid)
                )}
              </p>
            </div>
          </section>

          {/* Bagian Jadwal Aktif */}
          <section className="pond-card flex flex-col gap-2 p-[8px] sm:p-3 lg:p-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="pond-h2 text-[var(--blue-navy-text)]">
                {isIncome ? 'Jadwal Aktif' : 'Jadwal Pengeluaran Tetap'} ({schedules.length})
              </h2>
            </div>

            {loading ? (
              <CardLoadingSkeleton variant="list" wrapped={false} rows={2} label="Menyiapkan jadwal rutin..." />
            ) : schedules.length === 0 ? (
              <p className="pond-meta py-2 text-[var(--text-muted)]">
                Belum ada jadwal rutin. Klik "{createLabel}" jika usaha memiliki tagihan berulang.
              </p>
            ) : (
              <div className="grid grid-cols-1 gap-[6px] md:grid-cols-2 lg:gap-3">
                {schedules.map((sched, idx) => (
                  <article
                    key={sched.public_id}
                    style={getStaggerStyle(idx)}
                    className="anim-stagger-card flex flex-col justify-between gap-2 rounded-[12px] border border-[var(--border)] bg-[var(--blue-water-bg-2)] p-[8px] sm:p-2.5"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1">
                          <span
                            className={`pond-chip px-2 py-0.5 text-[10px] font-bold ${
                              sched.is_active
                                ? 'bg-[#0A6EBD] text-white'
                                : 'bg-slate-200 text-slate-700'
                            }`}
                          >
                            {sched.is_active ? 'Aktif' : 'Dijeda'}
                          </span>
                          <span className="pond-chip bg-white px-2 py-0.5 text-[10px] font-bold text-[var(--blue-deep)]">
                            {billingCycleLabel(sched.billing_cycle)}
                          </span>
                          <span className="pond-meta text-[var(--text-muted)]">
                            {sched.category_account_code}
                          </span>
                        </div>
                        <p className="mt-1 truncate text-[13.5px] font-extrabold text-[var(--blue-navy-text)]">
                          {sched.title}
                        </p>
                        <p className="pond-meta truncate font-semibold text-[var(--blue-deep)]">
                          {isIncome && sched.customer_public_id ? (
                            <Link
                              to={`/app/customers/${sched.customer_public_id}`}
                              className="underline decoration-[#2EC5E6] underline-offset-2 hover:text-[#0A6EBD]"
                            >
                              {sched.customer_name}
                            </Link>
                          ) : (
                            sched.counterparty_name || '-'
                          )}
                        </p>
                        <p className="pond-meta text-[var(--text-muted)]">
                          Jadwal Berikutnya: {formatTanggalId(sched.next_run_date)}
                        </p>
                      </div>
                      <p
                        className={`shrink-0 text-[14px] font-extrabold ${
                          isIncome ? 'text-[#0A6EBD]' : 'text-[var(--blue-deep)]'
                        }`}
                      >
                        {formatRupiah(sched.amount)}
                      </p>
                    </div>

                    {canEdit && (
                      <div className="flex flex-wrap items-center gap-1.5 border-t border-[var(--border-soft)] pt-1.5">
                        <button
                          type="button"
                          disabled={busyId === sched.public_id}
                          onClick={() => void handleToggle(sched.public_id)}
                          className="pond-btn-secondary min-h-[34px] px-2.5 text-[11px]"
                        >
                          {sched.is_active ? 'Nonaktifkan' : 'Aktifkan'}
                        </button>
                        <Link
                          to={`/app/finance/recurring/${sched.public_id}/edit`}
                          className="pond-btn-secondary inline-flex min-h-[34px] items-center px-2.5 text-[11px]"
                        >
                          Edit
                        </Link>
                        {sched.is_active && (
                          <button
                            type="button"
                            disabled={busyId === sched.public_id}
                            onClick={() => void handleGenerateNow(sched.public_id)}
                            className="ml-auto inline-flex min-h-[34px] items-center rounded-[10px] bg-[#0A6EBD] px-2.5 text-[11px] font-bold text-white hover:bg-[#085A9C] disabled:opacity-50"
                          >
                            Terbitkan Sekarang
                          </button>
                        )}
                      </div>
                    )}
                  </article>
                ))}
              </div>
            )}
          </section>

          {/* Bagian Daftar Tagihan / Bukti Terbit */}
          <section className="pond-card flex flex-col gap-2 p-[8px] sm:p-3 lg:p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="pond-h2 text-[var(--blue-navy-text)]">
                {isIncome
                  ? 'Tagihan Terbit (Invoice Rutin)'
                  : 'Daftar Bukti Tagihan / Pengeluaran Tetap'}
              </h2>
              <div className="flex gap-1">
                {(
                  [
                    { key: 'all', label: 'Semua' },
                    { key: 'unpaid', label: 'Belum Lunas' },
                    { key: 'paid', label: 'Lunas' },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.key}
                    type="button"
                    onClick={() => setStatusFilter(tab.key)}
                    className={`pond-chip min-h-[32px] border px-2.5 text-[11px] font-bold ${
                      statusFilter === tab.key
                        ? 'border-[var(--blue-pond)] bg-[var(--blue-pond)] text-white'
                        : 'border-[var(--border)] bg-white text-[var(--blue-deep)]'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
            </div>

            {loading ? (
              <CardLoadingSkeleton variant="list" wrapped={false} rows={3} label="Menyiapkan daftar tagihan..." />
            ) : invoices.length === 0 ? (
              <p className="pond-meta py-2 text-[var(--text-muted)]">
                Belum ada tagihan pada filter ini.
              </p>
            ) : (
              <div className="grid grid-cols-1 gap-[6px] md:grid-cols-2 lg:gap-3">
                {invoices.map((inv, idx) => {
                  const isPaid = inv.status === 'paid'
                  return (
                    <article
                      key={inv.public_id}
                      style={getStaggerStyle(idx)}
                      className="anim-stagger-card flex flex-col justify-between gap-2 rounded-[12px] border border-[var(--border)] bg-white p-[8px] sm:p-3"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-1">
                            <span
                              className={`pond-chip px-2 py-0.5 text-[10px] font-bold ${
                                isPaid
                                  ? 'bg-[#0A6EBD] text-white'
                                  : 'bg-[var(--danger-bg)] text-[#EF4444]'
                              }`}
                            >
                              {isPaid ? 'Lunas' : 'Belum Lunas'}
                            </span>
                            <span className="pond-meta font-bold text-[var(--blue-deep)]">
                              {inv.period_label}
                            </span>
                          </div>
                          <p className="mt-1 text-[13px] font-extrabold text-[var(--blue-navy-text)]">
                            {inv.invoice_number} · {inv.counterparty_name}
                          </p>
                          <p className="pond-meta truncate text-[var(--text-muted)]">
                            {inv.title} · Jatuh tempo: {inv.due_date}
                          </p>
                        </div>
                        <p
                          className={`shrink-0 text-[14.5px] font-extrabold ${
                            isPaid ? 'text-[#0A6EBD]' : 'text-[#EF4444]'
                          }`}
                        >
                          {formatRupiah(inv.grand_total)}
                        </p>
                      </div>

                      <div className="flex flex-wrap gap-[6px] border-t border-[var(--border-soft)] pt-2">
                        <Link
                          to={`/app/finance/documents/a4/${inv.public_id}`}
                          className="pond-btn-secondary inline-flex min-h-[38px] flex-1 items-center justify-center px-3 text-[12px]"
                        >
                          {isIncome ? 'Buka Invoice A4' : 'Bukti A4'}
                        </Link>
                        {!isPaid && canEdit && (
                          <Link
                            to={`/app/finance/recurring-invoices/${inv.public_id}/pay`}
                            className="pond-btn-primary inline-flex min-h-[38px] flex-1 items-center justify-center px-3 text-[12px]"
                          >
                            {isIncome ? 'Catat Lunas' : 'Bayar Sekarang'}
                          </Link>
                        )}
                      </div>
                    </article>
                  )
                })}
              </div>
            )}
          </section>
        </div>
      )}
    </AppShell>
  )
}
