/**
 * Helper terpusat format tanggal Indonesia (Tanggal Bulan Tahun, contoh: "6 Desember 2026").
 * Parsing YYYY-MM-DD dilakukan di waktu lokal agar tidak bergeser mundur oleh konversi UTC.
 */

export const HARI_INDONESIA = [
  'Minggu',
  'Senin',
  'Selasa',
  'Rabu',
  'Kamis',
  'Jumat',
  'Sabtu',
] as const

export const BULAN_INDONESIA = [
  'Januari',
  'Februari',
  'Maret',
  'April',
  'Mei',
  'Juni',
  'Juli',
  'Agustus',
  'September',
  'Oktober',
  'November',
  'Desember',
] as const

export type DateInput = string | Date | number | null | undefined

const DATE_ONLY_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/
const ISO_PREFIX_WITH_TIME_CHECK = /^(\d{4})-(\d{2})-(\d{2})[T\s]/

function parseDateSafe(input: DateInput): { date: Date; hasTime: boolean } | null {
  if (input === null || input === undefined || input === '') return null

  if (input instanceof Date) {
    return Number.isNaN(input.getTime()) ? null : { date: input, hasTime: true }
  }

  if (typeof input === 'number') {
    if (!Number.isFinite(input) || input <= 0) return null
    const dt = new Date(input)
    return Number.isNaN(dt.getTime()) ? null : { date: dt, hasTime: true }
  }

  const trimmed = String(input).trim()
  if (!trimmed) return null

  const dateOnlyMatch = DATE_ONLY_PATTERN.exec(trimmed)
  if (dateOnlyMatch) {
    const year = Number(dateOnlyMatch[1])
    const monthIdx = Number(dateOnlyMatch[2]) - 1
    const day = Number(dateOnlyMatch[3])
    const dt = new Date(year, monthIdx, day)
    if (
      Number.isNaN(dt.getTime()) ||
      dt.getFullYear() !== year ||
      dt.getMonth() !== monthIdx ||
      dt.getDate() !== day
    ) {
      return null
    }
    return { date: dt, hasTime: false }
  }

  if (ISO_PREFIX_WITH_TIME_CHECK.test(trimmed)) {
    const dt = new Date(trimmed)
    if (!Number.isNaN(dt.getTime())) {
      return { date: dt, hasTime: true }
    }
    const fallbackMatch = /^(\d{4})-(\d{2})-(\d{2})/.exec(trimmed)
    if (fallbackMatch) {
      const dtFallback = new Date(
        Number(fallbackMatch[1]),
        Number(fallbackMatch[2]) - 1,
        Number(fallbackMatch[3]),
      )
      return Number.isNaN(dtFallback.getTime()) ? null : { date: dtFallback, hasTime: false }
    }
  }

  const parsed = new Date(trimmed)
  return Number.isNaN(parsed.getTime()) ? null : { date: parsed, hasTime: true }
}

function pad2(val: number): string {
  return String(val).padStart(2, '0')
}

/**
 * Format tanggal standar Indonesia: "6 Desember 2026".
 */
export function formatTanggalId(input: DateInput): string {
  if (input === null || input === undefined || input === '') return '-'
  const parsed = parseDateSafe(input)
  if (!parsed) return typeof input === 'string' ? input : '-'
  const { date } = parsed
  return `${date.getDate()} ${BULAN_INDONESIA[date.getMonth()]} ${date.getFullYear()}`
}

/**
 * Format hari + tanggal standar Indonesia: "Minggu, 6 Desember 2026".
 */
export function formatTanggalHariId(input: DateInput): string {
  if (input === null || input === undefined || input === '') return '-'
  const parsed = parseDateSafe(input)
  if (!parsed) return typeof input === 'string' ? input : '-'
  const { date } = parsed
  return `${HARI_INDONESIA[date.getDay()]}, ${date.getDate()} ${BULAN_INDONESIA[date.getMonth()]} ${date.getFullYear()}`
}

/**
 * Format tanggal + jam Indonesia: "6 Desember 2026, 20:05" (atau tanpa jam jika hanya YYYY-MM-DD).
 */
export function formatTanggalJamId(input: DateInput): string {
  if (input === null || input === undefined || input === '') return '-'
  const parsed = parseDateSafe(input)
  if (!parsed) return typeof input === 'string' ? input : '-'
  const { date, hasTime } = parsed
  const datePart = `${date.getDate()} ${BULAN_INDONESIA[date.getMonth()]} ${date.getFullYear()}`
  if (!hasTime) return datePart
  return `${datePart}, ${pad2(date.getHours())}:${pad2(date.getMinutes())}`
}

/**
 * Format jam lokal ringkas: "20:05".
 */
export function formatJamId(input: DateInput): string {
  if (input === null || input === undefined || input === '') return '-'
  const parsed = parseDateSafe(input)
  if (!parsed) return typeof input === 'string' ? input : '-'
  return `${pad2(parsed.date.getHours())}:${pad2(parsed.date.getMinutes())}`
}

/**
 * Format rentang tanggal Indonesia: "1 Desember 2026 s/d 6 Desember 2026".
 */
export function formatRentangTanggalId(start: DateInput, end: DateInput): string {
  const sText = start ? formatTanggalId(start) : '...'
  const eText = end ? formatTanggalId(end) : '...'
  return `${sText} s/d ${eText}`
}
