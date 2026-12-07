import { apiRequest } from './api'
import type {
  AddonPurchaseActionResponse,
  AddonPurchaseConfirmPayload,
  AddonPurchaseCreatePayload,
  AddonPurchaseOrder,
  AddonStoreCatalogResponse,
  BranchItem,
} from '../types/niatra'

export function toExactDecimalString(value: string | number | null | undefined): string {
  if (value === null || value === undefined || value === '') return '0.00'
  const cleaned = String(value).replace(/[^\d.-]/g, '').trim()
  if (!cleaned || cleaned === '-' || cleaned === '.') return '0.00'
  const neg = cleaned.startsWith('-')
  const unsigned = neg ? cleaned.slice(1) : cleaned
  const [intPartRaw, fracPartRaw = ''] = unsigned.split('.')
  const intDigits = intPartRaw.replace(/\D/g, '') || '0'
  const fracDigits = (fracPartRaw.replace(/\D/g, '') + '00').slice(0, 2)
  return `${neg ? '-' : ''}${intDigits}.${fracDigits}`
}

export function sumDecimalStringsToRupiahNumber(values: Array<string | number>): number {
  let totalCents = 0
  for (const val of values) {
    const exact = toExactDecimalString(val)
    const neg = exact.startsWith('-')
    const [wholeStr, fracStr] = (neg ? exact.slice(1) : exact).split('.')
    const cents = parseInt(wholeStr || '0', 10) * 100 + parseInt(fracStr || '0', 10)
    totalCents += neg ? -cents : cents
  }
  return totalCents / 100
}

export async function listOutletBranches(): Promise<BranchItem[]> {
  return apiRequest<BranchItem[]>('/branches')
}

export async function getOutletAddonStore(params?: {
  branchPublicId?: string | null
  includeIrrelevant?: boolean
}): Promise<AddonStoreCatalogResponse> {
  const qs = new URLSearchParams()
  if (params?.branchPublicId) qs.set('branch_public_id', params.branchPublicId)
  if (params?.includeIrrelevant) qs.set('include_irrelevant', 'true')
  const suffix = qs.toString() ? `?${qs.toString()}` : ''
  return apiRequest<AddonStoreCatalogResponse>(`/v1/settings/addons/store${suffix}`)
}

export async function listOutletAddonOrders(
  branchPublicId?: string | null,
): Promise<AddonPurchaseOrder[]> {
  const qs = new URLSearchParams()
  if (branchPublicId) qs.set('branch_public_id', branchPublicId)
  const suffix = qs.toString() ? `?${qs.toString()}` : ''
  return apiRequest<AddonPurchaseOrder[]>(`/v1/settings/addons/orders${suffix}`)
}

export async function purchaseOutletAddon(
  payload: AddonPurchaseCreatePayload,
): Promise<AddonPurchaseActionResponse> {
  return apiRequest<AddonPurchaseActionResponse>('/v1/settings/addons/purchase', {
    method: 'POST',
    body: JSON.stringify({
      ...payload,
      paid_amount:
        payload.paid_amount !== undefined && payload.paid_amount !== null
          ? toExactDecimalString(payload.paid_amount)
          : null,
    }),
  })
}

export async function confirmOutletAddonOrder(
  orderPublicId: string,
  payload: AddonPurchaseConfirmPayload,
): Promise<AddonPurchaseActionResponse> {
  return apiRequest<AddonPurchaseActionResponse>(
    `/v1/settings/addons/orders/${encodeURIComponent(orderPublicId)}/confirm`,
    {
      method: 'POST',
      body: JSON.stringify({
        ...payload,
        paid_amount:
          payload.paid_amount !== undefined && payload.paid_amount !== null
            ? toExactDecimalString(payload.paid_amount)
            : null,
      }),
    },
  )
}
