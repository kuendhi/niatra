import { apiRequest } from './api'
import {
  type AnalyticsItemsBucketDto,
  type AnalyticsReturnBucketSummaryDto,
  type ReturnItemsBucketDto,
} from './financeService'
import { type CustomerInvoiceSummaryDto } from './invoiceService'
import { isDeviceOffline, isNetworkDisconnectError } from '../utils/androidBridge'
import { readTenantLocalCache, writeTenantLocalCache } from '../utils/localOfflineStore'

export interface DashboardDailySeriesPointDto {
  date: string
  label: string
  income: string
  expense: string
  net: string
}

export interface DashboardOwnerSummaryDto {
  today_date: string
  branch_public_id?: string | null
  today_transactions_count: number
  today_transactions_total: string
  today_cash_inflow: string
  today_sales_paid_total: string
  today_sales_debt_total: string
  today_income_total: string
  today_expense_total: string
  today_net_result: string
  today_net_status: 'profit' | 'loss' | 'breakeven'
  today_cogs_total?: string
  today_gross_revenue_total?: string
  today_gross_profit?: string
  today_gross_status?: 'profit' | 'loss' | 'breakeven'
  all_time_revenue_total?: string
  all_time_cogs_total?: string
  all_time_gross_profit?: string
  all_time_gross_status?: 'profit' | 'loss' | 'breakeven'
  today_customer_invoice_income?: string
  today_customer_invoice_recurring_income?: string
  today_customer_invoice_one_time_income?: string
  today_customer_invoice_count?: number
  today_customer_invoice_cash?: string
  today_customer_invoice_cogs?: string
  today_recurring_invoice_income?: string
  today_recurring_invoice_expense?: string
  invoice_receivables_total?: string
  today_income_pos?: string
  today_income_wizard?: string
  today_income_invoice?: string
  today_expense_pos?: string
  today_expense_wizard?: string
  today_expense_invoice?: string
  week_start_date?: string | null
  week_income_pos?: string
  week_income_wizard?: string
  week_income_invoice?: string
  week_income_total?: string
  week_expense_pos?: string
  week_expense_wizard?: string
  week_expense_invoice?: string
  week_expense_total?: string
  total_receivables_debt: string
  receivable_customers_count: number
  overdue_customers_count: number
  monthly_fixed_obligations_total: string
  active_fixed_expense_count: number
  attention_notes: string[]
  last_7_days_series: DashboardDailySeriesPointDto[]
  receipt_payments?: CustomerInvoiceSummaryDto | null
  can_view_cost?: boolean
  bucket_summary?: AnalyticsReturnBucketSummaryDto | null
  analytic_items_bucket?: AnalyticsItemsBucketDto | null
  return_items_bucket?: ReturnItemsBucketDto | null
  is_cached_offline?: boolean
  cached_at?: number | null
}

function summaryCacheKey(branchPublicId?: string): string {
  return branchPublicId ? `owner_summary:${branchPublicId}` : 'owner_summary'
}

export function readCachedDashboardOwnerSummary(
  branchPublicId?: string,
): { data: DashboardOwnerSummaryDto; updated_at: number } | null {
  return readTenantLocalCache<DashboardOwnerSummaryDto>(
    null,
    'cash_summary',
    summaryCacheKey(branchPublicId),
  )
}

const summaryInFlight = new Map<string, Promise<DashboardOwnerSummaryDto>>()
const SUMMARY_FRESH_MS = 45_000

export async function getDashboardOwnerSummary(
  branchPublicId?: string,
  options?: { forceRefresh?: boolean },
): Promise<DashboardOwnerSummaryDto> {
  const key = summaryCacheKey(branchPublicId)
  if (isDeviceOffline()) {
    const cached = readTenantLocalCache<DashboardOwnerSummaryDto>(null, 'cash_summary', key)
    if (cached?.data) {
      return {
        ...cached.data,
        is_cached_offline: true,
        cached_at: cached.updated_at || Date.now(),
      }
    }
  }

  if (!options?.forceRefresh) {
    const pending = summaryInFlight.get(key)
    if (pending) return pending
    const freshCached = readTenantLocalCache<DashboardOwnerSummaryDto>(null, 'cash_summary', key)
    if (freshCached?.data && Date.now() - (freshCached.updated_at || 0) < SUMMARY_FRESH_MS) {
      return {
        ...freshCached.data,
        is_cached_offline: false,
        cached_at: freshCached.updated_at || Date.now(),
      }
    }
  }

  const requestPromise = (async (): Promise<DashboardOwnerSummaryDto> => {

  const qs = branchPublicId ? `?branch_public_id=${encodeURIComponent(branchPublicId)}` : ''
  try {
    const fresh = await apiRequest<DashboardOwnerSummaryDto>(`/v1/dashboard/owner-summary${qs}`)
    writeTenantLocalCache(null, 'cash_summary', key, fresh)
    return {
      ...fresh,
      is_cached_offline: false,
      cached_at: Date.now(),
    }
  } catch (err) {
    if (isNetworkDisconnectError(err)) {
      const cached = readTenantLocalCache<DashboardOwnerSummaryDto>(null, 'cash_summary', key)
      if (cached?.data) {
        return {
          ...cached.data,
          is_cached_offline: true,
          cached_at: cached.updated_at || Date.now(),
        }
      }
    }
    throw err
  }
  })()
  summaryInFlight.set(key, requestPromise)
  try {
    return await requestPromise
  } finally {
    if (summaryInFlight.get(key) === requestPromise) {
      summaryInFlight.delete(key)
    }
  }
}
