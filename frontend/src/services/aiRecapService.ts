import { apiRequest } from './api'
import type { SignerInfoDto } from '../types/niatra'
import { isDeviceOffline, isNetworkDisconnectError } from '../utils/androidBridge'
import { readTenantLocalCache, writeTenantLocalCache } from '../utils/localOfflineStore'

export type AiRecapType = 'daily_summary' | 'spending_expansion'

export interface TenantAiConfigDto {
  ai_api_enabled: boolean
  ai_provider?: string | null
  ai_model?: string | null
  has_api_key: boolean
  api_key_masked: string
  is_connected: boolean
  connection_label: string
}

export interface TenantAiConfigUpdatePayload {
  ai_api_enabled: boolean
  ai_provider?: string | null
  ai_model?: string | null
  ai_api_key?: string | null
  clear_api_key?: boolean
}

export interface AiRecapInsightsDto {
  sales_insight: string
  cashflow_insight: string
  receivables_insight: string
  farmer_advice: string
}

export interface SpendingExpansionMetaDto {
  max_safe_spend_amount: string
  cash_bank_balance: string
  monthly_fixed_obligations: string
  total_receivables_debt: string
  safe_reserve_required: string
  stance_code: string
  stance_label: string
  max_safe_spend_reason: string
  spend_decision_stance: string
  safe_shopping_strategy: string
  expansion_analysis: string
}

export interface AiRecapVendorInfoDto {
  name: string
  address?: string | null
  city?: string | null
  phone_wa?: string | null
  email?: string | null
  logo_url?: string | null
}

export interface AiRecapItemDto {
  public_id: string
  recap_date: string
  recap_type: AiRecapType | string
  run_sequence: number
  provider_used?: string | null
  model_used?: string | null
  snapshot_json: Record<string, unknown>
  insights_json: AiRecapInsightsDto
  spending_meta?: SpendingExpansionMetaDto | null
  summary_text?: string | null
  vendor_info?: AiRecapVendorInfoDto | null
  signer_info?: SignerInfoDto | null
  created_at: string
}

export interface AiRecapStatusDto {
  recap_date: string
  is_connected: boolean
  connection_message: string
  ai_provider?: string | null
  ai_model?: string | null
  max_daily_quota: number
  used_today: number
  remaining_quota: number
  can_generate: boolean
  latest_recap?: AiRecapItemDto | null
  latest_daily_recap?: AiRecapItemDto | null
  latest_spending_recap?: AiRecapItemDto | null
  is_cached_offline?: boolean
  cached_at?: number | null
}

export interface AiRecapListDto {
  items: AiRecapItemDto[]
  total: number
  is_cached_offline?: boolean
  cached_at?: number | null
}

export async function getTenantAiConfig(): Promise<TenantAiConfigDto> {
  return apiRequest<TenantAiConfigDto>('/v1/settings/ai-config')
}

export async function saveTenantAiConfig(
  payload: TenantAiConfigUpdatePayload,
): Promise<TenantAiConfigDto> {
  return apiRequest<TenantAiConfigDto>('/v1/settings/ai-config', {
    method: 'PUT',
    body: JSON.stringify(payload),
  })
}

export async function getAiRecapStatus(recapDate?: string): Promise<AiRecapStatusDto> {
  const cacheKey = recapDate ? `ai_recaps_status:${recapDate}` : 'ai_recaps_status'
  const readFallback = (): AiRecapStatusDto | null => {
    const cached = readTenantLocalCache<AiRecapStatusDto>(null, 'cash_summary', cacheKey)
    if (!cached?.data) return null
    return {
      ...cached.data,
      can_generate: false,
      connection_message: 'Mode Offline — analisa AI baru butuh koneksi internet.',
      is_cached_offline: true,
      cached_at: cached.updated_at || Date.now(),
    }
  }

  if (isDeviceOffline()) {
    const fb = readFallback()
    if (fb) return fb
  }

  const qs = recapDate ? `?recap_date=${encodeURIComponent(recapDate)}` : ''
  try {
    const res = await apiRequest<AiRecapStatusDto>(`/v1/ai-recaps/status${qs}`)
    writeTenantLocalCache(null, 'cash_summary', cacheKey, res)
    return { ...res, is_cached_offline: false, cached_at: Date.now() }
  } catch (err) {
    if (isNetworkDisconnectError(err)) {
      const fb = readFallback()
      if (fb) return fb
    }
    throw err
  }
}

