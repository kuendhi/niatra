import { apiRequest } from './api'
import type {
  RecurringInvoiceDto,
  RecurringScheduleDto,
} from './recurringService'

export interface CustomerDto {
  public_id: string
  branch_id: string
  name: string
  company_name: string | null
  whatsapp: string | null
  email: string | null
  address: string | null
  city: string | null
  notes: string | null
  is_active: boolean
  active_recurring_count: number
  unpaid_recurring_total: string
  created_at: string
  updated_at: string
}

export interface CustomerListResponseDto {
  items: CustomerDto[]
  total: number
  page: number
  page_size: number
}

export interface CustomerCreatePayload {
  branch_public_id?: string | null
  name: string
  company_name?: string | null
  whatsapp?: string | null
  email?: string | null
  address?: string | null
  city?: string | null
  notes?: string | null
}

export interface CustomerUpdatePayload extends Partial<CustomerCreatePayload> {
  is_active?: boolean
}

export interface CustomerPosSaleHistoryDto {
  public_id: string
  invoice_number: string
  sale_date: string
  grand_total: string
  paid_amount: string
  remaining_debt: string
  payment_status: string
}

export interface CustomerDetailDto {
  customer: CustomerDto
  summary: {
    total_pos_spent: string
    pos_transaction_count: number
    active_recurring_count: number
    unpaid_recurring_count: number
    unpaid_recurring_total: string
  }
  recurring_schedules: RecurringScheduleDto[]
  recurring_invoices: RecurringInvoiceDto[]
  pos_sales: CustomerPosSaleHistoryDto[]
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

export async function getCustomers(params?: {
  search?: string
  include_inactive?: boolean
  page?: number
  page_size?: number
}): Promise<CustomerListResponseDto> {
  return apiRequest<CustomerListResponseDto>(`/v1/customers${buildQuery(params || {})}`)
}

export async function getCustomerDetail(publicId: string): Promise<CustomerDetailDto> {
  return apiRequest<CustomerDetailDto>(`/v1/customers/${encodeURIComponent(publicId)}`)
}

export async function createCustomer(payload: CustomerCreatePayload): Promise<CustomerDto> {
  return apiRequest<CustomerDto>('/v1/customers', {
    method: 'POST',
    body: JSON.stringify(payload),
  })
}

export async function updateCustomer(
  publicId: string,
  payload: CustomerUpdatePayload,
): Promise<CustomerDto> {
  return apiRequest<CustomerDto>(`/v1/customers/${encodeURIComponent(publicId)}`, {
    method: 'PUT',
    body: JSON.stringify(payload),
  })
}

export async function deleteCustomer(
  publicId: string,
): Promise<{ message: string; soft_deactivated: boolean }> {
  return apiRequest<{ message: string; soft_deactivated: boolean }>(
    `/v1/customers/${encodeURIComponent(publicId)}`,
    { method: 'DELETE' },
  )
}
