import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { AccessGuardNotice } from '../../components/AccessGuardNotice'
import { AppShell } from '../../components/AppShell'
import { CardLoadingSkeleton } from '../../components/CardLoadingSkeleton'
import {
  CustomerCreditBadge,
  formatDueDateShort,
  formatDueStatusText,
} from '../../components/CustomerCreditBanner'
import {
  CustomerReceivableA4PrintModal,
  CustomerReceivableThermalModal,
  buildCustomerReceivableWhatsappUrl,
  triggerCustomerReceivableThermal,
} from '../../components/CustomerReceivablePrintables'
import { ReceivablesSummaryCards } from '../../components/ReceivablesSummaryCards'
import {
  CUSTOMERS_UPDATED_EVENT,
  getCustomerReceivables,
  type CustomerReceivableDetailRowDto,
  type CustomerReceivablesResponseDto,
} from '../../services/customerService'
import { useSyncStatus } from '../../stores/syncStore'
import { useAccess } from '../../utils/access'
import { type SyncStatusEventDetail } from '../../utils/androidBridge'
import { formatRupiah } from '../../utils/formatters'
import { getStaggerStyle } from '../../utils/staggerAnimation'

type ReceivableFilterKey = 'all' | 'overdue' | 'kol_1_2' | 'kol_3_5' | 'active_debt'

