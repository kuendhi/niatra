import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { AccessGuardNotice } from '../../components/AccessGuardNotice'
import { AppShell } from '../../components/AppShell'
import { CardLoadingSkeleton } from '../../components/CardLoadingSkeleton'
import { RupiahInput } from '../../components/RupiahInput'
import { VoiceMicButton } from '../../components/VoiceMicButton'
import {
  createStockOpname,
  getStockOpnameHistory,
  getStockOpnameSources,
  type StockOpnameAnalyticsSummaryDto,
  type StockOpnameSessionDto,
  type StockOpnameSourceModuleMetaDto,
  type StockOpnameSourceStockItemDto,
} from '../../services/stockOpnameService'
import { useAccess } from '../../utils/access'
import { useSyncStatus } from '../../stores/syncStore'
import { type SyncStatusEventDetail } from '../../utils/androidBridge'
import { formatTanggalHariId } from '../../utils/dateId'
import { formatRupiah } from '../../utils/formatters'
import { getStaggerStyle } from '../../utils/staggerAnimation'

interface OpnameDraftRow {
  rowKey: string
  itemName: string
  sourceRefId: string | null
  warehousePublicId: string | null
  koiItemPublicId: string | null
  warehouseName: string
  unitLabel: string
  systemQty: number
  physicalQtyInput: string
  unitCostInput: string
  hasExistingHpp: boolean
  showHppInput: boolean
  sellingPrice: string | null
  hetAutoFilled: boolean
  reason: string
}

const REASON_OPTIONS = [
  { code: 'sesuai', label: 'Sesuai' },
  { code: 'susut', label: 'Susut / Mati' },
  { code: 'hilang', label: 'Hilang' },
  { code: 'rusak', label: 'Rusak' },
  { code: 'lebih_hitung', label: 'Lebih Hitung' },
] as const

const OPNAME_PAGE_SIZE = 20

function todayWibIso(): string {
  const now = new Date()
  const wibMs = now.getTime() + 7 * 3600 * 1000
  return new Date(wibMs).toISOString().slice(0, 10)
}

function formatDayHeadingIndo(dateStr: string): string {
  return formatTanggalHariId(dateStr)
}

function formatQtyText(val: string | number): string {
  const num = typeof val === 'number' ? val : Number(val)
  if (!Number.isFinite(num)) return '0'
  return Number.isInteger(num) ? String(num) : num.toFixed(2)
}

function buildSessionCompactTitle(sess: StockOpnameSessionDto, canViewCost: boolean): string {
  const diffNum = Number(sess.total_discrepancy_value || 0)
  const hasDiff = sess.items.some((i) => Math.abs(Number(i.diff_qty)) > 0)
  let statusPart = 'Sesuai'
  if (canViewCost && sess.total_discrepancy_value !== null && Math.abs(diffNum) > 0) {
    statusPart =
      diffNum > 0
        ? `Lebih ${formatRupiah(diffNum)}`
        : `Selisih -${formatRupiah(Math.abs(diffNum))}`
  } else if (hasDiff) {
    statusPart = 'Ada Penyesuaian Stok'
  }
  return `${sess.source_badge} — ${sess.item_count} Item (${statusPart})`
}

function ChevronIcon({ open }: { open: boolean }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      className={`h-5 w-5 shrink-0 transition-transform duration-200 ${open ? 'rotate-180' : ''}`}
      fill="none"
      stroke="currentColor"
      strokeWidth="2.4"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="m6 9 6 6 6-6" />
    </svg>
  )
}

