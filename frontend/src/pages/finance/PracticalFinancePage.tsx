import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { AccessGuardNotice } from '../../components/AccessGuardNotice'
import { AppShell } from '../../components/AppShell'
import { CardLoadingSkeleton } from '../../components/CardLoadingSkeleton'
import { PracticalFinanceChart } from '../../components/finance/PracticalFinanceChart'
import { listOutletBranches } from '../../services/addonStoreService'
import {
  exportPracticalFinancePdf,
  getPracticalFinanceReport,
  type PracticalFinanceReportDto,
  type PracticalMetricCardDto,
  type PracticalPeriodType,
} from '../../services/financeService'
import type { BranchItem } from '../../types/niatra'
import { useAccess } from '../../utils/access'
import { showNiatraToast } from '../../utils/androidBridge'
import { formatTanggalId } from '../../utils/dateId'
import { formatRupiah } from '../../utils/formatters'
import { getStaggerStyle } from '../../utils/staggerAnimation'

function getWibTodayIso(): string {
  const now = new Date()
  const wibOffsetMs = 7 * 60 * 60 * 1000
  return new Date(now.getTime() + wibOffsetMs).toISOString().slice(0, 10)
}

function shiftIsoDate(isoDate: string, days: number): string {
  const d = new Date(`${isoDate}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + days)
  return d.toISOString().slice(0, 10)
}

function previousMonthRange(isoDate: string): { from: string; to: string } {
  const ref = new Date(`${isoDate}T00:00:00Z`)
  const from = new Date(Date.UTC(ref.getUTCFullYear(), ref.getUTCMonth() - 1, 1))
  const to = new Date(Date.UTC(ref.getUTCFullYear(), ref.getUTCMonth(), 0))
  return { from: from.toISOString().slice(0, 10), to: to.toISOString().slice(0, 10) }
}

function getToneClasses(tone: PracticalMetricCardDto['tone']): {
  cardBorder: string
  badgeBg: string
  badgeText: string
  amountColor: string
} {
  switch (tone) {
    case 'deep':
      return {
        cardBorder: 'border-[#063A5E]/25 bg-white',
        badgeBg: 'bg-[#D9F0FB]',
        badgeText: 'text-[#063A5E]',
        amountColor: 'text-[#063A5E]',
      }
    case 'warning':
      return {
        cardBorder: 'border-[#F59E0B]/45 bg-white',
        badgeBg: 'bg-[#FEF3C7]',
        badgeText: 'text-[#92400E]',
        amountColor: 'text-[#92400E]',
      }
    case 'danger':
      return {
        cardBorder: 'border-[#EF4444]/40 bg-white',
        badgeBg: 'bg-[#FEE2E2]',
        badgeText: 'text-[#B91C1C]',
        amountColor: 'text-[#DC2626]',
      }
    case 'muted':
      return {
        cardBorder: 'border-[var(--border)] bg-white',
        badgeBg: 'bg-[#EFF8FD]',
        badgeText: 'text-[#5B7A8C]',
        amountColor: 'text-[#5B7A8C]',
      }
    default:
      return {
        cardBorder: 'border-[#0A6EBD]/30 bg-white',
        badgeBg: 'bg-[#D9F0FB]',
        badgeText: 'text-[#0A6EBD]',
        amountColor: 'text-[#0A6EBD]',
      }
  }
}

function getCardShortcut(key: string): { to: string; label: string } | null {
  switch (key) {
    case 'profit':
    case 'loss':
      return { to: '/app/finance/profit-loss', label: 'Lihat Laba Rugi Lengkap' }
    case 'revenue':
      return { to: '/app/finance/incomes', label: 'Lihat Daftar Pemasukan' }
    case 'expense':
      return { to: '/app/finance/expenses', label: 'Lihat Biaya Harian' }
    case 'new_debt':
    case 'debt_paid':
    case 'remaining_debt':
      return { to: '/app/customers/receivables', label: 'Buka Detail Piutang' }
    case 'cash_ready':
      return { to: '/app/finance/cash-flow', label: 'Buka Arus Kas' }
    case 'inventory_value':
      return { to: '/app/inventory', label: 'Buka Kartu Stok & Gudang' }
    default:
      return null
  }
}

export function PracticalFinancePage() {
  const { canAccess } = useAccess()
  const canViewFinance = canAccess('finance_sak', 'view')

  const [period, setPeriod] = useState<PracticalPeriodType>('today')
  const [customFrom, setCustomFrom] = useState<string>(() => getWibTodayIso())
  const [customTo, setCustomTo] = useState<string>(() => getWibTodayIso())
  const [appliedRange, setAppliedRange] = useState<{ from: string; to: string } | null>(null)
  const [rangeError, setRangeError] = useState('')
  const [branchPublicId, setBranchPublicId] = useState<string>('')
  const [referenceDate, setReferenceDate] = useState<string>(() => getWibTodayIso())
  const [branches, setBranches] = useState<BranchItem[]>([])

  const [data, setData] = useState<PracticalFinanceReportDto | null>(null)
  const [loading, setLoading] = useState(true)
  const [exportingPdf, setExportingPdf] = useState(false)
  const [errorMsg, setErrorMsg] = useState('')
  const [expandedKeys, setExpandedKeys] = useState<Record<string, boolean>>({})

  useEffect(() => {
    if (!canViewFinance) return
    void listOutletBranches()
      .then((res) => {
        if (Array.isArray(res)) setBranches(res)
      })
      .catch(() => {
        // Opsional: abaikan jika cabang tunggal / mode offline
      })
  }, [canViewFinance])

  const loadReport = useCallback(async () => {
    if (!canViewFinance) {
      setLoading(false)
      return
    }
    setLoading(true)
    setErrorMsg('')
    try {
      const res = await getPracticalFinanceReport({
        period: appliedRange ? 'custom' : period,
        branch_public_id: branchPublicId || undefined,
        reference_date: referenceDate || undefined,
        date_from: appliedRange?.from || undefined,
        date_to: appliedRange?.to || undefined,
      })
      setData(res)
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Gagal memuat Laporan Praktis. Coba tekan Muat Ulang.',
      )
    } finally {
      setLoading(false)
    }
  }, [appliedRange, branchPublicId, canViewFinance, period, referenceDate])

  useEffect(() => {
    void loadReport()
  }, [loadReport])

  async function handleExportPdf() {
    if (exportingPdf) return
    setExportingPdf(true)
    setErrorMsg('')
    try {
      const mode = await exportPracticalFinancePdf({
        period: appliedRange ? 'custom' : period,
        branch_public_id: branchPublicId || undefined,
        reference_date: referenceDate || undefined,
        date_from: appliedRange?.from || undefined,
        date_to: appliedRange?.to || undefined,
      })
      showNiatraToast(
        mode === 'android_bridge' || mode === 'android_url'
          ? 'PDF Laporan Praktis berhasil disimpan ke folder Download/Niatra di HP.'
          : 'Laporan Praktis PDF (A4) siap dicetak / disimpan.',
        'info',
      )
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Gagal membuat file PDF Laporan Praktis.'
      setErrorMsg(msg)
      showNiatraToast(msg, 'error')
    } finally {
      setExportingPdf(false)
    }
  }

  function applyCustomRange(from: string, to: string) {
    if (!from || !to) {
      setRangeError('Isi Dari Tanggal dan Sampai Tanggal dulu ya.')
      return
    }
    if (to < from) {
      setRangeError('Sampai Tanggal lebih awal dari Dari Tanggal. Periksa kembali ya.')
      return
    }
    setRangeError('')
    setAppliedRange({ from, to })
  }

  function handleResetRange() {
    const todayIso = getWibTodayIso()
    setCustomFrom(todayIso)
    setCustomTo(todayIso)
    setAppliedRange(null)
    setRangeError('')
    setPeriod('today')
    setReferenceDate(todayIso)
  }

  function handlePreset(from: string, to: string) {
    setCustomFrom(from)
    setCustomTo(to)
    applyCustomRange(from, to)
  }

  function toggleCard(key: string) {
    setExpandedKeys((prev) => ({ ...prev, [key]: !prev[key] }))
  }

  const allExpanded = useMemo(() => {
    if (!data?.cards?.length) return false
    return data.cards.every((c) => Boolean(expandedKeys[c.key]))
  }, [data, expandedKeys])

  function handleToggleAllCards() {
    if (!data?.cards?.length) return
    if (allExpanded) {
      setExpandedKeys({})
      return
    }
    const next: Record<string, boolean> = {}
    for (const card of data.cards) {
      next[card.key] = true
    }
    setExpandedKeys(next)
  }

  return (
    <AppShell title="Laporan Praktis" subtitle="Untung, Rugi, Hutang & Kas Usaha">
      {!canViewFinance ? (
        <AccessGuardNotice
          badgeText="Akses Terbatas"
          title="Menu Laporan Praktis Tidak Dibuka"
          message="Peran akun Anda belum memiliki izin melihat Laporan Keuangan & SAK."
        />
      ) : (
        <div className="flex flex-col gap-[8px] lg:gap-4">
          {/* Hero + Pilihan Hari Ini / Bulan Ini + Tombol Cetak PDF */}
          <section className="pond-hero anim-panel-enter rounded-[16px] p-3 shadow-[var(--shadow-card)] lg:rounded-[20px] lg:p-5">
            <div className="flex flex-col gap-2.5 lg:flex-row lg:items-center lg:justify-between">
              <div className="min-w-0">
                <p className="pond-meta font-bold uppercase tracking-wider text-[var(--aqua-soft)]">
                  Ringkasan Mudah Usaha Ikan &amp; Toko
                </p>
                <h1 className="pond-h1 mt-0.5 text-white">Laporan Usaha Praktis</h1>
                <p className="mt-0.5 text-[11.5px] font-medium text-[#D9F0FB] lg:text-[13px]">
                  {data
                    ? `${data.period_label} · ${data.branch_name}`
                    : appliedRange
                      ? `Rentang Pilihan (${formatTanggalId(appliedRange.from)} – ${formatTanggalId(appliedRange.to)})`
                      : `${period === 'today' ? 'Hari Ini' : 'Bulan Ini'} (${formatTanggalId(referenceDate)})`}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  data-testid="practical-export-pdf-btn"
                  disabled={exportingPdf}
                  onClick={() => void handleExportPdf()}
                  className="anim-bounce-btn inline-flex min-h-[46px] flex-1 items-center justify-center gap-2 rounded-[14px] bg-white px-4 text-[13px] font-extrabold text-[#063A5E] shadow-sm hover:bg-[#D9F0FB] disabled:opacity-60 sm:flex-none lg:min-h-[48px]"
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
                      d="M6 9V3h12v6M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2M6 14h12v7H6v-7Z"
                    />
                  </svg>
                  <span>{exportingPdf ? 'Menyiapkan PDF...' : 'Cetak / Simpan PDF'}</span>
                </button>
              </div>
            </div>

            {/* Pemilih Periode & Filter */}
            <div className="mt-3 grid grid-cols-2 gap-1.5 rounded-[14px] bg-white/15 p-1 backdrop-blur-xs sm:flex sm:flex-wrap sm:items-center sm:gap-2">
              <button
                type="button"
                data-testid="practical-period-today"
                aria-pressed={!appliedRange && period === 'today'}
                onClick={() => {
                  setAppliedRange(null)
                  setRangeError('')
                  setPeriod('today')
                }}
                className={`anim-bounce-btn min-h-[46px] rounded-[11px] px-4 text-[13px] font-extrabold transition ${
                  period === 'today'
                    ? 'bg-white text-[#0A6EBD] shadow-sm'
                    : 'text-white hover:bg-white/15'
                }`}
              >
                Hari Ini
              </button>
              <button
                type="button"
                data-testid="practical-period-month"
                aria-pressed={!appliedRange && period === 'month'}
                onClick={() => {
                  setAppliedRange(null)
                  setRangeError('')
                  setPeriod('month')
                }}
                className={`anim-bounce-btn min-h-[46px] rounded-[11px] px-4 text-[13px] font-extrabold transition ${
                  period === 'month'
                    ? 'bg-white text-[#0A6EBD] shadow-sm'
                    : 'text-white hover:bg-white/15'
                }`}
              >
                Bulan Ini
              </button>

              <div className="col-span-2 flex flex-wrap items-center gap-1.5 sm:ml-auto">
                <label className="flex min-h-[44px] flex-1 items-center gap-1.5 rounded-[11px] bg-white/95 px-2.5 text-[12px] font-bold text-[#063A5E] sm:flex-none">
                  <span className="shrink-0 text-[#5B7A8C]">Tgl:</span>
                  <input
                    type="date"
                    aria-label="Tanggal Patokan Laporan"
                    value={referenceDate}
                    onChange={(e) => setReferenceDate(e.target.value || getWibTodayIso())}
                    className="min-w-0 flex-1 bg-transparent text-[12px] font-extrabold text-[#0B2A3F] outline-none"
                  />
                </label>

                {branches.length > 1 && (
                  <select
                    aria-label="Pilih Cabang / Outlet"
                    value={branchPublicId}
                    onChange={(e) => setBranchPublicId(e.target.value)}
                    className="min-h-[44px] rounded-[11px] bg-white/95 px-2.5 text-[12px] font-extrabold text-[#063A5E] outline-none"
                  >
                    <option value="">Semua Cabang</option>
                    {branches.map((br) => (
                      <option key={br.public_id} value={br.public_id}>
                        {br.name}
                      </option>
                    ))}
                  </select>
                )}

                <button
                  type="button"
                  onClick={() => void loadReport()}
                  disabled={loading}
                  className="anim-bounce-btn min-h-[44px] rounded-[11px] border border-white/40 bg-white/15 px-3 text-[12px] font-bold text-white hover:bg-white/25 disabled:opacity-60"
                >
                  {loading ? 'Memuat...' : 'Muat Ulang'}
                </button>
              </div>
            </div>

            {/* Filter Rentang Tanggal Pilihan (Dari Tanggal – Sampai Tanggal) */}
            <div className="mt-2 rounded-[14px] bg-white/15 p-2.5 backdrop-blur-xs">
              <p className="text-[12px] font-extrabold text-white">Filter Rentang Tanggal</p>
              <div className="mt-2 grid grid-cols-2 gap-2">
                <label className="flex flex-col justify-center gap-0.5 rounded-[11px] bg-white px-2.5 py-1.5 text-[11px] font-bold text-[#5B7A8C]">
                  Dari Tanggal
                  <input
                    type="date"
                    data-testid="practical-date-from"
                    aria-label="Dari Tanggal"
                    value={customFrom}
                    max={customTo || undefined}
                    onChange={(e) => setCustomFrom(e.target.value)}
                    className="min-h-[44px] min-w-0 bg-transparent text-[13px] font-extrabold text-[#0B2A3F] outline-none"
                  />
                </label>
                <label className="flex flex-col justify-center gap-0.5 rounded-[11px] bg-white px-2.5 py-1.5 text-[11px] font-bold text-[#5B7A8C]">
                  Sampai Tanggal
                  <input
                    type="date"
                    data-testid="practical-date-to"
                    aria-label="Sampai Tanggal"
                    value={customTo}
                    min={customFrom || undefined}
                    onChange={(e) => setCustomTo(e.target.value)}
                    className="min-h-[44px] min-w-0 bg-transparent text-[13px] font-extrabold text-[#0B2A3F] outline-none"
                  />
                </label>
              </div>
              <div className="mt-2 flex flex-wrap gap-2">
                <button
                  type="button"
                  data-testid="practical-apply-range-btn"
                  onClick={() => applyCustomRange(customFrom, customTo)}
                  className="anim-bounce-btn inline-flex min-h-[48px] flex-1 items-center justify-center rounded-[12px] bg-white px-4 text-[13px] font-extrabold text-[#0A6EBD] shadow-sm hover:bg-[#D9F0FB]"
                >
                  Terapkan Filter
                </button>
                <button
                  type="button"
                  data-testid="practical-reset-range-btn"
                  onClick={handleResetRange}
                  className="anim-bounce-btn inline-flex min-h-[48px] items-center justify-center rounded-[12px] border border-white/50 bg-white/10 px-4 text-[13px] font-extrabold text-white hover:bg-white/20"
                >
                  Reset / Hari Ini
                </button>
              </div>
              <div className="mt-2 flex flex-wrap gap-2">
                <button
                  type="button"
                  data-testid="practical-preset-7days-btn"
                  onClick={() =>
                    handlePreset(shiftIsoDate(getWibTodayIso(), -6), getWibTodayIso())
                  }
                  className="anim-bounce-btn inline-flex min-h-[44px] flex-1 items-center justify-center rounded-[11px] border border-white/40 bg-white/10 px-3 text-[12px] font-bold text-white hover:bg-white/20"
                >
                  7 Hari Terakhir
                </button>
                <button
                  type="button"
                  data-testid="practical-preset-lastmonth-btn"
                  onClick={() => {
                    const range = previousMonthRange(getWibTodayIso())
                    handlePreset(range.from, range.to)
                  }}
                  className="anim-bounce-btn inline-flex min-h-[44px] flex-1 items-center justify-center rounded-[11px] border border-white/40 bg-white/10 px-3 text-[12px] font-bold text-white hover:bg-white/20"
                >
                  Bulan Lalu
                </button>
              </div>
              {rangeError && (
                <p
                  role="alert"
                  className="mt-2 rounded-[10px] bg-[#FEE2E2] px-2.5 py-2 text-[12px] font-bold text-[#B91C1C]"
                >
                  {rangeError}
                </p>
              )}
              {appliedRange && !rangeError && (
                <p
                  data-testid="practical-active-range"
                  className="mt-2 rounded-[10px] bg-white px-2.5 py-2 text-[12px] font-bold text-[#063A5E]"
                >
                  Filter aktif: {formatTanggalId(appliedRange.from)} –{' '}
                  {formatTanggalId(appliedRange.to)} &bull; PDF ikut rentang ini.
                </p>
              )}
            </div>
          </section>

          {data?.is_cached_offline && (
            <div className="rounded-[12px] border border-[#F59E0B]/60 bg-[#FEF3C7] px-3 py-2 text-[12px] font-bold text-[#92400E]">
              Sedang menampilkan arsip laporan terakhir di HP (mode offline). Angka akan ikut menyegarkan otomatis saat internet tersambung.
            </div>
          )}

          {errorMsg && (
            <div className="rounded-[12px] border border-[var(--danger)]/35 bg-[var(--danger-bg)] px-3 py-2 text-[12px] font-semibold text-[var(--danger)]">
              {errorMsg}
            </div>
          )}

          {loading && !data ? (
            <div className="flex flex-col gap-3">
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
                <CardLoadingSkeleton variant="metric" label="Untung" />
                <CardLoadingSkeleton variant="metric" label="Pendapatan" />
                <CardLoadingSkeleton variant="metric" label="Uang Siap Pakai" />
              </div>
              <CardLoadingSkeleton
                variant="list"
                rows={4}
                label="Menghitung laporan praktis usaha..."
              />
            </div>
          ) : data ? (
            <>
              {/* Bar Panduan + Buka/Tutup Semua */}
              <div className="flex flex-wrap items-center justify-between gap-2 px-0.5">
                <p className="text-[12px] font-semibold text-[#5B7A8C]">
                  Ketuk kartu mana saja untuk membuka alasan lengkap &amp; rincian transaksinya.
                </p>
                <button
                  type="button"
                  onClick={handleToggleAllCards}
                  className="anim-bounce-btn inline-flex min-h-[44px] items-center rounded-[11px] border border-[var(--border)] bg-white px-3 text-[12px] font-bold text-[#0A6EBD] hover:bg-[#D9F0FB]"
                >
                  {allExpanded ? 'Tutup Semua Alasan' : 'Buka Semua Alasan'}
                </button>
              </div>

              {/* 9 Kartu Ringkas Klik-untuk-Buka Keterangan */}
              <section
                aria-label="Kartu Ringkasan Keuangan Praktis"
                className="anim-stagger-group grid grid-cols-1 gap-[8px] sm:grid-cols-2 xl:grid-cols-3 xl:gap-4"
              >
                {data.cards.map((card, idx) => {
                  const isOpen = Boolean(expandedKeys[card.key])
                  const tone = getToneClasses(card.tone)
                  const shortcut = getCardShortcut(card.key)
                  const panelId = `practical-card-panel-${card.key}`

                  return (
                    <article
                      key={card.key}
                      data-testid={`practical-card-${card.key}`}
                      style={getStaggerStyle(idx)}
                      className={`anim-stagger-item overflow-hidden rounded-[16px] border shadow-[var(--shadow-card)] transition ${tone.cardBorder}`}
                    >
                      <button
                        type="button"
                        aria-expanded={isOpen}
                        aria-controls={panelId}
                        onClick={() => toggleCard(card.key)}
                        className="flex min-h-[48px] w-full flex-col gap-1.5 p-3 text-left transition hover:bg-[#EFF8FD]/60 focus:outline-none lg:p-4"
                      >
                        <div className="flex w-full items-center justify-between gap-2">
                          <span
                            className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px] font-extrabold ${tone.badgeBg} ${tone.badgeText}`}
                          >
                            {card.title}
                          </span>
                          <span className="inline-flex items-center gap-1 text-[11px] font-bold text-[#0A6EBD]">
                            <span>{isOpen ? 'Tutup' : 'Alasan'}</span>
                            <svg
                              aria-hidden="true"
                              viewBox="0 0 24 24"
                              className={`h-4 w-4 transition-transform duration-200 ${
                                isOpen ? 'rotate-180' : ''
                              }`}
                              fill="none"
                              stroke="currentColor"
                              strokeWidth="2.4"
                            >
                              <path strokeLinecap="round" strokeLinejoin="round" d="m6 9 6 6 6-6" />
                            </svg>
                          </span>
                        </div>

                        <div className="flex flex-wrap items-baseline justify-between gap-2">
                          <p className={`text-[18px] font-extrabold tracking-tight lg:text-[21px] ${tone.amountColor}`}>
                            {card.amount === null || card.amount === undefined
                              ? 'Terkunci (Peran)'
                              : formatRupiah(card.amount)}
                          </p>
                          {card.secondary_label && (
                            <span className="rounded-[8px] bg-[#EFF8FD] px-2 py-0.5 text-[10.5px] font-bold text-[#063A5E]">
                              {card.secondary_label}:{' '}
                              {card.secondary_amount === null || card.secondary_amount === undefined
                                ? 'Terkunci'
                                : formatRupiah(card.secondary_amount)}
                            </span>
                          )}
                        </div>

                        <p
                          className={`text-[11.5px] font-medium leading-snug text-[#5B7A8C] lg:text-[12.5px] ${
                            isOpen ? '' : 'line-clamp-2'
                          }`}
                        >
                          {card.reason_summary}
                        </p>
                      </button>

                      {isOpen && (
                        <div
                          id={panelId}
                          data-testid={`practical-card-detail-${card.key}`}
                          className="anim-panel-enter flex flex-col gap-2.5 border-t border-[var(--border-soft)] bg-[#EFF8FD] p-3 lg:p-3.5"
                        >
                          <div className="rounded-[10px] border border-[#D6EBF7] bg-white p-2.5">
                            <p className="text-[10.5px] font-extrabold uppercase tracking-wider text-[#0A6EBD]">
                              Kenapa Nilainya Segini?
                            </p>
                            <p className="mt-1 text-[12px] font-semibold leading-relaxed text-[#0B2A3F]">
                              {card.reason_summary}
                            </p>
                          </div>

                          {card.highlights.length > 0 && (
                            <div className="flex flex-col gap-1">
                              <p className="text-[11px] font-extrabold text-[#063A5E]">
                                Poin Penting:
                              </p>
                              <ul className="space-y-1">
                                {card.highlights.map((hl, hIdx) => (
                                  <li
                                    key={`${card.key}-hl-${hIdx}`}
                                    className="flex items-start gap-1.5 text-[11.5px] font-medium text-[#0B2A3F]"
                                  >
                                    <span className="mt-1 h-1.5 w-1.5 shrink-0 rounded-full bg-[#0A6EBD]" />
                                    <span>{hl}</span>
                                  </li>
                                ))}
                              </ul>
                            </div>
                          )}

                          {card.details.length > 0 ? (
                            <div className="flex flex-col gap-1.5">
                              <p className="text-[11px] font-extrabold text-[#063A5E]">
                                Rincian Sumber ({card.details.length}):
                              </p>
                              <div className="flex flex-col divide-y divide-[#EAF4FA] overflow-hidden rounded-[10px] border border-[#D6EBF7] bg-white">
                                {card.details.map((det, dIdx) => (
                                  <div
                                    key={`${card.key}-det-${dIdx}`}
                                    className="flex items-start justify-between gap-2 px-2.5 py-2"
                                  >
                                    <div className="min-w-0 flex-1">
                                      <p className="truncate text-[12px] font-bold text-[#0B2A3F]">
                                        {det.label}
                                      </p>
                                      {(det.sublabel || det.note) && (
                                        <p className="mt-0.5 text-[10.5px] font-medium text-[#5B7A8C]">
                                          {[det.sublabel, det.note].filter(Boolean).join(' · ')}
                                        </p>
                                      )}
                                    </div>
                                    <span className="shrink-0 text-[12px] font-extrabold text-[#063A5E]">
                                      {det.amount === null || det.amount === undefined
                                        ? 'Terkunci'
                                        : formatRupiah(det.amount)}
                                    </span>
                                  </div>
                                ))}
                              </div>
                            </div>
                          ) : (
                            <p className="rounded-[10px] border border-dashed border-[#D6EBF7] bg-white px-2.5 py-2 text-[11.5px] font-medium text-[#5B7A8C]">
                              Belum ada daftar transaksi terperinci untuk pos ini pada periode terpilih.
                            </p>
                          )}

                          {shortcut && (
                            <Link
                              to={shortcut.to}
                              className="anim-bounce-btn inline-flex min-h-[44px] items-center justify-center rounded-[11px] border border-[#0A6EBD]/30 bg-white px-3 text-[12px] font-extrabold text-[#0A6EBD] hover:bg-[#D9F0FB]"
                            >
                              {shortcut.label} &rarr;
                            </Link>
                          )}
                        </div>
                      )}
                    </article>
                  )
                })}
              </section>

              {/* Grafik Konsisten Hari Ini / Bulan Ini */}
              <PracticalFinanceChart
                period={data.period}
                periodLabel={data.period_label}
                series={data.chart_series}
                canViewCost={data.can_view_cost}
                cashInPeriod={data.cash_in_period}
                cashOutPeriod={data.cash_out_period}
              />

              {/* Tombol Bawah Ramah HP untuk Akses Cepat */}
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-[14px] border border-[var(--border)] bg-white p-3">
                <p className="text-[12px] font-semibold text-[#5B7A8C]">
                  Butuh rincian pembukuan resmi SAK (Laba Rugi, Neraca, Arus Kas, Buku Besar)?
                </p>
                <div className="flex flex-wrap gap-2">
                  <Link
                    to="/app/finance"
                    className="anim-bounce-btn inline-flex min-h-[44px] items-center rounded-[12px] bg-[#E6F4FB] px-3.5 text-[12px] font-extrabold text-[#0A6EBD] hover:bg-[#D9F0FB]"
                  >
                    Buka Menu Laporan SAK
                  </Link>
                  <button
                    type="button"
                    disabled={exportingPdf}
                    onClick={() => void handleExportPdf()}
                    className="anim-bounce-btn inline-flex min-h-[44px] items-center rounded-[12px] bg-[#0A6EBD] px-3.5 text-[12px] font-extrabold text-white hover:bg-[#063A5E] disabled:opacity-60"
                  >
                    {exportingPdf ? 'Menyiapkan PDF...' : 'Cetak / Simpan PDF'}
                  </button>
                </div>
              </div>
            </>
          ) : null}
        </div>
      )}
    </AppShell>
  )
}
