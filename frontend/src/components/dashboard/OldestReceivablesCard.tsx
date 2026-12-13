import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { CardLoadingSkeleton } from '../CardLoadingSkeleton'
import {
  CUSTOMERS_UPDATED_EVENT,
  getCustomerReceivables,
  readCachedCustomerReceivables,
  type CustomerReceivableDetailRowDto,
} from '../../services/customerService'
import { useAuth } from '../../stores/authStore'
import { useAccess } from '../../utils/access'
import { type SyncStatusEventDetail } from '../../utils/androidBridge'
import { getBusinessModeConfig } from '../../utils/businessModeConfig'
import { formatTanggalId } from '../../utils/dateId'
import { formatRupiah } from '../../utils/formatters'
import { getStaggerStyle } from '../../utils/staggerAnimation'

function getOldestInvoiceTime(row: CustomerReceivableDetailRowDto): number {
  if (row.unpaid_invoices && row.unpaid_invoices.length > 0) {
    let minTs = Number.POSITIVE_INFINITY
    for (const inv of row.unpaid_invoices) {
      const ts = Date.parse(inv.transaction_date || '')
      if (!Number.isNaN(ts) && ts < minTs) {
        minTs = ts
      }
    }
    if (Number.isFinite(minTs)) return minTs
  }
  if (row.nearest_due_date) {
    const dueTs = Date.parse(row.nearest_due_date)
    if (!Number.isNaN(dueTs)) return dueTs
  }
  return Number.POSITIVE_INFINITY
}

function getCustomerDetailRoute(row: CustomerReceivableDetailRowDto): string {
  const pub = (row.customer_public_id || '').trim()
  if (pub) {
    return `/app/customers/${encodeURIComponent(pub)}`
  }
  return '/app/customers/receivables'
}

