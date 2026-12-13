import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { ActivePackageChip } from '../components/ActivePackageChip'
import { AppShell } from '../components/AppShell'
import { CardLoadingSkeleton } from '../components/CardLoadingSkeleton'
import { AiRecapDashboardCard } from '../components/dashboard/AiRecapDashboardCard'
import { DailyWizardCard } from '../components/dashboard/DailyWizardCard'
import { DashboardAnalyticReturnBucketsCard } from '../components/dashboard/DashboardAnalyticReturnBucketsCard'
import {
  DashboardInvoiceSection,
  ReceiptPaymentWidgetCard,
} from '../components/dashboard/DashboardInvoiceSection'
import { OldestReceivablesCard } from '../components/dashboard/OldestReceivablesCard'
import { DashboardSourceRecapPanel } from '../components/dashboard/DashboardSourceRecapPanel'
import { type CustomerInvoiceSummaryDto } from '../services/invoiceService'
import {
  SevenDayCashflowChart,
  TodayCashVsReceivableChart,
} from '../components/dashboard/DashboardCharts'
import {
  getDashboardOwnerSummary,
  readCachedDashboardOwnerSummary,
  type DashboardOwnerSummaryDto,
} from '../services/dashboardService'
import { useAuth } from '../stores/authStore'
import { useSyncStatus } from '../stores/syncStore'
import { useAccess } from '../utils/access'
import { type SyncStatusEventDetail } from '../utils/androidBridge'
import {
  getBusinessModeConfig,
  isModuleVisibleForBusinessMode,
} from '../utils/businessModeConfig'
import { formatTanggalHariId } from '../utils/dateId'
import { formatRupiah } from '../utils/formatters'
import { getStaggerStyle } from '../utils/staggerAnimation'

function formatTodayIndo(rawDate?: string): string {
  if (!rawDate) return 'Hari Ini'
  return formatTanggalHariId(rawDate)
}

