import { apiRequest } from './api'
import {
  enqueueAndroidOfflineAction,
  isDeviceOffline,
  isNetworkDisconnectError,
} from '../utils/androidBridge'
import { readTenantLocalCache, writeTenantLocalCache } from '../utils/localOfflineStore'
import type { SignerInfoDto } from '../types/niatra'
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
  offline_queued?: boolean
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
  is_cached_offline?: boolean
  cached_at?: number | null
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
  client_request_id?: string | null
}

export interface CustomerUpdatePayload extends Partial<CustomerCreatePayload> {
  is_active?: boolean
}

export interface CustomerPosSaleItemDto {
  id: number
  item_name: string
  qty: number
  unit: string
  unit_price: string
  subtotal: string
  subtotal_price: string
  attachment_url?: string | null
}

export interface CustomerPosVendorInfoDto {
  name: string
  address: string | null
  phone: string | null
  whatsapp: string | null
  logo_url: string | null
}

export interface CustomerPosSaleHistoryDto {
  public_id: string
  invoice_number: string
  invoice_no?: string
  sale_date: string
  transaction_date?: string
  payment_method?: string
  payment_status: string
  subtotal_amount?: string
  discount_amount?: string
  shipping_cost?: string
  packing_cost?: string
  shipping_payer?: 'buyer' | 'vendor'
  packing_payer?: 'buyer' | 'vendor'
  is_pkp_applied?: boolean
  tax_percent?: string
  tax_amount?: string
  grand_total: string
  paid_amount: string
  remaining_debt: string
  due_date?: string | null
  overdue_days?: number
  notes?: string | null
  attachment_url?: string | null
  has_shipping?: boolean
  shipping_provider?: string | null
  shipping_date?: string | null
  estimated_arrival_date?: string | null
  estimated_shipping_days?: number | null
  shipping_recipient_name?: string | null
  shipping_recipient_phone?: string | null
  shipping_address?: string | null
  shipping_receipt_url?: string | null
  items?: CustomerPosSaleItemDto[]
  vendor_info?: CustomerPosVendorInfoDto | null
  signer_info?: SignerInfoDto | null
}

export interface CustomerInvoicePaymentBriefDto {
  public_id: string
  paid_at: string
  amount: string
  payment_method: string
  payment_method_label?: string | null
  notes?: string | null
  attachment_url?: string | null
}

export interface CustomerInvoiceHistoryDto {
  public_id: string
  invoice_no: string
  invoice_date: string
  due_date?: string | null
  billing_mode: string
  status: string
  total_amount: string
  paid_amount: string
  remaining_amount: string
  overpaid_amount?: string
  last_payment_method?: string | null
  notes?: string | null
  items_summary?: string[]
  payments?: CustomerInvoicePaymentBriefDto[]
}

export interface CustomerOperationalIncomeDto {
  public_id: string
  income_date: string
  category_account_code: string
  category_name?: string | null
  title: string
  amount: string
  payment_method: string
  notes?: string | null
  attachment_url?: string | null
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
    customer_invoice_count?: number
    unpaid_customer_invoice_count?: number
    unpaid_customer_invoice_total?: string
    operational_income_count?: number
    operational_income_total?: string
  }
  recurring_schedules: RecurringScheduleDto[]
  recurring_invoices: RecurringInvoiceDto[]
  pos_sales: CustomerPosSaleHistoryDto[]
  unpaid_pos_sales?: CustomerPosSaleHistoryDto[]
  customer_invoices?: CustomerInvoiceHistoryDto[]
  operational_incomes?: CustomerOperationalIncomeDto[]
  is_cached_offline?: boolean
  cached_at?: number | null
}

export interface ReceivablesKolBreakdownItem {
  code: string
  label: string
  customers_count: number
  total_debt: string
}

export interface ReceivableBranchOptionDto {
  public_id: string
  name: string
  is_main: boolean
}

export interface CustomerReceivablesGlobalFinancialsDto {
  branch_public_id?: string | null
  scope_label: string
  global_sak_receivables_balance: string
  global_sak_cash_bank_balance: string
  global_total_receivables: string
  global_total_collected: string
  global_revenue_all_time: string
  pos_unpaid_total: string
  customer_invoice_unpaid_total: string
  recurring_unpaid_total: string
  walkin_unpaid_total: string
  walkin_unpaid_count: number
}

