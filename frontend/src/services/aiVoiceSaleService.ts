import { apiRequest } from './api'
import type { PosSaleDto } from './posService'

export type VoiceSaleFieldKey =
  | 'customer_name'
  | 'item_name'
  | 'qty'
  | 'unit_hpp'
  | 'unit_price'

export interface VoiceSaleDraftStateDto {
  customer_name: string | null
  item_name: string | null
  qty: string | null
  unit_hpp: string | null
  unit_price: string | null
}

export interface VoiceSaleConversationTurnDto {
  role: 'user' | 'assistant'
  text: string
}

export interface VoiceSaleStatusResponseDto {
  is_connected: boolean
  connection_message: string
  ai_provider: string | null
  ai_model: string | null
  branch_public_id: string | null
  branch_name: string | null
}

export interface VoiceSaleAgentRequestDto {
  utterance: string
  branch_public_id?: string | null
  draft?: VoiceSaleDraftStateDto
  history?: VoiceSaleConversationTurnDto[]
  client_request_id?: string | null
  payment_method?: 'cash' | 'transfer' | 'qris' | 'payment_gateway' | 'tempo'
}

export interface VoiceSaleAgentResponseDto {
  status: 'needs_clarification' | 'saved'
  assistant_message: string
  missing_fields: VoiceSaleFieldKey[]
  missing_field_labels: string[]
  draft: VoiceSaleDraftStateDto
  total_amount: string
  total_hpp: string
  ai_provider_used: string | null
  ai_model_used: string | null
  used_ai_setting: boolean
  sale: PosSaleDto | null
}

export async function getVoiceSaleStatus(
  branchPublicId?: string | null,
): Promise<VoiceSaleStatusResponseDto> {
  const qs = branchPublicId
    ? `?branch_public_id=${encodeURIComponent(branchPublicId)}`
    : ''
  return apiRequest<VoiceSaleStatusResponseDto>(`/v1/wizard/voice-sale/status${qs}`)
}

export async function submitVoiceSaleTurn(
  payload: VoiceSaleAgentRequestDto,
): Promise<VoiceSaleAgentResponseDto> {
  return apiRequest<VoiceSaleAgentResponseDto>('/v1/wizard/voice-sale/turn', {
    method: 'POST',
    body: JSON.stringify(payload),
  })
}
