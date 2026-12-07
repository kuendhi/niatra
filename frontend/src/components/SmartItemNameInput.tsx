import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
  type Ref,
} from 'react'
import { DIRECT_SALE_ITEM_SUGGESTIONS } from '../data/directSaleItemSuggestions'
import {
  lookupMasterItems,
  MASTER_ITEMS_MUTATED_EVENT,
  type MasterItemLookupDto,
} from '../services/masterItemService'
import { lookupWarehouseAndHarvestStock, type StockLookupItemDto } from '../services/posService'
import { formatRupiah } from '../utils/formatters'

export interface StockChoiceResult {
  action: 'use_stock' | 'new_item'
  itemName: string
  stockItem?: StockLookupItemDto
}

interface SmartItemNameInputProps {
  id?: string
  testId?: string
  value: string
  onChange: (value: string) => void
  placeholder?: string
  className?: string
  suggestions?: readonly string[]
  maxResults?: number
  disabled?: boolean
  required?: boolean
  enableStockDetection?: boolean
  enableMasterLookup?: boolean
  showAutoSaveNewHint?: boolean
  autoSaveHintText?: string
  stockContextLabel?: string
  activeStockBadge?: string | null
  onClearStockLink?: () => void
  onSelectStockAction?: (choice: StockChoiceResult) => void
  onSelectMasterItem?: (item: MasterItemLookupDto) => void
  inputRef?: Ref<HTMLInputElement>
  onEnterWithoutSelection?: (rawValue: string) => void
  rightAccessory?: ReactNode
}

interface RankedSuggestion {
  label: string
  rank: number
  firstIndex: number
  masterItem?: MasterItemLookupDto
}

function rankSmartSuggestions(
  rawQuery: string,
  items: readonly string[],
  masterMatches: readonly MasterItemLookupDto[],
  maxResults: number,
): RankedSuggestion[] {
  const normalized = rawQuery.trim().toLowerCase()
  if (normalized.length < 2) return []

  const tokens = normalized.split(/\s+/).filter(Boolean)
  if (tokens.length === 0) return []

  const rankedByKey = new Map<string, RankedSuggestion>()

  const scoreCandidate = (label: string, masterItem?: MasterItemLookupDto) => {
    const cleanLabel = label.trim()
    if (!cleanLabel) return
    const lower = cleanLabel.toLowerCase()
    const barcodeLower = (masterItem?.barcode || '').toLowerCase()
    const codeLower = (masterItem?.item_code || '').toLowerCase()
    const haystack = `${lower} ${barcodeLower} ${codeLower}`
    if (!tokens.every((tok) => haystack.includes(tok))) return

    const words = lower.split(/\s+/)
    let rank = 3
    if (lower.startsWith(normalized)) {
      rank = 0
    } else if (tokens.every((tok) => words.some((w) => w.startsWith(tok)))) {
      rank = 1
    } else if (words.some((w) => w.startsWith(normalized))) {
      rank = 2
    }

    const firstIndex = lower.indexOf(tokens[0])
    const existing = rankedByKey.get(lower)
    if (!existing || (masterItem && !existing.masterItem)) {
      rankedByKey.set(lower, {
        label: cleanLabel,
        rank,
        firstIndex: firstIndex >= 0 ? firstIndex : 999,
        masterItem,
      })
    }
  }

  for (const m of masterMatches) {
    scoreCandidate(m.name, m)
  }
  for (const label of items) {
    scoreCandidate(label)
  }

  const ranked = Array.from(rankedByKey.values())
  ranked.sort((a, b) => {
    if (a.rank !== b.rank) return a.rank - b.rank
    if (Boolean(b.masterItem) !== Boolean(a.masterItem)) {
      return a.masterItem ? -1 : 1
    }
    if (a.firstIndex !== b.firstIndex) return a.firstIndex - b.firstIndex
    if (a.label.length !== b.label.length) return a.label.length - b.label.length
    return a.label.localeCompare(b.label, 'id')
  })

  return ranked.slice(0, maxResults)
}