export interface CustomerReceivablesSummary {
  paid_customers_count: number
  paid_total_value: string
  unpaid_customers_count: number
  unpaid_total_value: string
  overdue_customers_count: number
  overdue_total_value: string
  kol_breakdown: ReceivablesKolBreakdownItem[]
  global_financials?: CustomerReceivablesGlobalFinancialsDto | null
  available_branches?: ReceivableBranchOptionDto[]
}

export interface CustomerReceivableInvoiceItemSummaryDto {
  item_name: string
  qty: number
  unit: string
  subtotal: string
}

export interface CustomerReceivableInvoiceItemDto {
  public_id: string
  invoice_no: string
  source_type?: 'pos_sale' | 'customer_invoice' | 'recurring_income' | string
  transaction_date: string
  due_date: string | null
  overdue_days: number
  grand_total: string
  paid_amount: string
  remaining_debt: string
  items_summary: CustomerReceivableInvoiceItemSummaryDto[]
}

export interface CustomerReceivableDetailRowDto {
  customer_public_id: string
  name: string
  company_name: string | null
  phone: string | null
  address: string | null
  total_orders?: number
  total_debt: string
  total_spent: string
  total_paid: string
  nearest_due_date: string | null
  max_overdue_days: number
  days_until_due: number | null
  collectibility_code: string
  collectibility_label: string
  collectibility_badge: string
  collectibility_level: CreditLevel
  unpaid_invoices: CustomerReceivableInvoiceItemDto[]
}

export interface CustomerReceivablesResponseDto {
  summary: CustomerReceivablesSummary
  vendor_info?: CustomerPosVendorInfoDto | null
  signer_info?: SignerInfoDto | null
  items: CustomerReceivableDetailRowDto[]
  total: number
  page?: number
  page_size?: number
  total_pages?: number
  is_cached_offline?: boolean
  cached_at?: number | null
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

function makeCustomerClientRequestId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID()
  }
  return `cust-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`
}

export function readCachedCustomerList(): { data: CustomerListResponseDto; updated_at: number } | null {
  return readTenantLocalCache<CustomerListResponseDto>(null, 'customers_kol', 'list_default')
}

export function writeCachedCustomerList(data: CustomerListResponseDto): void {
  writeTenantLocalCache(null, 'customers_kol', 'list_default', data)
}

export function readCachedCustomerDetail(
  publicId: string,
): { data: CustomerDetailDto; updated_at: number } | null {
  if (!publicId) return null
  return readTenantLocalCache<CustomerDetailDto>(null, 'customers_kol', `detail:${publicId}`)
}

export function writeCachedCustomerDetail(publicId: string, data: CustomerDetailDto): void {
  if (!publicId) return
  writeTenantLocalCache(null, 'customers_kol', `detail:${publicId}`, data)
}

export function readCachedCustomerReceivables(): {
  data: CustomerReceivablesResponseDto
  updated_at: number
} | null {
  return readTenantLocalCache<CustomerReceivablesResponseDto>(
    null,
    'customers_kol',
    'receivables_default',
  )
}

function buildFallbackCustomerDetail(customer: CustomerDto): CustomerDetailDto {
  return {
    customer,
    summary: {
      total_pos_spent: customer.total_spent || '0.00',
      total_pos_paid: customer.total_paid || '0.00',
      total_pos_debt: customer.total_debt || '0.00',
      unpaid_orders_count: customer.unpaid_orders_count || 0,
      nearest_due_date: customer.nearest_due_date ?? null,
      max_overdue_days: customer.max_overdue_days || 0,
      days_until_due: customer.days_until_due ?? null,
      credit_status: customer.credit_status || 'NEW',
      credit_badge: customer.credit_badge || 'Pelanggan Baru',
      credit_label: customer.credit_label || 'PELANGGAN BARU',
      credit_level: customer.credit_level || 'normal',
      pos_transaction_count: customer.total_orders || 0,
      active_recurring_count: customer.active_recurring_count || 0,
      unpaid_recurring_count: 0,
      unpaid_recurring_total: customer.unpaid_recurring_total || '0.00',
    },
    recurring_schedules: [],
    recurring_invoices: [],
    pos_sales: [],
    unpaid_pos_sales: [],
    customer_invoices: [],
    operational_incomes: [],
    is_cached_offline: true,
    cached_at: Date.now(),
  }
}