export function DashboardPage() {
  const { user } = useAuth()
  const { isOnline, pendingCount, syncing } = useSyncStatus()
  const { canAccess, hasAddon } = useAccess()
  const tenant = user?.tenant

  const canViewFinance = canAccess('finance_sak', 'view')
  const financeLocked = !canViewFinance
  const canCreateFinance = canAccess('finance_sak', 'create_edit')
  const canViewPos = canAccess('pos', 'view')
  const canViewInventory = canAccess('inventory', 'view')

  const [summary, setSummary] = useState<DashboardOwnerSummaryDto | null>(() => {
    if (!canViewFinance) return null
    const cached = readCachedDashboardOwnerSummary()
    return cached?.data
      ? { ...cached.data, is_cached_offline: true, cached_at: cached.updated_at || null }
      : null
  })
  const [loadingStats, setLoadingStats] = useState(canViewFinance)
  const [refreshingStats, setRefreshingStats] = useState(false)
  const [fallbackReceiptSummary, setFallbackReceiptSummary] =
    useState<CustomerInvoiceSummaryDto | null>(null)
  const [errorMsg, setErrorMsg] = useState('')

  const loadSummary = useCallback(
    async (silent = false) => {
      if (!canViewFinance) {
        setLoadingStats(false)
        return
      }
      if (!silent) {
        setLoadingStats((prev) => prev)
      }
      setRefreshingStats(true)
      setErrorMsg('')
      try {
        const res = await getDashboardOwnerSummary(undefined, { forceRefresh: silent })
        setSummary(res)
      } catch (err) {
        setErrorMsg(
          err instanceof Error ? err.message : 'Ringkasan dashboard sementara gagal dimuat.',
        )
      } finally {
        setLoadingStats(false)
        setRefreshingStats(false)
      }
    },
    [canViewFinance],
  )

  useEffect(() => {
    void loadSummary(false)
  }, [loadSummary])

  useEffect(() => {
    if (!canViewFinance) return
    const handleOnlineRefresh = () => {
      void loadSummary(true)
    }
    const handleNetworkChange = (ev: Event) => {
      const detail = (ev as CustomEvent<{ online?: boolean }>).detail
      if (detail?.online !== false) {
        void loadSummary(true)
      }
    }
    const handleSyncDone = (ev: Event) => {
      const detail = (ev as CustomEvent<SyncStatusEventDetail>).detail
      if (Array.isArray(detail?.synced_ids) && detail.synced_ids.length > 0) {
        void loadSummary(true)
      }
    }
    window.addEventListener('online', handleOnlineRefresh)
    window.addEventListener('niatra-network-change', handleNetworkChange)
    window.addEventListener('niatra-sync-status', handleSyncDone)
    return () => {
      window.removeEventListener('online', handleOnlineRefresh)
      window.removeEventListener('niatra-network-change', handleNetworkChange)
      window.removeEventListener('niatra-sync-status', handleSyncDone)
    }
  }, [canViewFinance, loadSummary])

  const grossTodayVal = Number(summary?.today_gross_profit ?? 0)
  const grossTodayStatus =
    summary?.today_gross_status ??
    (grossTodayVal > 0 ? 'profit' : grossTodayVal < 0 ? 'loss' : 'breakeven')
  const grossTodayAbs = Math.abs(grossTodayVal)

  const grossAllTimeVal = Number(summary?.all_time_gross_profit ?? 0)
  const grossAllTimeStatus =
    summary?.all_time_gross_status ??
    (grossAllTimeVal > 0 ? 'profit' : grossAllTimeVal < 0 ? 'loss' : 'breakeven')
  const grossAllTimeAbs = Math.abs(grossAllTimeVal)

  const netStatus = summary?.today_net_status ?? 'breakeven'
  const netAbs = Math.abs(Number(summary?.today_net_result || 0))
  const modeCfg = getBusinessModeConfig(tenant?.business_mode)
  const modeLabels = modeCfg.menuLabels
  const showKoiCatalog =
    hasAddon('pond_management') &&
    isModuleVisibleForBusinessMode(tenant?.business_mode, 'koi_catalog')

  return (
    <AppShell
      title={tenant?.name || modeLabels.entitySingular}
      subtitle={`Halo, ${user?.full_name || modeLabels.dashboardGreetingDefault}`}
    >
      <div className="flex flex-col gap-[8px] lg:gap-4">
        {/* Hero Owner & Pintas Utama Langsung ke Arus Kas */}
        <section className="pond-hero anim-panel-enter rounded-[16px] p-3 shadow-[var(--shadow-card)] lg:rounded-[20px] lg:p-5">
          <div className="flex flex-col gap-3.5 lg:grid lg:grid-cols-[minmax(0,1.05fr)_minmax(0,1fr)] lg:items-center lg:gap-5">
            <div className="min-w-0">
              <p className="pond-meta font-bold uppercase tracking-wider text-[var(--aqua-soft)]">
                Ringkasan Harian {modeCfg.shortBadge} &bull; {formatTodayIndo(summary?.today_date)}
              </p>
              <h1 className="pond-h1 mt-0.5 truncate text-white">
                {tenant?.name || modeLabels.entitySingular}
              </h1>
              <p className="pond-meta mt-0.5 truncate text-[var(--aqua-soft)]">
                {user?.full_name} &bull; {user?.custom_role_name || user?.role}
              </p>
              {tenant && (
                <div className="mt-2.5 flex flex-wrap items-stretch gap-2">
                  <ActivePackageChip
                    variant="hero"
                    showAddonCount
                    dataTestId="active-package-chip-dashboard"
                  />
                  <div
                    data-testid="dashboard-lease-chip"
                    className="inline-flex min-h-[44px] items-center gap-2 rounded-[12px] border border-white/25 bg-white/10 px-3 py-1.5 text-left text-white"
                  >
                    <svg
                      aria-hidden="true"
                      viewBox="0 0 24 24"
                      className="h-4 w-4 shrink-0 text-[#D9F0FB]"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2.1"
                    >
                      <circle cx="12" cy="12" r="9" />
                      <path strokeLinecap="round" strokeLinejoin="round" d="M12 7v5l3 2" />
                    </svg>
                    <span className="flex flex-col leading-none">
                      <span className="text-[9.5px] font-bold uppercase tracking-wider text-[#D9F0FB] leading-none">
                        Masa Sewa
                      </span>
                      <span className="mt-0.5 text-[12.5px] font-extrabold leading-tight text-white tabular-nums">
                        {tenant.days_remaining} hari
                      </span>
                    </span>
                  </div>
                </div>
              )}
            </div>

            <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3 lg:gap-2">
              {canViewFinance && (
                <Link
                  to="/app/finance"
                  data-testid="dashboard-cashflow-shortcut"
                  className="anim-bounce-btn col-span-2 inline-flex min-h-[44px] items-center justify-center gap-2 rounded-[12px] bg-white px-4 text-[13px] font-extrabold text-[#063A5E] shadow-sm hover:bg-[#D9F0FB] sm:col-span-3"
                >
                  <svg
                    aria-hidden="true"
                    viewBox="0 0 24 24"
                    className="h-4 w-4 shrink-0 text-[#0A6EBD]"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2.3"
                  >
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      d="M4 19h16M7 15v-4m5 4V7m5 8v-6"
                    />
                  </svg>
                  <span>Laporan Keuangan</span>
                </Link>
              )}

              {canViewPos && (
                <Link
                  to="/app/pos"
                  className="anim-bounce-btn inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-[12px] border border-white/40 bg-white/15 px-2.5 text-[12px] font-bold text-white hover:bg-white/25"
                >
                  <svg aria-hidden="true" viewBox="0 0 24 24" className="h-4 w-4 shrink-0" fill="none" stroke="currentColor" strokeWidth="2.1">
                    <rect x="3" y="4" width="18" height="14" rx="2" />
                    <path strokeLinecap="round" strokeLinejoin="round" d="M7 9h4m-4 4h10" />
                  </svg>
                  <span className="truncate">{modeLabels.posMenu}</span>
                </Link>
              )}

              {canCreateFinance && (
                <>
                  <Link
                    to="/app/finance/incomes/new"
                    className="anim-bounce-btn inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-[12px] border border-white/40 bg-white/15 px-2.5 text-[12px] font-bold text-white hover:bg-white/25"
                  >
                    <svg aria-hidden="true" viewBox="0 0 24 24" className="h-4 w-4 shrink-0" fill="none" stroke="currentColor" strokeWidth="2.2">
                      <circle cx="12" cy="12" r="9" />
                      <path strokeLinecap="round" strokeLinejoin="round" d="M12 8v8m-4-4h8" />
                    </svg>
                    <span className="truncate">Pemasukan</span>
                  </Link>
                  <Link
                    to="/app/finance/expenses/new"
                    className="anim-bounce-btn inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-[12px] border border-white/40 bg-white/15 px-2.5 text-[12px] font-bold text-white hover:bg-white/25"
                  >
                    <svg aria-hidden="true" viewBox="0 0 24 24" className="h-4 w-4 shrink-0" fill="none" stroke="currentColor" strokeWidth="2.2">
                      <circle cx="12" cy="12" r="9" />
                      <path strokeLinecap="round" strokeLinejoin="round" d="M8 12h8" />
                    </svg>
                    <span className="truncate">Pengeluaran</span>
                  </Link>
                </>
              )}

              {(canViewPos || canViewFinance) && (
                <>
                  <Link
                    to="/app/invoices?new=1"
                    className="anim-bounce-btn inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-[12px] border border-white/40 bg-white/15 px-2.5 text-[12px] font-bold text-white hover:bg-white/25"
                  >
                    <svg aria-hidden="true" viewBox="0 0 24 24" className="h-4 w-4 shrink-0" fill="none" stroke="currentColor" strokeWidth="2.1">
                      <path strokeLinecap="round" strokeLinejoin="round" d="M6 3h12v18l-3-2-3 2-3-2-3 2V3Zm3 5h6m-6 4h6" />
                    </svg>
                    <span className="truncate">Buat Kuitansi</span>
                  </Link>
                  <Link
                    to="/app/customers/receivables"
                    className="anim-bounce-btn inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-[12px] border border-white/40 bg-white/15 px-2.5 text-[12px] font-bold text-white hover:bg-white/25"
                  >
                    <svg aria-hidden="true" viewBox="0 0 24 24" className="h-4 w-4 shrink-0" fill="none" stroke="currentColor" strokeWidth="2.1">
                      <circle cx="12" cy="12" r="9" />
                      <path strokeLinecap="round" strokeLinejoin="round" d="M12 7v5l3 2" />
                    </svg>
                    <span className="truncate">Piutang</span>
                  </Link>
                </>
              )}

              {user?.role === 'owner' && (
                <Link
                  to="/app/settings/addons"
                  data-testid="dashboard-addon-marketplace-cta"
                  className="niatra-addon-cta anim-bounce-btn inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-[12px] border border-[#2EC5E6] px-2.5 text-[12px] font-extrabold text-[#063A5E] hover:brightness-95"
                >
                  <svg aria-hidden="true" viewBox="0 0 24 24" className="h-4 w-4 shrink-0 text-[#0A6EBD]" fill="none" stroke="currentColor" strokeWidth="2.2">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M6 7h12l-1 13H7L6 7Zm3 0a3 3 0 0 1 6 0" />
                  </svg>
                  <span className="truncate">Belanja Add-On</span>
                </Link>
              )}
            </div>
          </div>
        </section>

        {/* Wizard Harian Terpandu (Zero-Regression TASK_09A & Suara AI TASK_98B) */}
        <DailyWizardCard onSaleRecorded={() => void loadSummary(true)} />

        {/* Pemicu Kuitansi Cepat & Wizard Tagihan 3 Langkah */}
        <DashboardInvoiceSection
          onInvoiceMutated={() => void loadSummary(true)}
          onSummaryLoaded={setFallbackReceiptSummary}
        />

        {!canViewFinance ? (
          <>
            {/* Tampilan Ringkas Khusus Peran Non-Keuangan (Kasir/Seller) */}
            <section className="grid grid-cols-2 gap-[6px] lg:grid-cols-3 lg:gap-4">
            {canViewPos && (
              <Link
                to="/app/pos"
                style={getStaggerStyle(0)}
                className="pond-card anim-bounce-card anim-stagger-card flex min-h-[82px] flex-col justify-between p-3 hover:shadow-[var(--shadow-card-hover)]"
              >
                <span className="pond-chip pond-meta w-fit bg-[#0A6EBD] px-2 py-0.5 font-bold text-white">
                  Kasir
                </span>
                <div>
                  <p className="pond-h2 text-[#0B2A3F]">{modeLabels.posMenu}</p>
                  <p className="pond-meta text-[var(--text-muted)]">Jual &amp; cetak nota</p>
                </div>
              </Link>
            )}
            {canViewInventory && (
              <Link
                to={showKoiCatalog ? '/app/koi' : '/app/master-items'}
                style={getStaggerStyle(1)}
                className="pond-card anim-bounce-card anim-stagger-card flex min-h-[82px] flex-col justify-between p-3 hover:shadow-[var(--shadow-card-hover)]"
              >
                <span className="pond-chip pond-meta w-fit bg-[#D9F0FB] px-2 py-0.5 font-bold text-[#0A6EBD]">
                  {modeLabels.catalogMenu}
                </span>
                <div>
                  <p className="pond-h2 text-[#0B2A3F]">
                    {showKoiCatalog ? modeLabels.catalogMenu : modeLabels.masterItemsMenu}
                  </p>
                  <p className="pond-meta text-[var(--text-muted)]">{modeLabels.catalogDesc}</p>
                </div>
              </Link>
            )}
            <div
              style={getStaggerStyle(2)}
              className="pond-card anim-stagger-card flex min-h-[82px] flex-col justify-between p-3"
            >
              <span className="pond-chip pond-meta w-fit bg-[#E6F4FB] px-2 py-0.5 font-bold text-[#063A5E]">
                Status Akun
              </span>
              <div>
                <p className="pond-h2 text-[#0A6EBD]">
                  {tenant?.subscription_status || 'AKTIF'} ({tenant?.days_remaining ?? 0} hr)
                </p>
                <p className="pond-meta text-[var(--text-muted)]">Sesi kerja siap pakai</p>
              </div>
            </div>
            {canViewPos && (
              <ReceiptPaymentWidgetCard
                summary={fallbackReceiptSummary}
                loading={false}
                staggerIndex={3}
              />
            )}
          </section>
          <OldestReceivablesCard />
        </>
        ) : (
          <>
            {(!isOnline || summary?.is_cached_offline || pendingCount > 0 || syncing) && (
              <div
                data-testid="dashboard-sync-status"
                className="anim-panel-enter flex flex-col gap-2 rounded-[14px] border border-[#2EC5E6]/60 bg-[#E6F4FB] px-3.5 py-2.5 text-[#063A5E] sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="min-w-0">
                  <p className="text-[12.5px] font-extrabold leading-snug">
                    {syncing
                      ? 'Sedang menyinkronkan catatan ke server...'
                      : !isOnline || summary?.is_cached_offline
                        ? 'Menampilkan ringkasan tersimpan di HP (Mode Offline)'
                        : `${pendingCount} transaksi lokal menunggu sinkronisasi`}
                  </p>
                  <p className="text-[11px] font-medium text-[#355E78]">
                    {summary?.cached_at
                      ? `Pembaruan terakhir: ${new Date(summary.cached_at).toLocaleTimeString('id-ID', {
                          hour: '2-digit',
                          minute: '2-digit',
                        })}`
                      : 'Angka otomatis diperbarui saat sinyal internet kembali aktif.'}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  {pendingCount > 0 && (
                    <Link
                      to="/app/sync-queue"
                      className="anim-bounce-btn inline-flex min-h-[44px] items-center justify-center rounded-[12px] border border-[#0A6EBD]/35 bg-white px-3 text-[12px] font-bold text-[#0A6EBD] hover:bg-[#D9F0FB]"
                    >
                      Antrean ({pendingCount})
                    </Link>
                  )}
                  <button
                    type="button"
                    onClick={() => void loadSummary(true)}
                    disabled={refreshingStats}
                    className="anim-bounce-btn inline-flex min-h-[44px] items-center justify-center rounded-[12px] bg-[#0A6EBD] px-3.5 text-[12px] font-bold text-white hover:bg-[#063A5E] disabled:opacity-60"
                  >
                    {refreshingStats ? 'Memuat...' : 'Segarkan'}
                  </button>
                </div>
              </div>
            )}

            {errorMsg && (
              <div className="rounded-[12px] border border-[#DC2626]/35 bg-[#FEE2E2] px-3 py-2 text-[12px] font-semibold text-[#DC2626]">
                {errorMsg}
              </div>
            )}

            {/* Kartu Status Praktis Petani: Gross Profit / Rugi Hari Ini & Sepanjang Masa */}
            {loadingStats && !summary ? (
              <CardLoadingSkeleton
                variant="detail"
                rows={2}
                label="Menghitung untung kotor hari ini & sepanjang masa..."
              />
            ) : (
              <section
                data-testid="dashboard-net-card"
                style={getStaggerStyle(0)}
                className={`pond-card anim-stagger-card border p-3 lg:p-4 ${
                  grossTodayStatus === 'loss'
                    ? 'border-[#DC2626]/35 bg-[#FEE2E2]/70'
                    : grossTodayStatus === 'profit'
                      ? 'border-[#0A6EBD]/30 bg-[#E6F4FB]'
                      : 'border-[var(--border)] bg-white'
                }`}
              >
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:gap-4">
                  {/* Gross Profit / Rugi Hari Ini (Bukan Omset) */}
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-[10.5px] font-extrabold text-white ${
                          grossTodayStatus === 'loss'
                            ? 'bg-[#DC2626]'
                            : grossTodayStatus === 'profit'
                              ? 'bg-[#0A6EBD]'
                              : 'bg-[#063A5E]'
                        }`}
                      >
                        {grossTodayStatus === 'profit'
                          ? 'UNTUNG KOTOR HARI INI'
                          : grossTodayStatus === 'loss'
                            ? 'RUGI KOTOR HARI INI'
                            : 'IMPAS HARI INI'}
                      </span>
                      <span className="pond-meta font-semibold text-[#5B7A8C]">
                        Pendapatan − HPP (Modal)
                      </span>
                    </div>
                    <p
                      data-testid="dashboard-gross-today-amount"
                      className={`mt-1 text-[21px] font-extrabold leading-tight lg:text-[24px] ${
                        grossTodayStatus === 'loss' ? 'text-[#DC2626]' : 'text-[#063A5E]'
                      }`}
                    >
                      {grossTodayStatus === 'profit'
                        ? `+${formatRupiah(grossTodayAbs)}`
                        : grossTodayStatus === 'loss'
                          ? `-${formatRupiah(grossTodayAbs)}`
                          : formatRupiah(0)}
                    </p>
                    <p className="pond-meta mt-0.5 font-semibold text-[#355E78]">
                      Omzet: {formatRupiah(summary?.today_gross_revenue_total || '0')} &bull; HPP:{' '}
                      {formatRupiah(summary?.today_cogs_total || '0')}
                    </p>
                  </div>

                  {/* Gross Profit / Rugi Sepanjang Masa */}
                  <div className="flex min-w-0 flex-col justify-between border-t border-[#063A5E]/10 pt-2.5 sm:border-l sm:border-t-0 sm:pl-4 sm:pt-0">
                    <div>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span
                          className={`rounded-full px-2.5 py-0.5 text-[10.5px] font-extrabold text-white ${
                            grossAllTimeStatus === 'loss'
                              ? 'bg-[#DC2626]'
                              : grossAllTimeStatus === 'profit'
                                ? 'bg-[#063A5E]'
                                : 'bg-[#5B7A8C]'
                          }`}
                        >
                          {grossAllTimeStatus === 'profit'
                            ? 'UNTUNG KOTOR SEPANJANG MASA'
                            : grossAllTimeStatus === 'loss'
                              ? 'RUGI KOTOR SEPANJANG MASA'
                              : 'IMPAS SEPANJANG MASA'}
                        </span>
                      </div>
                      <p
                        data-testid="dashboard-gross-alltime-amount"
                        className={`mt-1 text-[19px] font-extrabold leading-tight lg:text-[22px] ${
                          grossAllTimeStatus === 'loss' ? 'text-[#DC2626]' : 'text-[#0A6EBD]'
                        }`}
                      >
                        {grossAllTimeStatus === 'profit'
                          ? `+${formatRupiah(grossAllTimeAbs)}`
                          : grossAllTimeStatus === 'loss'
                            ? `-${formatRupiah(grossAllTimeAbs)}`
                            : formatRupiah(0)}
                      </p>
                      <p className="pond-meta mt-0.5 font-semibold text-[#355E78]">
                        Total Omzet: {formatRupiah(summary?.all_time_revenue_total || '0')} &bull; Total
                        HPP: {formatRupiah(summary?.all_time_cogs_total || '0')}
                      </p>
                    </div>
                  </div>
                </div>

                <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 border-t border-[#063A5E]/10 pt-2">
                  <p className="pond-meta font-semibold text-[#355E78]">
                    Selisih Arus Harian (Pemasukan − Pengeluaran):{' '}
                    <span
                      className={`font-extrabold ${
                        netStatus === 'loss' ? 'text-[#DC2626]' : 'text-[#063A5E]'
                      }`}
                    >
                      {netStatus === 'profit'
                        ? `+${formatRupiah(netAbs)}`
                        : netStatus === 'loss'
                          ? `-${formatRupiah(netAbs)}`
                          : formatRupiah(0)}
                    </span>
                  </p>
                  <Link
                    to="/app/finance/profit-loss"
                    className="pond-btn-secondary anim-bounce-btn inline-flex min-h-[44px] items-center px-3.5 text-[12px]"
                  >
                    Lihat Laba Rugi &rarr;
                  </Link>
                </div>

                {summary && summary.attention_notes.length > 0 && (
                  <ul className="mt-2 space-y-1 border-t border-[#063A5E]/10 pt-2 text-[11.5px] font-medium text-[#0B2A3F]">
                    {summary.attention_notes.map((note, idx) => (
                      <li key={idx} className="flex items-start gap-1.5">
                        <span className="mt-1 h-1.5 w-1.5 shrink-0 rounded-full bg-[#0A6EBD]" />
                        <span>{note}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            )}

            {/* 6 Kartu Metrik Inti Harian, Piutang & Tanggungan Bulanan */}
            <section
              aria-label="Metrik Inti Usaha Hari Ini"
              className="grid grid-cols-2 gap-[6px] lg:grid-cols-3 lg:gap-4"
            >
              {/* 1. Transaksi Hari Ini */}
              {loadingStats && !summary ? (
                <CardLoadingSkeleton variant="metric" label="Menghitung transaksi..." />
              ) : (
                <Link
                  to="/app/pos"
                  data-testid="metric-today-sales"
                  style={getStaggerStyle(0)}
                  className="pond-card anim-bounce-card anim-stagger-card flex flex-col justify-between p-2.5 hover:shadow-[var(--shadow-card-hover)] lg:p-4"
                >
                  <p className="pond-meta font-bold text-[#5B7A8C]">Transaksi Hari Ini</p>
                  <p className="mt-1 text-[16px] font-extrabold leading-tight text-[#063A5E] lg:text-[19px]">
                    {financeLocked ? 'Terkunci' : `${summary?.today_transactions_count ?? 0} Nota`}
                  </p>
                  <p className="pond-meta mt-0.5 font-bold text-[#0A6EBD]">
                    Nilai: {formatRupiah(summary?.today_transactions_total || '0')}
                  </p>
                  {(summary?.today_customer_invoice_count ?? 0) > 0 && (
                    <p className="pond-meta mt-0.5 font-semibold text-[#355E78]">
                      + {summary?.today_customer_invoice_count} tagihan &bull;{' '}
                      {formatRupiah(summary?.today_customer_invoice_income || '0')}
                    </p>
                  )}
                </Link>
              )}

              {/* 2. Pemasukan Cash Hari Ini */}
              {loadingStats && !summary ? (
                <CardLoadingSkeleton variant="metric" label="Menghitung cash masuk..." />
              ) : (
                <Link
                  to="/app/finance/cash-flow"
                  data-testid="metric-today-cash"
                  style={getStaggerStyle(1)}
                  className="pond-card anim-bounce-card anim-stagger-card flex flex-col justify-between border border-[#2EC5E6]/50 bg-[#EFF8FD] p-2.5 hover:shadow-[var(--shadow-card-hover)] lg:p-4"
                >
                  <p className="pond-meta font-bold text-[#063A5E]">Pemasukan Cash Hari Ini</p>
                  <p className="mt-1 text-[16px] font-extrabold leading-tight text-[#0A6EBD] lg:text-[19px]">
                    {financeLocked ? 'Terkunci' : formatRupiah(summary?.today_cash_inflow || '0')}
                  </p>
                  <p className="pond-meta mt-0.5 text-[#5B7A8C]">
                    Uang masuk nyata (tanpa piutang)
                  </p>
                  {Number(summary?.today_customer_invoice_cash || 0) > 0 && (
                    <p className="pond-meta mt-0.5 font-semibold text-[#355E78]">
                      termasuk bayar tagihan{' '}
                      {formatRupiah(summary?.today_customer_invoice_cash || '0')}
                    </p>
                  )}
                </Link>
              )}

              {/* 3. Total Pemasukan Hari Ini */}
              {loadingStats && !summary ? (
                <CardLoadingSkeleton variant="metric" label="Menghitung pemasukan..." />
              ) : (
                <Link
                  to="/app/finance/incomes"
                  data-testid="metric-today-income"
                  style={getStaggerStyle(2)}
                  className="pond-card anim-bounce-card anim-stagger-card flex flex-col justify-between p-2.5 hover:shadow-[var(--shadow-card-hover)] lg:p-4"
                >
                  <p className="pond-meta font-bold text-[#5B7A8C]">Pemasukan Hari Ini</p>
                  <p className="mt-1 text-[16px] font-extrabold leading-tight text-[#063A5E] lg:text-[19px]">
                    {financeLocked ? 'Terkunci' : formatRupiah(summary?.today_income_total || '0')}
                  </p>
                  <p className="pond-meta mt-0.5 text-[#5B7A8C]">
                    POS + tagihan + pemasukan lain hari ini
                  </p>
                  {Number(summary?.today_customer_invoice_income || 0) > 0 && (
                    <p className="pond-meta mt-0.5 font-semibold text-[#355E78]">
                      dari tagihan:{' '}
                      {formatRupiah(summary?.today_customer_invoice_income || '0')}
                      {Number(summary?.today_customer_invoice_recurring_income || 0) > 0 &&
                        ` (rutin ${formatRupiah(summary?.today_customer_invoice_recurring_income || '0')}, sekali bayar ${formatRupiah(summary?.today_customer_invoice_one_time_income || '0')})`}
                    </p>
                  )}
                </Link>
              )}

              {/* 4. Total Pengeluaran Hari Ini */}
              {loadingStats && !summary ? (
                <CardLoadingSkeleton variant="metric" label="Menghitung pengeluaran..." />
              ) : (
                <Link
                  to="/app/finance/expenses"
                  data-testid="metric-today-expense"
                  style={getStaggerStyle(3)}
                  className="pond-card anim-bounce-card anim-stagger-card flex flex-col justify-between p-2.5 hover:shadow-[var(--shadow-card-hover)] lg:p-4"
                >
                  <p className="pond-meta font-bold text-[#5B7A8C]">Pengeluaran Hari Ini</p>
                  <p className="mt-1 text-[16px] font-extrabold leading-tight text-[#B45309] lg:text-[19px]">
                    {financeLocked ? 'Terkunci' : formatRupiah(summary?.today_expense_total || '0')}
                  </p>
                  <p className="pond-meta mt-0.5 text-[#5B7A8C]">{modeLabels.expenseMetricHint}</p>
                  {Number(summary?.today_recurring_invoice_expense || 0) > 0 && (
                    <p className="pond-meta mt-0.5 font-semibold text-[#355E78]">
                      dari tagihan rutin keluar:{' '}
                      {formatRupiah(summary?.today_recurring_invoice_expense || '0')}
                    </p>
                  )}
                </Link>
              )}

              {/* 5. Total Piutang Pelanggan */}
              {loadingStats && !summary ? (
                <CardLoadingSkeleton variant="metric" label="Menghitung piutang..." />
              ) : (
                <Link
                  to="/app/customers/receivables"
                  data-testid="metric-total-receivables"
                  style={getStaggerStyle(4)}
                  className={`pond-card anim-bounce-card anim-stagger-card flex flex-col justify-between p-2.5 hover:shadow-[var(--shadow-card-hover)] lg:p-4 ${
                    (summary?.overdue_customers_count ?? 0) > 0
                      ? 'border-[#DC2626]/35 bg-[#FEE2E2]/45'
                      : ''
                  }`}
                >
                  <p className="pond-meta font-bold text-[#5B7A8C]">Piutang Pelanggan</p>
                  <p
                    className={`mt-1 text-[16px] font-extrabold leading-tight lg:text-[19px] ${
                      (summary?.overdue_customers_count ?? 0) > 0
                        ? 'text-[#DC2626]'
                        : 'text-[#B45309]'
                    }`}
                  >
                    {financeLocked
                      ? 'Terkunci'
                      : formatRupiah(summary?.total_receivables_debt || '0')}
                  </p>
                  <p className="pond-meta mt-0.5 font-semibold text-[#0B2A3F]">
                    {`${summary?.receivable_customers_count ?? 0} org hutang`}
                    {(summary?.overdue_customers_count ?? 0) > 0 && (
                      <span className="ml-1 font-extrabold text-[#DC2626]">
                        &bull; {summary?.overdue_customers_count} telat
                      </span>
                    )}
                  </p>
                  {Number(summary?.invoice_receivables_total || 0) > 0 && (
                    <p className="pond-meta mt-0.5 font-semibold text-[#355E78]">
                      + tagihan belum dibayar{' '}
                      {formatRupiah(summary?.invoice_receivables_total || '0')}
                    </p>
                  )}
                </Link>
              )}

              {/* 6. Akumulasi Tanggungan Per Bulan */}
              {loadingStats && !summary ? (
                <CardLoadingSkeleton variant="metric" label="Menghitung tanggungan..." />
              ) : (
                <Link
                  to="/app/finance/recurring-expenses"
                  data-testid="metric-monthly-obligations"
                  style={getStaggerStyle(5)}
                  className="pond-card anim-bounce-card anim-stagger-card flex flex-col justify-between p-2.5 hover:shadow-[var(--shadow-card-hover)] lg:p-4"
                >
                  <p className="pond-meta font-bold text-[#5B7A8C]">Tanggungan / Bulan</p>
                  <p className="mt-1 text-[16px] font-extrabold leading-tight text-[#063A5E] lg:text-[19px]">
                    {financeLocked
                      ? 'Terkunci'
                      : formatRupiah(summary?.monthly_fixed_obligations_total || '0')}
                  </p>
                  <p className="pond-meta mt-0.5 text-[#5B7A8C]">
                    {(summary?.active_fixed_expense_count ?? 0) > 0
                      ? `Dari ${summary?.active_fixed_expense_count} pengeluaran tetap`
                      : 'Belum ada pengeluaran tetap'}
                  </p>
                </Link>
              )}

              {/* 7. Widget Pembayaran Kuitansi (Rutin & Sekali Bayar) Tergabung di Grid Metrik */}
              {(canViewPos || canViewFinance) && (
                <ReceiptPaymentWidgetCard
                  summary={summary?.receipt_payments ?? fallbackReceiptSummary}
                  loading={loadingStats && !summary}
                  staggerIndex={6}
                />
              )}
            </section>

            {/* Rincian Per Sumber (POS, Wizard, Kuitansi/Tagihan) & Rekap Gabungan Hari/Minggu Ini */}
            <DashboardSourceRecapPanel
              summary={summary}
              loading={loadingStats && !summary}
              pendingCount={pendingCount}
              locked={financeLocked}
            />

            {/* 5 Pelanggan Berpiutang Terlama dengan Tautan ke Detail & Halaman Pelanggan */}
            <OldestReceivablesCard />

            {/* Dua Wadah Terpisah: Barang Terjual / Analisa (Bukan Retur) vs Barang Retur */}
            <DashboardAnalyticReturnBucketsCard
              summary={summary}
              loading={loadingStats && !summary}
            />

            {/* Rekapitulasi Kegiatan Hari Ini (AI — Add-On Mandiri, Non-Basic) */}
            {hasAddon('ai_assistant') ? (
              <AiRecapDashboardCard />
            ) : user?.role === 'owner' ? (
              <section
                data-testid="dashboard-ai-recap-locked"
                className="pond-card anim-panel-enter flex flex-col gap-2 border border-[#D6EBF7] bg-[#EFF8FD] p-3 lg:flex-row lg:items-center lg:justify-between lg:p-4"
              >
                <div className="min-w-0">
                  <span className="inline-flex rounded-full bg-[#063A5E] px-2.5 py-0.5 text-[10px] font-extrabold text-white">
                    ADD-ON MANDIRI
                  </span>
                  <h2 className="mt-1 text-[14px] font-extrabold text-[#063A5E]">
                    Asisten AI Petani &amp; Catat Suara
                  </h2>
                  <p className="pond-meta text-[#5B7A8C]">
                    Tidak aktif otomatis di Paket Basic. Aktifkan Add-On ini secara mandiri untuk Rekap AI &amp; Catat Suara.
                  </p>
                </div>
                <Link
                  to="/app/settings/addons"
                  className="pond-btn-primary anim-bounce-btn inline-flex min-h-[44px] shrink-0 items-center justify-center px-4 text-[12.5px] font-extrabold"
                >
                  Beli Add-On AI &amp; Suara
                </Link>
              </section>
            ) : null}

            {/* Grafik Chart 7 Hari Terakhir & Komposisi Cash vs Piutang Hari Ini */}
            {loadingStats && !summary ? (
              <section className="grid grid-cols-1 gap-[8px] lg:grid-cols-3 lg:gap-4">
                <div className="lg:col-span-2">
                  <CardLoadingSkeleton variant="chart" label="Menyiapkan grafik 7 hari..." />
                </div>
                <div className="lg:col-span-1">
                  <CardLoadingSkeleton variant="chart" label="Menyiapkan grafik kas..." />
                </div>
              </section>
            ) : summary ? (
              <section className="grid grid-cols-1 gap-[8px] lg:grid-cols-3 lg:gap-4">
                <div className="lg:col-span-2">
                  <SevenDayCashflowChart series={summary.last_7_days_series} />
                </div>
                <div className="lg:col-span-1">
                  <TodayCashVsReceivableChart
                    salesPaidTotal={summary.today_sales_paid_total}
                    salesDebtTotal={summary.today_sales_debt_total}
                    transactionsTotal={summary.today_transactions_total}
                  />
                </div>
              </section>
            ) : null}
          </>
        )}
      </div>
    </AppShell>
  )
}
