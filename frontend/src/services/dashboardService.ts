import { apiRequest } from './api'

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
  total_receivables_debt: string
  receivable_customers_count: number
  overdue_customers_count: number
  monthly_fixed_obligations_total: string
  active_fixed_expense_count: number
  attention_notes: string[]
  last_7_days_series: DashboardDailySeriesPointDto[]
}

export async function getDashboardOwnerSummary(
  branchPublicId?: string,
): Promise<DashboardOwnerSummaryDto> {
  const qs = branchPublicId ? `?branch_public_id=${encodeURIComponent(branchPublicId)}` : ''
  return apiRequest<DashboardOwnerSummaryDto>(`/v1/dashboard/owner-summary${qs}`)
}
