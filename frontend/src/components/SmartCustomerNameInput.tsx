import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import {
  CUSTOMERS_UPDATED_EVENT,
  getCustomerSuggestions,
  readCachedCustomerSuggestions,
  type CustomerSuggestionDto,
} from '../services/customerService'
import { formatRupiah } from '../utils/formatters'
import { CustomerCreditBadge } from './CustomerCreditBanner'

interface SmartCustomerNameInputProps {
  id?: string
  testId?: string
  value: string
  customerPublicId?: string | null
  onChange: (name: string, customerPublicId: string | null, picked?: CustomerSuggestionDto) => void
  onCreditMatchChange?: (matched: CustomerSuggestionDto | null) => void
  placeholder?: string
  className?: string
  disabled?: boolean
}

const GENERIC_NAMES = new Set([
  '',
  '-',
  'umum',
  'pelanggan umum',
  'pembeli umum',
  'pembeli langsung',
  'walk-in',
  'walk in',
  'guest',
  'anonim',
  'tanpa nama',
  'tunai',
  'cash',
])

function rankCustomerSuggestions(
  rawQuery: string,
  list: readonly CustomerSuggestionDto[],
  limit = 8,
): CustomerSuggestionDto[] {
  const normalized = rawQuery.trim().toLowerCase()
  if (normalized.length < 2) return []

  const tokens = normalized.split(/\s+/).filter(Boolean)
  if (tokens.length === 0) return []

  const ranked: Array<{ item: CustomerSuggestionDto; rank: number }> = []
  for (const item of list) {
    const nameLower = item.name.toLowerCase()
    const combined = `${nameLower} ${(item.company_name || '').toLowerCase()} ${(
      item.phone ||
      item.whatsapp ||
      ''
    ).toLowerCase()}`
    if (!tokens.every((tok) => combined.includes(tok))) continue

    const words = nameLower.split(/\s+/)
    let rank = 3
    if (nameLower.startsWith(normalized)) {
      rank = 0
    } else if (tokens.every((tok) => words.some((w) => w.startsWith(tok)))) {
      rank = 1
    } else if (words.some((w) => w.startsWith(normalized))) {
      rank = 2
    }
    ranked.push({ item, rank })
  }

  ranked.sort((a, b) => {
    if (a.rank !== b.rank) return a.rank - b.rank
    return a.item.name.localeCompare(b.item.name, 'id')
  })

  return ranked.slice(0, limit).map((r) => r.item)
}

