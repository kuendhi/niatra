import { apiRequest } from './api'
import { notifyMasterItemsMutated } from './masterItemService'
import type { SignerInfoDto } from '../types/niatra'

export type ProposalStatus = 'draft' | 'sent' | 'accepted' | 'archived'
export type ProposalItemType = 'goods' | 'service'
export type ProposalPdfTemplate =
  | 'brosur_ilustrasi'
  | 'kedinasan'
  | 'masyarakat_umum'
  | 'informal'

export const PROPOSAL_STATUS_LABELS: Record<ProposalStatus, string> = {
  draft: 'Draf',
  sent: 'Dikirim',
  accepted: 'Disetujui',
  archived: 'Arsip',
}

export const PROPOSAL_PDF_TEMPLATE_META: Record<
  ProposalPdfTemplate,
  { label: string; badge: string; desc: string }
> = {
  brosur_ilustrasi: {
    label: 'Brosur Ilustrasi Modern',
    badge: 'BROSUR & ILUSTRASI',
    desc: 'Tata letak brosur visual dengan banyak gambar ilustrasi manfaat, alur & komposisi paket.',
  },
  kedinasan: {
    label: 'Kedinasan / Formal',
    badge: 'SURAT PENAWARAN RESMI',
    desc: 'Gaya bahasa baku & struktur resmi (Perihal, Lampiran, Kepada Yth.) untuk instansi/perusahaan.',
  },
  masyarakat_umum: {
    label: 'Masyarakat Umum',
    badge: 'PENAWARAN UNTUK ANDA',
    desc: 'Bahasa ramah, jelas & lugas untuk pembeli harian maupun masyarakat umum.',
  },
  informal: {
    label: 'Informal / Santai',
    badge: 'PENAWARAN RINGKAS',
    desc: 'Gaya bahasa akrab, ringan & langsung ke intinya untuk relasi atau kenalan.',
  },
}

export interface ProposalItemInputPayload {
  item_type: ProposalItemType
  item_name: string
  description?: string | null
  qty: string
  unit: string
  unit_price: string
}

export interface ProposalSavePayload {
  branch_id?: string | null
  title: string
  recipient_name?: string | null
  recipient_company?: string | null
  recipient_whatsapp?: string | null
  proposal_date?: string | null
  valid_until?: string | null
  status: ProposalStatus
  pdf_template?: ProposalPdfTemplate
  why_text?: string | null
  how_text?: string | null
  what_text?: string | null
  illustration_summary?: string | null
  acceptance_reasons: string[]
  closing_notes?: string | null
  mark_ai_generated?: boolean
  items: ProposalItemInputPayload[]
}

export interface ProposalAiGeneratePayload {
  branch_id?: string | null
  title: string
  recipient_name?: string | null
  recipient_company?: string | null
  context_notes?: string | null
  items: ProposalItemInputPayload[]
}

export interface ProposalAiNarrativeResponseDto {
  why_text: string
  how_text: string
  what_text: string
  illustration_summary: string
  acceptance_reasons: string[]
  used_ai_setting: boolean
  ai_provider_used?: string | null
  ai_model_used?: string | null
  notice_message: string
}

export interface ProposalSyncSummaryDto {
  master_created_count: number
  warehouse_registered_count: number
  synced_item_names: string[]
}

export interface ProposalItemDto {
  id: number
  item_type: ProposalItemType
  master_item_public_id?: string | null
  item_name: string
  description?: string | null
  qty: string
  unit: string
  unit_price: string
  subtotal: string
  sync_status?: string | null
}

export interface ProposalResponseDto {
  public_id: string
  branch_id?: string | null
  branch_name?: string | null
  proposal_no: string
  title: string
  recipient_name?: string | null
  recipient_company?: string | null
  recipient_whatsapp?: string | null
  proposal_date: string
  valid_until?: string | null
  status: ProposalStatus
  pdf_template?: ProposalPdfTemplate
  why_text?: string | null
  how_text?: string | null
  what_text?: string | null
  illustration_summary?: string | null
  acceptance_reasons: string[]
  closing_notes?: string | null
  total_amount: string
  ai_generated_at?: string | null
  last_autosaved_at?: string | null
  created_at: string
  items: ProposalItemDto[]
  sync_summary: ProposalSyncSummaryDto
  signer_info?: SignerInfoDto | null
}

export interface ProposalListResponseDto {
  items: ProposalResponseDto[]
  total_count: number
  page: number
  per_page: number
  total_pages: number
}

export async function listProposals(params?: {
  branch_id?: string | null
  q?: string
  status?: ProposalStatus | ''
  page?: number
  per_page?: number
}): Promise<ProposalListResponseDto> {
  const qs = new URLSearchParams()
  if (params?.branch_id) qs.set('branch_id', params.branch_id)
  if (params?.q?.trim()) qs.set('q', params.q.trim())
  if (params?.status) qs.set('status', params.status)
  if (params?.page) qs.set('page', String(params.page))
  if (params?.per_page) qs.set('per_page', String(params.per_page))
  const suffix = qs.toString() ? `?${qs.toString()}` : ''
  return apiRequest<ProposalListResponseDto>(`/api/v1/proposals${suffix}`)
}

export async function getProposalDetail(publicId: string): Promise<ProposalResponseDto> {
  return apiRequest<ProposalResponseDto>(`/api/v1/proposals/${encodeURIComponent(publicId)}`)
}

export async function createProposal(
  payload: ProposalSavePayload,
): Promise<ProposalResponseDto> {
  const res = await apiRequest<ProposalResponseDto>('/api/v1/proposals', {
    method: 'POST',
    body: JSON.stringify(payload),
  })
  if (res.sync_summary?.master_created_count > 0) {
    notifyMasterItemsMutated()
  }
  return res
}

export async function updateProposal(
  publicId: string,
  payload: ProposalSavePayload,
): Promise<ProposalResponseDto> {
  const res = await apiRequest<ProposalResponseDto>(
    `/api/v1/proposals/${encodeURIComponent(publicId)}`,
    {
      method: 'PUT',
      body: JSON.stringify(payload),
    },
  )
  if (res.sync_summary?.master_created_count > 0) {
    notifyMasterItemsMutated()
  }
  return res
}

export async function deleteProposal(publicId: string): Promise<{ message: string }> {
  return apiRequest<{ message: string }>(`/api/v1/proposals/${encodeURIComponent(publicId)}`, {
    method: 'DELETE',
  })
}

export async function generateProposalAiNarrative(
  payload: ProposalAiGeneratePayload,
): Promise<ProposalAiNarrativeResponseDto> {
  return apiRequest<ProposalAiNarrativeResponseDto>('/api/v1/proposals/generate-narrative', {
    method: 'POST',
    body: JSON.stringify(payload),
  })
}