function upsertCustomerIntoLocalCaches(customer: CustomerDto): void {
  const existingList = readCachedCustomerList()?.data
  if (existingList) {
    const nextItems = existingList.items.some((c) => c.public_id === customer.public_id)
      ? existingList.items.map((c) => (c.public_id === customer.public_id ? { ...c, ...customer } : c))
      : [customer, ...existingList.items]
    writeCachedCustomerList({
      ...existingList,
      items: nextItems,
      total: Math.max(existingList.total, nextItems.length),
    })
  } else {
    writeCachedCustomerList({
      items: [customer],
      total: 1,
      page: 1,
      page_size: 100,
    })
  }

  const existingDetail = readCachedCustomerDetail(customer.public_id)?.data
  if (existingDetail) {
    writeCachedCustomerDetail(customer.public_id, {
      ...existingDetail,
      customer: { ...existingDetail.customer, ...customer },
    })
  } else {
    writeCachedCustomerDetail(customer.public_id, buildFallbackCustomerDetail(customer))
  }

  const existingSuggestions = readCachedCustomerSuggestions()
  const mappedSuggestion: CustomerSuggestionDto = {
    public_id: customer.public_id,
    name: customer.name,
    company_name: customer.company_name,
    phone: customer.whatsapp || customer.phone || null,
    whatsapp: customer.whatsapp || customer.phone || null,
    address: customer.address || null,
    total_orders: customer.total_orders ?? 0,
    total_debt: customer.total_debt ?? '0.00',
    unpaid_orders_count: customer.unpaid_orders_count ?? 0,
    nearest_due_date: customer.nearest_due_date ?? null,
    max_overdue_days: customer.max_overdue_days ?? 0,
    days_until_due: customer.days_until_due ?? null,
    credit_status: customer.credit_status ?? 'NEW',
    credit_badge: customer.credit_badge ?? 'Pelanggan Baru',
    credit_label: customer.credit_label ?? 'PELANGGAN BARU',
    credit_level: customer.credit_level ?? 'normal',
  }
  const nextSuggestions = existingSuggestions.some((s) => s.public_id === customer.public_id)
    ? existingSuggestions.map((s) => (s.public_id === customer.public_id ? { ...s, ...mappedSuggestion } : s))
    : [mappedSuggestion, ...existingSuggestions]
  writeCachedCustomerSuggestions(nextSuggestions)
}

export async function getCustomerSuggestions(q?: string): Promise<CustomerSuggestionDto[]> {
  const filterCached = (): CustomerSuggestionDto[] => {
    const cached = readCachedCustomerSuggestions()
    const kw = (q || '').trim().toLowerCase()
    if (!kw) return cached
    return cached.filter((item) =>
      `${item.name} ${item.company_name || ''} ${item.whatsapp || ''} ${item.phone || ''}`
        .toLowerCase()
        .includes(kw),
    )
  }

  if (isDeviceOffline()) {
    return filterCached()
  }

  try {
    const res = await apiRequest<{ items: CustomerSuggestionDto[] }>(
      `/v1/customers/suggestions${buildQuery({ q: q?.trim() || undefined, limit: 200 })}`,
    )
    const items = Array.isArray(res.items) ? res.items : []
    if (!q?.trim()) {
      writeCachedCustomerSuggestions(items)
    }
    return items
  } catch (err) {
    if (isNetworkDisconnectError(err)) {
      return filterCached()
    }
    throw err
  }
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
  const filterCached = (): CustomerListResponseDto | null => {
    const cached = readCachedCustomerList()
    if (!cached?.data) return null
    const kw = (params?.q || params?.search || '').trim().toLowerCase()
    const filtered = cached.data.items.filter((row) => {
      if (!params?.include_inactive && row.is_active === false) return false
      if (params?.incomplete_only && !row.is_incomplete) return false
      if (params?.has_debt && Number(row.total_debt || 0) <= 0) return false
      if (params?.overdue_only && (row.max_overdue_days || 0) <= 0) return false
      if (params?.recommended_only && row.credit_level !== 'recommended') return false
      if (kw) {
        const hay = `${row.name} ${row.company_name || ''} ${row.whatsapp || ''} ${row.email || ''} ${row.city || ''}`.toLowerCase()
        if (!hay.includes(kw)) return false
      }
      return true
    })
    return {
      items: filtered,
      total: filtered.length,
      page: 1,
      page_size: filtered.length || cached.data.page_size,
      is_cached_offline: true,
      cached_at: cached.updated_at || Date.now(),
    }
  }

  if (isDeviceOffline()) {
    const fallback = filterCached()
    if (fallback) return fallback
  }

  const isDefaultQuery =
    !params?.q &&
    !params?.search &&
    !params?.incomplete_only &&
    !params?.has_debt &&
    !params?.overdue_only &&
    !params?.recommended_only &&
    !params?.include_inactive &&
    (!params?.page || params.page === 1)

  try {
    const res = await apiRequest<CustomerListResponseDto>(`/v1/customers${buildQuery(params || {})}`)
    if (isDefaultQuery) {
      writeCachedCustomerList(res)
    }
    return { ...res, is_cached_offline: false, cached_at: Date.now() }
  } catch (err) {
    if (isNetworkDisconnectError(err)) {
      const fallback = filterCached()
      if (fallback) return fallback
    }
    throw err
  }
}

