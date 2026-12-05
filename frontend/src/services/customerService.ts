import { apiRequest } from './api'
import type {
  RecurringInvoiceDto,
  RecurringScheduleDto,
} from './recurringService'

export type CreditLevel = 'recommended' | 'normal' | 'warning' | 'danger' | 'critical'

export interface CustomerDto {
  public_id: string
  branch_id: string
  name: string
  company_name: string | null
  whatsapp: string | null
  phone?: string | null
  email: string | null
  address: string | null
  city: string | null
  notes: string | null
  is_active: boolean
  total_orders?: number
  total_spent?: string
  total_paid?: string
  total_debt?: string
  unpaid_orders_count?: number
  nearest_due_date?: string | null
  max_overdue_days?: number
  days_until_due?: number | null
  credit_status?: string
  credit_badge?: string
  credit_label?: string
  credit_level?: CreditLevel
  is_incomplete?: boolean
  active_recurring_count: number
  unpaid_recurring_total: string
  created_at: string
  updated_at: string
}

export interface CustomerSuggestionDto {
  public_id: string
  name: string
  company_name: string | null
  phone: string | null
  whatsapp: string | null
  address?: string | null
  total_orders?: number
  total_debt?: string
  unpaid_orders_count?: number
  nearest_due_date?: string | null
  max_overdue_days?: number
  days_until_due?: number | null
  credit_status?: string
  credit_badge?: string
  credit_label?: string
  credit_level?: CreditLevel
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
  phone?: string | null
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
  due_date?: string | null
  overdue_days?: number
  payment_status: string
  has_shipping?: boolean
  shipping_provider?: string | null
  shipping_date?: string | null
}

export interface CustomerDetailDto {
  customer: CustomerDto
  summary: {
    total_pos_spent: string
    total_pos_paid?: string
    total_pos_debt?: string
    unpaid_orders_count?: number
    nearest_due_date?: string | null
    max_overdue_days?: number
    days_until_due?: number | null
    credit_status?: string
    credit_badge?: string
    credit_label?: string
    credit_level?: CreditLevel
    pos_transaction_count: number
    active_recurring_count: number
    unpaid_recurring_count: number
    unpaid_recurring_total: string
  }
  recurring_schedules: RecurringScheduleDto[]
  recurring_invoices: RecurringInvoiceDto[]
  pos_sales: CustomerPosSaleHistoryDto[]
  unpaid_pos_sales?: CustomerPosSaleHistoryDto[]
}

const CUSTOMER_CACHE_PREFIX = 'niatra_customers_cache_'
export const CUSTOMERS_UPDATED_EVENT = 'niatra-customers-updated'

function customerCacheKey(): string {
  try {
    const tid = localStorage.getItem('niatra_active_tenant_id') || 'default'
    return `${CUSTOMER_CACHE_PREFIX}${tid}`
  } catch {
    return `${CUSTOMER_CACHE_PREFIX}default`
  }
}

export function readCachedCustomerSuggestions(): CustomerSuggestionDto[] {
  try {
    const raw = localStorage.getItem(customerCacheKey())
    if (!raw) return []
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed) ? (parsed as CustomerSuggestionDto[]) : []
  } catch {
    return []
  }
}

export function writeCachedCustomerSuggestions(items: CustomerSuggestionDto[]): void {
  try {
    localStorage.setItem(customerCacheKey(), JSON.stringify(items))
    window.dispatchEvent(
      new CustomEvent<CustomerSuggestionDto[]>(CUSTOMERS_UPDATED_EVENT, { detail: items }),
    )
  } catch {
    // Abaikan batasan storage
  }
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

export async function getCustomerSuggestions(q?: string): Promise<CustomerSuggestionDto[]> {
  const res = await apiRequest<{ items: CustomerSuggestionDto[] }>(
    `/v1/customers/suggestions${buildQuery({ q: q?.trim() || undefined, limit: 200 })}`,
  )
  const items = Array.isArray(res.items) ? res.items : []
  if (!q?.trim()) {
    writeCachedCustomerSuggestions(items)
  }
  return items
}

export async function refreshCustomerSuggestionsCache(): Promise<CustomerSuggestionDto[]> {
  try {
    return await getCustomerSuggestions()
  } catch {
    return readCachedCustomerSuggestions()
  }
}

export async function getCustomers(params?: {
  q?: string
  search?: string
  incomplete_only?: boolean
  has_debt?: boolean
  overdue_only?: boolean
  recommended_only?: boolean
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
