import { apiRequest } from './api'
import type { SignerInfoDto } from '../types/niatra'
import type { CustomerDto } from './customerService'
import type { CashPaymentMethod } from './financeService'
import { generateClientRequestId } from './posService'

export type RecurringScheduleType = 'income' | 'expense'
export type BillingCycle = 'weekly' | 'monthly' | 'quarterly' | 'yearly'
export type RecurringInvoiceStatus = 'unpaid' | 'paid' | 'cancelled'

export interface RecurringScheduleDto {
  public_id: string
  branch_id: string
  schedule_type: RecurringScheduleType
  customer_public_id: string | null
  customer_name: string | null
  counterparty_name: string | null
  title: string
  description: string | null
  category_account_code: string
  category_name: string | null
  amount: string
  apply_tax_if_pkp: boolean
  billing_cycle: BillingCycle
  billing_day: number
  due_days: number
  start_date: string
  next_run_date: string
  last_run_date: string | null
  is_active: boolean
  created_at: string
}

export interface RecurringScheduleListResponseDto {
  items: RecurringScheduleDto[]
  unpaid_summary: {
    unpaid_income_count: number
    unpaid_income_total: string
    unpaid_expense_count: number
    unpaid_expense_total: string
    newly_generated_count: number
  }
}

export interface RecurringScheduleCreatePayload {
  branch_public_id?: string | null
  schedule_type: RecurringScheduleType
  customer_public_id?: string | null
  counterparty_name?: string | null
  title: string
  description?: string | null
  category_account_code: string
  amount: string
  apply_tax_if_pkp?: boolean
  billing_cycle: BillingCycle
  billing_day: number
  due_days: number
  start_date?: string | null
  next_run_date?: string | null
}

export interface RecurringScheduleUpdatePayload {
  customer_public_id?: string | null
  counterparty_name?: string | null
  title?: string
  description?: string | null
  category_account_code?: string
  amount?: string
  apply_tax_if_pkp?: boolean
  billing_cycle?: BillingCycle
  billing_day?: number
  due_days?: number
  next_run_date?: string
  is_active?: boolean
}

export interface RecurringInvoiceDto {
  public_id: string
  branch_id: string
  schedule_public_id: string
  customer_public_id: string | null
  invoice_type: RecurringScheduleType
  invoice_number: string
  period_key: string
  period_label: string
  counterparty_name: string
  title: string
  description: string | null
  category_account_code: string
  category_name: string | null
  issue_date: string
  due_date: string
  subtotal_amount: string
  is_pkp_applied: boolean
  tax_percent: string
  tax_amount: string
  grand_total: string
  status: RecurringInvoiceStatus
  paid_at: string | null
  payment_method: CashPaymentMethod | null
  payment_account_id: number | null
  payment_notes: string | null
  attachment_url?: string | null
  created_at: string
}

export interface RecurringInvoiceListResponseDto {
  items: RecurringInvoiceDto[]
  total_unpaid: string
  total_paid: string
  total_count: number
}

export interface DocumentCompanyInfoDto {
  farm_name: string
  logo_url: string | null
  address: string | null
  city: string | null
  whatsapp: string | null
  npwp_number: string | null
  is_pkp: boolean
  receipt_header_note: string | null
  receipt_footer_note: string | null
}

export interface DocumentPaymentAccountDto {
  public_id: string
  bank_name: string
  account_number: string
  account_holder: string
}

export interface RecurringInvoiceDocumentDto {
  invoice: RecurringInvoiceDto
  company: DocumentCompanyInfoDto
  customer: CustomerDto | null
  payment_accounts: DocumentPaymentAccountDto[]
  signer_info?: SignerInfoDto | null
}

export interface RecurringInvoicePayPayload {
  client_request_id?: string
  payment_date?: string | null
  payment_method: CashPaymentMethod
  payment_account_public_id?: string | null
  payment_notes?: string | null
  attachment_url?: string | null
}

function buildQuery(params: Record<string, string | number | boolean | undefined | null>): string {
  const qs = new URLSearchParams()
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== null && v !== '') {
      qs.set(k, String(v))
    }
  }
  const str = qs.toString()
  return str ? `?${str}` : ''
}

export function billingCycleLabel(cycle: BillingCycle | string): string {
  switch (cycle) {
    case 'weekly':
      return 'Mingguan'
    case 'quarterly':
      return 'Kuartalan (3 Bln)'
    case 'yearly':
      return 'Tahunan'
    default:
      return 'Bulanan'
  }
}

export async function getRecurringSchedules(
  scheduleType?: RecurringScheduleType,
  params?: { include_inactive?: boolean; customer_public_id?: string },
): Promise<RecurringScheduleListResponseDto> {
  return apiRequest<RecurringScheduleListResponseDto>(
    `/v1/finance/recurring${buildQuery({
      schedule_type: scheduleType,
      include_inactive: params?.include_inactive,
      customer_public_id: params?.customer_public_id,
    })}`,
  )
}

export async function createRecurringSchedule(
  payload: RecurringScheduleCreatePayload,
): Promise<RecurringScheduleDto> {
  return apiRequest<RecurringScheduleDto>('/v1/finance/recurring', {
    method: 'POST',
    body: JSON.stringify(payload),
  })
}

export async function updateRecurringSchedule(
  publicId: string,
  payload: RecurringScheduleUpdatePayload,
): Promise<RecurringScheduleDto> {
  return apiRequest<RecurringScheduleDto>(
    `/v1/finance/recurring/${encodeURIComponent(publicId)}`,
    {
      method: 'PUT',
      body: JSON.stringify(payload),
    },
  )
}

export async function toggleRecurringSchedule(
  publicId: string,
): Promise<RecurringScheduleDto> {
  return apiRequest<RecurringScheduleDto>(
    `/v1/finance/recurring/${encodeURIComponent(publicId)}/toggle`,
    { method: 'PATCH' },
  )
}

export async function generateRecurringNow(publicId: string): Promise<RecurringInvoiceDto> {
  return apiRequest<RecurringInvoiceDto>(
    `/v1/finance/recurring/${encodeURIComponent(publicId)}/generate-now`,
    { method: 'POST' },
  )
}

export async function getRecurringInvoices(params?: {
  invoice_type?: RecurringScheduleType
  status?: RecurringInvoiceStatus
  customer_public_id?: string
  start_date?: string
  end_date?: string
}): Promise<RecurringInvoiceListResponseDto> {
  return apiRequest<RecurringInvoiceListResponseDto>(
    `/v1/finance/recurring-invoices${buildQuery(params || {})}`,
  )
}

export async function getRecurringInvoiceDetail(
  publicId: string,
): Promise<RecurringInvoiceDocumentDto> {
  return apiRequest<RecurringInvoiceDocumentDto>(
    `/v1/finance/recurring-invoices/${encodeURIComponent(publicId)}`,
  )
}

export async function payRecurringInvoice(
  publicId: string,
  payload: RecurringInvoicePayPayload,
): Promise<RecurringInvoiceDto> {
  const clientRequestId = payload.client_request_id || generateClientRequestId()
  return apiRequest<RecurringInvoiceDto>(
    `/v1/finance/recurring-invoices/${encodeURIComponent(publicId)}/pay`,
    {
      method: 'POST',
      body: JSON.stringify({
        ...payload,
        client_request_id: clientRequestId,
      }),
    },
  )
}
