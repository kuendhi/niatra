import { apiDownloadBlob, apiRequest } from './api'
import { generateClientRequestId } from './posService'
import {
  enqueueAndroidOfflineAction,
  isAndroidHybridApp,
  isDeviceOffline,
  isNetworkDisconnectError,
  showNiatraToast,
} from '../utils/androidBridge'
import { formatRupiah } from '../utils/formatters'

export type CashPaymentMethod = 'cash' | 'transfer' | 'qris'
export type ReportExportType =
  | 'profit_loss'
  | 'balance_sheet'
  | 'general_ledger'
  | 'tax_summary'
  | 'sales'

export interface ReceivablePaymentHistoryDto {
  public_id: string
  payment_date: string
  amount: string
  payment_method: CashPaymentMethod
  payment_account_id: number | null
  notes: string | null
  created_at: string
  offline_queued?: boolean
}

export interface ReceivableItemDto {
  sale_public_id: string
  invoice_number: string
  sale_date: string
  customer_name: string
  customer_whatsapp: string | null
  grand_total: string
  paid_amount: string
  remaining_debt: string
  due_date: string | null
  payment_status: 'partial' | 'unpaid' | 'paid'
  is_overdue: boolean
  payments: ReceivablePaymentHistoryDto[]
  offline_queued?: boolean
}

export interface ReceivableListResponseDto {
  items: ReceivableItemDto[]
  total_outstanding_debt: string
  overdue_count: number
  total_count: number
}

export interface ReceivablePaymentCreatePayload {
  client_request_id?: string
  payment_date?: string | null
  amount: string
  payment_method: CashPaymentMethod
  payment_account_public_id?: string | null
  notes?: string | null
}

export interface OperationalExpenseDto {
  public_id: string
  branch_id: string
  client_request_id: string | null
  expense_date: string
  category_account_code: string
  category_account_name: string | null
  title: string
  amount: string
  payment_method: CashPaymentMethod
  payment_account_id: number | null
  notes: string | null
  created_at: string
  offline_queued?: boolean
}

export interface OperationalExpenseListResponseDto {
  items: OperationalExpenseDto[]
  total_amount: string
  total_shipping_settlement: string
  total_count: number
}

export interface OperationalExpenseCreatePayload {
  client_request_id?: string
  branch_public_id?: string | null
  expense_date?: string | null
  category_account_code: string
  title: string
  amount: string
  payment_method: CashPaymentMethod
  payment_account_public_id?: string | null
  notes?: string | null
}

export interface AccountBalanceLineDto {
  account_code: string
  account_name: string
  account_type: string
  amount: string
}

export interface ProfitLossDto {
  start_date: string
  end_date: string
  revenues: AccountBalanceLineDto[]
  cogs: AccountBalanceLineDto[]
  expenses: AccountBalanceLineDto[]
  total_revenue: string
  total_cogs: string
  gross_profit: string
  total_expenses: string
  net_profit: string
}

export interface BalanceSheetDto {
  as_of_date: string
  assets: AccountBalanceLineDto[]
  liabilities: AccountBalanceLineDto[]
  equities: AccountBalanceLineDto[]
  current_earnings: string
  total_assets: string
  total_liabilities: string
  total_equity_accounts: string
  total_equity: string
  total_liabilities_and_equity: string
  is_balanced: boolean
}

export interface CashFlowAccountSummaryDto {
  account_code: string
  account_name: string
  opening_balance: string
  cash_in: string
  cash_out: string
  closing_balance: string
}

export interface CashFlowMovementDto {
  entry_date: string
  entry_number: string
  account_code: string
  account_name: string
  reference_type: string
  description: string
  cash_in: string
  cash_out: string
  memo: string | null
}

export interface CashFlowDto {
  start_date: string
  end_date: string
  opening_balance: string
  total_cash_in: string
  total_cash_out: string
  net_cash_flow: string
  closing_balance: string
  accounts: CashFlowAccountSummaryDto[]
  movements: CashFlowMovementDto[]
}

export interface GeneralLedgerLineDto {
  account_code: string
  account_name: string
  debit: string
  credit: string
  memo: string | null
}

export interface GeneralLedgerEntryDto {
  public_id: string
  entry_number: string
  entry_date: string
  reference_type: string
  reference_id: string | null
  description: string
  total_debit: string
  total_credit: string
  lines: GeneralLedgerLineDto[]
}

export interface GeneralLedgerDto {
  start_date: string
  end_date: string
  account_code: string | null
  items: GeneralLedgerEntryDto[]
  total: number
  page: number
  page_size: number
}

export interface TaxSummaryDto {
  start_date: string
  end_date: string
  is_pkp: boolean
  tax_enabled: boolean
  npwp_number: string | null
  tax_percent: string
  umkm_final_tax_enabled: boolean
  umkm_final_tax_percent: string
  total_transactions: number
  total_gross_sales: string
  total_discount: string
  total_packing_fee: string
  total_taxable_turnover: string
  total_shipping_passthrough: string
  total_ppn_keluaran: string
  estimated_umkm_final_tax: string
}

