import { apiRequest } from './api'
import type { CustomerSuggestionDto } from './customerService'
import type { PosSaleDto } from './posService'

export type VoiceSaleFieldKey =
  | 'customer_name'
  | 'item_name'
  | 'qty'
  | 'unit_hpp'
  | 'unit_price'

export interface VoiceSaleDraftStateDto {
  customer_name: string | null
  customer_public_id?: string | null
  customer_matched?: boolean
  customer_similarity_pct?: number | null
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

const HONORIFIC_WORDS = new Set([
  'pak',
  'bapak',
  'bp',
  'bpk',
  'bu',
  'ibu',
  'mas',
  'mbak',
  'mba',
  'cak',
  'ning',
  'om',
  'tante',
  'bang',
  'abang',
  'kak',
  'kakak',
  'koh',
  'ko',
  'ci',
  'cik',
  'h',
  'hj',
  'dr',
  'drs',
  'ir',
])

const GENERIC_WALKIN_NAMES = new Set([
  'walk-in customer',
  'walk in customer',
  'walk-in',
  'walk in',
  'pelanggan umum',
  'pembeli umum',
  'umum',
  'guest',
  'tunai',
  'cash',
])

function normalizeNamePair(raw: string): { full: string; core: string } {
  const cleaned = (raw || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
  const tokens = cleaned.split(/\s+/).filter(Boolean)
  if (tokens.length === 0) return { full: '', core: '' }
  const full = tokens.join(' ')
  const coreTokens = tokens.filter((t) => !HONORIFIC_WORDS.has(t))
  const finalCore = (coreTokens.length > 0 ? coreTokens : tokens).join(' ')
  return { full, core: finalCore }
}

function levenshteinSimilarityRatio(a: string, b: string): number {
  if (!a || !b) return 0
  if (a === b) return 1
  const m = a.length
  const n = b.length
  const dp: number[] = Array.from({ length: n + 1 }, (_, j) => j)
  for (let i = 1; i <= m; i += 1) {
    let prev = dp[0]
    dp[0] = i
    for (let j = 1; j <= n; j += 1) {
      const temp = dp[j]
      if (a[i - 1] === b[j - 1]) {
        dp[j] = prev
      } else {
        dp[j] = 1 + Math.min(prev, dp[j], dp[j - 1])
      }
      prev = temp
    }
  }
  const dist = dp[n]
  return 1 - dist / Math.max(m, n)
}

export function computeCustomerSimilarity(spoken: string, candidate: string): number {
  const q = normalizeNamePair(spoken)
  const c = normalizeNamePair(candidate)
  if (!q.core || !c.core) return 0
  if (q.full === c.full || q.core === c.core) return 1
  if (q.core.length < 3 || c.core.length < 3) return 0

  const rFull = levenshteinSimilarityRatio(q.full, c.full)
  const rCore = levenshteinSimilarityRatio(q.core, c.core)
  const qSorted = q.core.split(' ').sort().join(' ')
  const cSorted = c.core.split(' ').sort().join(' ')
  const rSorted = levenshteinSimilarityRatio(qSorted, cSorted)
  return Math.max(rFull, rCore, rSorted)
}

export function extractSpokenCustomerPreview(utterance: string): string | null {
  const text = (utterance || '').replace(/\s+/g, ' ').trim()
  if (!text) return null
  const patterns: RegExp[] = [
    /\b(?:pembeli|pelanggan|customer|atas nama|untuk(?:\s+pembeli)?|ke)\s*(?:nya|adalah|:)?\s*([A-Za-z0-9' ._-]{2,60}?)(?=\s*(?:,|;|\bbeli\b|\bmembeli\b|\bitem\b|\bproduk\b|\bbarang\b|\bjumlah\b|\bqty\b|\bhpp\b|\bmodal\b|\bharga\b|$))/i,
    /\bnama\s*(?:pembeli|pelanggan)?\s*(?:nya|adalah|:)?\s*([A-Za-z0-9' ._-]{2,60}?)(?=\s*(?:,|;|\bbeli\b|\bmembeli\b|\bitem\b|\bproduk\b|\bbarang\b|\bjumlah\b|\bqty\b|\bhpp\b|\bmodal\b|\bharga\b|$))/i,
    /^\s*(?!catat\b|tolong\b|penjualan\b|jual\b|terjual\b|saya\b|aku\b|admin\b)([A-Za-z][A-Za-z0-9' ._-]{1,50}?)\s+(?:beli|membeli|ambil|order|pesan)\b/i,
  ]
  for (const pat of patterns) {
    const m = text.match(pat)
    if (m?.[1]) {
      const cand = m[1].replace(/[ .,:;-]+$/g, '').replace(/^[ .,:;-]+/g, '').trim()
      if (cand && !new Set(['item', 'produk', 'barang']).has(cand.toLowerCase())) {
        return cand.slice(0, 120)
      }
    }
  }
  return null
}

export function matchTenantCustomerByName(
  spokenCustomer: string | null | undefined,
  customers: CustomerSuggestionDto[],
  threshold = 0.8,
): {
  customerName: string
  customerPublicId: string | null
  matched: boolean
  similarityPct: number | null
} {
  const clean = (spokenCustomer || '').replace(/\s+/g, ' ').trim().slice(0, 120)
  if (!clean || GENERIC_WALKIN_NAMES.has(clean.toLowerCase())) {
    return {
      customerName: 'Walk-in Customer',
      customerPublicId: null,
      matched: false,
      similarityPct: null,
    }
  }

  let bestCust: CustomerSuggestionDto | null = null
  let bestScore = 0
  for (const cust of customers) {
    let score = computeCustomerSimilarity(clean, cust.name)
    if (cust.company_name) {
      const compScore = computeCustomerSimilarity(clean, cust.company_name)
      if (compScore > score) score = compScore
    }
    if (score >= threshold && score > bestScore) {
      bestScore = score
      bestCust = cust
    }
  }

  if (bestCust) {
    return {
      customerName: bestCust.name,
      customerPublicId: bestCust.public_id,
      matched: true,
      similarityPct: Math.min(100, Math.max(80, Math.round(bestScore * 100))),
    }
  }

  return {
    customerName: clean,
    customerPublicId: null,
    matched: false,
    similarityPct: null,
  }
}
