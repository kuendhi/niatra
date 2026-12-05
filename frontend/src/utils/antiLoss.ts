export interface ItemAntiLossResult {
  isLoss: boolean
  minPrice: number
  marginPercent: number
}

export interface SaleAntiLossResult {
  isLoss: boolean
  minTotalSales: number
  netSales: number
  marginPercent: number
}

export const ANTI_LOSS_GENERIC_WARNING =
  'Harga jual atau diskon berada di bawah batas aman keuntungan minimal 2%.'

/**
 * Hitung harga minimal (+2%) tanpa kesalahan presisi floating-point IEEE-754.
 */
export function calculateMinSafePrice(hpp: number): number {
  if (!Number.isFinite(hpp) || hpp <= 0) return 0
  const roundedInt = Math.round(hpp)
  if (Math.abs(hpp - roundedInt) < 1e-6) {
    return Math.floor((roundedInt * 102 + 99) / 100)
  }
  const scaledCents = Math.floor((Math.round(hpp * 100) * 102 + 99) / 100)
  return Math.ceil(scaledCents / 100)
}

export function formatRupiahDot(amount: number): string {
  if (!Number.isFinite(amount) || amount <= 0) return '0'
  return Math.round(amount)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, '.')
}

export function checkItemAntiLoss(hpp: number, price: number): ItemAntiLossResult {
  if (!Number.isFinite(hpp) || hpp <= 0) {
    return { isLoss: false, minPrice: 0, marginPercent: 0 }
  }
  const safePrice = Number.isFinite(price) ? Math.max(0, price) : 0
  const minPrice = calculateMinSafePrice(hpp)
  const hppCents = Math.round(hpp * 100)
  const minCents = Math.floor((hppCents * 102 + 99) / 100)
  const priceCents = Math.round(safePrice * 100)
  const isLoss = priceCents < minCents
  const marginPercent = Number((((safePrice - hpp) / hpp) * 100).toFixed(1))
  return {
    isLoss,
    minPrice,
    marginPercent,
  }
}

export function checkSaleAntiLoss(
  totalHpp: number,
  subtotalSales: number,
  discountAmount: number,
): SaleAntiLossResult {
  const safeSubtotal = Number.isFinite(subtotalSales) ? Math.max(0, subtotalSales) : 0
  const safeDiscount = Number.isFinite(discountAmount) ? Math.max(0, discountAmount) : 0
  const netSales = Math.max(0, safeSubtotal - safeDiscount)
  if (!Number.isFinite(totalHpp) || totalHpp <= 0) {
    return {
      isLoss: false,
      minTotalSales: 0,
      netSales,
      marginPercent: 0,
    }
  }
  const minTotalSales = calculateMinSafePrice(totalHpp)
  const totalHppCents = Math.round(totalHpp * 100)
  const minTotalCents = Math.floor((totalHppCents * 102 + 99) / 100)
  const netSalesCents = Math.round(netSales * 100)
  const isLoss = netSalesCents < minTotalCents
  const marginPercent = Number((((netSales - totalHpp) / totalHpp) * 100).toFixed(1))
  return {
    isLoss,
    minTotalSales,
    netSales,
    marginPercent,
  }
}

export function buildItemAntiLossMessage(minPrice: number, canViewCost: boolean): string {
  if (!canViewCost) return ANTI_LOSS_GENERIC_WARNING
  return `Anti-Rugi: Harga jual di bawah minimal untung 2% (Minimal: Rp ${formatRupiahDot(minPrice)}).`
}

export function buildSaleAntiLossMessage(minTotalSales: number, canViewCost: boolean): string {
  if (!canViewCost) return ANTI_LOSS_GENERIC_WARNING
  return `Anti-Rugi: Total bersih setelah diskon di bawah untung 2% (Minimal: Rp ${formatRupiahDot(minTotalSales)}).`
}
