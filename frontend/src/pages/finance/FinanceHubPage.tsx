import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { AccessGuardNotice } from '../../components/AccessGuardNotice'
import { AppShell } from '../../components/AppShell'
import { SakReconcileAction } from '../../components/finance/SakReconcileAction'
import {
  getCashFlow,
  getDatePresetRange,
  getProfitLoss,
  getReceivables,
} from '../../services/financeService'
import { useAccess } from '../../utils/access'
import { formatRupiah } from '../../utils/formatters'
import { getStaggerStyle } from '../../utils/staggerAnimation'

export function FinanceHubPage() {
  const { canAccess } = useAccess()
  const canViewFinance = canAccess('finance_sak', 'view')
  const canViewTax = canAccess('tax_report', 'view')
  const canViewCost = canAccess('finance_sak', 'view_cost')

  const [monthRevenue, setMonthRevenue] = useState<string>('0')
  const [monthNetProfit, setMonthNetProfit] = useState<string>('0')
  const [outstandingDebt, setOutstandingDebt] = useState<string>('0')
  const [cashClosing, setCashClosing] = useState<string>('0')
  const [loading, setLoading] = useState(true)

  const loadSummary = useCallback(async () => {
    if (!canViewFinance) {
      setLoading(false)
      return
    }
    const { startDate, endDate } = getDatePresetRange('this_month')
    setLoading(true)
    try {
      const [pl, recv, cf] = await Promise.all([
        getProfitLoss({ start_date: startDate, end_date: endDate }),
        getReceivables(),
        getCashFlow({ start_date: startDate, end_date: endDate }),
      ])
      setMonthRevenue(pl.total_revenue)
      setMonthNetProfit(pl.net_profit)
      setOutstandingDebt(recv.total_outstanding_debt)
      setCashClosing(cf.closing_balance)
    } catch {
      // Biarkan nilai default jika data gagal dimuat sementara
    } finally {
      setLoading(false)
    }
  }, [canViewFinance])

  useEffect(() => {
    void loadSummary()
  }, [loadSummary])

  const menuCards = [
    {
      to: '/app/finance/practical',
      badge: 'Praktis',
      title: 'Laporan Praktis',
      desc: 'Untung, rugi, hutang, uang siap pakai & alasan klik-buka',
      visible: canViewFinance,
    },
    {
      to: '/app/finance/profit-loss',
      badge: 'SAK',
      title: 'Laba Rugi',
      desc: 'Omzet, HPP, biaya & profit bersih',
      visible: canViewFinance,
    },
    {
      to: '/app/finance/balance-sheet',
      badge: 'SAK',
      title: 'Neraca',
      desc: 'Aset, kewajiban, titipan ongkir & ekuitas',
      visible: canViewFinance,
    },
    {
      to: '/app/finance/cash-flow',
      badge: 'Kas & Bank',
      title: 'Arus Kas',
      desc: 'Mutasi kas tunai (1101) & rekening (1102)',
      visible: canViewFinance,
    },
    {
      to: '/app/finance/general-ledger',
      badge: 'Jurnal',
      title: 'Buku Besar',
      desc: 'Detail Debit & Kredit jurnal otomatis',
      visible: canViewFinance,
    },
    {
      to: '/app/finance/receivables',
      badge: 'Kasbon',
      title: 'Piutang / Kasbon',
      desc: 'Tagihan tempo & catat cicilan lunas',
      visible: canViewFinance,
    },
    {
      to: '/app/finance/incomes',
      badge: 'Masuk',
      title: 'Pemasukan',
      desc: 'Jasa kolam, lelang, non-kasir & modal pemilik',
      visible: canViewFinance,
    },
    {
      to: '/app/finance/expenses',
      badge: 'Keluar',
      title: 'Biaya Harian',
      desc: 'Operasional kolam, pakan, & setor ongkir',
      visible: canViewFinance,
    },
    {
      to: '/app/customers',
      badge: 'Pelanggan',
      title: 'Pelanggan',
      desc: 'Profil pembeli, langganan & riwayat tagihan',
      visible: canViewFinance || canAccess('pos', 'view'),
    },
    {
      to: '/app/finance/recurring-incomes',
      badge: 'Rutin +',
      title: 'Pemasukan Tetap',
      desc: 'Tagihan kolam rutin & jasa berlangganan otomatis',
      visible: canViewFinance,
    },
    {
      to: '/app/finance/recurring-expenses',
      badge: 'Rutin -',
      title: 'Pengeluaran Tetap',
      desc: 'Sewa tempat, aplikasi, internet, & biaya tetap bulanan',
      visible: canViewFinance,
    },
    {
      to: '/app/finance/tax',
      badge: 'Pajak',
      title: 'Laporan Pajak',
      desc: 'Omzet DPP PKP / Non-PKP Final UMKM',
      visible: canViewTax,
    },
    {
      to: '/app/finance/analytics-report',
      badge: 'Analitik',
      title: 'Analitik Item & Pelanggan',
      desc: 'Item terlaris, laba bersih, semua item & rapor pelanggan',
      visible: canViewFinance,
    },
  ].filter((c) => c.visible)

  return (
    <AppShell title="Laporan Keuangan" subtitle="Laporan SAK, Arus Kas, Piutang & Pajak">
      {!canViewFinance && !canViewTax ? (
        <AccessGuardNotice
          badgeText="Akses Terbatas"
          title="Menu Laporan Keuangan Tidak Dibuka"
          message="Peran akun Anda belum memiliki izin melihat Laporan Keuangan & SAK maupun Laporan Pajak."
        />
      ) : (
        <div className="flex flex-col gap-[8px] lg:gap-4">
          <section className="pond-hero anim-panel-enter rounded-[16px] p-3 shadow-[var(--shadow-card)] lg:rounded-[20px] lg:p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="pond-meta font-bold uppercase tracking-wider text-[var(--aqua-soft)]">
                  Pusat Laporan Keuangan Niatra
                </p>
                <h1 className="pond-h1 mt-0.5 text-white">Laporan Keuangan &amp; Pembukuan Farm</h1>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {canAccess('finance_sak', 'create_edit') && (
                  <>
                    <Link
                      to="/app/finance/incomes/new"
                      className="anim-bounce-btn inline-flex min-h-[38px] items-center rounded-[12px] bg-white px-3 text-[12px] font-extrabold text-[var(--blue-pond)] shadow-sm hover:bg-[var(--aqua-soft)]"
                    >
                      + Catat Pemasukan
                    </Link>
                    <Link
                      to="/app/finance/expenses/new"
                      className="anim-bounce-btn inline-flex min-h-[38px] items-center rounded-[12px] border border-white/40 bg-white/15 px-3 text-[12px] font-bold text-white hover:bg-white/25"
                    >
                      + Catat Biaya
                    </Link>
                  </>
                )}
              </div>
            </div>
          </section>

          {canViewFinance && (
            <section
              aria-label="Ringkasan Keuangan Bulan Ini"
              className="anim-stagger-group grid grid-cols-2 gap-[6px] lg:grid-cols-4 lg:gap-4"
            >
              <div className="pond-card anim-stagger-item p-2.5 lg:p-4">
                <p className="pond-meta font-semibold text-[var(--text-muted)]">Omzet Bulan Ini</p>
                <p className="pond-price mt-0.5">
                  {loading ? (
                    <span className="pond-shimmer mt-1 inline-block h-4 w-24 rounded-[6px]" aria-label="Menyiapkan omzet..." />
                  ) : (
                    formatRupiah(monthRevenue)
                  )}
                </p>
              </div>
              {canViewCost && (
                <div className="pond-card anim-stagger-item p-2.5 lg:p-4">
                  <p className="pond-meta font-semibold text-[var(--text-muted)]">
                    Laba Bersih Bulan Ini
                  </p>
                  <p
                    className={`mt-0.5 text-[13px] font-extrabold lg:text-[15px] ${
                      Number(monthNetProfit) < 0 ? 'text-[var(--danger)]' : 'text-[var(--blue-pond)]'
                    }`}
                  >
                    {loading ? (
                      <span className="pond-shimmer mt-1 inline-block h-4 w-24 rounded-[6px]" aria-label="Menyiapkan laba bersih..." />
                    ) : (
                      formatRupiah(monthNetProfit)
                    )}
                  </p>
                </div>
              )}
              <div className="pond-card anim-stagger-item p-2.5 lg:p-4">
                <p className="pond-meta font-semibold text-[var(--text-muted)]">Piutang Aktif</p>
                <p className="mt-0.5 text-[13px] font-extrabold text-[#B45309] lg:text-[15px]">
                  {loading ? (
                    <span className="pond-shimmer mt-1 inline-block h-4 w-24 rounded-[6px]" aria-label="Menyiapkan piutang..." />
                  ) : (
                    formatRupiah(outstandingDebt)
                  )}
                </p>
              </div>
              <div className="pond-card anim-stagger-item p-2.5 lg:p-4">
                <p className="pond-meta font-semibold text-[var(--text-muted)]">
                  Saldo Kas &amp; Bank
                </p>
                <p className="pond-price mt-0.5">
                  {loading ? (
                    <span className="pond-shimmer mt-1 inline-block h-4 w-24 rounded-[6px]" aria-label="Menyiapkan saldo kas..." />
                  ) : (
                    formatRupiah(cashClosing)
                  )}
                </p>
              </div>
            </section>
          )}

          {/* Alat Sinkronisasi & Perapian Pembukuan SAK (Tanpa SSH) */}
          {canViewFinance && canAccess('finance_sak', 'create_edit') && (
            <section className="pond-card flex flex-col gap-2 border border-[#2EC5E6]/45 bg-[#FFFFFF] p-2.5 sm:flex-row sm:items-center sm:justify-between lg:px-4 lg:py-3">
              <div className="min-w-0">
                <p className="text-[12.5px] font-extrabold text-[#063A5E]">
                  Rapikan &amp; Sinkronkan Pembukuan Otomatis
                </p>
                <p className="pond-meta text-[#355E78]">
                  Cek dan samakan saldo jurnal lama langsung dari HP/PC tanpa akses server.
                </p>
              </div>
              <div className="shrink-0">
                <SakReconcileAction onReconciled={() => void loadSummary()} />
              </div>
            </section>
          )}

          {/* Grid Menu Keuangan (HP 2 kolom rapat, PC 4 kolom) */}
          <section
            aria-label="Daftar Halaman Keuangan"
            className="grid grid-cols-2 gap-[6px] lg:grid-cols-4 lg:gap-4"
          >
            {menuCards.map((card, idx) => (
              <Link
                key={card.to}
                to={card.to}
                style={getStaggerStyle(idx)}
                className="pond-card anim-bounce-card anim-stagger-card flex min-h-[88px] flex-col justify-between p-2.5 hover:border-[var(--blue-pond)] hover:shadow-[var(--shadow-card-hover)] lg:min-h-[112px] lg:p-4"
              >
                <span className="pond-chip pond-meta w-fit bg-[var(--aqua-soft)] px-2 py-0.5 font-bold text-[var(--blue-pond)]">
                  {card.badge}
                </span>
                <div className="mt-1.5">
                  <p className="pond-h2 text-[var(--blue-navy-text)]">{card.title}</p>
                  <p className="pond-meta mt-0.5 text-[var(--text-muted)]">{card.desc}</p>
                </div>
              </Link>
            ))}
          </section>
        </div>
      )}
    </AppShell>
  )
}