export function CustomerReceivablesPage() {
  const { canAccess } = useAccess()
  const { isOnline, pendingCount, syncing } = useSyncStatus()
  const canView = canAccess('pos', 'view') || canAccess('finance_sak', 'view')
  const canPayFinance = canAccess('finance_sak', 'create_edit')

  const [statusFilter, setStatusFilter] = useState<ReceivableFilterKey>('all')
  const [branchFilter, setBranchFilter] = useState<string>('')
  const [search, setSearch] = useState('')
  const [data, setData] = useState<CustomerReceivablesResponseDto | null>(null)
  const [loading, setLoading] = useState(true)
  const [errorMsg, setErrorMsg] = useState('')
  const [noticeMsg, setNoticeMsg] = useState('')

  const [a4Row, setA4Row] = useState<CustomerReceivableDetailRowDto | null>(null)
  const [thermalRow, setThermalRow] = useState<CustomerReceivableDetailRowDto | null>(null)

  const loadReceivables = useCallback(async () => {
    if (!canView) return
    setLoading(true)
    setErrorMsg('')
    try {
      const res = await getCustomerReceivables({
        status: statusFilter,
        q: search.trim() || undefined,
        branch_id: branchFilter || undefined,
      })
      setData(res)
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal memuat detail piutang.')
    } finally {
      setLoading(false)
    }
  }, [branchFilter, canView, search, statusFilter])

  useEffect(() => {
    void loadReceivables()
  }, [loadReceivables])

  useEffect(() => {
    if (!canView) return
    const handleReload = () => {
      void loadReceivables()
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
  }, [canView, loadReceivables])

  function handleThermal(row: CustomerReceivableDetailRowDto) {
    setErrorMsg('')
    setNoticeMsg('')
    const target = triggerCustomerReceivableThermal(
      row,
      data?.vendor_info ?? null,
      (msg, isErr) => {
        if (isErr) setErrorMsg(msg)
        else setNoticeMsg(msg)
      },
    )
    if (target === 'browser') {
      setThermalRow(row)
    } else {
      setNoticeMsg(`Mengirim tagihan ${row.name} ke printer thermal Bluetooth...`)
    }
  }

  function handleSendWhatsapp(row: CustomerReceivableDetailRowDto) {
    const url = buildCustomerReceivableWhatsappUrl(row, data?.vendor_info ?? null)
    window.open(url, '_blank', 'noopener,noreferrer')
  }

  const filterChips: Array<{ key: ReceivableFilterKey; label: string; style: string; active: string }> = [
    {
      key: 'all',
      label: 'Semua Piutang',
      style: 'border-[var(--border)] bg-white text-[#0B2A3F]',
      active: 'border-[#0A6EBD] bg-[#0A6EBD] text-white',
    },
    {
      key: 'overdue',
      label: 'Lewat Jatuh Tempo',
      style: 'border-[#DC2626]/40 bg-[#FEE2E2]/60 text-[#DC2626]',
      active: 'border-[#DC2626] bg-[#DC2626] text-white',
    },
    {
      key: 'kol_1_2',
      label: 'KOL 1–2',
      style: 'border-[#D97706]/40 bg-[#FEF3C7] text-[#B45309]',
      active: 'border-[#D97706] bg-[#D97706] text-white',
    },
    {
      key: 'kol_3_5',
      label: 'KOL 3–5 (Darurat)',
      style: 'border-[#DC2626] bg-[#FEE2E2] text-[#DC2626]',
      active: 'border-[#DC2626] bg-[#DC2626] text-white',
    },
    {
      key: 'active_debt',
      label: 'Belum Jatuh Tempo',
      style: 'border-[#0A6EBD]/30 bg-[#E6F4FB] text-[#063A5E]',
      active: 'border-[#063A5E] bg-[#063A5E] text-white',
    },
  ]

  return (
    <AppShell title="Detail Piutang" subtitle="Grafik Pelunasan, Jatuh Tempo & KOL 1–5">
      {!canView ? (
        <AccessGuardNotice
          badgeText="Akses Terbatas"
          title="Menu Detail Piutang Tidak Dibuka"
          message="Peran akun Anda belum memiliki izin melihat Kasir POS atau Keuangan & SAK."
        />
      ) : (
        <div className="flex flex-col gap-[8px] lg:gap-4">
          <section className="pond-card anim-panel-enter flex flex-wrap items-center justify-between gap-2 p-[8px] sm:p-3 lg:p-4">
            <div className="min-w-0">
              <h1 className="text-[16px] font-extrabold leading-tight text-[#063A5E] lg:text-[22px]">
                Detail Piutang Pelanggan ({data?.total ?? 0})
              </h1>
              <p className="pond-meta text-[var(--text-muted)]">
                Pantau pelunasan, sisa hutang, jatuh tempo, kolektibilitas KOL 1–5 &amp; tagih cepat.
              </p>
            </div>
            <Link
              to="/app/customers"
              className="pond-btn-secondary anim-bounce-btn inline-flex min-h-[40px] items-center justify-center px-3 text-[12px]"
            >
              &larr; Data Pelanggan
            </Link>
          </section>

          {(!isOnline || data?.is_cached_offline || pendingCount > 0 || syncing) && (
            <div
              data-testid="receivables-sync-banner"
              className="flex flex-col gap-2 rounded-[12px] border border-[#2EC5E6]/60 bg-[#E6F4FB] px-3 py-2 text-[#063A5E] sm:flex-row sm:items-center sm:justify-between"
            >
              <div className="min-w-0">
                <p className="text-[12px] font-extrabold">
                  {syncing
                    ? 'Menyinkronkan rekap piutang & status KOL...'
                    : !isOnline || data?.is_cached_offline
                      ? 'Mode Offline — menampilkan rekap piutang KOL tersimpan di HP'
                      : `${pendingCount} transaksi offline menunggu sinkronisasi sebelum piutang diperbarui`}
                </p>
                {data?.cached_at && (
                  <p className="text-[11px] font-medium text-[#355E78]">
                    Data lokal terakhir: {new Date(data.cached_at).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })}
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={() => void loadReceivables()}
                className="anim-bounce-btn inline-flex min-h-[44px] shrink-0 items-center justify-center rounded-[12px] bg-[#0A6EBD] px-3.5 text-[12px] font-bold text-white hover:bg-[#063A5E]"
              >
                Segarkan
              </button>
            </div>
          )}

          {noticeMsg && (
            <div className="rounded-[12px] border border-[#0A6EBD]/35 bg-[#E6F4FB] px-3 py-2 text-[12px] font-semibold text-[#063A5E]">
              {noticeMsg}
            </div>
          )}

          {errorMsg && (
            <div
              role="alert"
              className="rounded-[12px] border border-[#DC2626]/40 bg-[#FEE2E2] px-3 py-2 text-[12px] font-semibold text-[#DC2626]"
            >
              {errorMsg}
            </div>
          )}

          <ReceivablesSummaryCards summary={data?.summary ?? null} loading={loading} />

          {/* Filter & Pencarian Cepat */}
          <section className="pond-card flex flex-col gap-2 p-[8px] sm:p-3 lg:p-4">
            <input
              type="search"
              data-testid="receivables-search-input"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Cari nama pelanggan, nama perusahaan/toko, atau nomor kuitansi..."
              aria-label="Cari piutang pelanggan"
              className="pond-input min-h-[42px] w-full px-3 text-[12.5px]"
            />
            <div className="flex flex-wrap gap-1.5">
              {filterChips.map((chip) => {
                const isSelected = statusFilter === chip.key
                return (
                  <button
                    key={chip.key}
                    type="button"
                    data-testid={`receivables-filter-${chip.key}`}
                    onClick={() => setStatusFilter(chip.key)}
                    className={`pond-chip anim-bounce-btn min-h-[38px] border px-3 text-[11px] font-bold ${
                      isSelected ? chip.active : chip.style
                    }`}
                  >
                    {chip.label}
                  </button>
                )
              })}
            </div>

            {(data?.summary.available_branches?.length ?? 0) > 1 && (
              <div className="flex flex-wrap items-center gap-1.5 border-t border-[var(--border-soft)] pt-2">
                <span className="text-[11px] font-extrabold text-[#063A5E]">Filter Outlet:</span>
                <button
                  type="button"
                  onClick={() => setBranchFilter('')}
                  className={`pond-chip min-h-[38px] border px-3 text-[11px] font-bold ${
                    branchFilter === ''
                      ? 'border-[#0A6EBD] bg-[#0A6EBD] text-white'
                      : 'border-[var(--border)] bg-[#EFF8FD] text-[#063A5E]'
                  }`}
                >
                  Semua Outlet
                </button>
                {data?.summary.available_branches?.map((br) => (
                  <button
                    key={br.public_id}
                    type="button"
                    onClick={() => setBranchFilter(br.public_id)}
                    className={`pond-chip min-h-[38px] border px-3 text-[11px] font-bold ${
                      branchFilter === br.public_id
                        ? 'border-[#0A6EBD] bg-[#0A6EBD] text-white'
                        : 'border-[var(--border)] bg-[#EFF8FD] text-[#063A5E]'
                    }`}
                  >
                    {br.name}
                  </button>
                ))}
              </div>
            )}
          </section>

          {/* Daftar Rinci Piutang per Pelanggan */}
          {loading && !data ? (
            <div className="grid grid-cols-1 gap-[8px] lg:gap-3">
              <CardLoadingSkeleton variant="list" rows={3} label="Menyiapkan rincian piutang..." />
              <CardLoadingSkeleton variant="list" rows={3} label="Menyiapkan status jatuh tempo..." />
            </div>
          ) : (data?.items.length ?? 0) === 0 ? (
            <div className="pond-card p-5 text-center text-[var(--text-muted)]">
              Tidak ada pelanggan dengan piutang pada filter ini.
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-[8px] lg:gap-3">
              {data?.items.map((row, idx) => {
                const isSevere =
                  row.collectibility_code === 'KOL_3' ||
                  row.collectibility_code === 'KOL_4' ||
                  row.collectibility_code === 'KOL_5'
                const isWarning =
                  row.collectibility_code === 'KOL_1' ||
                  row.collectibility_code === 'KOL_2' ||
                  row.collectibility_code === 'OVERDUE_SOFT'

                return (
                  <article
                    key={row.customer_public_id}
                    data-testid={`receivable-customer-card-${row.customer_public_id}`}
                    style={getStaggerStyle(idx)}
                    className={`pond-card anim-stagger-card flex flex-col gap-2.5 p-3 lg:p-4 ${
                      isSevere
                        ? 'niatra-kol-alert-danger border-2 border-[#DC2626]'
                        : isWarning
                          ? 'border-[#D97706]'
                          : 'border-[var(--border)]'
                    }`}
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <CustomerCreditBadge
                            credit={{
                              credit_status: row.collectibility_code,
                              credit_badge: row.collectibility_badge,
                              credit_level: row.collectibility_level,
                            }}
                          />
                          {row.company_name && (
                            <span className="pond-chip bg-[#E6F4FB] px-2 py-0.5 text-[10px] font-bold text-[#063A5E]">
                              {row.company_name}
                            </span>
                          )}
                        </div>
                        <Link
                          to={`/app/customers/${row.customer_public_id}`}
                          className="mt-1 block truncate text-[15px] font-extrabold text-[#063A5E] hover:text-[#0A6EBD]"
                        >
                          {row.name}
                        </Link>
                        {row.phone && (
                          <p className="pond-meta text-[var(--text-muted)]">WA: {row.phone}</p>
                        )}
                      </div>

                      <div className="shrink-0 text-right">
                        <p className="pond-meta font-bold uppercase text-[#5B7A8C]">
                          Sisa Hutang
                        </p>
                        <p className="text-[17px] font-extrabold text-[#DC2626] lg:text-[19px]">
                          {formatRupiah(row.total_debt)}
                        </p>
                        <p
                          className={`text-[11px] font-bold ${
                            row.max_overdue_days > 0 ? 'text-[#DC2626]' : 'text-[#B45309]'
                          }`}
                        >
                          {formatDueStatusText(
                            row.nearest_due_date,
                            row.max_overdue_days,
                            row.days_until_due,
                          )}
                        </p>
                      </div>
                    </div>

                    {/* Rincian Nota & Item yang Dibeli Waktu Itu */}
                    <div className="space-y-1.5 rounded-[10px] border border-[var(--border-soft)] bg-[#F8FCFF] p-2.5">
                      <p className="text-[10.5px] font-extrabold uppercase tracking-wide text-[#063A5E]">
                        Nota Belum Lunas &amp; Item Dibeli Waktu Itu
                      </p>
                      {row.unpaid_invoices.map((inv) => {
                        const srcType = inv.source_type || 'pos_sale'
                        const srcLabel =
                          srcType === 'customer_invoice'
                            ? 'Tagihan'
                            : srcType === 'recurring_income'
                              ? 'Rutin'
                              : 'POS'
                        const payTarget =
                          srcType === 'recurring_income'
                            ? `/app/finance/recurring-invoices/${inv.public_id}/pay`
                            : srcType === 'customer_invoice'
                              ? '/app/finance/invoices'
                              : `/app/finance/receivables/${inv.public_id}/pay`
                        return (
                          <div
                            key={`${srcType}:${inv.public_id}`}
                            className="flex flex-col gap-1 border-t border-[#E6F4FB] pt-1.5 first:border-t-0 first:pt-0"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2 text-[11.5px]">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="pond-chip bg-[#E6F4FB] px-1.5 py-0.5 text-[9.5px] font-extrabold text-[#0A6EBD]">
                                  {srcLabel}
                                </span>
                                <span className="font-mono font-extrabold text-[#063A5E]">
                                  {inv.invoice_no}
                                  {inv.due_date ? ` · Tempo ${formatDueDateShort(inv.due_date)}` : ''}
                                  {inv.overdue_days > 0 ? ` (Lewat ${inv.overdue_days} hr)` : ''}
                                </span>
                              </div>
                              <div className="flex items-center gap-2">
                                <span className="font-bold text-[#DC2626]">
                                  Sisa {formatRupiah(inv.remaining_debt)}
                                </span>
                                {canPayFinance && (
                                  <Link
                                    to={payTarget}
                                    className="inline-flex min-h-[32px] items-center rounded-[8px] bg-[#0A6EBD] px-2.5 text-[10.5px] font-extrabold text-white hover:bg-[#085A9C]"
                                  >
                                    Bayar
                                  </Link>
                                )}
                              </div>
                            </div>
                            {inv.items_summary.length > 0 && (
                              <p className="text-[11px] font-semibold text-[#334E68]">
                                Item:{' '}
                                {inv.items_summary
                                  .map((it) => `${it.item_name} (${it.qty} ${it.unit})`)
                                  .join(', ')}
                              </p>
                            )}
                          </div>
                        )
                      })}
                    </div>

                    {/* 3 Aksi per List Pelanggan */}
                    <div className="grid grid-cols-3 gap-1.5 pt-0.5 sm:flex sm:flex-wrap">
                      <button
                        type="button"
                        data-testid="receivable-action-a4"
                        onClick={() => setA4Row(row)}
                        className="min-h-[38px] rounded-[10px] bg-[#0A6EBD] px-2.5 text-[11.5px] font-extrabold text-white hover:bg-[#085A9C]"
                      >
                        Cetak A4
                      </button>
                      <button
                        type="button"
                        data-testid="receivable-action-thermal"
                        onClick={() => handleThermal(row)}
                        className="min-h-[38px] rounded-[10px] border border-[var(--border)] bg-white px-2.5 text-[11.5px] font-bold text-[#063A5E] hover:bg-[#EFF8FD]"
                      >
                        Cetak Thermal
                      </button>
                      <button
                        type="button"
                        data-testid="receivable-action-wa"
                        onClick={() => handleSendWhatsapp(row)}
                        className="min-h-[38px] rounded-[10px] border border-[#0A6EBD]/40 bg-[#E6F4FB] px-2.5 text-[11.5px] font-extrabold text-[#0A6EBD] hover:bg-[#D9F0FB]"
                      >
                        Kirim WA
                      </button>
                      <Link
                        to={`/app/customers/${row.customer_public_id}`}
                        className="col-span-3 inline-flex min-h-[36px] items-center justify-center rounded-[10px] border border-[var(--border-soft)] bg-[#EFF8FD] px-3 text-[11px] font-bold text-[#063A5E] hover:bg-[#D9F0FB] sm:col-span-1 sm:ml-auto"
                      >
                        Profil &amp; Riwayat &rarr;
                      </Link>
                    </div>
                  </article>
                )
              })}
            </div>
          )}
        </div>
      )}

      <CustomerReceivableA4PrintModal
        open={a4Row !== null}
        row={a4Row}
        vendorInfo={data?.vendor_info ?? null}
        onClose={() => setA4Row(null)}
      />

      <CustomerReceivableThermalModal
        open={thermalRow !== null}
        row={thermalRow}
        vendorInfo={data?.vendor_info ?? null}
        onClose={() => setThermalRow(null)}
      />
    </AppShell>
  )
}
