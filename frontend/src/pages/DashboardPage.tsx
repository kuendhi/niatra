import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { AppShell } from '../components/AppShell'
import { DailyWizardCard } from '../components/dashboard/DailyWizardCard'
import {
  getCashFlow,
  getDatePresetRange,
  getProfitLoss,
  getReceivables,
} from '../services/financeService'
import { useAuth } from '../stores/authStore'
import { useAccess } from '../utils/access'
import { formatRupiah } from '../utils/formatters'

export function DashboardPage() {
  const { user } = useAuth()
  const { canAccess, hasAddon, maxBranches } = useAccess()
  const tenant = user?.tenant

  const canViewFinance = canAccess('finance_sak', 'view')
  const canViewCost = canAccess('finance_sak', 'view_cost')
  const canCreateExpense = canAccess('finance_sak', 'create_edit')
  const canViewPos = canAccess('pos', 'view')

  const [monthRevenue, setMonthRevenue] = useState('0')
  const [netProfit, setNetProfit] = useState('0')
  const [activeReceivables, setActiveReceivables] = useState('0')
  const [cashBalance, setCashBalance] = useState('0')
  const [loadingStats, setLoadingStats] = useState(canViewFinance)

  useEffect(() => {
    if (!canViewFinance) {
      setLoadingStats(false)
      return
    }
    const { startDate, endDate } = getDatePresetRange('this_month')
    let cancelled = false
    setLoadingStats(true)
    Promise.all([
      getProfitLoss({ start_date: startDate, end_date: endDate }),
      getReceivables(),
      getCashFlow({ start_date: startDate, end_date: endDate }),
    ])
      .then(([pl, recv, cf]) => {
        if (cancelled) return
        setMonthRevenue(pl.total_revenue)
        setNetProfit(pl.net_profit)
        setActiveReceivables(recv.total_outstanding_debt)
        setCashBalance(cf.closing_balance)
      })
      .catch(() => {
        // Tetap tampilkan nilai aman bila server sementara sibuk
      })
      .finally(() => {
        if (!cancelled) setLoadingStats(false)
      })
    return () => {
      cancelled = true
    }
  }, [canViewFinance])

  const netProfitNum = Number(netProfit)

  return (
    <AppShell
      title={tenant?.name || 'Dashboard Farm'}
      subtitle={`Halo, ${user?.full_name || 'Petani'}`}
    >
      <div className="flex flex-col gap-[8px] lg:gap-4">
        <DailyWizardCard />
        {/* Hero Banner + 2 Tombol Pintas */}
        <section className="pond-hero rounded-[16px] p-3 shadow-[var(--shadow-card)] lg:rounded-[20px] lg:p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="min-w-0">
              <p className="pond-meta font-bold uppercase tracking-wider text-[var(--aqua-soft)]">
                Dashboard Petani Koi
              </p>
              <h1 className="pond-h1 mt-0.5 truncate text-white">
                {tenant?.name || 'Farm Koi'}
              </h1>
              <p className="pond-meta mt-0.5 text-[var(--aqua-soft)]">
                {user?.full_name} ({user?.custom_role_name || user?.role})
                {tenant ? ` · Masa Sewa ${tenant.days_remaining} hari` : ''}
              </p>
            </div>
            <div className="flex w-full flex-wrap gap-1.5 sm:w-auto">
              {canViewPos && (
                <Link
                  to="/app/pos"
                  className="inline-flex min-h-[40px] flex-1 items-center justify-center rounded-[12px] bg-white px-3.5 text-[12.5px] font-extrabold text-[var(--blue-deep)] shadow-sm hover:bg-[var(--aqua-soft)] sm:flex-none"
                >
                  Buka POS Kasir
                </Link>
              )}
              {canCreateExpense && (
                <>
                  <Link
                    to="/app/finance/incomes/new"
                    className="inline-flex min-h-[40px] flex-1 items-center justify-center rounded-[12px] border border-white/40 bg-white/15 px-3 text-[12px] font-bold text-white hover:bg-white/25 sm:flex-none"
                  >
                    + Catat Pemasukan
                  </Link>
                  <Link
                    to="/app/finance/expenses/new"
                    className="inline-flex min-h-[40px] flex-1 items-center justify-center rounded-[12px] border border-white/40 bg-white/15 px-3 text-[12px] font-bold text-white hover:bg-white/25 sm:flex-none"
                  >
                    + Catat Biaya
                  </Link>
                </>
              )}
            </div>
          </div>
        </section>

        {/* Grid Statistik 2x2 Rapat (HP) / 4 Kolom (PC) dari Data Riil */}
        <section
          aria-label="Ringkasan Statistik Farm"
          className="grid grid-cols-2 gap-[6px] lg:grid-cols-4 lg:gap-4"
        >
          <Link to={canViewFinance ? '/app/finance/profit-loss' : '/app/pos'} className="pond-card p-2.5 lg:p-4">
            <p className="pond-meta font-semibold text-[var(--text-muted)]">Omzet Bulan Ini</p>
            <p className="pond-price mt-0.5">
              {!canViewFinance ? 'Menu Kasir' : loadingStats ? '...' : formatRupiah(monthRevenue)}
            </p>
          </Link>

          {canViewFinance && canViewCost ? (
            <Link to="/app/finance/profit-loss" className="pond-card p-2.5 lg:p-4">
              <p className="pond-meta font-semibold text-[var(--text-muted)]">Laba Bersih</p>
              <p
                className={`mt-0.5 text-[13px] font-extrabold lg:text-[15px] ${
                  netProfitNum < 0 ? 'text-[var(--danger)]' : 'text-[var(--blue-pond)]'
                }`}
              >
                {loadingStats ? '...' : formatRupiah(netProfit)}
              </p>
            </Link>
          ) : (
            <div className="pond-card p-2.5 lg:p-4">
              <p className="pond-meta font-semibold text-[var(--text-muted)]">Status Sewa</p>
              <p className="pond-h2 mt-0.5 font-extrabold text-[var(--blue-pond)]">
                {tenant?.subscription_status || 'AKTIF'} ({tenant?.days_remaining ?? 0} hr)
              </p>
            </div>
          )}

          <Link to={canViewFinance ? '/app/finance/receivables' : '/app/pos'} className="pond-card p-2.5 lg:p-4">
            <p className="pond-meta font-semibold text-[var(--text-muted)]">Piutang Aktif</p>
            <p className="mt-0.5 text-[13px] font-extrabold text-[#B45309] lg:text-[15px]">
              {!canViewFinance ? '-' : loadingStats ? '...' : formatRupiah(activeReceivables)}
            </p>
          </Link>

          <Link to={canViewFinance ? '/app/finance/cash-flow' : '/app/inventory'} className="pond-card p-2.5 lg:p-4">
            <p className="pond-meta font-semibold text-[var(--text-muted)]">Saldo Kas &amp; Bank</p>
            <p className="pond-price mt-0.5">
              {!canViewFinance ? '-' : loadingStats ? '...' : formatRupiah(cashBalance)}
            </p>
          </Link>
        </section>

        {/* Menu Aksi Utama: 2 Kolom Rapat di HP, 4 Kolom di PC */}
        <section aria-label="Menu Utama Farm" className="grid grid-cols-2 gap-[6px] lg:grid-cols-4 lg:gap-4">
          {canViewPos && (
            <Link
              to="/app/pos"
              className="pond-card flex min-h-[78px] flex-col justify-between p-2.5 transition hover:shadow-[var(--shadow-card-hover)] lg:min-h-[104px] lg:p-4"
            >
              <span className="pond-chip pond-meta w-fit bg-[var(--blue-pond)] px-2 py-0.5 font-bold text-white">
                POS Sales-First
              </span>
              <div className="mt-1.5">
                <p className="pond-h2 text-[var(--blue-navy-text)]">Kasir POS</p>
                <p className="pond-meta mt-0.5 text-[var(--text-muted)]">
                  Jual cepat, cetak struk &amp; WA
                </p>
              </div>
            </Link>
          )}

          {(canViewFinance || canAccess('tax_report', 'view')) && (
            <Link
              to="/app/finance"
              className="pond-card flex min-h-[78px] flex-col justify-between p-2.5 transition hover:shadow-[var(--shadow-card-hover)] lg:min-h-[104px] lg:p-4"
            >
              <span className="pond-chip pond-meta w-fit bg-[var(--aqua-soft)] px-2 py-0.5 font-bold text-[var(--blue-pond)]">
                Pembukuan SAK
              </span>
              <div className="mt-1.5">
                <p className="pond-h2 text-[var(--blue-navy-text)]">Keuangan &amp; Pajak</p>
                <p className="pond-meta mt-0.5 text-[var(--text-muted)]">
                  Laba Rugi, Neraca, Piutang &amp; Biaya
                </p>
              </div>
            </Link>
          )}

          {canAccess('inventory', 'view') && (
            <Link
              to="/app/inventory"
              className="pond-card flex min-h-[78px] flex-col justify-between p-2.5 transition hover:shadow-[var(--shadow-card-hover)] lg:min-h-[104px] lg:p-4"
            >
              <span className="pond-chip pond-meta w-fit bg-[var(--aqua-soft)] px-2 py-0.5 font-bold text-[var(--blue-pond)]">
                Gudang Fallback
              </span>
              <div className="mt-1.5">
                <p className="pond-h2 text-[var(--blue-navy-text)]">Penggudangan</p>
                <p className="pond-meta mt-0.5 text-[var(--text-muted)]">
                  Kartu stok &amp; stok masuk
                </p>
              </div>
            </Link>
          )}

          {canAccess('inventory', 'view') && (
            <Link
              to="/app/koi"
              className="pond-card flex min-h-[78px] flex-col justify-between p-2.5 transition hover:shadow-[var(--shadow-card-hover)] lg:min-h-[104px] lg:p-4"
            >
              <span className="pond-chip pond-meta w-fit bg-[var(--aqua-soft)] px-2 py-0.5 font-bold text-[var(--blue-pond)]">
                Katalog &amp; Online
              </span>
              <div className="mt-1.5">
                <p className="pond-h2 text-[var(--blue-navy-text)]">Katalog Koi</p>
                <p className="pond-meta mt-0.5 text-[var(--text-muted)]">
                  Foto WebP &amp; tampil online
                </p>
              </div>
            </Link>
          )}

          {canAccess('ponds', 'view') && hasAddon('pond_management') && (
            <Link
              to="/app/ponds"
              className="pond-card flex min-h-[78px] flex-col justify-between p-2.5 transition hover:shadow-[var(--shadow-card-hover)] lg:min-h-[104px] lg:p-4"
            >
              <span className="pond-chip pond-meta w-fit bg-[var(--aqua-soft)] px-2 py-0.5 font-bold text-[var(--blue-pond)]">
                Add-On Kolam
              </span>
              <div className="mt-1.5">
                <p className="pond-h2 text-[var(--blue-navy-text)]">Kolam &amp; Gudang</p>
                <p className="pond-meta mt-0.5 text-[var(--text-muted)]">
                  Kolam koi &amp; gudang pakan
                </p>
              </div>
            </Link>
          )}

          {canAccess('branches', 'view') && hasAddon('multi_branch') && (
            <Link
              to="/app/branches"
              className="pond-card flex min-h-[78px] flex-col justify-between p-2.5 transition hover:shadow-[var(--shadow-card-hover)] lg:min-h-[104px] lg:p-4"
            >
              <span className="pond-chip pond-meta w-fit bg-[var(--aqua-soft)] px-2 py-0.5 font-bold text-[var(--blue-pond)]">
                Add-On Cabang
              </span>
              <div className="mt-1.5">
                <p className="pond-h2 text-[var(--blue-navy-text)]">Cabang Farm</p>
                <p className="pond-meta mt-0.5 text-[var(--text-muted)]">
                  Kuota {maxBranches} cabang
                </p>
              </div>
            </Link>
          )}

          {canAccess('settings', 'view') && (
            <Link
              to="/app/settings"
              className="pond-card flex min-h-[78px] flex-col justify-between p-2.5 transition hover:shadow-[var(--shadow-card-hover)] lg:min-h-[104px] lg:p-4"
            >
              <span className="pond-chip pond-meta w-fit bg-[var(--aqua-soft)] px-2 py-0.5 font-bold text-[var(--blue-pond)]">
                Pengaturan Farm
              </span>
              <div className="mt-1.5">
                <p className="pond-h2 text-[var(--blue-navy-text)]">Pengaturan Farm</p>
                <p className="pond-meta mt-0.5 text-[var(--text-muted)]">
                  Profil, pajak PKP, RBAC &amp; integrasi
                </p>
              </div>
            </Link>
          )}
        </section>
      </div>
    </AppShell>
  )
}
