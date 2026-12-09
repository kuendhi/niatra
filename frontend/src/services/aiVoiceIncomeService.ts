import { apiRequest } from './api'
import {
  matchTenantCustomerByName,
  type VoiceSaleConversationTurnDto,
  type VoiceSaleStatusResponseDto,
} from './aiVoiceSaleService'
import type { OperationalIncomeDto } from './financeService'

export type VoiceIncomeFieldKey = 'payer_name' | 'title' | 'amount'

export interface VoiceIncomeDraftStateDto {
  payer_name: string | null
  customer_public_id?: string | null
  customer_matched?: boolean
  customer_similarity_pct?: number | null
  title: string | null
  amount: string | null
  category_account_code: string
}

export interface VoiceIncomeAgentRequestDto {
  utterance: string
  branch_public_id?: string | null
  draft?: VoiceIncomeDraftStateDto
  history?: VoiceSaleConversationTurnDto[]
  client_request_id?: string | null
  payment_method?: 'cash' | 'transfer' | 'qris' | 'payment_gateway'
}

export interface VoiceIncomeAgentResponseDto {
  status: 'needs_clarification' | 'saved'
  assistant_message: string
  missing_fields: VoiceIncomeFieldKey[]
  missing_field_labels: string[]
  draft: VoiceIncomeDraftStateDto
  ai_provider_used: string | null
  ai_model_used: string | null
  used_ai_setting: boolean
  income: OperationalIncomeDto | null
}

export async function getVoiceIncomeStatus(
  branchPublicId?: string | null,
): Promise<VoiceSaleStatusResponseDto> {
  const qs = branchPublicId
    ? `?branch_public_id=${encodeURIComponent(branchPublicId)}`
    : ''
  return apiRequest<VoiceSaleStatusResponseDto>(`/v1/wizard/voice-income/status${qs}`)
}

export async function submitVoiceIncomeTurn(
  payload: VoiceIncomeAgentRequestDto,
): Promise<VoiceIncomeAgentResponseDto> {
  return apiRequest<VoiceIncomeAgentResponseDto>('/v1/wizard/voice-income/turn', {
    method: 'POST',
    body: JSON.stringify(payload),
  })
}

export function extractSpokenIncomeCustomerPreview(utterance: string): string | null {
  const text = (utterance || '').replace(/\s+/g, ' ').trim()
  if (!text) return null
  const patterns: RegExp[] = [
    /\b(?:pembeli|pelanggan|customer|pembayar|atas\s+nama|dari)\s*(?:nya|adalah|:)?\s*([A-Za-z0-9' ._-]{2,60}?)(?=\s*(?:,|;|\bbayar\b|\bmembayar\b|\btransfer\b|\bkirim\b|\bnominal\b|\bjumlah\b|\bsebesar\b|\bsebanyak\b|\bjasa\b|\bkomisi\b|\blelang\b|\buntuk\b|\buang\b|\brp\b|\d|$))/i,
    /\bnama\s*(?:customer|pelanggan|pembeli|pembayar)?\s*(?:nya|adalah|:)?\s*([A-Za-z0-9' ._-]{2,60}?)(?=\s*(?:,|;|\bbayar\b|\bmembayar\b|\btransfer\b|\bkirim\b|\bnominal\b|\bjumlah\b|\bsebesar\b|\bsebanyak\b|\buntuk\b|\brp\b|\d|$))/i,
    /^\s*(?!catat\b|tolong\b|terima\b|dapat\b|masuk\b|pemasukan\b|uang\b|saya\b|aku\b|admin\b|jasa\b|komisi\b|lelang\b)([A-Za-z][A-Za-z0-9' ._-]{1,50}?)\s+(?:bayar|membayar|transfer|setor|kirim)\b/i,
  ]
  for (const pat of patterns) {
    const m = text.match(pat)
    if (m?.[1]) {
      const cand = m[1].replace(/[ .,:;-]+$/g, '').replace(/^[ .,:;-]+/g, '').trim()
      if (cand && !new Set(['uang', 'kas', 'bank', 'pemasukan', 'modal', 'jasa']).has(cand.toLowerCase())) {
        return cand.slice(0, 120)
      }
    }
  }
  return null
}

export { matchTenantCustomerByName }
