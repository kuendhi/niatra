import type { CustomerInvoiceDto } from '../services/invoiceService'
import { BULAN_INDONESIA, formatTanggalHariId } from './dateId'

export const INVOICE_GROUP_PAGE_SIZE = 10

export type InvoiceTimeViewMode = 'date' | 'month' | 'year'
export type InvoiceMainCategory = 'recurring' | 'one_time'

export interface InvoiceDateParts {
  dateKey: string
  monthKey: string
  yearKey: string
  dayLabel: string
  monthLabel: string
  yearLabel: string
}

export interface InvoiceDayGroup {
  dateKey: string
  monthKey: string
  yearKey: string
  label: string
  monthLabel: string
  totalAmount: number
  unpaidCount: number
  items: CustomerInvoiceDto[]
}

export interface InvoiceMonthGroup {
  monthKey: string
  yearKey: string
  label: string
  shortMonthLabel: string
  totalAmount: number
  unpaidCount: number
  items: CustomerInvoiceDto[]
  days: InvoiceDayGroup[]
}

export interface InvoiceYearGroup {
  yearKey: string
  label: string
  totalAmount: number
  unpaidCount: number
  items: CustomerInvoiceDto[]
  months: InvoiceMonthGroup[]
}

export interface PaginatedSliceResult<T> {
  page: number
  totalPages: number
  totalItems: number
  startNumber: number
  endNumber: number
  slice: T[]
}

/**
 * Deteksi otomatis apakah kuitansi/tagihan termasuk Tagihan Berulang (Rutin)
 * atau Tagihan Sekali Bayar berdasarkan tipe, parent_recurring_id, frekuensi, & pola nomor.
 */
export function isRecurringCustomerInvoice(inv: CustomerInvoiceDto): boolean {
  if (inv.billing_mode === 'recurring') return true
  if (inv.parent_recurring_id !== null && inv.parent_recurring_id !== undefined) return true
  if (Boolean(inv.recurring_frequency)) return true
  if (/^INV-R-/i.test(inv.invoice_no || '')) return true
  return false
}

export function extractInvoiceDateParts(inv: CustomerInvoiceDto): InvoiceDateParts {
  const raw = (inv.invoice_date || inv.created_at || '').slice(0, 10)
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(raw)
  if (!m) {
    return {
      dateKey: raw || '0000-00-00',
      monthKey: '0000-00',
      yearKey: '0000',
      dayLabel: raw || 'Tanggal Tidak Diketahui',
      monthLabel: 'Bulan Tidak Diketahui',
      yearLabel: 'Lainnya',
    }
  }
  const year = m[1]
  const monthIdx = Math.max(0, Math.min(11, Number(m[2]) - 1))
  const monthName = BULAN_INDONESIA[monthIdx] || m[2]
  return {
    dateKey: raw,
    monthKey: `${year}-${m[2]}`,
    yearKey: year,
    dayLabel: formatTanggalHariId(raw),
    monthLabel: `${monthName} ${year}`,
    yearLabel: `Tahun ${year}`,
  }
}

export function buildInvoiceYearMonthDayHierarchy(
  items: CustomerInvoiceDto[],
): InvoiceYearGroup[] {
  const yearMap = new Map<
    string,
    {
      yearKey: string
      label: string
      items: CustomerInvoiceDto[]
      monthMap: Map<
        string,
        {
          monthKey: string
          yearKey: string
          label: string
          shortMonthLabel: string
          items: CustomerInvoiceDto[]
          dayMap: Map<string, InvoiceDayGroup>
        }
      >
    }
  >()

  for (const inv of items) {
    const parts = extractInvoiceDateParts(inv)
    let yEntry = yearMap.get(parts.yearKey)
    if (!yEntry) {
      yEntry = {
        yearKey: parts.yearKey,
        label: parts.yearLabel,
        items: [],
        monthMap: new Map(),
      }
      yearMap.set(parts.yearKey, yEntry)
    }
    yEntry.items.push(inv)

    let mEntry = yEntry.monthMap.get(parts.monthKey)
    if (!mEntry) {
      const mIdx = Math.max(0, Math.min(11, Number(parts.monthKey.slice(5, 7)) - 1))
      mEntry = {
        monthKey: parts.monthKey,
        yearKey: parts.yearKey,
        label: parts.monthLabel,
        shortMonthLabel: BULAN_INDONESIA[mIdx] || parts.monthLabel,
        items: [],
        dayMap: new Map(),
      }
      yEntry.monthMap.set(parts.monthKey, mEntry)
    }
    mEntry.items.push(inv)

    let dEntry = mEntry.dayMap.get(parts.dateKey)
    if (!dEntry) {
      dEntry = {
        dateKey: parts.dateKey,
        monthKey: parts.monthKey,
        yearKey: parts.yearKey,
        label: parts.dayLabel,
        monthLabel: parts.monthLabel,
        totalAmount: 0,
        unpaidCount: 0,
        items: [],
      }
      mEntry.dayMap.set(parts.dateKey, dEntry)
    }
    dEntry.items.push(inv)
    dEntry.totalAmount += Number(inv.total_amount) || 0
    if (inv.status !== 'paid' && Number(inv.remaining_amount) > 0) {
      dEntry.unpaidCount += 1
    }
  }

  const years: InvoiceYearGroup[] = []
  for (const yEntry of yearMap.values()) {
    const months: InvoiceMonthGroup[] = []
    for (const mEntry of yEntry.monthMap.values()) {
      const days = Array.from(mEntry.dayMap.values()).sort((a, b) =>
        b.dateKey.localeCompare(a.dateKey),
      )
      months.push({
        monthKey: mEntry.monthKey,
        yearKey: mEntry.yearKey,
        label: mEntry.label,
        shortMonthLabel: mEntry.shortMonthLabel,
        totalAmount: days.reduce((s, d) => s + d.totalAmount, 0),
        unpaidCount: days.reduce((s, d) => s + d.unpaidCount, 0),
        items: mEntry.items,
        days,
      })
    }
    months.sort((a, b) => b.monthKey.localeCompare(a.monthKey))
    years.push({
      yearKey: yEntry.yearKey,
      label: yEntry.label,
      totalAmount: months.reduce((s, m) => s + m.totalAmount, 0),
      unpaidCount: months.reduce((s, m) => s + m.unpaidCount, 0),
      items: yEntry.items,
      months,
    })
  }
  years.sort((a, b) => b.yearKey.localeCompare(a.yearKey))
  return years
}

export function paginateSlice<T>(
  items: T[],
  requestedPage: number,
  pageSize: number = INVOICE_GROUP_PAGE_SIZE,
): PaginatedSliceResult<T> {
  const totalItems = items.length
  const totalPages = Math.max(1, Math.ceil(totalItems / pageSize))
  const page = Math.min(Math.max(1, Math.floor(requestedPage || 1)), totalPages)
  const startIdx = (page - 1) * pageSize
  const slice = items.slice(startIdx, startIdx + pageSize)
  return {
    page,
    totalPages,
    totalItems,
    startNumber: totalItems === 0 ? 0 : startIdx + 1,
    endNumber: startIdx + slice.length,
    slice,
  }
}
