import { apiRequest } from './api'
import {
  matchTenantCustomerByName,
  type VoiceSaleConversationTurnDto,
  type VoiceSaleStatusResponseDto,
} from './aiVoiceSaleService'
import type {
  BillingMode,
  CustomerInvoiceDto,
  InvoiceItemType,
  InvoicePaymentMethod,
  RecurringFrequency,
} from './invoiceService'

export type VoiceQuickReceiptFieldKey =
  | 'customer_name'
  | 'item_name'
  | 'qty'
  | 'unit_price'

export interface VoiceQuickReceiptDraftStateDto {
  customer_name: string | null
  customer_public_id?: string | null
  customer_matched?: boolean
  customer_similarity_pct?: number | null
  customer_whatsapp?: string | null
  billing_mode: BillingMode
  recurring_frequency?: RecurringFrequency | null
  due_date?: string | null
  item_name: string | null
  item_type: InvoiceItemType
  qty: string | null
  unit: string
  unit_price: string | null
  initial_paid_amount: string
  is_fully_paid: boolean
  payment_method: InvoicePaymentMethod
  notes?: string | null
}

export interface VoiceQuickReceiptAgentRequestDto {
  utterance: string
  branch_public_id?: string | null
  draft?: VoiceQuickReceiptDraftStateDto
  history?: VoiceSaleConversationTurnDto[]
  client_request_id?: string | null
}

export interface VoiceQuickReceiptAgentResponseDto {
  status: 'needs_clarification' | 'saved'
  assistant_message: string
  missing_fields: VoiceQuickReceiptFieldKey[]
  missing_field_labels: string[]
  draft: VoiceQuickReceiptDraftStateDto
  total_amount: string
  ai_provider_used: string | null
  ai_model_used: string | null
  used_ai_setting: boolean
  invoice: CustomerInvoiceDto | null
}

export async function getVoiceQuickReceiptStatus(
  branchPublicId?: string | null,
): Promise<VoiceSaleStatusResponseDto> {
  const qs = branchPublicId
    ? `?branch_public_id=${encodeURIComponent(branchPublicId)}`
    : ''
  return apiRequest<VoiceSaleStatusResponseDto>(`/v1/wizard/voice-quick-receipt/status${qs}`)
}

export async function submitVoiceQuickReceiptTurn(
  payload: VoiceQuickReceiptAgentRequestDto,
): Promise<VoiceQuickReceiptAgentResponseDto> {
  return apiRequest<VoiceQuickReceiptAgentResponseDto>(
    '/v1/wizard/voice-quick-receipt/turn',
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
  )
}

export function extractSpokenQuickReceiptCustomerPreview(utterance: string): string | null {
  const text = (utterance || '').replace(/\s+/g, ' ').trim()
  if (!text) return null
  const patterns: RegExp[] = [
    /\b(?:pelanggan|pembeli|customer|atas\s+nama|untuk)\s*(?:nya|adalah|:)?\s*([A-Za-z0-9' ._-]{2,60}?)(?=\s*(?:,|;|\btagih\b|\bbuat\b|\bkuitansi\b|\bbeli\b|\bitem\b|\buraian\b|\bjasa\b|\bsewa\b|\bjumlah\b|\bqty\b|\bharga\b|\bnominal\b|\bsebesar\b|\bdp\b|\brp\b|\d|$))/i,
    /\bnama\s*(?:pelanggan|pembeli|customer)?\s*(?:nya|adalah|:)?\s*([A-Za-z0-9' ._-]{2,60}?)(?=\s*(?:,|;|\bitem\b|\buraian\b|\bjumlah\b|\bharga\b|\bnominal\b|\brp\b|\d|$))/i,
    /^\s*(?!buat\b|catat\b|tolong\b|kuitansi\b|tagihan\b|jasa\b|sewa\b|item\b|saya\b)([A-Za-z][A-Za-z0-9' ._-]{1,50}?)\s+(?:tagihan|kuitansi|beli|order|sewa)\b/i,
  ]
  for (const pat of patterns) {
    const m = text.match(pat)
    if (m?.[1]) {
      const cand = m[1].replace(/[ .,:;-]+$/g, '').replace(/^[ .,:;-]+/g, '').trim()
      if (cand && !new Set(['kuitansi', 'tagihan', 'item', 'uang', 'lunas', 'rutin']).has(cand.toLowerCase())) {
        return cand.slice(0, 120)
      }
    }
  }
  return null
}

export { matchTenantCustomerByName }
