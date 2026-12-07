export type CanonicalCashPaymentMethod = 'cash' | 'transfer' | 'qris' | 'payment_gateway'
export type CanonicalSalePaymentMethod = CanonicalCashPaymentMethod | 'tempo'
export type CanonicalSaleDpChannel = CanonicalCashPaymentMethod
export type CanonicalInvoicePaymentMethod = CanonicalCashPaymentMethod | 'other'

export const CASH_PAYMENT_METHOD_OPTIONS: readonly CanonicalCashPaymentMethod[] = [
  'cash',
  'transfer',
  'qris',
  'payment_gateway',
]

export const INVOICE_PAYMENT_METHOD_OPTIONS: readonly CanonicalInvoicePaymentMethod[] = [
  'cash',
  'transfer',
  'qris',
  'payment_gateway',
  'other',
]

export const PAYMENT_METHOD_LABELS: Record<string, string> = {
  cash: 'Tunai',
  transfer: 'Transfer Bank',
  qris: 'QRIS',
  payment_gateway: 'Payment Gateway',
  tempo: 'Tempo / DP',
  other: 'Lainnya',
}

const PAYMENT_METHOD_ALIASES: Record<string, string> = {
  cash: 'cash',
  tunai: 'cash',
  kas: 'cash',
  kas_tunai: 'cash',
  uang_tunai: 'cash',
  transfer: 'transfer',
  transfer_bank: 'transfer',
  bank_transfer: 'transfer',
  bank: 'transfer',
  tf: 'transfer',
  wire: 'transfer',
  qris: 'qris',
  qr: 'qris',
  qris_statis: 'qris',
  qr_code: 'qris',
  payment_gateway: 'payment_gateway',
  paymentgateway: 'payment_gateway',
  gateway: 'payment_gateway',
  pg: 'payment_gateway',
  online_payment: 'payment_gateway',
  midtrans: 'payment_gateway',
  xendit: 'payment_gateway',
  duitku: 'payment_gateway',
  tripay: 'payment_gateway',
  virtual_account: 'payment_gateway',
  va: 'payment_gateway',
  tempo: 'tempo',
  kasbon: 'tempo',
  kredit: 'tempo',
  credit: 'tempo',
  dp: 'tempo',
  other: 'other',
  lainnya: 'other',
  lain: 'other',
  ewallet: 'other',
  e_wallet: 'other',
  ovo: 'other',
  dana: 'other',
  gopay: 'other',
  shopeepay: 'other',
  linkaja: 'other',
}

export function normalizePaymentMethod(
  rawMethod: string | null | undefined,
  fallback: string = 'cash',
): string {
  const cleaned = (rawMethod || '')
    .trim()
    .toLowerCase()
    .replace(/[-\s]+/g, '_')
  if (!cleaned) return fallback
  return PAYMENT_METHOD_ALIASES[cleaned] || cleaned
}

export function formatPaymentMethodLabel(
  method: string | null | undefined,
  customLabel?: string | null,
): string {
  const canonical = normalizePaymentMethod(method, 'cash')
  const base = PAYMENT_METHOD_LABELS[canonical] || 'Lainnya'
  const cleanedCustom = (customLabel || '').trim()
  if ((canonical === 'other' || canonical === 'payment_gateway') && cleanedCustom) {
    return `${base} (${cleanedCustom})`
  }
  return base
}