export async function getCustomerDetail(publicId: string): Promise<CustomerDetailDto> {
  const getFallback = (): CustomerDetailDto | null => {
    const cachedDetail = readCachedCustomerDetail(publicId)
    if (cachedDetail?.data) {
      return {
        ...cachedDetail.data,
        is_cached_offline: true,
        cached_at: cachedDetail.updated_at || Date.now(),
      }
    }
    const listMatch = readCachedCustomerList()?.data?.items.find((c) => c.public_id === publicId)
    if (listMatch) {
      return buildFallbackCustomerDetail(listMatch)
    }
    return null
  }

  if (publicId.startsWith('offline-cust-') || isDeviceOffline()) {
    const fallback = getFallback()
    if (fallback) return fallback
  }

  try {
    const res = await apiRequest<CustomerDetailDto>(`/v1/customers/${encodeURIComponent(publicId)}`)
    writeCachedCustomerDetail(publicId, res)
    return { ...res, is_cached_offline: false, cached_at: Date.now() }
  } catch (err) {
    if (isNetworkDisconnectError(err)) {
      const fallback = getFallback()
      if (fallback) return fallback
    }
    throw err
  }
}

const receivablesInFlight = new Map<string, Promise<CustomerReceivablesResponseDto>>()
const RECEIVABLES_FRESH_MS = 45_000