export const EXPENSE_CATEGORY_OPTIONS: Array<{
  code: string
  label: string
  description: string
}> = [
  {
    code: '6101',
    label: '6101 · Beban Operasional Umum',
    description: 'Listrik kolam, oksigen, alat pompa, perlengkapan harian.',
  },
  {
    code: '6102',
    label: '6102 · Beban Pakan & Perawatan',
    description: 'Pelet koi, probiotik, obat karantina, pembersihan kolam.',
  },
  {
    code: '6103',
    label: '6103 · Beban Gaji & Komisi',
    description: 'Upah karyawan kolam, helper packing, komisi sales.',
  },
  {
    code: '2103',
    label: '2103 · Setor Titipan Ongkir ke Ekspedisi',
    description: 'Pembayaran ongkos kirim titipan pembeli ke bus, kereta, atau kargo.',
  },
]

export const COA_FILTER_OPTIONS: Array<{ code: string; name: string }> = [
  { code: '1101', name: '1101 · Kas' },
  { code: '1102', name: '1102 · Bank / QRIS' },
  { code: '1103', name: '1103 · Piutang Usaha' },
  { code: '1104', name: '1104 · Persediaan Barang & Ikan' },
  { code: '2101', name: '2101 · Utang Usaha' },
  { code: '2102', name: '2102 · Utang PPN Keluaran' },
  { code: '2103', name: '2103 · Titipan Ongkir (Pass-Through)' },
  { code: '3101', name: '3101 · Modal Pemilik' },
  { code: '3102', name: '3102 · Penyesuaian Persediaan' },
  { code: '4101', name: '4101 · Pendapatan Penjualan' },
  { code: '4102', name: '4102 · Pendapatan Packing & Kemasan' },
  { code: '5101', name: '5101 · Harga Pokok Penjualan (HPP)' },
  { code: '6101', name: '6101 · Beban Operasional Umum' },
  { code: '6102', name: '6102 · Beban Pakan & Perawatan' },
  { code: '6103', name: '6103 · Beban Gaji & Komisi' },
]