function highlightMatchedText(label: string, rawQuery: string): ReactNode {
  const tokens = Array.from(
    new Set(
      rawQuery
        .trim()
        .toLowerCase()
        .split(/\s+/)
        .filter(Boolean),
    ),
  ).sort((a, b) => b.length - a.length)

  if (tokens.length === 0) return label

  const escaped = tokens.map((tok) => tok.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
  const regex = new RegExp(`(${escaped.join('|')})`, 'gi')
  const parts = label.split(regex)
  const tokenSet = new Set(tokens)

  return parts.map((part, idx) =>
    tokenSet.has(part.toLowerCase()) ? (
      <strong key={`${part}-${idx}`} className="font-extrabold text-[#0A6EBD]">
        {part}
      </strong>
    ) : (
      <span key={`${part}-${idx}`}>{part}</span>
    ),
  )
}

export function SmartItemNameInput({
  id,
  testId,
  value,
  onChange,
  placeholder = 'Contoh: Kohaku Doitsu 42cm / Pelet 5kg',
  className = 'pond-input mt-0.5 w-full px-2.5',
  suggestions = DIRECT_SALE_ITEM_SUGGESTIONS,
  maxResults = 9,
  disabled = false,
  required = false,
  enableStockDetection = true,
  enableMasterLookup = true,
  showAutoSaveNewHint = false,
  autoSaveHintText = 'Barang baru — otomatis tersimpan ke Master Barang & Gudang outlet saat transaksi disimpan.',
  stockContextLabel,
  activeStockBadge = null,
  onClearStockLink,
  onSelectStockAction,
  onSelectMasterItem,
  inputRef,
  onEnterWithoutSelection,
  rightAccessory,
}: SmartItemNameInputProps) {
  const listboxId = useId()
  const containerRef = useRef<HTMLDivElement | null>(null)
  const [isOpen, setIsOpen] = useState(false)
  const [activeIndex, setActiveIndex] = useState(-1)

  const [masterMatches, setMasterMatches] = useState<MasterItemLookupDto[]>([])
  const [masterSettledQuery, setMasterSettledQuery] = useState<string>('')
  const [stockMatches, setStockMatches] = useState<StockLookupItemDto[]>([])
  const [selectedStockIdx, setSelectedStockIdx] = useState(0)
  const [dismissedForQuery, setDismissedForQuery] = useState<string | null>(null)
  const [lookupRefreshTick, setLookupRefreshTick] = useState(0)

  const trimmedQuery = value.trim()
  const trimmedLen = trimmedQuery.length
  const normalizedQuery = trimmedQuery.toLowerCase()

  const matches = useMemo(
    () =>
      trimmedLen >= 2
        ? rankSmartSuggestions(value, suggestions, masterMatches, maxResults)
        : [],
    [masterMatches, maxResults, suggestions, trimmedLen, value],
  )

  const showDropdown = isOpen && !disabled && trimmedLen >= 2 && matches.length > 0

  useEffect(() => {
    function handleItemsMutated() {
      setLookupRefreshTick((n) => n + 1)
    }
    window.addEventListener(MASTER_ITEMS_MUTATED_EVENT, handleItemsMutated)
    return () => window.removeEventListener(MASTER_ITEMS_MUTATED_EVENT, handleItemsMutated)
  }, [])

  useEffect(() => {
    setActiveIndex(-1)
  }, [value])

  useEffect(() => {
    if (!enableMasterLookup || disabled || trimmedLen < 2) {
      setMasterMatches([])
      setMasterSettledQuery('')
      return
    }
    let active = true
    const timer = window.setTimeout(() => {
      void lookupMasterItems(trimmedQuery, Math.max(8, maxResults)).then((res) => {
        if (!active) return
        setMasterMatches(res.items || [])
        setMasterSettledQuery(normalizedQuery)
      })
    }, 180)
    return () => {
      active = false
      window.clearTimeout(timer)
    }
  }, [disabled, enableMasterLookup, lookupRefreshTick, maxResults, normalizedQuery, trimmedLen, trimmedQuery])

  useEffect(() => {
    if (!enableStockDetection || disabled || Boolean(activeStockBadge) || trimmedLen < 2) {
      setStockMatches([])
      return
    }
    let active = true
    const timer = window.setTimeout(() => {
      void lookupWarehouseAndHarvestStock(trimmedQuery, 5).then((res) => {
        if (!active) return
        setStockMatches(res.items || [])
        setSelectedStockIdx(0)
      })
    }, 200)

    return () => {
      active = false
      window.clearTimeout(timer)
    }
  }, [activeStockBadge, disabled, enableStockDetection, lookupRefreshTick, trimmedLen, trimmedQuery])

  useEffect(() => {
    function handleOutsidePointer(ev: MouseEvent | TouchEvent) {
      const target = ev.target
      if (
        containerRef.current &&
        target instanceof Node &&
        !containerRef.current.contains(target)
      ) {
        setIsOpen(false)
      }
    }
    document.addEventListener('mousedown', handleOutsidePointer)
    document.addEventListener('touchstart', handleOutsidePointer, { passive: true })
    return () => {
      document.removeEventListener('mousedown', handleOutsidePointer)
      document.removeEventListener('touchstart', handleOutsidePointer)
    }
  }, [])

  function selectSuggestion(selected: RankedSuggestion) {
    onChange(selected.label)
    if (selected.masterItem && onSelectMasterItem) {
      onSelectMasterItem(selected.masterItem)
    }
    setDismissedForQuery(null)
    setIsOpen(false)
    setActiveIndex(-1)
  }

  function handleKeyDown(ev: KeyboardEvent<HTMLInputElement>) {
    if (ev.key === 'Enter') {
      if (showDropdown && activeIndex >= 0 && matches[activeIndex]) {
        ev.preventDefault()
        selectSuggestion(matches[activeIndex])
        return
      }
      if (onEnterWithoutSelection && !ev.nativeEvent.isComposing) {
        ev.preventDefault()
        setIsOpen(false)
        setActiveIndex(-1)
        onEnterWithoutSelection(value)
      }
      return
    }
    if (!showDropdown) return
    if (ev.key === 'ArrowDown') {
      ev.preventDefault()
      setActiveIndex((prev) => (prev + 1) % matches.length)
    } else if (ev.key === 'ArrowUp') {
      ev.preventDefault()
      setActiveIndex((prev) => (prev <= 0 ? matches.length - 1 : prev - 1))
    } else if (ev.key === 'Escape') {
      ev.preventDefault()
      setIsOpen(false)
      setActiveIndex(-1)
    }
  }

  const activeMatch = stockMatches[selectedStockIdx] || stockMatches[0] || null
  const showStockBanner =
    enableStockDetection &&
    !disabled &&
    !activeStockBadge &&
    trimmedLen >= 2 &&
    activeMatch !== null &&
    dismissedForQuery !== normalizedQuery
  const hasExactMasterMatch = masterMatches.some((m) => {
    const normName = m.name.trim().toLowerCase()
    const normBarcode = (m.barcode || '').trim().toLowerCase()
    const normCode = (m.item_code || '').trim().toLowerCase()
    return (
      normName === normalizedQuery ||
      (normBarcode !== '' && normBarcode === normalizedQuery) ||
      (normCode !== '' && normCode === normalizedQuery)
    )
  })
  const showNewItemAutoSaveBanner =
    showAutoSaveNewHint &&
    !disabled &&
    !activeStockBadge &&
    !showStockBanner &&
    trimmedLen >= 2 &&
    masterSettledQuery === normalizedQuery &&
    !hasExactMasterMatch

  return (
    <div ref={containerRef} className="relative">
      <div className="flex items-center gap-1.5">
        <input
          ref={inputRef}
          id={id}
          type="text"
          role="combobox"
          aria-expanded={showDropdown}
          aria-controls={showDropdown ? listboxId : undefined}
          aria-autocomplete="list"
          autoComplete="off"
          data-testid={testId}
          disabled={disabled}
          required={required}
          value={value}
          onFocus={() => {
            if (value.trim().length >= 2) {
              setIsOpen(true)
            }
          }}
          onBlur={() => setIsOpen(false)}
          onChange={(e) => {
            const next = e.target.value
            onChange(next)
            setDismissedForQuery(null)
            setIsOpen(next.trim().length >= 2)
          }}
          onKeyDown={handleKeyDown}
          placeholder={placeholder}
          className={className}
        />
        {rightAccessory}
      </div>

      {showDropdown && (
        <ul
          id={listboxId}
          role="listbox"
          className="anim-panel-enter absolute left-0 right-0 top-full z-40 mt-1 max-h-[260px] overflow-y-auto overscroll-contain rounded-[12px] border border-[#D2E8F5] bg-white p-1 shadow-[0_8px_24px_rgba(6,58,94,0.12)]"
        >
          {matches.map((item, idx) => {
            const highlighted = idx === activeIndex
            const sellNum = item.masterItem ? Number(item.masterItem.default_sell_price || 0) : 0
            return (
              <li key={`${item.label}-${idx}`} role="option" aria-selected={highlighted}>
                <button
                  type="button"
                  onMouseDown={(e) => {
                    e.preventDefault()
                    selectSuggestion(item)
                  }}
                  onPointerDown={(e) => {
                    if (e.pointerType !== 'mouse') {
                      e.preventDefault()
                      selectSuggestion(item)
                    }
                  }}
                  onMouseEnter={() => setActiveIndex(idx)}
                  className={`flex min-h-[38px] w-full items-center justify-between gap-2 rounded-[8px] px-2.5 py-1.5 text-left text-[12.5px] font-medium text-[#0B2A3F] transition-colors ${
                    highlighted ? 'bg-[#E6F4FB]' : 'hover:bg-[#E6F4FB]'
                  }`}
                >
                  <span className="truncate">{highlightMatchedText(item.label, value)}</span>
                  {item.masterItem && (
                    <span className="shrink-0 rounded-[999px] bg-[#D9F0FB] px-1.5 py-0.5 text-[10px] font-bold text-[#063A5E]">
                      {item.masterItem.barcode ? `${item.masterItem.barcode} · ` : ''}
                      {sellNum > 0
                        ? `${formatRupiah(item.masterItem.default_sell_price)}/${item.masterItem.unit_label}`
                        : `Master · ${item.masterItem.unit_label}`}
                    </span>
                  )}
                </button>
              </li>
            )
          })}
        </ul>
      )}

      {activeStockBadge && (
        <div
          data-testid="stock-link-active-pill"
          className="anim-panel-enter mt-1.5 flex flex-wrap items-center justify-between gap-2 rounded-[10px] border border-[#0A6EBD]/30 bg-[#D9F0FB] px-2.5 py-1.5"
        >
          <span className="text-[11.5px] font-bold text-[#063A5E]">{activeStockBadge}</span>
          {onClearStockLink && (
            <button
              type="button"
              onClick={onClearStockLink}
              className="anim-bounce-btn rounded-[8px] bg-white px-2 py-0.5 text-[11px] font-bold text-[#0A6EBD] hover:bg-[#EFF8FD]"
            >
              Lepas Tautan Stok
            </button>
          )}
        </div>
      )}

      {showStockBanner && activeMatch && (
        <div
          data-testid="stock-detection-card"
          className="anim-panel-enter mt-1.5 rounded-[12px] border border-[#2EC5E6] bg-[#EFF8FD] p-2.5 shadow-[0_2px_10px_rgba(6,58,94,0.06)]"
        >
          <div className="flex flex-wrap items-center justify-between gap-1.5">
            <p className="text-[12px] font-extrabold text-[#063A5E]">
              Item ini ada di gudang / stok hasil panen (sisa {activeMatch.available_qty}{' '}
              {activeMatch.unit_label})
            </p>
            <span className="pond-chip bg-[#0A6EBD] px-2 py-0.5 text-[10px] font-bold text-white">
              {activeMatch.source_badge}
            </span>
          </div>

          <p className="mt-0.5 text-[11.5px] font-semibold text-[#5B7A8C]">
            {activeMatch.item_name} · Lokasi: {activeMatch.warehouse_name || 'Gudang Farm'}
            {activeMatch.sell_price ? ` · Harga: ${formatRupiah(activeMatch.sell_price)}` : ''}
            {stockContextLabel ? ` · ${stockContextLabel}` : ''}
          </p>

          {stockMatches.length > 1 && (
            <div className="mt-1.5 flex flex-wrap gap-1">
              {stockMatches.slice(0, 3).map((m, idx) => (
                <button
                  key={`${m.stock_source}-${m.item_name}-${idx}`}
                  type="button"
                  onClick={() => setSelectedStockIdx(idx)}
                  className={`anim-bounce-btn rounded-[8px] border px-2 py-1 text-[10.5px] font-bold ${
                    idx === selectedStockIdx
                      ? 'border-[#0A6EBD] bg-[#0A6EBD] text-white'
                      : 'border-[#D6EBF7] bg-white text-[#063A5E]'
                  }`}
                >
                  {m.item_name} ({m.available_qty} {m.unit_label})
                </button>
              ))}
            </div>
          )}

          <div className="mt-2 grid grid-cols-1 gap-[6px] sm:grid-cols-2">
            <button
              type="button"
              data-testid="stock-btn-use-existing"
              onClick={() => {
                setDismissedForQuery(activeMatch.item_name.trim().toLowerCase())
                setIsOpen(false)
                onSelectStockAction?.({
                  action: 'use_stock',
                  itemName: activeMatch.item_name,
                  stockItem: activeMatch,
                })
              }}
              className="pond-btn-primary min-h-[44px] px-3 text-[12px]"
            >
              Ambil dari Gudang / Panen
            </button>
            <button
              type="button"
              data-testid="stock-btn-new-item"
              onClick={() => {
                setDismissedForQuery(normalizedQuery)
                setIsOpen(false)
                onSelectStockAction?.({
                  action: 'new_item',
                  itemName: trimmedQuery,
                })
              }}
              className="anim-bounce-btn min-h-[44px] rounded-[12px] border border-[#D6EBF7] bg-white px-3 text-[12px] font-bold text-[#063A5E] hover:bg-[#D9F0FB]"
            >
              Catat Item / Transaksi Baru
            </button>
          </div>
        </div>
      )}

      {showNewItemAutoSaveBanner && (
        <div
          data-testid="new-item-autosave-hint"
          className="anim-panel-enter mt-1.5 flex items-start gap-1.5 rounded-[10px] border border-[#2EC5E6]/65 bg-[#EFF8FD] px-2.5 py-1.5 text-[11px] font-semibold text-[#063A5E]"
        >
          <span
            aria-hidden="true"
            className="mt-0.5 inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-[#0A6EBD] text-[10px] font-extrabold text-white"
          >
            +
          </span>
          <span>{autoSaveHintText}</span>
        </div>
      )}
    </div>
  )
}
