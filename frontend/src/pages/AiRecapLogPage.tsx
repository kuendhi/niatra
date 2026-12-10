import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { AccessGuardNotice } from '../components/AccessGuardNotice'
import { AiRecapA4Print } from '../components/AiRecapA4Print'
import { AppShell } from '../components/AppShell'
import { CardLoadingSkeleton, PondRippleIndicator } from '../components/CardLoadingSkeleton'
import {
  generateAiRecap,
  getAiRecapDetail,
  getAiRecapStatus,
  listAiRecaps,
  type AiRecapItemDto,
  type AiRecapStatusDto,
  type AiRecapType,
} from '../services/aiRecapService'
import { useAccess } from '../utils/access'
import { useSyncStatus } from '../stores/syncStore'
import { formatJamId, formatTanggalHariId } from '../utils/dateId'
import { formatRupiah } from '../utils/formatters'
import { getStaggerStyle } from '../utils/staggerAnimation'

type LogGroupFilter = 'all' | AiRecapType

function getLocalTodayIso(): string {
  const now = new Date()
  const y = now.getFullYear()
  const m = String(now.getMonth() + 1).padStart(2, '0')
  const d = String(now.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

function formatDayTitleIndo(dateStr: string): string {
  return formatTanggalHariId(dateStr)
}

function formatClockId(raw?: string | null): string {
  return formatJamId(raw)
}

function getRecapItemTitle(item: AiRecapItemDto): string {
  if (item.recap_type === 'spending_expansion') {
    return `Belanja Aman & Ekspansi — Ke-${item.run_sequence}`
  }
  return `Rekap Kegiatan Harian — Ke-${item.run_sequence}`
}

function ChevronIcon({ open }: { open: boolean }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      className={`h-5 w-5 shrink-0 transition-transform duration-150 ${open ? 'rotate-180' : ''}`}
      fill="none"
      stroke="currentColor"
      strokeWidth="2.3"
    >
      <path strokeLinecap="round" strokeLinejoin="round" d="m6 9 6 6 6-6" />
    </svg>
  )
}

export function AiRecapLogPage() {
  const { canAccess, hasAddon } = useAccess()
  const { isOnline } = useSyncStatus()
  const aiAddonActive = hasAddon('ai_assistant')
  const canViewFinance = canAccess('finance_sak', 'view')

  const [groupFilter, setGroupFilter] = useState<LogGroupFilter>('all')
  const [filterDate, setFilterDate] = useState('')
  const [statusData, setStatusData] = useState<AiRecapStatusDto | null>(null)
  const [items, setItems] = useState<AiRecapItemDto[]>([])
  const [detailCache, setDetailCache] = useState<Record<string, AiRecapItemDto>>({})
  const [openDays, setOpenDays] = useState<Record<string, boolean>>({})
  const [openItemIds, setOpenItemIds] = useState<Record<string, boolean>>({})
  const [loadingItemId, setLoadingItemId] = useState<string | null>(null)
  const [printRecap, setPrintRecap] = useState<AiRecapItemDto | null>(null)
  const [loading, setLoading] = useState(true)
  const [generatingType, setGeneratingType] = useState<AiRecapType | null>(null)
  const [errorMsg, setErrorMsg] = useState('')
  const [successMsg, setSuccessMsg] = useState('')

  const todayIso = useMemo(() => getLocalTodayIso(), [])

  const loadData = useCallback(async () => {
    if (!aiAddonActive || !canViewFinance) {
      setLoading(false)
      return
    }
    setLoading(true)
    setErrorMsg('')
    try {
      const [statusRes, listRes] = await Promise.all([
        getAiRecapStatus(),
        listAiRecaps({
          recap_date: filterDate || undefined,
          recap_type: groupFilter === 'all' ? '' : groupFilter,
          limit: 90,
        }),
      ])
      setStatusData(statusRes)
      setItems(listRes.items)
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal memuat Log Rekapitulasi AI.')
    } finally {
      setLoading(false)
    }
  }, [aiAddonActive, canViewFinance, filterDate, groupFilter])

  useEffect(() => {
    void loadData()
  }, [loadData])

  useEffect(() => {
    if (!aiAddonActive || !canViewFinance) return
    const handleReload = () => void loadData()
    const handleNetwork = (ev: Event) => {
      const detail = (ev as CustomEvent<{ online?: boolean }>).detail
      if (detail?.online !== false) handleReload()
    }
    window.addEventListener('online', handleReload)
    window.addEventListener('niatra-network-change', handleNetwork)
    return () => {
      window.removeEventListener('online', handleReload)
      window.removeEventListener('niatra-network-change', handleNetwork)
    }
  }, [aiAddonActive, canViewFinance, loadData])

  const groupedDays = useMemo(() => {
    const map = new Map<string, AiRecapItemDto[]>()
    for (const item of items) {
      const existing = map.get(item.recap_date)
      if (existing) {
        existing.push(item)
      } else {
        map.set(item.recap_date, [item])
      }
    }
    return Array.from(map.entries())
      .sort((a, b) => (a[0] < b[0] ? 1 : a[0] > b[0] ? -1 : 0))
      .map(([dateKey, dayItems]) => ({
        dateKey,
        dayItems: [...dayItems].sort((x, y) => y.run_sequence - x.run_sequence),
      }))
  }, [items])

  function toggleDayAccordion(dateKey: string) {
    setOpenDays((prev) => ({
      ...prev,
      [dateKey]: !prev[dateKey],
    }))
  }

  async function toggleItemAccordion(item: AiRecapItemDto) {
    const nextOpen = !openItemIds[item.public_id]
    setOpenItemIds((prev) => ({
      ...prev,
      [item.public_id]: nextOpen,
    }))

    if (nextOpen && !detailCache[item.public_id]) {
      setLoadingItemId(item.public_id)
      try {
        const fresh = await getAiRecapDetail(item.public_id)
        setDetailCache((prev) => ({ ...prev, [item.public_id]: fresh }))
      } catch {
        // Tetap tampilkan data daftar tersimpan bila refresh detail sementara gagal
      } finally {
        setLoadingItemId((cur) => (cur === item.public_id ? null : cur))
      }
    }
  }

  async function handleGenerate(recapType: AiRecapType) {
    if (generatingType || !statusData?.can_generate) return
    if (!isOnline) {
      setErrorMsg(
        'Pembuatan analisa AI baru butuh koneksi internet aktif. Anda tetap dapat membuka semua riwayat rekap di bawah saat offline.',
      )
      return
    }
    setGeneratingType(recapType)
    setErrorMsg('')
    setSuccessMsg('')
    try {
      const created = await generateAiRecap(recapType)
      const label =
        recapType === 'spending_expansion'
          ? 'Analisa Belanja Aman & Ekspansi'
          : 'Rekap Harian'
      setSuccessMsg(`${label} ke-${created.run_sequence} (${created.recap_date}) siap dibaca di bawah.`)
      await loadData()
      // Buka otomatis hari & item yang baru saja dibuat agar langsung terlihat
      setDetailCache((prev) => ({ ...prev, [created.public_id]: created }))
      setOpenDays((prev) => ({ ...prev, [created.recap_date]: true }))
      setOpenItemIds((prev) => ({ ...prev, [created.public_id]: true }))
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal membuat analisa AI.')
    } finally {
      setGeneratingType(null)
    }
  }

  return (
    <AppShell title="Log Rekapitulasi AI" subtitle="Ringkas per Hari & Cetak A4">
      {!aiAddonActive ? (
        <div className="flex flex-col gap-3">
          <AccessGuardNotice
            badgeText="Add-On Diperlukan"
            title="Asisten AI Tidak Aktif di Paket Basic"
            message="Fitur Asisten AI Petani & Catat Suara tidak termasuk di Paket Basic. Aktifkan Add-On Asisten AI Petani & Catat Suara untuk memakai fitur ini."
          />
          <Link
            to="/app/settings/addons"
            className="pond-btn-primary inline-flex min-h-[44px] w-full items-center justify-center px-4 text-[13px] font-bold sm:w-auto"
          >
            Aktifkan Add-On AI &amp; Suara
          </Link>
        </div>
      ) : !canViewFinance ? (
        <AccessGuardNotice
          badgeText="Akses Terbatas"
          title="Log Rekapitulasi AI Khusus Keuangan"
          message="Peran akun Anda belum memiliki izin melihat analisa keuangan & Rekapitulasi AI."
        />
      ) : (
        <div className="flex flex-col gap-[8px] lg:gap-4">
          {/* Header Sederhana & 2 Tombol Insight Terpisah */}
          <section className="pond-card anim-panel-enter flex flex-col gap-3 bg-[#E6F4FB] p-3 lg:p-4">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h1 className="pond-h1 text-[#063A5E]">Catatan Analisa AI Harian</h1>
                  {statusData && (
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-[11px] font-extrabold ${
                        statusData.is_connected
                          ? 'bg-[#0A6EBD] text-white'
                          : 'bg-[#FEF3C7] text-[#B45309]'
                      }`}
                    >
                      {statusData.is_connected
                        ? `Sisa ${statusData.remaining_quota}/${statusData.max_daily_quota} hari ini`
                        : 'API AI Belum Aktif'}
                    </span>
                  )}
                </div>
                <p className="pond-meta mt-1 text-[#0B2A3F]/80">
                  Ketuk nama hari lalu ketuk judul catatan untuk membaca isi lengkap atau mencetak A4.
                </p>
              </div>
              <Link
                to="/app"
                className="pond-btn-secondary inline-flex min-h-[42px] items-center px-3.5 text-[12px]"
              >
                &larr; Beranda
              </Link>
            </div>

            {(!isOnline || statusData?.is_cached_offline) ? (
              <div className="flex flex-col gap-2 rounded-[12px] border border-[#2EC5E6]/60 bg-white px-3 py-2.5 text-[12px] text-[#063A5E] sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <p className="font-extrabold">Mode Offline — Log Rekap AI Tetap Bisa Dibaca</p>
                  <p className="text-[11px] font-medium text-[#355E78]">
                    Ketuk hari lalu judul catatan di bawah untuk membaca isi rekap tersimpan. Membuat analisa AI baru butuh internet aktif.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => void loadData()}
                  className="anim-bounce-btn inline-flex min-h-[44px] shrink-0 items-center justify-center rounded-[12px] bg-[#0A6EBD] px-3.5 text-[12px] font-bold text-white hover:bg-[#063A5E]"
                >
                  Segarkan
                </button>
              </div>
            ) : statusData?.is_connected ? (
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <button
                  type="button"
                  disabled={Boolean(generatingType) || !statusData.can_generate}
                  onClick={() => void handleGenerate('daily_summary')}
                  data-testid="ai-log-generate-btn"
                  className="pond-btn-primary min-h-[46px] px-4 text-[13px] font-extrabold disabled:opacity-55"
                >
                  {generatingType === 'daily_summary'
                    ? 'Sedang Menganalisa...'
                    : 'Insight Rekap Hari Ini'}
                </button>
                <button
                  type="button"
                  disabled={Boolean(generatingType) || !statusData.can_generate}
                  onClick={() => void handleGenerate('spending_expansion')}
                  data-testid="ai-log-generate-spending-btn"
                  className="min-h-[46px] rounded-[14px] bg-[#063A5E] px-4 text-[13px] font-extrabold text-white transition hover:bg-[#0A6EBD] disabled:opacity-55"
                >
                  {generatingType === 'spending_expansion'
                    ? 'Sedang Menganalisa...'
                    : 'Insight Belanja & Ekspansi'}
                </button>
              </div>
            ) : (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-[12px] border border-[#F59E0B]/45 bg-[#FEF3C7] px-3 py-2.5 text-[12px] text-[#92400E]">
                <span className="font-bold">API AI belum terhubung di pengaturan usaha Anda.</span>
                <Link
                  to="/app/settings/profile"
                  className="pond-btn-primary inline-flex min-h-[42px] items-center px-4 text-[12.5px] font-extrabold"
                >
                  Aktifkan API AI
                </Link>
              </div>
            )}
          </section>

          {errorMsg && (
            <div className="rounded-[12px] border border-[#DC2626]/35 bg-[#FEE2E2] px-3 py-2.5 text-[12.5px] font-semibold text-[#DC2626]">
              {errorMsg}
            </div>
          )}

          {successMsg && (
            <div className="rounded-[12px] border border-[#0A6EBD]/30 bg-[#E6F4FB] px-3 py-2.5 text-[12.5px] font-semibold text-[#063A5E]">
              {successMsg}
            </div>
          )}

          {/* Filter Jenis & Tanggal Ringkas */}
          <section className="pond-card flex flex-col gap-2.5 p-3 sm:flex-row sm:items-center sm:justify-between">
            <div
              role="tablist"
              aria-label="Filter Kelompok Log AI"
              className="flex flex-wrap gap-1.5"
            >
              {(
                [
                  { id: 'all', label: 'Semua' },
                  { id: 'daily_summary', label: 'Rekap Harian' },
                  { id: 'spending_expansion', label: 'Belanja & Ekspansi' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={groupFilter === tab.id}
                  data-testid={`ai-log-tab-${tab.id}`}
                  onClick={() => setGroupFilter(tab.id)}
                  className={`min-h-[40px] rounded-full px-3.5 text-[12px] font-extrabold transition ${
                    groupFilter === tab.id
                      ? 'bg-[#0A6EBD] text-white'
                      : 'border border-[var(--border)] bg-white text-[#063A5E] hover:bg-[#D9F0FB]'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <input
                type="date"
                value={filterDate}
                onChange={(e) => setFilterDate(e.target.value)}
                aria-label="Filter tanggal log"
                data-testid="ai-log-date-filter"
                className="pond-input"
              />
              {filterDate && (
                <button
                  type="button"
                  onClick={() => setFilterDate('')}
                  className="pond-btn-secondary min-h-[40px] px-3 text-[12px]"
                >
                  Semua Hari
                </button>
              )}
            </div>
          </section>

          {/* Daftar Accordion per Hari -> Accordion per Item Log */}
          {loading ? (
            <div className="flex flex-col gap-[8px] lg:gap-3">
              <CardLoadingSkeleton variant="list" rows={3} label="Menyiapkan catatan AI..." />
              <CardLoadingSkeleton variant="list" rows={2} label="Menyusun riwayat harian..." />
            </div>
          ) : groupedDays.length === 0 ? (
            <div className="pond-card p-6 text-center text-[13px] text-[#5B7A8C]">
              Belum ada catatan analisa tersimpan{filterDate ? ` untuk tanggal ${filterDate}` : ''}.
            </div>
          ) : (
            <div data-testid="ai-log-day-accordions" className="flex flex-col gap-[8px] lg:gap-3">
              {groupedDays.map(({ dateKey, dayItems }, idx) => {
                const isDayOpen = Boolean(openDays[dateKey])
                const isToday = dateKey === todayIso

                return (
                  <section
                    key={dateKey}
                    data-testid={`ai-day-group-${dateKey}`}
                    style={getStaggerStyle(idx)}
                    className="pond-card anim-stagger-card overflow-hidden border border-[var(--border)] bg-white"
                  >
                    {/* Header Accordion Harian (Tertutup = Judul Hari + Jumlah Log Saja) */}
                    <button
                      type="button"
                      aria-expanded={isDayOpen}
                      onClick={() => toggleDayAccordion(dateKey)}
                      data-testid={`ai-day-toggle-${dateKey}`}
                      className={`flex min-h-[50px] w-full items-center justify-between gap-2 px-3.5 py-2.5 text-left transition ${
                        isDayOpen ? 'bg-[#E6F4FB] text-[#063A5E]' : 'bg-white text-[#0B2A3F] hover:bg-[#EFF8FD]'
                      }`}
                    >
                      <div className="flex min-w-0 flex-wrap items-center gap-2">
                        <span className="text-[14px] font-extrabold text-[#063A5E] lg:text-[15px]">
                          {formatDayTitleIndo(dateKey)}
                        </span>
                        {isToday && (
                          <span className="rounded-full bg-[#0A6EBD] px-2 py-0.5 text-[10px] font-extrabold text-white">
                            Hari Ini
                          </span>
                        )}
                      </div>
                      <div className="flex shrink-0 items-center gap-2 text-[#0A6EBD]">
                        <span className="rounded-full bg-[#D9F0FB] px-2.5 py-0.5 text-[11px] font-extrabold text-[#063A5E]">
                          {dayItems.length} Log
                        </span>
                        <ChevronIcon open={isDayOpen} />
                      </div>
                    </button>

                    {/* Daftar Item Log di Dalam Hari (Masing-masing Tertutup = Judul Log Saja) */}
                    {isDayOpen && (
                      <div className="flex flex-col gap-2 border-t border-[var(--border-soft)] bg-[#EFF8FD]/55 p-2.5 lg:p-3.5">
                        {dayItems.map((rawItem) => {
                          const item = detailCache[rawItem.public_id] ?? rawItem
                          const isItemOpen = Boolean(openItemIds[item.public_id])
                          const isSpending = item.recap_type === 'spending_expansion'

                          return (
                            <div
                              key={item.public_id}
                              data-testid={`ai-item-card-${item.public_id}`}
                              className="overflow-hidden rounded-[12px] border border-[var(--border)] bg-white shadow-xs"
                            >
                              {/* Judul Item Log Saja saat Tertutup */}
                              <button
                                type="button"
                                aria-expanded={isItemOpen}
                                onClick={() => void toggleItemAccordion(item)}
                                data-testid={`ai-item-toggle-${item.run_sequence}`}
                                className={`flex min-h-[46px] w-full items-center justify-between gap-2 px-3 py-2 text-left transition ${
                                  isItemOpen ? 'bg-[#D9F0FB]/70' : 'hover:bg-[#EFF8FD]'
                                }`}
                              >
                                <div className="flex min-w-0 items-center gap-2">
                                  <span
                                    className={`h-2.5 w-2.5 shrink-0 rounded-full ${
                                      isSpending ? 'bg-[#063A5E]' : 'bg-[#0A6EBD]'
                                    }`}
                                  />
                                  <span className="truncate text-[13px] font-extrabold text-[#063A5E]">
                                    {getRecapItemTitle(item)}
                                  </span>
                                </div>
                                <div className="flex shrink-0 items-center gap-1.5 text-[#0A6EBD]">
                                  <span className="text-[11px] font-bold">
                                    {isItemOpen ? 'Tutup' : 'Buka'}
                                  </span>
                                  <ChevronIcon open={isItemOpen} />
                                </div>
                              </button>

                              {/* Detail Isi Log — Baru Tampil Saat Diketuk */}
                              {isItemOpen && (
                                <div
                                  data-testid={`ai-item-body-${item.run_sequence}`}
                                  className="flex flex-col gap-3 border-t border-[var(--border-soft)] p-3 lg:p-4"
                                >
                                  <div className="flex flex-wrap items-center justify-between gap-2">
                                    <span className="text-[11.5px] font-semibold text-[#5B7A8C]">
                                      Dibuat pukul {formatClockId(item.created_at)} &bull;{' '}
                                      {isSpending ? 'Analisa Belanja & Ekspansi' : 'Rekap Harian'}
                                    </span>
                                    <button
                                      type="button"
                                      onClick={() => setPrintRecap(item)}
                                      data-testid={`ai-log-print-${item.run_sequence}`}
                                      className="pond-btn-primary min-h-[42px] px-4 text-[12.5px] font-extrabold"
                                    >
                                      Cetak Kertas A4
                                    </button>
                                  </div>

                                  {loadingItemId === item.public_id && (
                                    <PondRippleIndicator compact label="Menyegarkan rincian..." />
                                  )}

                                  {item.summary_text && (
                                    <div className="rounded-[10px] border border-[#0A6EBD]/25 bg-[#E6F4FB] px-3 py-2 text-[12.5px] font-bold text-[#063A5E]">
                                      {item.summary_text}
                                    </div>
                                  )}

                                  {item.spending_meta && (
                                    <div className="flex flex-col gap-2 rounded-[12px] border-2 border-[#0A6EBD]/40 bg-[#EFF8FD] p-3">
                                      <div className="flex flex-wrap items-center justify-between gap-2">
                                        <div>
                                          <p className="text-[11px] font-extrabold uppercase text-[#0A6EBD]">
                                            Batas Belanja Maksimal Dana Aman
                                          </p>
                                          <p className="text-[19px] font-extrabold text-[#063A5E]">
                                            {formatRupiah(item.spending_meta.max_safe_spend_amount)}
                                          </p>
                                        </div>
                                        <span className="rounded-full bg-[#063A5E] px-3 py-1 text-[11px] font-extrabold text-white">
                                          {item.spending_meta.stance_label}
                                        </span>
                                      </div>

                                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 text-[12px]">
                                        <div className="rounded-[10px] border border-[var(--border)] bg-white p-2.5">
                                          <p className="font-extrabold text-[#063A5E]">Alasan Batas Aman:</p>
                                          <p className="mt-0.5 leading-snug text-[#0B2A3F]">
                                            {item.spending_meta.max_safe_spend_reason}
                                          </p>
                                        </div>
                                        <div className="rounded-[10px] border border-[var(--border)] bg-white p-2.5">
                                          <p className="font-extrabold text-[#063A5E]">Keputusan Belanja:</p>
                                          <p className="mt-0.5 leading-snug text-[#0B2A3F]">
                                            {item.spending_meta.spend_decision_stance}
                                          </p>
                                        </div>
                                        <div className="rounded-[10px] border border-[var(--border)] bg-white p-2.5">
                                          <p className="font-extrabold text-[#0A6EBD]">Strategi Belanja Aman:</p>
                                          <p className="mt-0.5 leading-snug text-[#0B2A3F]">
                                            {item.spending_meta.safe_shopping_strategy}
                                          </p>
                                        </div>
                                        <div className="rounded-[10px] border border-[var(--border)] bg-white p-2.5">
                                          <p className="font-extrabold text-[#063A5E]">Peluang Ekspansi:</p>
                                          <p className="mt-0.5 leading-snug text-[#0B2A3F]">
                                            {item.spending_meta.expansion_analysis}
                                          </p>
                                        </div>
                                      </div>
                                    </div>
                                  )}

                                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 text-[12px]">
                                    <div className="rounded-[10px] border border-[var(--border)] bg-[#EFF8FD] p-2.5">
                                      <p className="font-extrabold text-[#0A6EBD]">1. Penjualan</p>
                                      <p className="mt-0.5 leading-snug text-[#0B2A3F]">
                                        {item.insights_json.sales_insight}
                                      </p>
                                    </div>
                                    <div className="rounded-[10px] border border-[var(--border)] bg-[#EFF8FD] p-2.5">
                                      <p className="font-extrabold text-[#0A6EBD]">2. Kas &amp; Biaya</p>
                                      <p className="mt-0.5 leading-snug text-[#0B2A3F]">
                                        {item.insights_json.cashflow_insight}
                                      </p>
                                    </div>
                                    <div className="rounded-[10px] border border-[#F59E0B]/40 bg-[#FEF3C7]/45 p-2.5">
                                      <p className="font-extrabold text-[#B45309]">3. Piutang</p>
                                      <p className="mt-0.5 leading-snug text-[#0B2A3F]">
                                        {item.insights_json.receivables_insight}
                                      </p>
                                    </div>
                                    <div className="rounded-[10px] border border-[#063A5E]/30 bg-[#D9F0FB]/60 p-2.5">
                                      <p className="font-extrabold text-[#063A5E]">4. Saran Petani</p>
                                      <p className="mt-0.5 leading-snug text-[#063A5E]">
                                        {item.insights_json.farmer_advice}
                                      </p>
                                    </div>
                                  </div>
                                </div>
                              )}
                            </div>
                          )
                        })}
                      </div>
                    )}
                  </section>
                )
              })}
            </div>
          )}
        </div>
      )}

      <AiRecapA4Print
        open={printRecap !== null}
        recap={printRecap}
        onClose={() => setPrintRecap(null)}
      />
    </AppShell>
  )
}