function toLocalIsoDate(dt: Date): string {
  const y = dt.getFullYear()
  const m = String(dt.getMonth() + 1).padStart(2, '0')
  const d = String(dt.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

export function getDatePresetRange(
  preset: 'today' | 'this_month' | 'last_month',
): { startDate: string; endDate: string } {
  const now = new Date()
  if (preset === 'today') {
    const today = toLocalIsoDate(now)
    return { startDate: today, endDate: today }
  }
  if (preset === 'last_month') {
    const firstPrev = new Date(now.getFullYear(), now.getMonth() - 1, 1)
    const lastPrev = new Date(now.getFullYear(), now.getMonth(), 0)
    return { startDate: toLocalIsoDate(firstPrev), endDate: toLocalIsoDate(lastPrev) }
  }
  const firstMonth = new Date(now.getFullYear(), now.getMonth(), 1)
  return { startDate: toLocalIsoDate(firstMonth), endDate: toLocalIsoDate(now) }
}

function buildQuery(params: Record<string, string | number | boolean | undefined | null>): string {
  const qs = new URLSearchParams()
  for (const [key, val] of Object.entries(params)) {
    if (val !== undefined && val !== null && val !== '') {
      qs.set(key, String(val))
    }
  }
  const str = qs.toString()
  return str ? `?${str}` : ''
}

export async function getReceivables(params?: {
  include_paid?: boolean
  overdue_only?: boolean
  search?: string
}): Promise<ReceivableListResponseDto> {
  return apiRequest<ReceivableListResponseDto>(
    `/v1/finance/receivables${buildQuery(params || {})}`,
  )
}

export async function payReceivable(
  salePublicId: string,
  payload: ReceivablePaymentCreatePayload,
): Promise<ReceivableItemDto> {
  const clientRequestId = payload.client_request_id || generateClientRequestId()
  const finalPayload: ReceivablePaymentCreatePayload = {
    ...payload,
    client_request_id: clientRequestId,
  }

  const enqueueOffline = (): ReceivableItemDto => {
    enqueueAndroidOfflineAction({
      clientRequestId,
      actionType: 'receivable_payment',
      endpointPath: `/api/v1/finance/receivables/${encodeURIComponent(salePublicId)}/pay`,
      httpMethod: 'POST',
      payload: finalPayload as unknown as Record<string, unknown>,
      summaryLabel: `Bayar Piutang ${formatRupiah(finalPayload.amount)}`,
    })
    showNiatraToast('Pembayaran disimpan offline & akan otomatis disinkronkan', 'info')
    return {
      sale_public_id: salePublicId,
      invoice_number: `OFFLINE-${clientRequestId.slice(0, 6).toUpperCase()}`,
      sale_date: new Date().toISOString(),
      customer_name: 'Pelanggan',
      customer_whatsapp: null,
      grand_total: finalPayload.amount,
      paid_amount: finalPayload.amount,
      remaining_debt: '0.00',
      due_date: null,
      payment_status: 'paid',
      is_overdue: false,
      payments: [],
      offline_queued: true,
    }
  }

  if (isAndroidHybridApp() && isDeviceOffline()) {
    return enqueueOffline()
  }

  try {
    return await apiRequest<ReceivableItemDto>(
      `/v1/finance/receivables/${encodeURIComponent(salePublicId)}/pay`,
      {
        method: 'POST',
        body: JSON.stringify(finalPayload),
      },
    )
  } catch (err) {
    if (isAndroidHybridApp() && isNetworkDisconnectError(err)) {
      return enqueueOffline()
    }
    throw err
  }
}

export async function getExpenses(params?: {
  start_date?: string
  end_date?: string
  category_account_code?: string
  search?: string
}): Promise<OperationalExpenseListResponseDto> {
  return apiRequest<OperationalExpenseListResponseDto>(
    `/v1/finance/expenses${buildQuery(params || {})}`,
  )
}

export async function createExpense(
  payload: OperationalExpenseCreatePayload,
): Promise<OperationalExpenseDto> {
  const clientRequestId = payload.client_request_id || generateClientRequestId()
  const finalPayload: OperationalExpenseCreatePayload = {
    ...payload,
    client_request_id: clientRequestId,
  }

  const enqueueOffline = (): OperationalExpenseDto => {
    enqueueAndroidOfflineAction({
      clientRequestId,
      actionType: 'operational_expense',
      endpointPath: '/api/v1/finance/expenses',
      httpMethod: 'POST',
      payload: finalPayload as unknown as Record<string, unknown>,
      summaryLabel: `Biaya ${finalPayload.title} ${formatRupiah(finalPayload.amount)}`,
    })
    showNiatraToast('Biaya disimpan offline & akan otomatis disinkronkan', 'info')
    return {
      public_id: `offline-${clientRequestId}`,
      branch_id: finalPayload.branch_public_id || '',
      client_request_id: clientRequestId,
      expense_date: finalPayload.expense_date || new Date().toISOString().slice(0, 10),
      category_account_code: finalPayload.category_account_code,
      category_account_name: null,
      title: finalPayload.title,
      amount: finalPayload.amount,
      payment_method: finalPayload.payment_method,
      payment_account_id: null,
      notes: finalPayload.notes ?? null,
      created_at: new Date().toISOString(),
      offline_queued: true,
    }
  }

  if (isAndroidHybridApp() && isDeviceOffline()) {
    return enqueueOffline()
  }

  try {
    return await apiRequest<OperationalExpenseDto>('/v1/finance/expenses', {
      method: 'POST',
      body: JSON.stringify(finalPayload),
    })
  } catch (err) {
    if (isAndroidHybridApp() && isNetworkDisconnectError(err)) {
      return enqueueOffline()
    }
    throw err
  }
}

export async function getProfitLoss(params?: {
  start_date?: string
  end_date?: string
}): Promise<ProfitLossDto> {
  return apiRequest<ProfitLossDto>(`/v1/reports/profit-loss${buildQuery(params || {})}`)
}

export async function getBalanceSheet(params?: {
  as_of_date?: string
}): Promise<BalanceSheetDto> {
  return apiRequest<BalanceSheetDto>(`/v1/reports/balance-sheet${buildQuery(params || {})}`)
}

export async function getCashFlow(params?: {
  start_date?: string
  end_date?: string
}): Promise<CashFlowDto> {
  return apiRequest<CashFlowDto>(`/v1/reports/cash-flow${buildQuery(params || {})}`)
}

export async function getGeneralLedger(params?: {
  start_date?: string
  end_date?: string
  account_code?: string
  page?: number
  page_size?: number
}): Promise<GeneralLedgerDto> {
  return apiRequest<GeneralLedgerDto>(`/v1/reports/general-ledger${buildQuery(params || {})}`)
}

export async function getTaxSummary(params?: {
  start_date?: string
  end_date?: string
}): Promise<TaxSummaryDto> {
  return apiRequest<TaxSummaryDto>(`/v1/reports/tax-summary${buildQuery(params || {})}`)
}

export async function downloadReportCsv(
  reportType: ReportExportType,
  params?: {
    start_date?: string
    end_date?: string
    as_of_date?: string
    account_code?: string
  },
): Promise<string> {
  return apiDownloadBlob(
    `/v1/reports/export/${encodeURIComponent(reportType)}${buildQuery(params || {})}`,
    `niatra_${reportType}.csv`,
  )
}