export async function generateAiRecap(
  recapType: AiRecapType = 'daily_summary',
  recapDate?: string,
): Promise<AiRecapItemDto> {
  if (isDeviceOffline()) {
    throw new Error(
      'Pembuatan analisa AI baru membutuhkan koneksi internet aktif. Riwayat catatan AI sebelumnya tetap dapat dibuka offline.',
    )
  }
  return apiRequest<AiRecapItemDto>('/v1/ai-recaps/generate', {
    method: 'POST',
    body: JSON.stringify({
      recap_type: recapType,
      ...(recapDate ? { recap_date: recapDate } : {}),
    }),
  })
}

export async function listAiRecaps(params?: {
  recap_date?: string
  recap_type?: AiRecapType | ''
  limit?: number
}): Promise<AiRecapListDto> {
  const cacheKey = `ai_recaps_list:${params?.recap_type || 'all'}:${params?.recap_date || 'all'}`
  const filterFallback = (): AiRecapListDto | null => {
    const exact = readTenantLocalCache<AiRecapListDto>(null, 'cash_summary', cacheKey)
    if (exact?.data) {
      return {
        ...exact.data,
        is_cached_offline: true,
        cached_at: exact.updated_at || Date.now(),
      }
    }
    const base = readTenantLocalCache<AiRecapListDto>(null, 'cash_summary', 'ai_recaps_list:latest')
    if (!base?.data) return null
    const items = base.data.items.filter((item) => {
      if (params?.recap_date && item.recap_date !== params.recap_date) return false
      if (params?.recap_type && item.recap_type !== params.recap_type) return false
      return true
    })
    return {
      items,
      total: items.length,
      is_cached_offline: true,
      cached_at: base.updated_at || Date.now(),
    }
  }

  if (isDeviceOffline()) {
    const fb = filterFallback()
    if (fb) return fb
  }

  const search = new URLSearchParams()
  if (params?.recap_date) search.set('recap_date', params.recap_date)
  if (params?.recap_type) search.set('recap_type', params.recap_type)
  if (params?.limit) search.set('limit', String(params.limit))
  const qs = search.toString() ? `?${search.toString()}` : ''
  try {
    const res = await apiRequest<AiRecapListDto>(`/v1/ai-recaps${qs}`)
    writeTenantLocalCache(null, 'cash_summary', cacheKey, res)
    if (!params?.recap_date && !params?.recap_type) {
      writeTenantLocalCache(null, 'cash_summary', 'ai_recaps_list:latest', res)
    }
    return { ...res, is_cached_offline: false, cached_at: Date.now() }
  } catch (err) {
    if (isNetworkDisconnectError(err)) {
      const fb = filterFallback()
      if (fb) return fb
    }
    throw err
  }
}

export async function getAiRecapDetail(publicId: string): Promise<AiRecapItemDto> {
  const readFallback = (): AiRecapItemDto | null => {
    const exact = readTenantLocalCache<AiRecapItemDto>(null, 'cash_summary', `ai_recap_detail:${publicId}`)
    if (exact?.data) return exact.data
    const list = readTenantLocalCache<AiRecapListDto>(null, 'cash_summary', 'ai_recaps_list:latest')
    return list?.data?.items.find((it) => it.public_id === publicId) ?? null
  }

  if (isDeviceOffline()) {
    const fb = readFallback()
    if (fb) return fb
  }

  try {
    const res = await apiRequest<AiRecapItemDto>(`/v1/ai-recaps/${encodeURIComponent(publicId)}`)
    writeTenantLocalCache(null, 'cash_summary', `ai_recap_detail:${publicId}`, res)
    return res
  } catch (err) {
    if (isNetworkDisconnectError(err)) {
      const fb = readFallback()
      if (fb) return fb
    }
    throw err
  }
}