function highlightText(text: string, rawQuery: string): ReactNode {
  const tokens = Array.from(
    new Set(
      rawQuery
        .trim()
        .toLowerCase()
        .split(/\s+/)
        .filter(Boolean),
    ),
  ).sort((a, b) => b.length - a.length)

  if (tokens.length === 0) return text
  const escaped = tokens.map((tok) => tok.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
  const regex = new RegExp(`(${escaped.join('|')})`, 'gi')
  const parts = text.split(regex)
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

export function SmartCustomerNameInput({
  id,
  testId,
  value,
  customerPublicId = null,
  onChange,
  onCreditMatchChange,
  placeholder = 'Ketik nama pembeli (contoh: Pak Budi)',
  className = 'pond-input mt-0.5 w-full px-2.5',
  disabled = false,
}: SmartCustomerNameInputProps) {
  const listboxId = useId()
  const containerRef = useRef<HTMLDivElement | null>(null)
  const [suggestions, setSuggestions] = useState<CustomerSuggestionDto[]>(() =>
    readCachedCustomerSuggestions(),
  )
  const [isOpen, setIsOpen] = useState(false)
  const [activeIndex, setActiveIndex] = useState(-1)

  useEffect(() => {
    setSuggestions(readCachedCustomerSuggestions())
    getCustomerSuggestions()
      .then((list) => setSuggestions(list))
      .catch(() => {
        // Offline: tetap gunakan cache localStorage
      })

    const handleUpdated = (ev: Event) => {
      const detail = (ev as CustomEvent<CustomerSuggestionDto[]>).detail
      if (Array.isArray(detail)) {
        setSuggestions(detail)
      } else {
        setSuggestions(readCachedCustomerSuggestions())
      }
    }
    window.addEventListener(CUSTOMERS_UPDATED_EVENT, handleUpdated)
    return () => window.removeEventListener(CUSTOMERS_UPDATED_EVENT, handleUpdated)
  }, [])

  const trimmed = value.trim()
  const normalizedInput = trimmed.toLowerCase().replace(/\s+/g, ' ')
  const matches = useMemo(
    () => (trimmed.length >= 2 ? rankCustomerSuggestions(value, suggestions) : []),
    [suggestions, trimmed.length, value],
  )
  const exactExisting = useMemo(
    () =>
      suggestions.find(
        (c) => c.name.trim().toLowerCase().replace(/\s+/g, ' ') === normalizedInput,
      ) || null,
    [normalizedInput, suggestions],
  )
  const matchedCustomer = useMemo(
    () =>
      (customerPublicId
        ? suggestions.find((c) => c.public_id === customerPublicId) || null
        : null) || exactExisting,
    [customerPublicId, exactExisting, suggestions],
  )

  useEffect(() => {
    onCreditMatchChange?.(matchedCustomer)
  }, [matchedCustomer, onCreditMatchChange])

  const showDropdown = isOpen && !disabled && trimmed.length >= 2 && matches.length > 0
  const showAutoMemberHint =
    !disabled &&
    trimmed.length >= 2 &&
    !GENERIC_NAMES.has(normalizedInput) &&
    !customerPublicId &&
    !exactExisting

  useEffect(() => {
    setActiveIndex(-1)
  }, [value])

  useEffect(() => {
    function handleOutside(ev: MouseEvent | TouchEvent) {
      const target = ev.target
      if (
        containerRef.current &&
        target instanceof Node &&
        !containerRef.current.contains(target)
      ) {
        setIsOpen(false)
      }
    }
    document.addEventListener('mousedown', handleOutside)
    document.addEventListener('touchstart', handleOutside, { passive: true })
    return () => {
      document.removeEventListener('mousedown', handleOutside)
      document.removeEventListener('touchstart', handleOutside)
    }
  }, [])

  function pickSuggestion(item: CustomerSuggestionDto) {
    onChange(item.name, item.public_id, item)
    setIsOpen(false)
    setActiveIndex(-1)
  }

  function handleKeyDown(ev: KeyboardEvent<HTMLInputElement>) {
    if (!showDropdown) return
    if (ev.key === 'ArrowDown') {
      ev.preventDefault()
      setActiveIndex((prev) => (prev + 1) % matches.length)
    } else if (ev.key === 'ArrowUp') {
      ev.preventDefault()
      setActiveIndex((prev) => (prev <= 0 ? matches.length - 1 : prev - 1))
    } else if (ev.key === 'Enter' && activeIndex >= 0 && matches[activeIndex]) {
      ev.preventDefault()
      pickSuggestion(matches[activeIndex])
    } else if (ev.key === 'Escape') {
      ev.preventDefault()
      setIsOpen(false)
      setActiveIndex(-1)
    }
  }

  return (
    <div ref={containerRef} className="relative">
      <input
        id={id}
        type="text"
        role="combobox"
        aria-expanded={showDropdown}
        aria-controls={showDropdown ? listboxId : undefined}
        aria-autocomplete="list"
        autoComplete="off"
        data-testid={testId}
        disabled={disabled}
        value={value}
        onFocus={() => {
          if (value.trim().length >= 2) {
            setIsOpen(true)
          }
        }}
        onBlur={() => setIsOpen(false)}
        onChange={(e) => {
          const next = e.target.value
          onChange(next, null)
          setIsOpen(next.trim().length >= 2)
        }}
        onKeyDown={handleKeyDown}
        placeholder={placeholder}
        className={className}
      />

      {showAutoMemberHint && (
        <p className="mt-1 text-[11px] font-semibold text-[#0A6EBD]">
          Pembeli baru akan otomatis tersimpan sebagai member
        </p>
      )}
      {!disabled && (customerPublicId || exactExisting) && !GENERIC_NAMES.has(normalizedInput) && (
        <p className="mt-1 text-[11px] font-semibold text-[#063A5E]">
          Member terdaftar
          {(exactExisting?.company_name || '') ? ` · ${exactExisting?.company_name}` : ''}
        </p>
      )}

      {showDropdown && (
        <ul
          id={listboxId}
          role="listbox"
          className="anim-panel-enter absolute left-0 right-0 top-full z-40 mt-1 max-h-[240px] overflow-y-auto overscroll-contain rounded-[12px] border border-[#D2E8F5] bg-white p-1 shadow-[0_8px_24px_rgba(6,58,94,0.12)]"
        >
          {matches.map((cust, idx) => {
            const highlighted = idx === activeIndex
            const sub = [cust.company_name, cust.phone || cust.whatsapp].filter(Boolean).join(' · ')
            return (
              <li key={cust.public_id} role="option" aria-selected={highlighted}>
                <button
                  type="button"
                  onMouseDown={(e) => {
                    e.preventDefault()
                    pickSuggestion(cust)
                  }}
                  onPointerDown={(e) => {
                    if (e.pointerType !== 'mouse') {
                      e.preventDefault()
                      pickSuggestion(cust)
                    }
                  }}
                  onMouseEnter={() => setActiveIndex(idx)}
                  className={`flex min-h-[44px] w-full flex-col items-start justify-center rounded-[8px] px-2.5 py-1.5 text-left transition-colors ${
                    highlighted ? 'bg-[#E6F4FB]' : 'hover:bg-[#E6F4FB]'
                  }`}
                >
                  <div className="flex w-full items-center justify-between gap-1.5">
                    <span className="truncate text-[12.5px] font-bold text-[#0B2A3F]">
                      {highlightText(cust.name, value)}
                    </span>
                    <CustomerCreditBadge credit={cust} compact />
                  </div>
                  {(sub || Number(cust.total_debt || 0) > 0) && (
                    <span className="mt-0.5 flex flex-wrap items-center gap-1.5 truncate text-[10.5px] font-semibold text-[#5B7A8C]">
                      {sub && <span>{sub}</span>}
                      {Number(cust.total_debt || 0) > 0 && (
                        <span className="font-extrabold text-[#DC2626]">
                          Hutang {formatRupiah(cust.total_debt || '0')}
                        </span>
                      )}
                    </span>
                  )}
                </button>
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}
