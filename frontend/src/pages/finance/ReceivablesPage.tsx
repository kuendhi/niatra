import { useCallback, useEffect, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { AccessGuardNotice } from '../../components/AccessGuardNotice'
import { AppShell } from '../../components/AppShell'
import { CardLoadingSkeleton } from '../../components/CardLoadingSkeleton'
import { FinancePageHeader } from '../../components/finance/FinancePageHeader'
import {
  exportFinancialReportPdf,
  getReceivables,
  type ReceivableListResponseDto,
} from '../../services/financeService'
import { paymentStatusMeta } from '../../components/pos/ReceiptPreviewModal'
import { useAccess } from '../../utils/access'
import { showNiatraToast } from '../../utils/androidBridge'
import { formatTanggalId } from '../../utils/dateId'
import { formatRupiah } from '../../utils/formatters'
import { getStaggerStyle } from '../../utils/staggerAnimation'

export function ReceivablesPage() {
  const { canAccess } = useAccess()
  const canView = canAccess('finance_sak', 'view')
  const canEdit = canAccess('finance_sak', 'create_edit')
  const location = useLocation()
  const flashSuccess = (location.state as { successMessage?: string } | null)?.successMessage || ''

  const [search, setSearch] = useState('')
  const [overdueOnly, setOverdueOnly] = useState(false)
  const [includePaid, setIncludePaid] = useState(false)
  const [data, setData] = useState<ReceivableListResponseDto | null>(null)
  const [loading, setLoading] = useState(true)
  const [exportingPdf, setExportingPdf] = useState(false)
  const [errorMsg, setErrorMsg] = useState('')

  const loadData = useCallback(async () => {
    if (!canView) return
    setLoading(true)
    setErrorMsg('')
    try {
      const res = await getReceivables({
        include_paid: includePaid,
        overdue_only: overdueOnly,
        search: search.trim() || undefined,
      })
      setData(res)
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal memuat daftar piutang.')
    } finally {
      setLoading(false)
    }
  }, [canView, includePaid, overdueOnly, search])

  useEffect(() => {
    void loadData()
  }, [loadData])

  async function handleExportPdf() {
    if (exportingPdf) return
    setExportingPdf(true)
    setErrorMsg('')
    try {
      const mode = await exportFinancialReportPdf('receivables', {
        include_paid: includePaid,
        overdue_only: overdueOnly,
        q: search.trim() || undefined,
      })
      showNiatraToast(
        mode === 'android_bridge' || mode === 'android_url'
          ? 'File Laporan Piutang PDF (A4) telah dikirim ke Aplikasi Android.'
          : 'Laporan Piutang PDF (A4) siap dicetak/disimpan.',
        'info',
      )
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal membuat file PDF Piutang A4.')
    } finally {
      setExportingPdf(false)
    }
  }

  return (
    <AppShell title="Piutang / Kasbon" subtitle="Tagihan Pelanggan Tempo">
      {!canView ? (
        <AccessGuardNotice
          badgeText="Akses Terbatas"
          title="Menu Piutang Tidak Dibuka"
          message="Peran akun Anda belum memiliki izin melihat Keuangan & SAK."
        />
      ) : (
        <div className="flex flex-col gap-[8px] lg:gap-4">
          <FinancePageHeader
            title="Daftar Piutang / Kasbon"
            subtitle="Pantau jatuh tempo dan catat pelunasan cicilan pelanggan."
            onExportPdf={() => void handleExportPdf()}
            exportingPdf={exportingPdf}
          />

          {flashSuccess && (
            <div className="rounded-[12px] border border-[var(--blue-pond)]/30 bg-[var(--aqua-soft)] px-3 py-2 text-[12px] font-semibold text-[var(--blue-deep)]">
              {flashSuccess}
            </div>
          )}

          {/* Banner Total Piutang Belum Lunas */}
          <section className="pond-card anim-panel-enter flex flex-wrap items-center justify-between gap-2 bg-[var(--blue-water-bg-2)] p-3 lg:p-4">
            <div>
              <p className="pond-meta font-bold uppercase text-[var(--text-muted)]">
                Total Piutang Belum Lunas
              </p>
              <p className="mt-0.5 text-[20px] font-extrabold text-[var(--blue-deep)] lg:text-[24px]">
                {loading ? (
                  <span className="pond-shimmer mt-1 inline-block h-6 w-32 rounded-[6px]" aria-label="Menghitung total piutang..." />
                ) : (
                  formatRupiah(data?.total_outstanding_debt ?? '0')
                )}
              </p>
            </div>
            {(data?.overdue_count ?? 0) > 0 && (
              <span className="pond-chip bg-[var(--danger-bg)] px-3 py-1 text-[11.5px] font-extrabold text-[var(--danger)]">
                {data?.overdue_count} Nota Lewat Tempo
              </span>
            )}
          </section>

          {/* Filter Pencarian & Chip */}
          <section className="pond-card flex flex-col gap-2 p-2.5 lg:flex-row lg:items-center lg:justify-between lg:p-3.5">
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Cari pembeli, No. Nota, atau item..."
              className="pond-input w-full px-2.5 lg:max-w-sm"
            />
            <div className="flex flex-wrap gap-2">
              <label className="inline-flex min-h-[36px] cursor-pointer items-center gap-1.5 rounded-[10px] border border-[var(--border)] bg-[var(--blue-water-bg-2)] px-2.5 text-[11.5px] font-bold">
                <input
                  type="checkbox"
                  checked={overdueOnly}
                  onChange={(e) => setOverdueOnly(e.target.checked)}
                />
                <span>Lewat Tempo Saja</span>
              </label>
              <label className="inline-flex min-h-[36px] cursor-pointer items-center gap-1.5 rounded-[10px] border border-[var(--border)] bg-[var(--blue-water-bg-2)] px-2.5 text-[11.5px] font-bold">
                <input
                  type="checkbox"
                  checked={includePaid}
                  onChange={(e) => setIncludePaid(e.target.checked)}
                />
                <span>Tampilkan Sudah Lunas</span>
              </label>
            </div>
          </section>

          {errorMsg && (
            <div className="rounded-[12px] border border-[var(--danger)]/35 bg-[var(--danger-bg)] px-3 py-2 text-[12px] font-semibold text-[var(--danger)]">
              {errorMsg}
            </div>
          )}

          {loading || !data ? (
            <CardLoadingSkeleton variant="list" rows={4} label="Menyiapkan daftar piutang..." />
          ) : data.items.length === 0 ? (
            <div className="pond-card p-4 text-center text-[var(--text-muted)]">
              Tidak ada tagihan piutang pada filter ini.
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-[6px] md:grid-cols-2 lg:gap-3">
              {data.items.map((item, idx) => {
                const statusInfo = paymentStatusMeta(item.payment_status)
                const isUnpaid = Number(item.remaining_debt) > 0
                return (
                  <article
                    key={item.sale_public_id}
                    style={getStaggerStyle(idx)}
                    className="pond-card anim-stagger-card flex flex-col justify-between gap-2 p-2.5 lg:p-4"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1">
                          <span className="text-[12.5px] font-extrabold text-[var(--blue-deep)]">
                            {item.invoice_number}
                          </span>
                          <span className={`pond-chip px-2 py-0.5 text-[10px] font-bold ${statusInfo.className}`}>
                            {statusInfo.label}
                          </span>
                          {item.is_overdue && (
                            <span className="pond-chip bg-[var(--danger-bg)] px-2 py-0.5 text-[10px] font-extrabold text-[var(--danger)]">
                              Lewat Tempo
                            </span>
                          )}
                        </div>
                        <p className="mt-1 truncate text-[13px] font-bold text-[var(--blue-navy-text)]">
                          {item.customer_name}
                        </p>
                        {item.items_summary && (
                          <p
                            data-testid="receivable-item-summary"
                            className="mt-0.5 truncate text-[11px] font-semibold text-[#0A6EBD]"
                          >
                            Item: {item.items_summary}
                          </p>
                        )}
                        <p className="pond-meta text-[var(--text-muted)]">
                          Total Nota: {formatRupiah(item.grand_total)} · Sudah Bayar:{' '}
                          {formatRupiah(item.paid_amount)}
                        </p>
                        {item.due_date && (
                          <p className="pond-meta font-semibold text-[var(--text-muted)]">
                            Jatuh Tempo: {formatTanggalId(item.due_date)}
                          </p>
                        )}
                      </div>

                      <div className="shrink-0 text-right">
                        <p className="pond-meta font-semibold text-[var(--text-muted)]">Sisa</p>
                        <p className="text-[15px] font-extrabold text-[var(--danger)]">
                          {formatRupiah(item.remaining_debt)}
                        </p>
                      </div>
                    </div>

                    {item.payments.length > 0 && (
                      <div className="rounded-[10px] bg-[var(--blue-water-bg-2)] px-2.5 py-1.5 text-[11px] text-[var(--text-muted)]">
                        Cicilan terakhir:{' '}
                        <strong className="text-[var(--blue-navy-text)]">
                          {formatRupiah(item.payments[0].amount)}
                        </strong>{' '}
                        ({formatTanggalId(item.payments[0].payment_date)})
                      </div>
                    )}

                    {canEdit && isUnpaid && (
                      <Link
                        to={`/app/finance/receivables/${encodeURIComponent(item.sale_public_id)}/pay`}
                        className="pond-btn-primary anim-bounce-btn flex min-h-[42px] items-center justify-center px-3 text-[12.5px]"
                      >
                        Catat Bayar
                      </Link>
                    )}
                  </article>
                )
              })}
            </div>
          )}
        </div>
      )}
    </AppShell>
  )
}
