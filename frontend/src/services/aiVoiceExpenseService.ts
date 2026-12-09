import { apiRequest } from './api'
import {
  matchTenantCustomerByName,
  type VoiceSaleConversationTurnDto,
  type VoiceSaleStatusResponseDto,
} from './aiVoiceSaleService'
import { EXPENSE_CATEGORY_OPTIONS, type OperationalExpenseDto } from './financeService'

export type VoiceExpenseFieldKey =
  | 'title'
  | 'amount'
  | 'category_account_code'
  | 'recipient_name'

export interface VoiceExpenseDraftStateDto {
  title: string | null
  amount: string | null
  category_account_code: string
  expense_date?: string | null
  recipient_name?: string | null
  recipient_public_id?: string | null
  recipient_matched?: boolean
  recipient_similarity_pct?: number | null
  notes?: string | null
}

export interface VoiceExpenseAgentRequestDto {
  utterance: string
  branch_public_id?: string | null
  draft?: VoiceExpenseDraftStateDto
  history?: VoiceSaleConversationTurnDto[]
  client_request_id?: string | null
  payment_method?: 'cash' | 'transfer' | 'qris' | 'payment_gateway'
}

export interface VoiceExpenseAgentResponseDto {
  status: 'needs_clarification' | 'saved'
  assistant_message: string
  missing_fields: VoiceExpenseFieldKey[]
  missing_field_labels: string[]
  draft: VoiceExpenseDraftStateDto
  ai_provider_used: string | null
  ai_model_used: string | null
  used_ai_setting: boolean
  expense: OperationalExpenseDto | null
}

export async function getVoiceExpenseStatus(
  branchPublicId?: string | null,
): Promise<VoiceSaleStatusResponseDto> {
  const qs = branchPublicId
    ? `?branch_public_id=${encodeURIComponent(branchPublicId)}`
    : ''
  return apiRequest<VoiceSaleStatusResponseDto>(`/v1/wizard/voice-expense/status${qs}`)
}

export async function submitVoiceExpenseTurn(
  payload: VoiceExpenseAgentRequestDto,
): Promise<VoiceExpenseAgentResponseDto> {
  return apiRequest<VoiceExpenseAgentResponseDto>('/v1/wizard/voice-expense/turn', {
    method: 'POST',
    body: JSON.stringify(payload),
  })
}

export function expenseCategoryShortLabel(code?: string | null): string {
  const hit = EXPENSE_CATEGORY_OPTIONS.find((opt) => opt.code === code)
  return hit ? hit.shortLabel : 'Operasional Umum'
}

export function extractSpokenExpenseRecipientPreview(utterance: string): string | null {
  const text = (utterance || '').replace(/\s+/g, ' ').trim()
  if (!text) return null
  const patterns: RegExp[] = [
    /\b(?:kepada|penerima|vendor|toko|supplier|sales|ke)\s*(?:nya|adalah|:)?\s*([A-Za-z0-9' ._-]{2,60}?)(?=\s*(?:,|;|\bnominal\b|\bjumlah\b|\bsebesar\b|\bsebanyak\b|\bharga\b|\brp\b|\d|$))/i,
    /\b(?:bayar|gaji|upah)\s+(?:pak|bu|mas|mbak|cak|ning)\s+([A-Za-z0-9' ._-]{2,50}?)(?=\s*(?:,|;|\bnominal\b|\bjumlah\b|\bsebesar\b|\brp\b|\d|$))/i,
  ]
  for (const pat of patterns) {
    const m = text.match(pat)
    if (m?.[1]) {
      const cand = m[1].replace(/[ .,:;-]+$/g, '').replace(/^[ .,:;-]+/g, '').trim()
      if (cand && !new Set(['kas', 'usaha', 'kolam', 'rp', 'uang', 'toko']).has(cand.toLowerCase())) {
        return cand.slice(0, 120)
      }
    }
  }
  return null
}

export { matchTenantCustomerByName }
