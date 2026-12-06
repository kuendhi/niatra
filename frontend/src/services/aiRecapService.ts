import { apiRequest } from './api'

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

export interface AiRecapItemDto {
  public_id: string
  recap_date: string
  run_sequence: number
  provider_used?: string | null
  model_used?: string | null
  snapshot_json: Record<string, unknown>
  insights_json: AiRecapInsightsDto
  summary_text?: string | null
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
}

export interface AiRecapListDto {
  items: AiRecapItemDto[]
  total: number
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
  const qs = recapDate ? `?recap_date=${encodeURIComponent(recapDate)}` : ''
  return apiRequest<AiRecapStatusDto>(`/v1/ai-recaps/status${qs}`)
}

export async function generateAiRecap(recapDate?: string): Promise<AiRecapItemDto> {
  return apiRequest<AiRecapItemDto>('/v1/ai-recaps/generate', {
    method: 'POST',
    body: JSON.stringify(recapDate ? { recap_date: recapDate } : {}),
  })
}

export async function listAiRecaps(params?: {
  recap_date?: string
  limit?: number
}): Promise<AiRecapListDto> {
  const search = new URLSearchParams()
  if (params?.recap_date) search.set('recap_date', params.recap_date)
  if (params?.limit) search.set('limit', String(params.limit))
  const qs = search.toString() ? `?${search.toString()}` : ''
  return apiRequest<AiRecapListDto>(`/v1/ai-recaps${qs}`)
}

export async function getAiRecapDetail(publicId: string): Promise<AiRecapItemDto> {
  return apiRequest<AiRecapItemDto>(`/v1/ai-recaps/${encodeURIComponent(publicId)}`)
}