export function OldestReceivablesCard() {
  const { user } = useAuth()
  const { canAccess } = useAccess()
  const canViewCustomers = canAccess('pos', 'view') || canAccess('finance_sak', 'view')
  const modeLabels = getBusinessModeConfig(user?.tenant?.business_mode).menuLabels

  const [rows, setRows] = useState<CustomerReceivableDetailRowDto[]>(() => {
    if (!canViewCustomers) return []
    return readCachedCustomerReceivables()?.data?.items ?? []
  })
  const [totalDebtors, setTotalDebtors] = useState<number>(() => {
    if (!canViewCustomers) return 0
    return readCachedCustomerReceivables()?.data?.items.length ?? 0
  })
  const [loading, setLoading] = useState<boolean>(() => {
    if (!canViewCustomers) return false
    return !readCachedCustomerReceivables()?.data
  })
  const [errorMsg, setErrorMsg] = useState('')

  const loadOldestReceivables = useCallback(
    async (silent = false) => {
      if (!canViewCustomers) {
        setLoading(false)
        return
      }
      if (!silent) {
        setLoading((prev) => prev && rows.length === 0)
      }
      setErrorMsg('')
      try {
        const res = await getCustomerReceivables({ status: 'all' }, { forceRefresh: silent })
        setRows(res.items || [])
        setTotalDebtors((res.items || []).length)
      } catch (err) {
        setErrorMsg(
          err instanceof Error ? err.message : 'Daftar piutang terlama belum dapat dimuat.',
        )
      } finally {
        setLoading(false)
      }
    },
    [canViewCustomers, rows.length],
  )

  useEffect(() => {
    void loadOldestReceivables(false)
  }, [loadOldestReceivables])

  useEffect(() => {
    if (!canViewCustomers) return
    const handleReload = () => {
      void loadOldestReceivables(true)
    }
    const handleNetwork = (ev: Event) => {
      const detail = (ev as CustomEvent<{ online?: boolean }>).detail
      if (detail?.online !== false) handleReload()
    }
    const handleSyncDone = (ev: Event) => {
      const detail = (ev as CustomEvent<SyncStatusEventDetail>).detail
      if (Array.isArray(detail?.synced_ids) && detail.synced_ids.length > 0) handleReload()
    }
    window.addEventListener('online', handleReload)
    window.addEventListener('niatra-network-change', handleNetwork)
    window.addEventListener('niatra-sync-status', handleSyncDone)
    window.addEventListener(CUSTOMERS_UPDATED_EVENT, handleReload)
    return () => {
      window.removeEventListener('online', handleReload)
      window.removeEventListener('niatra-network-change', handleNetwork)
      window.removeEventListener('niatra-sync-status', handleSyncDone)
      window.removeEventListener(CUSTOMERS_UPDATED_EVENT, handleReload)
    }
  }, [canViewCustomers, loadOldestReceivables])

  const topFiveOldest = useMemo(() => {
    return [...rows]
      .filter((r) => Number(r.total_debt || 0) > 0)
      .sort((a, b) => {
        const overDiff = Number(b.max_overdue_days || 0) - Number(a.max_overdue_days || 0)
        if (overDiff !== 0) return overDiff
        const timeDiff = getOldestInvoiceTime(a) - getOldestInvoiceTime(b)
        if (timeDiff !== 0) return timeDiff
        return Number(b.total_debt || 0) - Number(a.total_debt || 0)
      })
      .slice(0, 5)
  }, [rows])

  if (!canViewCustomers) return null

  return (
    <section
      aria-label="5 Pelanggan Berpiutang Terlama"
      data-testid="dashboard-oldest-receivables-card"
      className="pond-card anim-panel-enter flex flex-col gap-2.5 border border-[var(--border)] bg-white p-3 lg:p-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-1.5">
            <h2 className="text-[14px] font-extrabold text-[#063A5E] lg:text-[15.5px]">
              5 Pelanggan Berpiutang Terlama
            </h2>
            {totalDebtors > 0 && (
              <span className="rounded-full bg-[#D9F0FB] px-2.5 py-0.5 text-[10.5px] font-extrabold text-[#063A5E]">
                {totalDebtors} berpiutang
              </span>
            )}
          </div>
          <p className="pond-meta text-[var(--text-muted)]">
            Ketuk nama pelanggan untuk lihat rincian transaksi &amp; catat cicilan.
          </p>
        </div>

        <Link
          to="/app/customers"
          data-testid="oldest-receivables-header-customers-btn"
          className="pond-btn-secondary anim-bounce-btn inline-flex min-h-[44px] shrink-0 items-center justify-center rounded-[12px] px-3 text-[12px] font-extrabold"
        >
          Semua {modeLabels.customerMenu} &rarr;
        </Link>
      </div>

      {errorMsg && rows.length === 0 && (
        <div className="rounded-[12px] border border-[#DC2626]/30 bg-[#FEE2E2] px-3 py-2 text-[12px] font-semibold text-[#DC2626]">
          {errorMsg}
        </div>
      )}

      {loading && rows.length === 0 ? (
        <CardLoadingSkeleton
          variant="list"
          wrapped={false}
          rows={3}
          label="Menyiapkan 5 piutang terlama..."
        />
      ) : topFiveOldest.length === 0 ? (
        <div className="rounded-[12px] border border-[var(--border)] bg-[#EFF8FD] px-3 py-3 text-[12.5px] font-semibold text-[#063A5E]">
          Belum ada piutang aktif — semua tagihan pelanggan saat ini lancar.
        </div>
      ) : (
        <div className="space-y-1.5">
          {topFiveOldest.map((row, idx) => {
            const overdueDays = Number(row.max_overdue_days || 0)
            const isOverdue = overdueDays > 0
            const invCount = row.unpaid_invoices?.length || 0
            const oldestTs = getOldestInvoiceTime(row)
            const oldestDateLabel = Number.isFinite(oldestTs)
              ? formatTanggalId(new Date(oldestTs).toISOString())
              : null
            const detailRoute = getCustomerDetailRoute(row)

            return (
              <Link
                key={row.customer_public_id || `${row.name}-${idx}`}
                to={detailRoute}
                data-testid={`oldest-receivable-row-${idx}`}
                style={getStaggerStyle(idx)}
                className={`anim-bounce-card anim-stagger-card flex min-h-[48px] items-center justify-between gap-2.5 rounded-[12px] border px-3 py-2 transition-colors ${
                  isOverdue
                    ? 'border-[#DC2626]/30 bg-[#FEE2E2]/35 hover:bg-[#FEE2E2]/55'
                    : 'border-[var(--border)] bg-[#EFF8FD]/65 hover:bg-[#D9F0FB]/60'
                }`}
              >
                <div className="flex min-w-0 flex-1 items-center gap-2.5">
                  <span
                    className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[11.5px] font-extrabold text-white ${
                      isOverdue ? 'bg-[#DC2626]' : 'bg-[#0A6EBD]'
                    }`}
                  >
                    {idx + 1}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[13px] font-extrabold text-[#0B2A3F]">
                      {row.name}
                      {row.company_name ? (
                        <span className="ml-1 font-semibold text-[var(--text-muted)]">
                          ({row.company_name})
                        </span>
                      ) : null}
                    </p>
                    <p className="pond-meta flex flex-wrap items-center gap-1.5 text-[var(--text-muted)]">
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-extrabold ${
                          isOverdue
                            ? 'bg-[#FEE2E2] text-[#DC2626]'
                            : 'bg-[#D9F0FB] text-[#063A5E]'
                        }`}
                      >
                        {isOverdue
                          ? `Telat ${overdueDays} hr`
                          : row.nearest_due_date
                            ? `Tempo ${formatTanggalId(row.nearest_due_date)}`
                            : 'Piutang aktif'}
                      </span>
                      {invCount > 0 && <span>{invCount} nota</span>}
                      {oldestDateLabel && <span>sejak {oldestDateLabel}</span>}
                    </p>
                  </div>
                </div>

                <div className="shrink-0 text-right">
                  <p
                    className={`text-[13.5px] font-extrabold tabular-nums ${
                      isOverdue ? 'text-[#DC2626]' : 'text-[#063A5E]'
                    }`}
                  >
                    {formatRupiah(row.total_debt)}
                  </p>
                  <p className="text-[10.5px] font-bold text-[#0A6EBD]">Detail &rarr;</p>
                </div>
              </Link>
            )
          })}
        </div>
      )}

      <div className="flex flex-wrap gap-2 border-t border-[var(--border-soft)] pt-2">
        <Link
          to="/app/customers"
          data-testid="oldest-receivables-footer-customers-btn"
          className="anim-bounce-btn inline-flex min-h-[44px] flex-1 items-center justify-center rounded-[12px] bg-[#0A6EBD] px-4 text-[12.5px] font-extrabold text-white hover:bg-[#063A5E]"
        >
          Kelola {modeLabels.customerMenu}
        </Link>
        <Link
          to="/app/customers/receivables"
          data-testid="oldest-receivables-footer-detail-btn"
          className="pond-btn-secondary anim-bounce-btn inline-flex min-h-[44px] items-center justify-center rounded-[12px] px-3.5 text-[12px] font-extrabold"
        >
          Semua Piutang
        </Link>
      </div>
    </section>
  )
}
