export type BarcodeFormatCode = 'EAN-13' | 'EAN-8' | 'UPC-A' | 'CODE-128' | 'QR' | 'CUSTOM'

export const BARCODE_FORMAT_OPTIONS: Array<{ value: BarcodeFormatCode; label: string }> = [
  { value: 'EAN-13', label: 'EAN-13 (Produk Ritel)' },
  { value: 'EAN-8', label: 'EAN-8 (Kemasan Kecil)' },
  { value: 'UPC-A', label: 'UPC-A (12 Angka)' },
  { value: 'CODE-128', label: 'Code 128 (Label/SKU)' },
  { value: 'QR', label: 'QR Code' },
  { value: 'CUSTOM', label: 'Kode Produk / Bebas' },
]

export function normalizeBarcodeInput(raw: string): string {
  return String(raw || '')
    .replace(/[\r\n]+/g, ' ')
    .trim()
    .replace(/\s+/g, ' ')
    .slice(0, 80)
}

export function isLikelyBarcodeQuery(raw: string): boolean {
  const clean = normalizeBarcodeInput(raw)
  if (clean.length < 4) return false
  if (/^\d{6,14}$/.test(clean)) return true
  if (/^[A-Za-z0-9\-._/+]{4,40}$/.test(clean) && !/\s/.test(clean) && /\d/.test(clean)) {
    return true
  }
  return false
}

function eanChecksumValid(digits: string): boolean {
  if (!/^\d+$/.test(digits) || digits.length < 2) return false
  const check = Number(digits[digits.length - 1])
  let sum = 0
  let posFromRight = 0
  for (let i = digits.length - 2; i >= 0; i -= 1) {
    const weight = posFromRight % 2 === 0 ? 3 : 1
    sum += Number(digits[i]) * weight
    posFromRight += 1
  }
  return (10 - (sum % 10)) % 10 === check
}

export function detectBarcodeFormatClient(
  rawCode: string,
  explicitFormat?: string | null,
): BarcodeFormatCode {
  if (explicitFormat) {
    const up = explicitFormat.trim().toUpperCase().replace(/_/g, '-')
    if (
      up === 'EAN-13' ||
      up === 'EAN-8' ||
      up === 'UPC-A' ||
      up === 'CODE-128' ||
      up === 'QR' ||
      up === 'CUSTOM'
    ) {
      return up
    }
    if (up === 'QR-CODE' || up === 'QRCODE') return 'QR'
    if (up === 'CODE128') return 'CODE-128'
  }

  const clean = normalizeBarcodeInput(rawCode)
  if (!clean) return 'CUSTOM'

  if (/^\d+$/.test(clean)) {
    if (clean.length === 13 && (eanChecksumValid(clean) || true)) return 'EAN-13'
    if (clean.length === 8 && (eanChecksumValid(clean) || true)) return 'EAN-8'
    if (clean.length === 12) return 'UPC-A'
    return 'CODE-128'
  }

  const lower = clean.toLowerCase()
  if (
    lower.startsWith('http://') ||
    lower.startsWith('https://') ||
    lower.startsWith('{') ||
    clean.length > 28 ||
    clean.includes(' ')
  ) {
    return 'QR'
  }

  if (/^[A-Za-z0-9\-._/+]+$/.test(clean)) {
    return 'CODE-128'
  }
  return 'QR'
}

export function formatBarcodeLabel(fmt?: string | null): string {
  const norm = (fmt || '').trim().toUpperCase().replace(/_/g, '-')
  if (norm === 'EAN-13') return 'EAN-13'
  if (norm === 'EAN-8') return 'EAN-8'
  if (norm === 'UPC-A') return 'UPC-A'
  if (norm === 'CODE-128' || norm === 'CODE128') return 'Code 128'
  if (norm === 'QR' || norm === 'QR-CODE' || norm === 'QRCODE') return 'QR Code'
  if (norm === 'CUSTOM') return 'Kode Produk'
  return fmt ? fmt : 'Kode'
}