export async function getCustomerReceivables(
  params?: {
    status?: 'all' | 'overdue' | 'kol_1_2' | 'kol_3_5' | 'active_debt'
    q?: string
    branch_id?: string
    page?: number
    page_size?: number
  },
  options?: { forceRefresh?: boolean },
): Promise<CustomerReceivablesResponseDto> {
  const page = Math.max(1, params?.page || 1)
  const pageSize = Math.max(1, params?.page_size || 20)

  const filterCached = (): CustomerReceivablesResponseDto | null => {
    const cached = readCachedCustomerReceivables()
    if (!cached?.data) return null
    const statusFilter = params?.status || 'all'
    const kw = (params?.q || '').trim().toLowerCase()
    const filtered = cached.data.items.filter((row) => {
      const overdue = Number(row.max_overdue_days || 0)
      if (statusFilter === 'overdue' && overdue <= 0) return false
      if (statusFilter === 'kol_1_2' && !(overdue >= 1 && overdue <= 30)) return false
      if (statusFilter === 'kol_3_5' && overdue <= 30) return false
      if (statusFilter === 'active_debt' && overdue > 0) return false
      if (kw) {
        const hay = `${row.name} ${row.company_name || ''} ${row.phone || ''}`.toLowerCase()
        if (!hay.includes(kw)) return false
      }
      return true
    })
    const totalCount = filtered.length
    const totalPages = Math.max(1, Math.ceil(totalCount / pageSize))
    const safePage = Math.min(page, totalPages)
    const startIdx = (safePage - 1) * pageSize
    return {
      ...cached.data,
      items: filtered.slice(startIdx, startIdx + pageSize),
      total: totalCount,
      page: safePage,
      page_size: pageSize,
      total_pages: totalPages,
      is_cached_offline: true,
      cached_at: cached.updated_at || Date.now(),
    }
  }

  if (isDeviceOffline()) {
    const fallback = filterCached()
    if (fallback) return fallback
  }

  const isDefaultQuery =
    !params?.q &&
    !params?.branch_id &&
    (!params?.status || params.status === 'all') &&
    page === 1 &&
    pageSize === 20

  const inflightKey = JSON.stringify({
    status: params?.status || 'all',
    q: params?.q || '',
    branch_id: params?.branch_id || '',
    page,
    pageSize,
  })
  if (!options?.forceRefresh) {
    const pending = receivablesInFlight.get(inflightKey)
    if (pending) return pending
    if (!params?.q && !params?.branch_id && page === 1) {
      const cached = readCachedCustomerReceivables()
      if (cached?.data && Date.now() - (cached.updated_at || 0) < RECEIVABLES_FRESH_MS) {
        const fresh = filterCached()
        if (fresh) {
          return {
            ...fresh,
            is_cached_offline: false,
            cached_at: cached.updated_at || Date.now(),
          }
        }
      }
    }
  }

  const requestPromise = (async (): Promise<CustomerReceivablesResponseDto> => {
    try {
    const res = await apiRequest<CustomerReceivablesResponseDto>(
      `/v1/customers/receivables${buildQuery(params || {})}`,
    )
    if (isDefaultQuery) {
      writeTenantLocalCache(null, 'customers_kol', 'receivables_default', res)
    }
    return { ...res, is_cached_offline: false, cached_at: Date.now() }
  } catch (err) {
    if (isNetworkDisconnectError(err)) {
      const fallback = filterCached()
      if (fallback) return fallback
    }
      throw err
    }
  })()
  receivablesInFlight.set(inflightKey, requestPromise)
  try {
    return await requestPromise
  } finally {
    if (receivablesInFlight.get(inflightKey) === requestPromise) {
      receivablesInFlight.delete(inflightKey)
    }
  }
}

export async function createCustomer(payload: CustomerCreatePayload): Promise<CustomerDto> {
  const reqId = payload.client_request_id || makeCustomerClientRequestId()
  const finalPayload: CustomerCreatePayload = { ...payload, client_request_id: reqId }

  const enqueueOffline = (): CustomerDto => {
    const nowIso = new Date().toISOString()
    const wa = (finalPayload.whatsapp || finalPayload.phone || '').trim() || null
    const optimistic: CustomerDto = {
      public_id: `offline-cust-${reqId}`,
      branch_id: finalPayload.branch_public_id || '',
      name: finalPayload.name.trim(),
      company_name: finalPayload.company_name?.trim() || null,
      whatsapp: wa,
      phone: wa,
      email: finalPayload.email?.trim() || null,
      address: finalPayload.address?.trim() || null,
      city: finalPayload.city?.trim() || null,
      notes: finalPayload.notes?.trim() || null,
      is_active: true,
      total_orders: 0,
      total_spent: '0.00',
      total_paid: '0.00',
      total_debt: '0.00',
      unpaid_orders_count: 0,
      credit_status: 'NEW',
      credit_badge: 'Tersimpan Offline',
      credit_label: 'MENUNGGU SINKRONISASI',
      credit_level: 'normal',
      is_incomplete: !wa && !finalPayload.address,
      active_recurring_count: 0,
      unpaid_recurring_total: '0.00',
      created_at: nowIso,
      updated_at: nowIso,
      offline_queued: true,
    }
    enqueueAndroidOfflineAction({
      clientRequestId: reqId,
      actionType: 'customer_create',
      endpointPath: '/api/v1/customers',
      httpMethod: 'POST',
      payload: finalPayload as unknown as Record<string, unknown>,
      summaryLabel: `Pelanggan Baru — ${optimistic.name}`,
    })
    upsertCustomerIntoLocalCaches(optimistic)
    return optimistic
  }

  if (isDeviceOffline()) {
    return enqueueOffline()
  }

  try {
    const created = await apiRequest<CustomerDto>('/v1/customers', {
      method: 'POST',
      body: JSON.stringify(finalPayload),
    })
    upsertCustomerIntoLocalCaches(created)
    return created
  } catch (err) {
    if (isNetworkDisconnectError(err)) {
      return enqueueOffline()
    }
    throw err
  }
}