export function StockOpnamePage() {
  const { canAccess } = useAccess()
  const { isOnline, pendingCount, syncing } = useSyncStatus()
  const canView = canAccess('inventory', 'view')
  const canEdit = canAccess('inventory', 'create_edit')

  const [sources, setSources] = useState<StockOpnameSourceModuleMetaDto[]>([])
  const [sourceItems, setSourceItems] = useState<StockOpnameSourceStockItemDto[]>([])
  const [itemSearch, setItemSearch] = useState('')
  const [searchingItems, setSearchingItems] = useState(false)
  const [canViewCost, setCanViewCost] = useState(false)
  const [selectedSource, setSelectedSource] = useState('warehouse')

  const [opnameDate, setOpnameDate] = useState(() => todayWibIso())
  const [notes, setNotes] = useState('')
  const [draftRows, setDraftRows] = useState<OpnameDraftRow[]>([])

  // Picker tambah item baru yang belum ada di sistem
  const [customItemName, setCustomItemName] = useState('')
  const [customPhysicalQty, setCustomPhysicalQty] = useState('1')
  const [customUnitCost, setCustomUnitCost] = useState('')
  const [showCustomForm, setShowCustomForm] = useState(false)

  // Riwayat ber-accordion per hari -> per sesi -> per item opname + Analitik & Paginasi 20 Item
  const [history, setHistory] = useState<StockOpnameSessionDto[]>([])
  const [historySummary, setHistorySummary] = useState<StockOpnameAnalyticsSummaryDto | null>(null)
  const [historyPage, setHistoryPage] = useState(1)
  const [historyTotal, setHistoryTotal] = useState(0)
  const [historyTotalPages, setHistoryTotalPages] = useState(1)
  const [historySearch, setHistorySearch] = useState('')
  const [debouncedHistorySearch, setDebouncedHistorySearch] = useState('')
  const [historyTodayOnly, setHistoryTodayOnly] = useState(false)
  const [historyDiscrepancyOnly, setHistoryDiscrepancyOnly] = useState(false)
  const [sourcePickerPage, setSourcePickerPage] = useState(1)
  const [openDays, setOpenDays] = useState<Record<string, boolean>>({})
  const [openSessions, setOpenSessions] = useState<Record<string, boolean>>({})
  const [openHistoryItems, setOpenHistoryItems] = useState<Record<number, boolean>>({})

  const [loading, setLoading] = useState(true)
  const [submitting, setSubmitting] = useState(false)
  const [isCachedOffline, setIsCachedOffline] = useState(false)
  const [cachedAt, setCachedAt] = useState<number | null>(null)
  const [errorMsg, setErrorMsg] = useState('')
  const [successMsg, setSuccessMsg] = useState('')

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedHistorySearch(historySearch.trim())
      setHistoryPage(1)
    }, 240)
    return () => window.clearTimeout(timer)
  }, [historySearch])

  const loadAll = useCallback(async () => {
    if (!canView) return
    setLoading(true)
    setErrorMsg('')
    try {
      const [srcRes, histRes] = await Promise.all([
        getStockOpnameSources(),
        getStockOpnameHistory({
          q: debouncedHistorySearch || undefined,
          today_only: historyTodayOnly,
          discrepancy_only: historyDiscrepancyOnly,
          page: historyPage,
          page_size: OPNAME_PAGE_SIZE,
        }),
      ])
      setSources(srcRes.sources)
      setSourceItems(srcRes.items)
      setCanViewCost(srcRes.can_view_cost)
      setHistory(histRes.items)
      setHistorySummary(histRes.summary ?? null)
      setHistoryTotal(histRes.total)
      setHistoryTotalPages(Math.max(1, histRes.total_pages || 1))
      setIsCachedOffline(Boolean(srcRes.is_cached_offline || histRes.is_cached_offline))
      setCachedAt(srcRes.cached_at ?? histRes.cached_at ?? null)
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal memuat data Stock Opname.')
    } finally {
      setLoading(false)
    }
  }, [canView, debouncedHistorySearch, historyDiscrepancyOnly, historyPage, historyTodayOnly])

  useEffect(() => {
    void loadAll()
  }, [loadAll])

  useEffect(() => {
    if (!canView) return
    const handleReload = () => void loadAll()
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
    return () => {
      window.removeEventListener('online', handleReload)
      window.removeEventListener('niatra-network-change', handleNetwork)
      window.removeEventListener('niatra-sync-status', handleSyncDone)
    }
  }, [canView, loadAll])

  useEffect(() => {
    if (!canView) return undefined
    const cleanQ = itemSearch.trim()
    if (!cleanQ) {
      setSearchingItems(false)
      return undefined
    }
    if (cleanQ.length < 2) {
      return undefined
    }
    const timer = window.setTimeout(() => {
      setSearchingItems(true)
      void getStockOpnameSources(cleanQ)
        .then((res) => {
          setSourceItems(res.items)
        })
        .catch(() => undefined)
        .finally(() => setSearchingItems(false))
    }, 240)
    return () => window.clearTimeout(timer)
  }, [canView, itemSearch])

  const filteredSourceItems = useMemo(() => {
    const cleanQ = itemSearch.trim().toLowerCase()
    return sourceItems.filter((it) => {
      if (it.source_module !== selectedSource) return false
      if (!cleanQ) return true
      return it.item_name.toLowerCase().includes(cleanQ)
    })
  }, [itemSearch, selectedSource, sourceItems])

  const sourcePickerTotalPages = Math.max(
    1,
    Math.ceil(filteredSourceItems.length / OPNAME_PAGE_SIZE),
  )
  const safeSourcePickerPage = Math.min(sourcePickerPage, sourcePickerTotalPages)
  const pagedSourceItems = useMemo(() => {
    const start = (safeSourcePickerPage - 1) * OPNAME_PAGE_SIZE
    return filteredSourceItems.slice(start, start + OPNAME_PAGE_SIZE)
  }, [filteredSourceItems, safeSourcePickerPage])

  useEffect(() => {
    setSourcePickerPage(1)
  }, [itemSearch, selectedSource])

  function buildDraftRow(item: StockOpnameSourceStockItemDto, key: string): OpnameDraftRow {
    const sysQtyNum = Number(item.system_qty) || 0
    const rawHppNum = item.unit_cost !== null ? Number(item.unit_cost) : 0
    const hasHpp = Boolean(item.has_hpp) || rawHppNum > 0
    return {
      rowKey: key,
      itemName: item.item_name,
      sourceRefId: item.source_ref_id,
      warehousePublicId: item.warehouse_public_id,
      koiItemPublicId: item.koi_item_public_id,
      warehouseName: item.warehouse_name || 'Gudang Farm',
      unitLabel: item.unit_label || 'unit',
      systemQty: sysQtyNum,
      physicalQtyInput: formatQtyText(Math.max(0, sysQtyNum)),
      unitCostInput: hasHpp && rawHppNum > 0 ? String(Math.round(rawHppNum)) : '',
      hasExistingHpp: hasHpp,
      showHppInput: false,
      sellingPrice: item.selling_price ?? null,
      hetAutoFilled: Boolean(item.het_auto_filled),
      reason: sysQtyNum < 0 ? 'lebih_hitung' : 'sesuai',
    }
  }

  function handleSelectSource(code: string) {
    setSelectedSource(code)
    setDraftRows([])
    setErrorMsg('')
  }

  function handleAddSystemItem(item: StockOpnameSourceStockItemDto) {
    const uniqueKey = `${item.stock_source}:${item.koi_item_public_id || item.item_name}:${item.warehouse_public_id || 'default'}`
    if (draftRows.some((r) => r.rowKey === uniqueKey)) {
      return
    }
    setDraftRows((prev) => [...prev, buildDraftRow(item, uniqueKey)])
  }

  function handleAddAllInSource() {
    if (filteredSourceItems.length === 0) return
    setDraftRows((prev) => {
      const existingKeys = new Set(prev.map((r) => r.rowKey))
      const added: OpnameDraftRow[] = []
      for (const item of filteredSourceItems) {
        const key = `${item.stock_source}:${item.koi_item_public_id || item.item_name}:${item.warehouse_public_id || 'default'}`
        if (existingKeys.has(key)) continue
        added.push(buildDraftRow(item, key))
      }
      return [...prev, ...added]
    })
  }

  function handleAddCustomItem() {
    const clean = customItemName.trim()
    if (!clean) {
      setErrorMsg('Nama item baru wajib diisi.')
      return
    }
    const physNum = Math.max(0, Number(customPhysicalQty) || 0)
    const rowKey = `custom:${clean.toLowerCase()}:${Date.now()}`
    const hppTrim = customUnitCost.trim()
    const hasCustomHpp = Number(hppTrim) > 0
    setDraftRows((prev) => [
      ...prev,
      {
        rowKey,
        itemName: clean,
        sourceRefId: null,
        warehousePublicId: null,
        koiItemPublicId: null,
        warehouseName: 'Gudang Utama',
        unitLabel: 'unit',
        systemQty: 0,
        physicalQtyInput: formatQtyText(physNum),
        unitCostInput: hasCustomHpp ? hppTrim : '',
        hasExistingHpp: hasCustomHpp,
        showHppInput: false,
        sellingPrice: null,
        hetAutoFilled: false,
        reason: physNum > 0 ? 'lebih_hitung' : 'sesuai',
      },
    ])
    setCustomItemName('')
    setCustomPhysicalQty('1')
    setCustomUnitCost('')
    setShowCustomForm(false)
    setErrorMsg('')
  }

  function updateRow(rowKey: string, patch: Partial<OpnameDraftRow>) {
    setDraftRows((prev) =>
      prev.map((r) => {
        if (r.rowKey !== rowKey) return r
        const next = { ...r, ...patch }
        if (patch.physicalQtyInput !== undefined && patch.reason === undefined) {
          const pNum = Number(patch.physicalQtyInput)
          if (Number.isFinite(pNum)) {
            if (pNum === r.systemQty) next.reason = 'sesuai'
            else if (pNum > r.systemQty) next.reason = 'lebih_hitung'
            else if (r.reason === 'sesuai' || r.reason === 'lebih_hitung') next.reason = 'susut'
          }
        }
        return next
      }),
    )
  }

  const totalDraftDiscrepancyValue = useMemo(() => {
    return draftRows.reduce((sum, r) => {
      const phys = Number(r.physicalQtyInput)
      if (!Number.isFinite(phys)) return sum
      const cost = Number(r.unitCostInput) || 0
      if (cost <= 0) return sum
      const diff = phys - r.systemQty
      return sum + diff * cost
    }, 0)
  }, [draftRows])

  async function handleSaveOpname(event: React.FormEvent) {
    event.preventDefault()
    if (!canEdit || submitting) return
    setErrorMsg('')
    setSuccessMsg('')

    if (draftRows.length === 0) {
      setErrorMsg('Pilih atau tambahkan minimal 1 item untuk dihitung fisiknya.')
      return
    }

    for (const row of draftRows) {
      const phys = Number(row.physicalQtyInput)
      if (!Number.isFinite(phys) || phys < 0) {
        setErrorMsg(`Stok fisik '${row.itemName}' tidak boleh kurang dari 0.`)
        return
      }
    }

    setSubmitting(true)
    try {
      const saved = await createStockOpname({
        source_module: selectedSource,
        opname_date: opnameDate,
        notes: notes.trim() || null,
        items: draftRows.map((row) => ({
          item_name: row.itemName,
          source_ref_id: row.sourceRefId,
          warehouse_public_id: row.warehousePublicId,
          koi_item_public_id: row.koiItemPublicId,
          physical_qty: Number(row.physicalQtyInput).toFixed(2),
          unit_cost:
            canViewCost && Number(row.unitCostInput) > 0
              ? Number(row.unitCostInput).toFixed(2)
              : null,
          selling_price:
            row.sellingPrice && Number(row.sellingPrice) > 0
              ? Number(row.sellingPrice).toFixed(2)
              : null,
          reason: row.reason,
        })),
      })

      setSuccessMsg(
        saved.offline_queued
          ? `Stock Opname (${saved.item_count} item) disimpan offline di HP & akan otomatis disinkronkan ke stok & Jurnal SAK saat online!`
          : saved.journal_entry_id && saved.has_unrecorded_hpp
            ? `Stock Opname (${saved.item_count} item) tersimpan! Stok diperbarui & jurnal SAK dicatat untuk item ber-HPP (item tanpa HPP ditandai belum tercatat laba/rugi).`
            : saved.journal_entry_id
              ? `Stock Opname (${saved.item_count} item) tersimpan, stok diperbarui, dan Jurnal Penyesuaian SAK otomatis tercatat!`
              : saved.has_unrecorded_hpp
                ? `Stock Opname (${saved.item_count} item) tersimpan & stok gudang diperbarui! Selisih keuntungan/kerugian item tanpa HPP ditandai belum dicatat di SAK.`
                : `Stock Opname (${saved.item_count} item) berhasil disimpan & stok sistem telah diverifikasi.`,
      )
      setDraftRows([])
      setNotes('')
      setItemSearch('')
      await loadAll()
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal menyimpan hasil Stock Opname.')
    } finally {
      setSubmitting(false)
    }
  }

  const groupedDays = useMemo(() => {
    const map = new Map<string, StockOpnameSessionDto[]>()
    for (const sess of history) {
      const dayKey = sess.opname_date
      const arr = map.get(dayKey) || []
      arr.push(sess)
      map.set(dayKey, arr)
    }
    return Array.from(map.entries())
      .sort((a, b) => b[0].localeCompare(a[0]))
      .map(([dateKey, sessions]) => ({ dateKey, sessions }))
  }, [history])

  const todayIso = todayWibIso()
  const historyRangeStart = historyTotal === 0 ? 0 : (historyPage - 1) * OPNAME_PAGE_SIZE + 1
  const historyRangeEnd =
    historyTotal === 0 ? 0 : Math.min(historyTotal, historyRangeStart + history.length - 1)
  const todayItemNamesList = historySummary?.today_item_names ?? []
  const unopnamedSampleList = historySummary?.unopnamed_sample_names ?? []

  return (
    <AppShell title="Stock Opname" subtitle="Hitung Fisik Stok & Sinkron Keuangan">
      {!canView ? (
        <AccessGuardNotice
          badgeText="Akses Terbatas"
          title="Halaman Stock Opname Terkunci"
          message="Peran akun Anda belum memiliki izin melihat menu Katalog & Gudang."
        />
      ) : (
        <div className="flex flex-col gap-[8px] pb-6 lg:gap-4">
          {/* Header Navigasi Cepat */}
          <section className="pond-card flex flex-wrap items-center justify-between gap-2 p-2.5 lg:p-4">
            <div className="min-w-0">
              <h1 className="pond-h1 text-[var(--blue-deep)]">Stock Opname Fisik</h1>
              <p className="pond-meta text-[var(--text-muted)]">
                Bandingkan stok aplikasi dengan stok nyata di lapangan — selisih otomatis masuk ke Laporan Keuangan.
              </p>
            </div>
            <div className="flex flex-wrap gap-[6px]">
              <Link
                to="/app/inventory"
                className="pond-btn-secondary inline-flex min-h-[42px] items-center px-3 text-[12px]"
              >
                Kartu Gudang
              </Link>
              <Link
                to="/app/finance/profit-loss"
                className="pond-btn-secondary inline-flex min-h-[42px] items-center px-3 text-[12px]"
              >
                Lihat Laba Rugi
              </Link>
            </div>
          </section>

          {(!isOnline || isCachedOffline || pendingCount > 0 || syncing) && (
            <div
              data-testid="opname-sync-banner"
              className="flex flex-col gap-2 rounded-[12px] border border-[#2EC5E6]/60 bg-[#E6F4FB] px-3 py-2 text-[#063A5E] sm:flex-row sm:items-center sm:justify-between"
            >
              <div className="min-w-0">
                <p className="text-[12px] font-extrabold">
                  {syncing
                    ? 'Menyinkronkan sesi Stock Opname ke server & Jurnal SAK...'
                    : !isOnline || isCachedOffline
                      ? 'Mode Offline — daftar stok memakai data tersimpan di HP & opname baru antre otomatis'
                      : `${pendingCount} catatan offline menunggu sinkronisasi otomatis`}
                </p>
                {cachedAt && (
                  <p className="text-[11px] font-medium text-[#355E78]">
                    Data lokal terakhir: {new Date(cachedAt).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })}
                  </p>
                )}
              </div>
              <button
                type="button"
              onClick={() => void loadAll()}
                className="anim-bounce-btn inline-flex min-h-[44px] shrink-0 items-center justify-center rounded-[12px] bg-[#0A6EBD] px-3.5 text-[12px] font-bold text-white hover:bg-[#063A5E]"
              >
                Segarkan
              </button>
            </div>
          )}

          {errorMsg && (
            <div
              role="alert"
              className="rounded-[12px] border border-[var(--danger)]/35 bg-[var(--danger-bg)] px-3 py-2 text-[12px] font-semibold text-[var(--danger)]"
            >
              {errorMsg}
            </div>
          )}

          {successMsg && (
            <div
              data-testid="opname-success-banner"
              className="rounded-[12px] border border-[#0A6EBD]/30 bg-[#D9F0FB] px-3 py-2 text-[12px] font-bold text-[#063A5E]"
            >
              {successMsg}
            </div>
          )}

          {loading ? (
            <div className="flex flex-col gap-3">
              <CardLoadingSkeleton variant="detail" label="Menyiapkan sumber stok & daftar item..." />
              <CardLoadingSkeleton variant="list" rows={3} label="Menyiapkan riwayat Stock Opname..." />
            </div>
          ) : (
            <>
              {/* Kartu Informasi Analitik Stock Opname Fisik */}
              <section
                aria-label="Ringkasan Analitik Stock Opname"
                className="grid grid-cols-2 gap-[6px] lg:grid-cols-5 lg:gap-3"
              >
                {/* 1. Di-Opname Hari Ini */}
                <button
                  type="button"
                  data-testid="opname-kpi-today"
                  onClick={() => {
                    setHistoryTodayOnly((v) => !v)
                    setHistoryPage(1)
                  }}
                  className={`pond-card anim-bounce-btn flex min-h-[84px] flex-col justify-between p-2.5 text-left transition lg:p-3 ${
                    historyTodayOnly
                      ? 'border-2 border-[#0A6EBD] bg-[#D9F0FB]'
                      : 'border border-[#D6EBF7] bg-white hover:bg-[#EFF8FD]'
                  }`}
                >
                  <div className="flex w-full items-center justify-between gap-1">
                    <span className="text-[10.5px] font-bold uppercase tracking-wide text-[#5B7A8C]">
                      Di-Opname Hari Ini
                    </span>
                    <span className="pond-chip bg-[#D9F0FB] px-1.5 py-0.5 text-[9.5px] font-extrabold text-[#063A5E]">
                      {historyTodayOnly ? 'Aktif' : `${historySummary?.today_session_count ?? 0} sesi`}
                    </span>
                  </div>
                  <div className="mt-1">
                    <span className="text-[19px] font-extrabold leading-none text-[#0A6EBD]">
                      {historySummary?.today_item_count ?? 0}{' '}
                      <span className="text-[11px] font-bold text-[#5B7A8C]">item</span>
                    </span>
                    <p className="mt-1 line-clamp-2 text-[10.5px] font-semibold leading-tight text-[#063A5E]">
                      {todayItemNamesList.length > 0
                        ? todayItemNamesList.slice(0, 3).join(', ') +
                          (todayItemNamesList.length > 3
                            ? ` (+${todayItemNamesList.length - 3} lainnya)`
                            : '')
                        : 'Belum ada yang dicek hari ini'}
                    </p>
                  </div>
                </button>

                {/* 2. Total Stock Opname */}
                <div className="pond-card flex min-h-[84px] flex-col justify-between p-2.5 lg:p-3">
                  <span className="text-[10.5px] font-bold uppercase tracking-wide text-[#5B7A8C]">
                    Total Stock Opname
                  </span>
                  <div className="mt-1">
                    <span className="text-[19px] font-extrabold leading-none text-[#0B2A3F]">
                      {historySummary?.total_opnamed_item_count ?? historyTotal}{' '}
                      <span className="text-[11px] font-bold text-[#5B7A8C]">item</span>
                    </span>
                    <p className="mt-1 text-[10.5px] font-semibold text-[#5B7A8C]">
                      {historySummary?.total_session_count ?? historyTotal} sesi tercatat
                    </p>
                  </div>
                </div>

                {/* 3. Total Nilai Nominal (Decimal 18,2 + RBAC HPP Guard) */}
                <div className="pond-card flex min-h-[84px] flex-col justify-between p-2.5 lg:p-3">
                  <span className="text-[10.5px] font-bold uppercase tracking-wide text-[#5B7A8C]">
                    Total Nilai Nominal
                  </span>
                  <div className="mt-1">
                    <p className="truncate text-[15px] font-extrabold leading-tight text-[#063A5E] lg:text-[16px]">
                      {canViewCost && historySummary?.total_physical_nominal_value !== null && historySummary?.total_physical_nominal_value !== undefined
                        ? formatRupiah(historySummary.total_physical_nominal_value)
                        : canViewCost
                          ? 'Rp 0'
                          : 'Terproteksi'}
                    </p>
                    <p className="mt-1 truncate text-[10.5px] font-semibold text-[#5B7A8C]">
                      {canViewCost && historySummary?.total_abs_discrepancy_nominal_value
                        ? `Selisih fisik: ${formatRupiah(historySummary.total_abs_discrepancy_nominal_value)}`
                        : 'Nilai fisik terverifikasi'}
                    </p>
                  </div>
                </div>

                {/* 4. Item Berselisih / Perlu Penyesuaian */}
                <button
                  type="button"
                  data-testid="opname-kpi-discrepancy"
                  onClick={() => {
                    setHistoryDiscrepancyOnly((v) => !v)
                    setHistoryPage(1)
                  }}
                  className={`pond-card anim-bounce-btn flex min-h-[84px] flex-col justify-between p-2.5 text-left transition lg:p-3 ${
                    historyDiscrepancyOnly
                      ? 'border-2 border-[#EF4444] bg-[#FEE2E2]/80'
                      : (historySummary?.discrepancy_item_count ?? 0) > 0
                        ? 'border border-[#F59E0B]/70 bg-[#FEF3C7]/60 hover:border-[#EF4444]'
                        : 'border border-[#D6EBF7] bg-white hover:bg-[#EFF8FD]'
                  }`}
                >
                  <div className="flex w-full items-center justify-between gap-1">
                    <span className="text-[10.5px] font-bold uppercase tracking-wide text-[#063A5E]">
                      Item Berselisih
                    </span>
                    <span className="pond-chip bg-[#FEF3C7] px-1.5 py-0.5 text-[9.5px] font-extrabold text-[#B45309]">
                      {historyDiscrepancyOnly ? 'Aktif' : 'Saring'}
                    </span>
                  </div>
                  <div className="mt-1">
                    <span
                      className={`text-[19px] font-extrabold leading-none ${
                        (historySummary?.discrepancy_item_count ?? 0) > 0
                          ? 'text-[#DC2626]'
                          : 'text-[#0A6EBD]'
                      }`}
                    >
                      {historySummary?.discrepancy_item_count ?? 0}{' '}
                      <span className="text-[11px] font-bold text-[#5B7A8C]">item</span>
                    </span>
                    <p className="mt-1 text-[10.5px] font-semibold text-[#5B7A8C]">
                      di {historySummary?.discrepancy_session_count ?? 0} sesi penyesuaian
                    </p>
                  </div>
                </button>

                {/* 5. Belum Di-Opname / Pantauan Fisik */}
                <div className="pond-card col-span-2 flex min-h-[84px] flex-col justify-between p-2.5 lg:col-span-1 lg:p-3">
                  <div className="flex items-center justify-between gap-1">
                    <span className="text-[10.5px] font-bold uppercase tracking-wide text-[#5B7A8C]">
                      Belum Dicek Hari Ini
                    </span>
                    {(historySummary?.never_opnamed_count ?? 0) > 0 && (
                      <span className="pond-chip bg-[#FEE2E2] px-1.5 py-0.5 text-[9.5px] font-extrabold text-[#DC2626]">
                        {historySummary?.never_opnamed_count} blm pernah
                      </span>
                    )}
                  </div>
                  <div className="mt-1">
                    <span className="text-[19px] font-extrabold leading-none text-[#063A5E]">
                      {historySummary?.not_opnamed_today_count ?? 0}{' '}
                      <span className="text-[11px] font-bold text-[#5B7A8C]">
                        / {historySummary?.active_source_item_count ?? 0} aktif
                      </span>
                    </span>
                    <p className="mt-1 truncate text-[10.5px] font-semibold text-[#5B7A8C]">
                      {unopnamedSampleList.length > 0
                        ? `Antre: ${unopnamedSampleList.slice(0, 2).join(', ')}`
                        : 'Semua item aktif sudah dicek hari ini'}
                    </p>
                  </div>
                </div>
              </section>

              {/* Formulir Penghitungan Fisik Ramah Petani */}
              {canEdit && (
                <form
                  onSubmit={(e) => void handleSaveOpname(e)}
                  className="pond-card flex flex-col gap-3 p-2.5 lg:p-4"
                >
                  <div>
                    <p className="pond-meta font-extrabold uppercase text-[#0A6EBD]">
                      1. Pilih Sumber Stok / Add-On
                    </p>
                    <div className="mt-1.5 flex flex-wrap gap-[6px]">
                      {sources.map((src) => {
                        const active = selectedSource === src.code
                        return (
                          <button
                            key={src.code}
                            type="button"
                            data-testid={`opname-source-${src.code}`}
                            onClick={() => handleSelectSource(src.code)}
                            className={`anim-bounce-btn min-h-[44px] rounded-[12px] border px-3.5 py-2 text-left text-[12.5px] font-extrabold ${
                              active
                                ? 'border-[#0A6EBD] bg-[#0A6EBD] text-white shadow-sm'
                                : 'border-[var(--border)] bg-[#EFF8FD] text-[#063A5E] hover:bg-[#D9F0FB]'
                            }`}
                          >
                            <span>{src.short_label}</span>{' '}
                            <span
                              className={`ml-1 rounded-full px-1.5 py-0.5 text-[10px] ${
                                active ? 'bg-white/20 text-white' : 'bg-white text-[#0A6EBD]'
                              }`}
                            >
                              {src.item_count} item
                            </span>
                          </button>
                        )
                      })}
                    </div>
                  </div>

                  {/* Pilih Item dari Sumber Terpilih */}
                  <div className="rounded-[12px] border border-[var(--border)] bg-[#EFF8FD]/60 p-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="pond-meta font-extrabold text-[#063A5E]">
                        2. Ketuk Item yang Ingin Dihitung Fisiknya ({filteredSourceItems.length})
                      </p>
                      <div className="flex flex-wrap gap-1.5">
                        {filteredSourceItems.length > 0 && (
                          <button
                            type="button"
                            onClick={handleAddAllInSource}
                            className="anim-bounce-btn min-h-[36px] rounded-[10px] border border-[#0A6EBD] bg-white px-2.5 text-[11px] font-bold text-[#0A6EBD] hover:bg-[#D9F0FB]"
                          >
                            + Pilih Semua
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => setShowCustomForm((v) => !v)}
                          className="anim-bounce-btn min-h-[36px] rounded-[10px] border border-[#D6EBF7] bg-white px-2.5 text-[11px] font-bold text-[#063A5E] hover:bg-[#D9F0FB]"
                        >
                          {showCustomForm ? 'Tutup Form Baru' : '+ Item Baru Belum Tercatat'}
                        </button>
                      </div>
                    </div>

                    {showCustomForm && (
                      <div className="mt-2 grid grid-cols-1 gap-2 rounded-[12px] border border-[#2EC5E6] bg-white p-2.5 sm:grid-cols-3">
                        <div className="sm:col-span-3">
                          <label className="pond-meta font-bold text-[#0B2A3F]">
                            Nama Item di Lapangan
                          </label>
                          <input
                            type="text"
                            value={customItemName}
                            onChange={(e) => setCustomItemName(e.target.value)}
                            placeholder="Contoh: Garam Kolam 10kg"
                            className="pond-input mt-0.5 min-h-[42px] w-full px-2.5"
                          />
                        </div>
                        <div>
                          <label className="pond-meta font-bold text-[#0B2A3F]">
                            Jumlah Fisik Ditemukan
                          </label>
                          <input
                            type="number"
                            min={0}
                            step="any"
                            value={customPhysicalQty}
                            onChange={(e) => setCustomPhysicalQty(e.target.value)}
                            className="pond-input mt-0.5 min-h-[42px] w-full px-2.5"
                          />
                        </div>
                        {canViewCost && (
                          <div>
                            <label className="pond-meta font-bold text-[#0B2A3F]">
                              Nilai / HPP per Unit (Rp)
                            </label>
                            <RupiahInput
                              value={customUnitCost}
                              onChange={setCustomUnitCost}
                              placeholder="50.000"
                              className="mt-0.5 min-h-[42px]"
                            />
                          </div>
                        )}
                        <div className="flex items-end">
                          <button
                            type="button"
                            onClick={handleAddCustomItem}
                            className="pond-btn-primary min-h-[42px] w-full px-3 text-[12px]"
                          >
                            Masukkan ke Daftar Hitung
                          </button>
                        </div>
                      </div>
                    )}

                    <div className="mt-2 flex flex-col gap-1.5 sm:flex-row sm:items-center">
                      <input
                        type="search"
                        value={itemSearch}
                        onChange={(e) => {
                          const val = e.target.value
                          setItemSearch(val)
                          if (!val.trim()) {
                            void getStockOpnameSources()
                              .then((res) => setSourceItems(res.items))
                              .catch(() => undefined)
                          }
                        }}
                        data-testid="opname-item-search-input"
                        placeholder="Cari nama barang / master item (termasuk stok 0 & minus)..."
                        className="pond-input min-h-[44px] w-full flex-1 bg-white px-3 text-[12.5px]"
                      />
                      {searchingItems && (
                        <span className="pond-meta shrink-0 font-bold text-[#0A6EBD]">
                          Mencari...
                        </span>
                      )}
                    </div>

                    {filteredSourceItems.length === 0 ? (
                      <p className="pond-meta mt-2 text-[var(--text-muted)]">
                        Belum ada stok tercatat pada sumber ini. Gunakan tombol &ldquo;+ Item Baru Belum Tercatat&rdquo; jika ditemukan barang fisik.
                      </p>
                    ) : (
                      <>
                        <div className="mt-2 grid grid-cols-1 gap-[6px] sm:grid-cols-2 lg:grid-cols-3">
                          {pagedSourceItems.map((item, idx) => {
                            const key = `${item.stock_source}:${item.koi_item_public_id || item.item_name}:${item.warehouse_public_id || 'default'}`
                            const alreadyAdded = draftRows.some((r) => r.rowKey === key)
                            const sysNum = Number(item.system_qty) || 0
                            const hetNum = item.selling_price ? Number(item.selling_price) : 0
                            const badgeClass =
                              sysNum < 0
                                ? 'bg-[#FEE2E2] text-[#DC2626]'
                                : sysNum === 0
                                  ? 'border border-[#F59E0B]/40 bg-[#FEF3C7] text-[#B45309]'
                                  : 'bg-[#E6F4FB] text-[#0A6EBD]'

                            return (
                              <button
                                key={key}
                                type="button"
                                onClick={() => handleAddSystemItem(item)}
                                disabled={alreadyAdded}
                                style={getStaggerStyle(idx)}
                                className={`anim-stagger-card flex min-h-[48px] items-center justify-between gap-2 rounded-[12px] border px-3 py-2 text-left transition ${
                                  alreadyAdded
                                    ? 'border-[#0A6EBD]/40 bg-[#D9F0FB] opacity-75'
                                    : 'border-[var(--border)] bg-white hover:border-[#0A6EBD]'
                                }`}
                              >
                                <div className="min-w-0">
                                  <p className="truncate text-[12.5px] font-extrabold text-[#0B2A3F]">
                                    {item.item_name}
                                  </p>
                                  <p className="pond-meta truncate text-[#5B7A8C]">
                                    {item.warehouse_name || 'Gudang'}
                                    {hetNum > 0
                                      ? ` · HET ${formatRupiah(hetNum)}${
                                          item.het_auto_filled ? ' (Otomatis POS)' : ''
                                        }`
                                      : ''}
                                  </p>
                                </div>
                                <span
                                  className={`shrink-0 rounded-full px-2.5 py-0.5 text-[11px] font-extrabold ${badgeClass}`}
                                >
                                  Stok: {formatQtyText(item.system_qty)} {item.unit_label}
                                </span>
                              </button>
                            )
                          })}
                        </div>
                        {sourcePickerTotalPages > 1 && (
                          <div className="mt-2 flex flex-wrap items-center justify-between gap-2 border-t border-[#D6EBF7] pt-2">
                            <span className="pond-meta font-semibold text-[#5B7A8C]">
                              Halaman {safeSourcePickerPage} / {sourcePickerTotalPages} ({filteredSourceItems.length} item)
                            </span>
                            <div className="flex gap-1.5">
                              <button
                                type="button"
                                disabled={safeSourcePickerPage <= 1}
                                onClick={() => setSourcePickerPage((p) => Math.max(1, p - 1))}
                                className="min-h-[44px] rounded-[10px] border border-[#D6EBF7] bg-white px-3 text-[12px] font-bold text-[#063A5E] disabled:opacity-45"
                              >
                                Sebelumnya
                              </button>
                              <button
                                type="button"
                                disabled={safeSourcePickerPage >= sourcePickerTotalPages}
                                onClick={() =>
                                  setSourcePickerPage((p) => Math.min(sourcePickerTotalPages, p + 1))
                                }
                                className="min-h-[44px] rounded-[10px] border border-[#0A6EBD] bg-[#0A6EBD] px-3 text-[12px] font-bold text-white disabled:opacity-45"
                              >
                                Berikutnya
                              </button>
                            </div>
                          </div>
                        )}
                      </>
                    )}
                  </div>

                  {/* Daftar Hitung Fisik & Selisih Otomatis */}
                  {draftRows.length > 0 && (
                    <div className="flex flex-col gap-2">
                      <p className="pond-meta font-extrabold uppercase text-[#0A6EBD]">
                        3. Masukkan Hasil Hitung Fisik ({draftRows.length} Item)
                      </p>
                      <div className="grid grid-cols-1 gap-2">
                        {draftRows.map((row) => {
                          const physNum = Number(row.physicalQtyInput)
                          const validPhys = Number.isFinite(physNum) ? physNum : 0
                          const diff = validPhys - row.systemQty
                          const effectiveHppNum = Number(row.unitCostInput) || 0
                          const isHppEmpty = effectiveHppNum <= 0
                          const diffValue = isHppEmpty ? 0 : diff * effectiveHppNum
                          const hetNum = row.sellingPrice ? Number(row.sellingPrice) : 0

                          return (
                            <div
                              key={row.rowKey}
                              data-testid={`opname-row-${row.itemName}`}
                              className="rounded-[14px] border border-[var(--border)] bg-white p-3"
                            >
                              <div className="flex flex-wrap items-start justify-between gap-2">
                                <div>
                                  <p className="text-[14px] font-extrabold text-[#063A5E]">
                                    {row.itemName}
                                  </p>
                                  <p className="pond-meta text-[#5B7A8C]">
                                    {row.warehouseName} · Stok Aplikasi:{' '}
                                    <strong
                                      className={
                                        row.systemQty < 0
                                          ? 'text-[#DC2626]'
                                          : 'text-[#0B2A3F]'
                                      }
                                    >
                                      {formatQtyText(row.systemQty)} {row.unitLabel}
                                    </strong>
                                    {hetNum > 0 && (
                                      <span>
                                        {' '}
                                        · HET:{' '}
                                        <strong className="text-[#063A5E]">
                                          {formatRupiah(hetNum)}
                                        </strong>
                                        {row.hetAutoFilled ? ' (Otomatis POS)' : ''}
                                      </span>
                                    )}
                                  </p>
                                </div>
                                <div className="flex items-center gap-1.5">
                                  <span
                                    className={`pond-chip px-2.5 py-1 text-[11px] font-extrabold ${
                                      diff === 0
                                        ? 'bg-[#D9F0FB] text-[#0A6EBD]'
                                        : diff > 0
                                          ? 'bg-[#0A6EBD] text-white'
                                          : 'bg-[#FEE2E2] text-[#DC2626]'
                                    }`}
                                  >
                                    {diff === 0
                                      ? 'Sesuai (0)'
                                      : diff > 0
                                        ? `Lebih +${formatQtyText(diff)}`
                                        : `Kurang ${formatQtyText(diff)}`}
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setDraftRows((prev) =>
                                        prev.filter((item) => item.rowKey !== row.rowKey),
                                      )
                                    }
                                    className="rounded-[8px] bg-[#FEE2E2] px-2 py-1 text-[11px] font-bold text-[#DC2626]"
                                  >
                                    Hapus
                                  </button>
                                </div>
                              </div>

                              <div className="mt-2.5 grid grid-cols-1 gap-2 sm:grid-cols-3">
                                <div>
                                  <label className="pond-meta font-bold text-[#0B2A3F]">
                                    Stok Fisik di Lapangan ({row.unitLabel})
                                  </label>
                                  <div className="mt-0.5 flex items-center gap-1.5">
                                    <button
                                      type="button"
                                      onClick={() =>
                                        updateRow(row.rowKey, {
                                          physicalQtyInput: String(Math.max(0, validPhys - 1)),
                                        })
                                      }
                                      className="flex h-[44px] w-[44px] shrink-0 items-center justify-center rounded-[12px] border border-[var(--border)] bg-[#EFF8FD] text-[18px] font-extrabold text-[#063A5E]"
                                    >
                                      −
                                    </button>
                                    <input
                                      type="number"
                                      min={0}
                                      step="any"
                                      data-testid={`opname-phys-${row.itemName}`}
                                      value={row.physicalQtyInput}
                                      onChange={(e) =>
                                        updateRow(row.rowKey, {
                                          physicalQtyInput: e.target.value,
                                        })
                                      }
                                      className="pond-input min-h-[44px] w-full text-center text-[15px] font-extrabold text-[#0A6EBD]"
                                    />
                                    <button
                                      type="button"
                                      onClick={() =>
                                        updateRow(row.rowKey, {
                                          physicalQtyInput: String(validPhys + 1),
                                        })
                                      }
                                      className="flex h-[44px] w-[44px] shrink-0 items-center justify-center rounded-[12px] border border-[var(--border)] bg-[#EFF8FD] text-[18px] font-extrabold text-[#063A5E]"
                                    >
                                      +
                                    </button>
                                  </div>
                                </div>

                                <div>
                                  <label className="pond-meta font-bold text-[#0B2A3F]">
                                    Alasan Selisih
                                  </label>
                                  <select
                                    value={row.reason}
                                    onChange={(e) =>
                                      updateRow(row.rowKey, { reason: e.target.value })
                                    }
                                    className="pond-input mt-0.5 min-h-[44px] w-full px-2.5 font-semibold"
                                  >
                                    {REASON_OPTIONS.map((opt) => (
                                      <option key={opt.code} value={opt.code}>
                                        {opt.label}
                                      </option>
                                    ))}
                                  </select>
                                </div>

                                {canViewCost && (
                                  <div>
                                    <label className="pond-meta font-bold text-[#0B2A3F]">
                                      Nilai Selisih Keuangan
                                    </label>
                                    <div className="mt-0.5 flex min-h-[44px] items-center justify-between rounded-[12px] border border-[var(--border)] bg-[#EFF8FD] px-3">
                                      <span className="pond-meta text-[#5B7A8C]">Dampak SAK:</span>
                                      {isHppEmpty ? (
                                        <span className="text-[12px] font-extrabold text-[#DC2626]">
                                          Belum Dihitung (HPP Kosong)
                                        </span>
                                      ) : (
                                        <span
                                          className={`text-[13px] font-extrabold ${
                                            diffValue < 0 ? 'text-[#DC2626]' : 'text-[#0A6EBD]'
                                          }`}
                                        >
                                          {diffValue === 0
                                            ? 'Rp 0'
                                            : diffValue > 0
                                              ? `+${formatRupiah(diffValue)}`
                                              : `-${formatRupiah(Math.abs(diffValue))}`}
                                        </span>
                                      )}
                                    </div>
                                  </div>
                                )}
                              </div>

                              {canViewCost && isHppEmpty && (
                                <div
                                  data-testid={`opname-hpp-alert-${row.itemName}`}
                                  className="mt-2.5 flex flex-col gap-2 rounded-[12px] border border-[#DC2626]/35 bg-[#FEE2E2] px-3 py-2 text-[#DC2626] sm:flex-row sm:items-center sm:justify-between"
                                >
                                  <p className="text-[11.5px] font-bold leading-snug">
                                    HPP belum diinput: selisih keuntungan &amp; kerugian item ini belum bisa dicatat ke laporan keuangan.
                                  </p>
                                  <button
                                    type="button"
                                    data-testid={`toggle-hpp-input-${row.itemName}`}
                                    onClick={() =>
                                      updateRow(row.rowKey, { showHppInput: !row.showHppInput })
                                    }
                                    className="inline-flex min-h-[44px] shrink-0 items-center justify-center rounded-[10px] border border-[#DC2626]/40 bg-white px-3 text-[12px] font-extrabold text-[#DC2626] transition hover:bg-[#FEF2F2]"
                                  >
                                    {row.showHppInput ? 'Tutup Input HPP' : 'Input HPP'}
                                  </button>
                                </div>
                              )}

                              {canViewCost && row.showHppInput && (
                                <div className="mt-2 rounded-[12px] border border-[#2EC5E6]/50 bg-[#EFF8FD] p-2.5">
                                  <label className="pond-meta font-bold text-[#063A5E]">
                                    Input HPP per Unit (Rp, Opsional)
                                  </label>
                                  <div className="mt-1 flex flex-col gap-2 sm:flex-row sm:items-center">
                                    <RupiahInput
                                      value={row.unitCostInput}
                                      onChange={(val) =>
                                        updateRow(row.rowKey, { unitCostInput: val })
                                      }
                                      placeholder="Contoh: 35.000"
                                      testId={`opname-hpp-input-${row.itemName}`}
                                      className="min-h-[44px] flex-1"
                                    />
                                    <span className="pond-meta text-[#5B7A8C]">
                                      Kosongkan jika belum tahu; stok tetap tersimpan.
                                    </span>
                                  </div>
                                </div>
                              )}
                            </div>
                          )
                        })}
                      </div>

                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                        <div>
                          <label className="pond-meta font-bold text-[#0B2A3F]">
                            Tanggal Cek Stok
                          </label>
                          <input
                            type="date"
                            required
                            value={opnameDate}
                            onChange={(e) => setOpnameDate(e.target.value)}
                            className="pond-input mt-0.5 min-h-[44px] w-full px-3"
                          />
                        </div>
                        <div className="flex flex-col gap-1.5">
                          <label className="pond-meta font-bold text-[#0B2A3F]">
                            Catatan Lapangan (Opsional)
                          </label>
                          <input
                            type="text"
                            value={notes}
                            onChange={(e) => setNotes(e.target.value)}
                            placeholder="Contoh: Cek rutin akhir pekan gudang utama"
                            className="pond-input min-h-[44px] w-full px-3"
                          />
                          <VoiceMicButton
                            value={notes}
                            onChange={setNotes}
                            label="Dikte Catatan Opname"
                          />
                        </div>
                      </div>

                      {canViewCost && totalDraftDiscrepancyValue !== 0 && (
                        <div className="rounded-[12px] border border-[#2EC5E6] bg-[#EFF8FD] px-3 py-2 text-[12px] font-bold text-[#063A5E]">
                          Total dampak laporan keuangan:{' '}
                          <span
                            className={
                              totalDraftDiscrepancyValue < 0 ? 'text-[#DC2626]' : 'text-[#0A6EBD]'
                            }
                          >
                            {totalDraftDiscrepancyValue > 0
                              ? `+${formatRupiah(totalDraftDiscrepancyValue)} (Masuk Pendapatan Penyesuaian)`
                              : `-${formatRupiah(Math.abs(totalDraftDiscrepancyValue))} (Masuk Beban Selisih Stok)`}
                          </span>
                        </div>
                      )}

                      <button
                        type="submit"
                        data-testid="opname-submit-btn"
                        disabled={submitting}
                        className="pond-btn-primary min-h-[48px] w-full px-4 text-[14.5px] font-extrabold disabled:opacity-55"
                      >
                        {submitting ? 'Menyimpan Hasil Stock Opname...' : 'Simpan Hasil Stock Opname'}
                      </button>
                    </div>
                  )}
                </form>
              )}

              {/* Riwayat Stock Opname (Accordion Per Hari -> Accordion Per Item Log + Paginasi 20 Item) */}
              <section className="flex flex-col gap-2">
                <div className="pond-card flex flex-col gap-2 p-2.5 lg:p-3.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h2 className="pond-h2 text-[#063A5E]">Riwayat Hasil Stock Opname</h2>
                      <p className="pond-meta text-[#5B7A8C]">
                        Ketuk hari lalu ketuk catatan untuk melihat rincian fisik vs sistem.
                      </p>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          setHistoryTodayOnly(false)
                          setHistoryDiscrepancyOnly(false)
                          setHistoryPage(1)
                        }}
                        className={`pond-chip min-h-[40px] border px-3 text-[11.5px] font-bold ${
                          !historyTodayOnly && !historyDiscrepancyOnly
                            ? 'border-[#0A6EBD] bg-[#0A6EBD] text-white'
                            : 'border-[#D6EBF7] bg-white text-[#063A5E]'
                        }`}
                      >
                        Semua
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setHistoryTodayOnly((v) => !v)
                          setHistoryPage(1)
                        }}
                        className={`pond-chip min-h-[40px] border px-3 text-[11.5px] font-bold ${
                          historyTodayOnly
                            ? 'border-[#0A6EBD] bg-[#0A6EBD] text-white'
                            : 'border-[#D6EBF7] bg-[#EFF8FD] text-[#063A5E]'
                        }`}
                      >
                        Hari Ini ({historySummary?.today_session_count ?? 0})
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setHistoryDiscrepancyOnly((v) => !v)
                          setHistoryPage(1)
                        }}
                        className={`pond-chip min-h-[40px] border px-3 text-[11.5px] font-bold ${
                          historyDiscrepancyOnly
                            ? 'border-[#EF4444] bg-[#EF4444] text-white'
                            : 'border-[#F59E0B]/60 bg-[#FEF3C7]/70 text-[#B45309]'
                        }`}
                      >
                        Ada Selisih ({historySummary?.discrepancy_session_count ?? 0})
                      </button>
                    </div>
                  </div>
                  <input
                    type="search"
                    data-testid="opname-history-search"
                    value={historySearch}
                    onChange={(e) => setHistorySearch(e.target.value)}
                    placeholder="Cari nama barang, tanggal, atau catatan di riwayat opname..."
                    className="pond-input min-h-[44px] w-full px-3 text-[12.5px]"
                  />
                </div>

                {groupedDays.length === 0 ? (
                  <div className="pond-card p-5 text-center text-[13px] text-[#5B7A8C]">
                    Belum ada riwayat Stock Opname tercatat.
                  </div>
                ) : (
                  <div data-testid="opname-day-accordions" className="flex flex-col gap-[8px]">
                    {groupedDays.map(({ dateKey, sessions }, idx) => {
                      const isDayOpen = Boolean(openDays[dateKey])
                      const isToday = dateKey === todayIso

                      return (
                        <section
                          key={dateKey}
                          data-testid={`opname-day-group-${dateKey}`}
                          style={getStaggerStyle(idx)}
                          className="pond-card anim-stagger-card overflow-hidden border border-[var(--border)] bg-white"
                        >
                          <button
                            type="button"
                            aria-expanded={isDayOpen}
                            onClick={() =>
                              setOpenDays((prev) => ({ ...prev, [dateKey]: !prev[dateKey] }))
                            }
                            className={`flex min-h-[50px] w-full items-center justify-between gap-2 px-3.5 py-2.5 text-left transition ${
                              isDayOpen
                                ? 'bg-[#E6F4FB] text-[#063A5E]'
                                : 'bg-white text-[#0B2A3F] hover:bg-[#EFF8FD]'
                            }`}
                          >
                            <div className="flex min-w-0 flex-wrap items-center gap-2">
                              <span className="text-[14px] font-extrabold text-[#063A5E]">
                                {formatDayHeadingIndo(dateKey)}
                              </span>
                              {isToday && (
                                <span className="rounded-full bg-[#0A6EBD] px-2 py-0.5 text-[10px] font-extrabold text-white">
                                  Hari Ini
                                </span>
                              )}
                            </div>
                            <div className="flex shrink-0 items-center gap-2 text-[#0A6EBD]">
                              <span className="rounded-full bg-[#D9F0FB] px-2.5 py-0.5 text-[11px] font-extrabold text-[#063A5E]">
                                {sessions.length} Sesi
                              </span>
                              <ChevronIcon open={isDayOpen} />
                            </div>
                          </button>

                          {isDayOpen && (
                            <div className="flex flex-col gap-2 border-t border-[var(--border-soft)] bg-[#EFF8FD]/55 p-2.5 lg:p-3.5">
                              {sessions.map((sess) => {
                                const isSessOpen = Boolean(openSessions[sess.public_id])
                                return (
                                  <div
                                    key={sess.public_id}
                                    data-testid={`opname-session-card-${sess.public_id}`}
                                    className="overflow-hidden rounded-[12px] border border-[var(--border)] bg-white"
                                  >
                                    {/* Tertutup: Tampil Judulnya Saja */}
                                    <button
                                      type="button"
                                      aria-expanded={isSessOpen}
                                      onClick={() =>
                                        setOpenSessions((prev) => ({
                                          ...prev,
                                          [sess.public_id]: !prev[sess.public_id],
                                        }))
                                      }
                                      className={`flex min-h-[46px] w-full items-center justify-between gap-2 px-3 py-2 text-left transition ${
                                        isSessOpen ? 'bg-[#D9F0FB]/70' : 'hover:bg-[#EFF8FD]'
                                      }`}
                                    >
                                      <span className="truncate text-[13px] font-extrabold text-[#063A5E]">
                                        {buildSessionCompactTitle(sess, canViewCost)}
                                      </span>
                                      <div className="flex shrink-0 items-center gap-1.5 text-[#0A6EBD]">
                                        <span className="text-[11px] font-bold">
                                          {isSessOpen ? 'Tutup' : 'Buka'}
                                        </span>
                                        <ChevronIcon open={isSessOpen} />
                                      </div>
                                    </button>

                                    {isSessOpen && (
                                      <div className="flex flex-col gap-2 border-t border-[var(--border-soft)] p-3">
                                        {sess.notes && (
                                          <p className="rounded-[10px] bg-[#E6F4FB] px-2.5 py-1.5 text-[12px] font-semibold text-[#063A5E]">
                                            Catatan: {sess.notes}
                                          </p>
                                        )}
                                        <div className="flex flex-col gap-1.5">
                                          {sess.items.map((it) => {
                                            const dq = Number(it.diff_qty)
                                            const dv = Number(it.diff_value || 0)
                                            const hetNum = it.selling_price ? Number(it.selling_price) : 0
                                            const hppNum = it.unit_cost ? Number(it.unit_cost) : 0
                                            const plNum = it.estimated_profit_loss
                                              ? Number(it.estimated_profit_loss)
                                              : 0
                                            const isItemOpen = Boolean(openHistoryItems[it.id])
                                            const diffSummary =
                                              dq === 0
                                                ? 'Sesuai'
                                                : dq > 0
                                                  ? `+${formatQtyText(dq)}`
                                                  : formatQtyText(dq)

                                            return (
                                              <div
                                                key={it.id}
                                                data-testid={`opname-item-accordion-${it.id}`}
                                                className="overflow-hidden rounded-[10px] border border-[var(--border-soft)] bg-[#EFF8FD]/55"
                                              >
                                                {/* Tertutup: Hanya tampil nama item + status/selisih ringkas */}
                                                <button
                                                  type="button"
                                                  aria-expanded={isItemOpen}
                                                  onClick={() =>
                                                    setOpenHistoryItems((prev) => ({
                                                      ...prev,
                                                      [it.id]: !prev[it.id],
                                                    }))
                                                  }
                                                  className={`flex min-h-[44px] w-full items-center justify-between gap-2 px-3 py-2 text-left text-[12px] transition ${
                                                    isItemOpen ? 'bg-[#D9F0FB]/60' : 'hover:bg-[#E6F4FB]'
                                                  }`}
                                                >
                                                  <div className="flex min-w-0 flex-1 items-center gap-1.5">
                                                    <span className="truncate font-extrabold text-[#0B2A3F]">
                                                      {it.item_name}
                                                    </span>
                                                    {canViewCost && it.hpp_missing && (
                                                      <span className="pond-chip shrink-0 bg-[#FEE2E2] px-1.5 py-0.5 text-[9.5px] font-extrabold text-[#DC2626]">
                                                        Belum ada HPP
                                                      </span>
                                                    )}
                                                  </div>
                                                  <div className="flex shrink-0 items-center gap-2">
                                                    <span
                                                      className={`font-extrabold ${
                                                        dq < 0
                                                          ? 'text-[#DC2626]'
                                                          : dq > 0
                                                            ? 'text-[#0A6EBD]'
                                                            : 'text-[#5B7A8C]'
                                                      }`}
                                                    >
                                                      {diffSummary}
                                                    </span>
                                                    <ChevronIcon open={isItemOpen} />
                                                  </div>
                                                </button>

                                                {isItemOpen && (
                                                  <div className="flex flex-col gap-1.5 border-t border-[var(--border-soft)] bg-white px-3 py-2.5 text-[11.5px] text-[#0B2A3F]">
                                                    <div className="flex flex-wrap gap-x-4 gap-y-1 text-[#5B7A8C]">
                                                      <span>
                                                        Stok Aplikasi:{' '}
                                                        <strong className="text-[#0B2A3F]">
                                                          {formatQtyText(it.system_qty)}
                                                        </strong>
                                                      </span>
                                                      <span>
                                                        Stok Fisik:{' '}
                                                        <strong className="text-[#0A6EBD]">
                                                          {formatQtyText(it.physical_qty)}
                                                        </strong>
                                                      </span>
                                                      {it.reason && (
                                                        <span>
                                                          Alasan:{' '}
                                                          <strong className="text-[#0B2A3F]">
                                                            {it.reason}
                                                          </strong>
                                                        </span>
                                                      )}
                                                    </div>

                                                    {canViewCost && (
                                                      <div className="flex flex-wrap gap-x-4 gap-y-1 text-[#5B7A8C]">
                                                        <span>
                                                          HET:{' '}
                                                          <strong className="text-[#063A5E]">
                                                            {hetNum > 0 ? formatRupiah(hetNum) : '-'}
                                                          </strong>
                                                        </span>
                                                        <span>
                                                          HPP:{' '}
                                                          {hppNum > 0 ? (
                                                            <strong className="text-[#063A5E]">
                                                              {formatRupiah(hppNum)}
                                                            </strong>
                                                          ) : (
                                                            <strong className="text-[#DC2626]">
                                                              Belum ada HPP
                                                            </strong>
                                                          )}
                                                        </span>
                                                        {!it.hpp_missing && Math.abs(dv) > 0 && (
                                                          <span>
                                                            Nilai SAK:{' '}
                                                            <strong className="text-[#0A6EBD]">
                                                              {dv > 0
                                                                ? `+${formatRupiah(dv)}`
                                                                : `-${formatRupiah(Math.abs(dv))}`}
                                                            </strong>
                                                          </span>
                                                        )}
                                                        {!it.hpp_missing && Math.abs(plNum) > 0 && (
                                                          <span>
                                                            Est. Laba/Rugi:{' '}
                                                            <strong className="text-[#063A5E]">
                                                              {plNum > 0
                                                                ? `+${formatRupiah(plNum)}`
                                                                : `-${formatRupiah(Math.abs(plNum))}`}
                                                            </strong>
                                                          </span>
                                                        )}
                                                      </div>
                                                    )}

                                                    {canViewCost && it.hpp_missing && (
                                                      <p className="rounded-[8px] border border-[#DC2626]/30 bg-[#FEE2E2]/80 px-2.5 py-1.5 text-[11px] font-bold text-[#DC2626]">
                                                        {it.profit_loss_note ||
                                                          'Selisih keuntungan dan kerugian belum dicatat karena HPP belum diinput.'}
                                                      </p>
                                                    )}
                                                  </div>
                                                )}
                                              </div>
                                            )
                                          })}
                                        </div>
                                        {sess.journal_entry_id && (
                                          <p className="text-[11px] font-bold text-[#0A6EBD]">
                                            Tersinkron ke Jurnal &amp; Laporan Keuangan SAK (ID #{sess.journal_entry_id}).
                                          </p>
                                        )}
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

                {historyTotal > 0 && (
                  <div className="pond-card flex flex-wrap items-center justify-between gap-2 px-3 py-2.5">
                    <span className="pond-meta font-semibold text-[#5B7A8C]">
                      Menampilkan {historyRangeStart}–{historyRangeEnd} dari{' '}
                      <strong className="text-[#0B2A3F]">{historyTotal}</strong> sesi · Halaman{' '}
                      <strong className="text-[#0B2A3F]">{historyPage}</strong> / {historyTotalPages}
                    </span>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={historyPage <= 1 || loading}
                        data-testid="opname-prev-page"
                        onClick={() => setHistoryPage((p) => Math.max(1, p - 1))}
                        className="min-h-[44px] rounded-[12px] border border-[#D6EBF7] bg-white px-4 text-[12.5px] font-bold text-[#063A5E] hover:bg-[#EFF8FD] disabled:opacity-45"
                      >
                        Sebelumnya
                      </button>
                      <button
                        type="button"
                        disabled={historyPage >= historyTotalPages || loading}
                        data-testid="opname-next-page"
                        onClick={() => setHistoryPage((p) => Math.min(historyTotalPages, p + 1))}
                        className="min-h-[44px] rounded-[12px] border border-[#0A6EBD] bg-[#0A6EBD] px-4 text-[12.5px] font-bold text-white hover:bg-[#063A5E] disabled:opacity-45"
                      >
                        Berikutnya
                      </button>
                    </div>
                  </div>
                )}
              </section>
            </>
          )}
        </div>
      )}
    </AppShell>
  )
}