export async function updateCustomer(
  publicId: string,
  payload: CustomerUpdatePayload,
): Promise<CustomerDto> {
  const reqId = payload.client_request_id || makeCustomerClientRequestId()
  const finalPayload: CustomerUpdatePayload = { ...payload, client_request_id: reqId }

  const enqueueOffline = (): CustomerDto => {
    const existing =
      readCachedCustomerDetail(publicId)?.data.customer ||
      readCachedCustomerList()?.data.items.find((c) => c.public_id === publicId)
    const wa = (finalPayload.whatsapp ?? finalPayload.phone ?? existing?.whatsapp ?? null) || null
    const nowIso = new Date().toISOString()
    const optimistic: CustomerDto = {
      public_id: publicId,
      branch_id: existing?.branch_id || '',
      name: (finalPayload.name ?? existing?.name ?? 'Pelanggan').trim(),
      company_name:
        finalPayload.company_name !== undefined
          ? finalPayload.company_name
          : existing?.company_name ?? null,
      whatsapp: wa,
      phone: wa,
      email: finalPayload.email !== undefined ? finalPayload.email : existing?.email ?? null,
      address: finalPayload.address !== undefined ? finalPayload.address : existing?.address ?? null,
      city: finalPayload.city !== undefined ? finalPayload.city : existing?.city ?? null,
      notes: finalPayload.notes !== undefined ? finalPayload.notes : existing?.notes ?? null,
      is_active: finalPayload.is_active ?? existing?.is_active ?? true,
      total_orders: existing?.total_orders ?? 0,
      total_spent: existing?.total_spent ?? '0.00',
      total_paid: existing?.total_paid ?? '0.00',
      total_debt: existing?.total_debt ?? '0.00',
      unpaid_orders_count: existing?.unpaid_orders_count ?? 0,
      credit_status: existing?.credit_status ?? 'NEW',
      credit_badge: existing?.credit_badge ?? 'Diperbarui Offline',
      credit_label: existing?.credit_label ?? 'MENUNGGU SINKRONISASI',
      credit_level: existing?.credit_level ?? 'normal',
      is_incomplete: !wa && !(finalPayload.address ?? existing?.address),
      active_recurring_count: existing?.active_recurring_count ?? 0,
      unpaid_recurring_total: existing?.unpaid_recurring_total ?? '0.00',
      created_at: existing?.created_at || nowIso,
      updated_at: nowIso,
      offline_queued: true,
    }
    enqueueAndroidOfflineAction({
      clientRequestId: reqId,
      actionType: 'customer_update',
      endpointPath: `/api/v1/customers/${encodeURIComponent(publicId)}`,
      httpMethod: 'PUT',
      payload: finalPayload as unknown as Record<string, unknown>,
      summaryLabel: `Ubah Pelanggan — ${optimistic.name}`,
    })
    upsertCustomerIntoLocalCaches(optimistic)
    return optimistic
  }

  if (isDeviceOffline()) {
    return enqueueOffline()
  }

  try {
    const updated = await apiRequest<CustomerDto>(`/v1/customers/${encodeURIComponent(publicId)}`, {
      method: 'PUT',
      body: JSON.stringify(finalPayload),
    })
    upsertCustomerIntoLocalCaches(updated)
    return updated
  } catch (err) {
    if (isNetworkDisconnectError(err)) {
      return enqueueOffline()
    }
    throw err
  }
}

export async function deleteCustomer(
  publicId: string,
): Promise<{ message: string; soft_deactivated: boolean }> {
  return apiRequest<{ message: string; soft_deactivated: boolean }>(
    `/v1/customers/${encodeURIComponent(publicId)}`,
    { method: 'DELETE' },
  )
}
