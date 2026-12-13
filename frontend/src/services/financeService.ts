import { apiDownloadBlob, apiFetchBinaryBlob, apiRequest } from './api'
import { generateClientRequestId } from './posService'
import {
  dispatchPdfToAndroidOrBrowser,
  enqueueAndroidOfflineAction,
  isAndroidHybridApp,
  isDeviceOffline,
  isNetworkDisconnectError,
  showNiatraToast,
} from '../utils/androidBridge'
import { formatRupiah } from '../utils/formatters'
import { readTenantLocalCache, writeTenantLocalCache } from '../utils/localOfflineStore'
import type { CanonicalCashPaymentMethod } from '../utils/paymentMethods'

export type CashPaymentMethod = CanonicalCashPaymentMethod
export type ReportExportType =
  | 'profit_loss'
  | 'balance_sheet'
  | 'general_ledger'
  | 'tax_summary'
  | 'sales'
  | 'expenses'
  | 'incomes'

export interface ReceivablePaymentHistoryDto {
  public_id: string
  payment_date: string
  amount: string
  payment_method: CashPaymentMethod
  payment_account_id: number | null
  notes: string | null
  attachment_url?: string | null
  created_at: string
  offline_queued?: boolean
}

export interface ReceivableItemDto {
  sale_public_id: string
  invoice_number: string
  sale_date: string
  customer_name: string
  customer_whatsapp: string | null
  items_summary?: string | null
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
  attachment_url?: string | null
}

export interface OperationalExpenseDto {
  public_id: string
  branch_id: string
  client_request_id: string | null
  expense_date: string
  category_account_code: string
  category_account_name: string | null
  category_name?: string | null
  title: string
  amount: string
  payment_method: CashPaymentMethod
  payment_account_id: number | null
  notes: string | null
  attachment_url?: string | null
  source_module?: string | null
  source_ref_id?: string | null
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
  attachment_url?: string | null
  source_module?: string | null
  source_ref_id?: string | null
  use_existing_stock?: boolean
  stock_item_name?: string | null
  stock_qty?: number
  koi_item_public_id?: string | null
  warehouse_public_id?: string | null
}

export interface OperationalIncomeDto {
  public_id: string
  branch_id: string
  client_request_id: string | null
  income_date: string
  category_account_code: string
  category_account_name: string | null
  category_name?: string | null
  title: string
  payer_name: string | null
  amount: string
  payment_method: CashPaymentMethod
  payment_account_id: number | null
  notes: string | null
  attachment_url?: string | null
  source_module?: string | null
  source_ref_id?: string | null
  created_at: string
  offline_queued?: boolean
}

export interface OperationalIncomeListResponseDto {
  items: OperationalIncomeDto[]
  total_amount: string
  total_revenue_amount: string
  total_capital_amount: string
  total_count: number
}

export interface OperationalIncomeCreatePayload {
  client_request_id?: string
  branch_public_id?: string | null
  income_date?: string | null
  category_account_code: string
  title: string
  payer_name?: string | null
  amount: string
  payment_method: CashPaymentMethod
  payment_account_public_id?: string | null
  notes?: string | null
  attachment_url?: string | null
  source_module?: string | null
  source_ref_id?: string | null
  use_existing_stock?: boolean
  stock_item_name?: string | null
  stock_qty?: number
  koi_item_public_id?: string | null
  warehouse_public_id?: string | null
}

export interface FinanceCategoryItemDto {
  code: string
  name: string
  account_name: string
  account_type: string
  group: 'expense' | 'liability' | 'revenue' | 'equity'
  sak_note: string
}

export interface FinanceCategoryListDto {
  expenses: FinanceCategoryItemDto[]
  incomes: FinanceCategoryItemDto[]
}

export interface AccountBalanceLineDto {
  account_code: string
  account_name: string
  account_type: string
  amount: string
  items_summary?: string | null
}

export interface ProfitLossDto {
  sak_standard?: string
  start_date: string
  end_date: string
  revenues: AccountBalanceLineDto[]
  cogs: AccountBalanceLineDto[]
  expenses: AccountBalanceLineDto[]
  other_incomes?: AccountBalanceLineDto[]
  tax_expenses?: AccountBalanceLineDto[]
  total_revenue: string
  total_cogs: string
  gross_profit: string
  total_expenses: string
  operating_profit?: string
  total_other_income?: string
  profit_before_tax?: string
  total_tax_expense?: string
  net_profit: string
}

export interface BalanceSheetDto {
  sak_standard?: string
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
  items_summary?: string | null
  cash_in: string
  cash_out: string
  memo: string | null
  attachment_url?: string | null
}

export interface CashFlowSakActivityDto {
  operating_in: string
  operating_out: string
  operating_net: string
  investing_in: string
  investing_out: string
  investing_net: string
  financing_in: string
  financing_out: string
  financing_net: string
}

export interface CashFlowDto {
  start_date: string
  end_date: string
  is_all_time?: boolean
  period_label?: string
  opening_balance: string
  total_cash_in: string
  total_cash_out: string
  net_cash_flow: string
  closing_balance: string
  accounts: CashFlowAccountSummaryDto[]
  movements: CashFlowMovementDto[]
  movements_total?: number
  movements_page?: number
  movements_page_size?: number
  movements_total_pages?: number
  sak_activities?: CashFlowSakActivityDto | null
  period_net_profit?: string | null
  active_receivables_total?: string | null
  reconciliation_note?: string | null
  is_cached_offline?: boolean
  cached_at?: number | null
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
  items_summary?: string | null
  total_debit: string
  total_credit: string
  attachment_url?: string | null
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

export interface TaxRecordDto {
  public_id: string
  period_key: string
  tax_type: string
  period_start: string
  period_end: string
  due_date: string
  taxable_turnover: string
  tax_due_amount: string
  is_paid: boolean
  paid_at?: string | null
  paid_amount?: string | null
  payment_method?: string | null
  payment_account_id?: number | null
  payment_notes?: string | null
  payment_proof_url?: string | null
  journal_entry_id?: number | null
  is_overdue: boolean
  overdue_days: number
  client_request_id?: string | null
  offline_queued?: boolean
}

export interface TaxPaymentConfirmPayload {
  paid_at?: string
  paid_amount: string
  payment_method: CashPaymentMethod
  payment_account_public_id?: string
  payment_notes?: string
  payment_proof_url?: string | null
  payment_proof_base64?: string | null
  client_request_id?: string | null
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
  pos_taxable_turnover?: string
  other_revenue_amount?: string
  total_taxable_turnover: string
  non_taxable_capital_inflow?: string
  total_shipping_passthrough: string
  total_ppn_keluaran: string
  estimated_umkm_final_tax: string
  tax_rule_note?: string
  active_record?: TaxRecordDto | null
  tax_history?: TaxRecordDto[]
  is_cached_offline?: boolean
  cached_at?: number | null
}

export const EXPENSE_CATEGORY_OPTIONS: Array<{
  code: string
  shortLabel: string
  label: string
  description: string
}> = [
  {
    code: '6104',
    shortLabel: 'Packing & Kemasan',
    label: '6104 · Packing & Kemasan',
    description: 'Masuk Beban Packing di Laba Rugi & Arus Kas.',
  },
  {
    code: '6105',
    shortLabel: 'Ongkir Ekspedisi',
    label: '6105 · Ongkos Kirim / Ekspedisi',
    description: 'Masuk Beban Ongkir Farm di Laba Rugi & Arus Kas.',
  },
  {
    code: '6102',
    shortLabel: 'Pakan & Kolam',
    label: '6102 · Pakan & Perawatan Kolam',
    description: 'Masuk Beban Pakan & Kolam di Laba Rugi & Arus Kas.',
  },
  {
    code: '6103',
    shortLabel: 'Gaji & Komisi',
    label: '6103 · Gaji & Komisi Karyawan',
    description: 'Masuk Beban Gaji di Laba Rugi & Arus Kas.',
  },
  {
    code: '6106',
    shortLabel: 'Listrik & Air',
    label: '6106 · Listrik, Air & Utilitas',
    description: 'Masuk Beban Listrik, Air & Utilitas di Laba Rugi & Arus Kas.',
  },
  {
    code: '6107',
    shortLabel: 'Obat & Karantina',
    label: '6107 · Obat, Karantina & Kesehatan',
    description: 'Masuk Beban Kesehatan Ikan di Laba Rugi & Arus Kas.',
  },
  {
    code: '6108',
    shortLabel: 'Promosi / Kontes',
    label: '6108 · Pemasaran, Kontes & Promosi',
    description: 'Masuk Beban Promosi & Kontes di Laba Rugi & Arus Kas.',
  },
  {
    code: '6101',
    shortLabel: 'Operasional Umum',
    label: '6101 · Operasional Umum',
    description: 'Masuk Beban Operasional Umum di Laba Rugi & Arus Kas.',
  },
  {
    code: '2103',
    shortLabel: 'Setor Titipan Ongkir',
    label: '2103 · Setor Titipan Ongkir',
    description: 'Mengurangi kewajiban Titipan Ongkir di Neraca (bukan beban Laba Rugi).',
  },
]

export const INCOME_CATEGORY_OPTIONS: Array<{
  code: string
  shortLabel: string
  label: string
  description: string
}> = [
  {
    code: '4103',
    shortLabel: 'Jasa Kolam / Karantina / Tagihan Langsung',
    label: '4103 · Pendapatan Jasa & Perawatan',
    description:
      'Pendapatan jasa kolam/karantina/keeping serta tagihan & kuitansi langsung non-barang (Pendapatan Usaha).',
  },
  {
    code: '4104',
    shortLabel: 'Komisi / Lelang / Hadiah Kontes',
    label: '4104 · Komisi, Lelang & Kontes',
    description: 'Masuk Pendapatan Usaha di Laba Rugi, Arus Kas & rekap omzet.',
  },
  {
    code: '4105',
    shortLabel: 'Penjualan Barang Non-Kasir / Borongan',
    label: '4105 · Penjualan Barang Non-Kasir',
    description:
      'Penjualan barang/ikan langsung di luar nota kasir POS & di luar tagihan jasa 4103 (Pendapatan Usaha).',
  },
  {
    code: '4109',
    shortLabel: 'Pendapatan Lain-Lain (Non-Operasional)',
    label: '4109 · Pendapatan Lain-Lain',
    description:
      'Pemasukan non-operasional di luar usaha utama (disajikan terpisah setelah Laba Usaha).',
  },
  {
    code: '3101',
    shortLabel: 'Tambahan Modal Pemilik',
    label: '3101 · Tambahan Modal Pemilik',
    description: 'Dicatat ke Ekuitas (Modal) di Neraca & Arus Kas — tidak masuk omzet pajak.',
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
  { code: '2104', name: '2104 · Titipan / Uang Muka Pelanggan' },
  { code: '3101', name: '3101 · Modal Pemilik' },
  { code: '4101', name: '4101 · Pendapatan Penjualan' },
  { code: '4102', name: '4102 · Pendapatan Packing & Kemasan' },
  { code: '4103', name: '4103 · Pendapatan Jasa, Perawatan & Tagihan' },
  { code: '4104', name: '4104 · Pendapatan Komisi, Lelang & Kontes' },
  { code: '4105', name: '4105 · Pendapatan Penjualan Barang Non-Kasir' },
  { code: '4109', name: '4109 · Pendapatan Lain-Lain (Non-Operasional)' },
  { code: '5101', name: '5101 · Harga Pokok Penjualan (HPP)' },
  { code: '6101', name: '6101 · Beban Operasional Umum' },
  { code: '6102', name: '6102 · Beban Pakan & Perawatan' },
  { code: '6103', name: '6103 · Beban Gaji & Komisi' },
  { code: '6104', name: '6104 · Beban Packing & Kemasan' },
  { code: '6105', name: '6105 · Beban Ongkos Kirim / Ekspedisi' },
  { code: '6106', name: '6106 · Beban Listrik, Air & Utilitas' },
  { code: '6107', name: '6107 · Beban Obat, Karantina & Kesehatan' },
  { code: '6108', name: '6108 · Beban Pemasaran, Kontes & Promosi' },
  { code: '6109', name: '6109 · Beban Pajak & PPh Final UMKM' },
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
      attachment_url: finalPayload.attachment_url ?? null,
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

export async function getFinanceCategories(): Promise<FinanceCategoryListDto> {
  return apiRequest<FinanceCategoryListDto>('/v1/finance/categories')
}

export async function getIncomes(params?: {
  start_date?: string
  end_date?: string
  category_account_code?: string
  search?: string
}): Promise<OperationalIncomeListResponseDto> {
  return apiRequest<OperationalIncomeListResponseDto>(
    `/v1/finance/incomes${buildQuery(params || {})}`,
  )
}

export async function createIncome(
  payload: OperationalIncomeCreatePayload,
): Promise<OperationalIncomeDto> {
  const clientRequestId = payload.client_request_id || generateClientRequestId()
  const finalPayload: OperationalIncomeCreatePayload = {
    ...payload,
    client_request_id: clientRequestId,
  }

  const enqueueOffline = (): OperationalIncomeDto => {
    enqueueAndroidOfflineAction({
      clientRequestId,
      actionType: 'operational_income',
      endpointPath: '/api/v1/finance/incomes',
      httpMethod: 'POST',
      payload: finalPayload as unknown as Record<string, unknown>,
      summaryLabel: `Pemasukan ${finalPayload.title} ${formatRupiah(finalPayload.amount)}`,
    })
    showNiatraToast('Pemasukan disimpan offline & akan otomatis disinkronkan', 'info')
    return {
      public_id: `offline-${clientRequestId}`,
      branch_id: finalPayload.branch_public_id || '',
      client_request_id: clientRequestId,
      income_date: finalPayload.income_date || new Date().toISOString().slice(0, 10),
      category_account_code: finalPayload.category_account_code,
      category_account_name: null,
      category_name: null,
      title: finalPayload.title,
      payer_name: finalPayload.payer_name ?? null,
      amount: finalPayload.amount,
      payment_method: finalPayload.payment_method,
      payment_account_id: null,
      notes: finalPayload.notes ?? null,
      attachment_url: finalPayload.attachment_url ?? null,
      created_at: new Date().toISOString(),
      offline_queued: true,
    }
  }

  if (isAndroidHybridApp() && isDeviceOffline()) {
    return enqueueOffline()
  }

  try {
    return await apiRequest<OperationalIncomeDto>('/v1/finance/incomes', {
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

export interface OperationalIncomeUpdatePayload {
  income_date?: string
  category_account_code: string
  title: string
  payer_name?: string | null
  amount: string
  payment_method: CashPaymentMethod
  payment_account_public_id?: string | null
  notes?: string | null
  attachment_url?: string | null
}

export interface OperationalIncomeDeleteResponseDto {
  public_id: string
  deleted: boolean
  message: string
  reversal_journal_numbers: string[]
}

export async function updateIncome(
  publicId: string,
  payload: OperationalIncomeUpdatePayload,
): Promise<OperationalIncomeDto> {
  return apiRequest<OperationalIncomeDto>(`/v1/finance/incomes/${encodeURIComponent(publicId)}`, {
    method: 'PUT',
    body: JSON.stringify(payload),
  })
}

export async function deleteIncome(
  publicId: string,
): Promise<OperationalIncomeDeleteResponseDto> {
  return apiRequest<OperationalIncomeDeleteResponseDto>(
    `/v1/finance/incomes/${encodeURIComponent(publicId)}`,
    { method: 'DELETE' },
  )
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

function readOfflineTaxPayments(): TaxRecordDto[] {
  const cached = readTenantLocalCache<TaxRecordDto[]>(null, 'offline_receipts', 'tax_payments')
  return Array.isArray(cached?.data) ? cached.data : []
}

function saveOfflineTaxPayment(rec: TaxRecordDto): void {
  const next = [
    rec,
    ...readOfflineTaxPayments().filter((r) => r.public_id !== rec.public_id),
  ].slice(0, 30)
  writeTenantLocalCache(null, 'offline_receipts', 'tax_payments', next)
}

export function removeSyncedOfflineTaxPayments(syncedIds: string[]): void {
  if (!syncedIds.length) return
  const idSet = new Set(syncedIds)
  const remaining = readOfflineTaxPayments().filter(
    (r) => !idSet.has(r.client_request_id || r.public_id),
  )
  writeTenantLocalCache(null, 'offline_receipts', 'tax_payments', remaining)
}

function mergeTaxSummaryWithOffline(summary: TaxSummaryDto): TaxSummaryDto {
  const pendingMap = new Map(
    readOfflineTaxPayments().map((rec) => [rec.public_id, rec]),
  )
  if (pendingMap.size === 0) return summary

  const applyPending = (rec: TaxRecordDto): TaxRecordDto => {
    if (rec.is_paid) return rec
    const hit = pendingMap.get(rec.public_id)
    if (!hit) return rec
    return {
      ...rec,
      ...hit,
      is_paid: true,
      offline_queued: true,
    }
  }

  return {
    ...summary,
    active_record: summary.active_record ? applyPending(summary.active_record) : null,
    tax_history: summary.tax_history ? summary.tax_history.map(applyPending) : [],
  }
}

export async function getCashFlow(params?: {
  start_date?: string
  end_date?: string
  all_time?: boolean
  branch_public_id?: string
  flow_type?: string
  account_code?: string
  q?: string
  page?: number
  page_size?: number
}): Promise<CashFlowDto> {
  const isAllTime =
    params?.all_time !== undefined
      ? params.all_time
      : !params?.start_date && !params?.end_date
  const page = Math.max(1, params?.page ?? 1)
  const pageSize = Math.max(1, params?.page_size ?? 30)
  const key = `cash_flow:${isAllTime ? 'all_time' : `${params?.start_date || 'm'}:${params?.end_date || 'now'}`}:${params?.flow_type || 'all'}:${params?.account_code || 'all'}:${(params?.q || '').trim().toLowerCase()}:p${page}:s${pageSize}`
  const readFallback = (): CashFlowDto | null => {
    const exact = readTenantLocalCache<CashFlowDto>(null, 'cash_summary', key)
    const cached = exact?.data
      ? exact
      : readTenantLocalCache<CashFlowDto>(null, 'cash_summary', 'cash_flow:latest')
    if (!cached?.data) return null
    return {
      ...cached.data,
      is_cached_offline: true,
      cached_at: cached.updated_at || Date.now(),
    }
  }

  if (isDeviceOffline()) {
    const fb = readFallback()
    if (fb) return fb
  }

  try {
    const res = await apiRequest<CashFlowDto>(
      `/v1/reports/cash-flow${buildQuery({ ...params, all_time: isAllTime, page, page_size: pageSize })}`,
    )
    writeTenantLocalCache(null, 'cash_summary', key, res)
    if (!params?.flow_type && !params?.account_code && !params?.q && page === 1) {
      writeTenantLocalCache(null, 'cash_summary', 'cash_flow:latest', res)
    }
    return { ...res, is_cached_offline: false, cached_at: Date.now() }
  } catch (err) {
    if (isNetworkDisconnectError(err)) {
      const fb = readFallback()
      if (fb) return fb
    }
    throw err
  }
}

export async function exportCashFlowPdf(params?: {
  start_date?: string
  end_date?: string
  all_time?: boolean
  branch_public_id?: string
  flow_type?: string
  account_code?: string
  q?: string
}): Promise<'android_bridge' | 'android_url' | 'browser_preview' | 'browser_download'> {
  if (isDeviceOffline()) {
    throw new Error('Cetak PDF A4 membutuhkan koneksi internet untuk menarik data lengkap dari server.')
  }
  const isAllTime =
    params?.all_time !== undefined
      ? params.all_time
      : !params?.start_date && !params?.end_date
  const qs = buildQuery({ ...params, all_time: isAllTime })
  const { blob, filename, absoluteUrl } = await apiFetchBinaryBlob(
    `/v1/finance/cashflow/export-pdf${qs}`,
    'laporan-arus-kas-a4.pdf',
  )
  return dispatchPdfToAndroidOrBrowser(blob, absoluteUrl, filename)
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
  const key = `tax_summary:${params?.start_date || 'all'}:${params?.end_date || 'all'}`
  const readFallback = (): TaxSummaryDto | null => {
    const exact = readTenantLocalCache<TaxSummaryDto>(null, 'cash_summary', key)
    const cached = exact?.data
      ? exact
      : readTenantLocalCache<TaxSummaryDto>(null, 'cash_summary', 'tax_summary:latest')
    if (!cached?.data) return null
    return {
      ...mergeTaxSummaryWithOffline(cached.data),
      is_cached_offline: true,
      cached_at: cached.updated_at || Date.now(),
    }
  }

  if (isDeviceOffline()) {
    const fb = readFallback()
    if (fb) return fb
  }

  try {
    const res = await apiRequest<TaxSummaryDto>(`/v1/reports/tax-summary${buildQuery(params || {})}`)
    writeTenantLocalCache(null, 'cash_summary', key, res)
    writeTenantLocalCache(null, 'cash_summary', 'tax_summary:latest', res)
    return {
      ...mergeTaxSummaryWithOffline(res),
      is_cached_offline: false,
      cached_at: Date.now(),
    }
  } catch (err) {
    if (isNetworkDisconnectError(err)) {
      const fb = readFallback()
      if (fb) return fb
    }
    throw err
  }
}

export async function confirmTaxPayment(
  taxId: string,
  payload: TaxPaymentConfirmPayload,
  recordMeta?: Pick<TaxRecordDto, 'period_key' | 'tax_type' | 'period_start' | 'period_end' | 'due_date' | 'taxable_turnover' | 'tax_due_amount'>,
): Promise<TaxRecordDto> {
  const reqId = payload.client_request_id || generateClientRequestId()
  const rawProof = payload.payment_proof_url || null
  const isDataUri = Boolean(rawProof && rawProof.startsWith('data:image/'))
  const finalPayload: TaxPaymentConfirmPayload = {
    ...payload,
    payment_proof_url: isDataUri ? null : rawProof,
    payment_proof_base64: isDataUri ? rawProof : payload.payment_proof_base64 ?? null,
    client_request_id: reqId,
  }

  const enqueueOffline = (): TaxRecordDto => {
    enqueueAndroidOfflineAction({
      clientRequestId: reqId,
      actionType: 'tax_payment',
      endpointPath: `/api/v1/finance/tax/${encodeURIComponent(taxId)}/pay`,
      httpMethod: 'POST',
      payload: finalPayload as unknown as Record<string, unknown>,
      summaryLabel: `Bayar Pajak ${recordMeta?.tax_type || ''} ${formatRupiah(finalPayload.paid_amount)}`.trim(),
    })
    const optimistic: TaxRecordDto = {
      public_id: taxId,
      period_key: recordMeta?.period_key || `${taxId}`,
      tax_type: recordMeta?.tax_type || 'UMKM',
      period_start: recordMeta?.period_start || new Date().toISOString().slice(0, 10),
      period_end: recordMeta?.period_end || new Date().toISOString().slice(0, 10),
      due_date: recordMeta?.due_date || new Date().toISOString().slice(0, 10),
      taxable_turnover: recordMeta?.taxable_turnover || '0.00',
      tax_due_amount: recordMeta?.tax_due_amount || finalPayload.paid_amount,
      is_paid: true,
      paid_at: finalPayload.paid_at || new Date().toISOString(),
      paid_amount: finalPayload.paid_amount,
      payment_method: finalPayload.payment_method,
      payment_account_id: null,
      payment_notes: finalPayload.payment_notes ?? null,
      payment_proof_url: rawProof,
      journal_entry_id: null,
      is_overdue: false,
      overdue_days: 0,
      client_request_id: reqId,
      offline_queued: true,
    }
    saveOfflineTaxPayment(optimistic)
    showNiatraToast('Pembayaran pajak & bukti tersimpan offline — disinkronkan saat online.', 'info')
    return optimistic
  }

  if (isDeviceOffline()) {
    return enqueueOffline()
  }

  try {
    return await apiRequest<TaxRecordDto>(`/v1/finance/tax/${encodeURIComponent(taxId)}/pay`, {
      method: 'POST',
      body: JSON.stringify(finalPayload),
    })
  } catch (err) {
    if (isNetworkDisconnectError(err)) {
      return enqueueOffline()
    }
    throw err
  }
}

export type PdfReportExportType =
  | 'profit_loss'
  | 'balance_sheet'
  | 'general_ledger'
  | 'cash_flow'
  | 'tax_summary'
  | 'analytics_report'
  | 'expenses'
  | 'incomes'
  | 'receivables'
  | 'recurring_incomes'
  | 'recurring_expenses'

export async function exportFinancialReportPdf(
  reportType: PdfReportExportType,
  params?: {
    start_date?: string
    end_date?: string
    as_of_date?: string
    all_time?: boolean
    account_code?: string
    branch_public_id?: string
    flow_type?: string
    q?: string
    days?: string
    include_paid?: boolean
    overdue_only?: boolean
    status?: string
  },
): Promise<'android_bridge' | 'android_url' | 'browser_preview' | 'browser_download'> {
  if (isDeviceOffline()) {
    throw new Error(
      'Cetak PDF A4 membutuhkan koneksi internet untuk menarik data lengkap dari server.',
    )
  }
  const qs = buildQuery(params || {})
  const safeSlug = reportType.replace(/_/g, '-')
  const { blob, filename, absoluteUrl } = await apiFetchBinaryBlob(
    `/v1/reports/export-pdf/${encodeURIComponent(reportType)}${qs}`,
    `niatra-${safeSlug}-a4.pdf`,
  )
  return dispatchPdfToAndroidOrBrowser(blob, absoluteUrl, filename)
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

export interface AnalyticsItemRowDto {
  item_key: string
  item_name: string
  source_type: 'catalog' | 'direct' | string
  sku?: string | null
  stock_qty?: number | null
  status_label: string
  total_qty: number
  total_revenue: string
  total_profit?: string | null
  profit_margin_percent?: string | null
  cost_unavailable: boolean
}

export interface PaginatedAnalyticsItemsDto {
  items: AnalyticsItemRowDto[]
  page: number
  page_size: number
  total_items: number
  total_pages: number
}

export interface AnalyticsCustomerRowDto {
  customer_public_id?: string | null
  customer_name: string
  whatsapp?: string | null
  orders_count: number
  total_spent: string
  total_paid: string
  total_profit?: string | null
  total_debt: string
  unpaid_orders_count: number
  nearest_due_date?: string | null
  max_overdue_days: number
  credit_status: string
  credit_badge: string
  reason_summary?: string | null
  cost_unavailable: boolean
}

export interface AnalyticsChartPointDto {
  label: string
  value: string
  secondary_value: string
  tag?: string | null
}

export interface AllItemsSummarySeriesDto {
  total_unique_items: number
  catalog_items_count: number
  direct_items_count: number
  sold_items_count: number
  total_qty_sold: number
  total_items_revenue: string
}

export interface AnalyticsChartSeriesDto {
  top_selling: AnalyticsChartPointDto[]
  most_profitable: AnalyticsChartPointDto[]
  all_items_summary: AllItemsSummarySeriesDto
  loyal_customers: AnalyticsChartPointDto[]
  worst_customers: AnalyticsChartPointDto[]
}

export type AnalyticsTransactionFilter = 'all' | 'non_return' | 'return'

export interface AnalyticsReturnItemRowDto {
  item_key: string
  item_name: string
  source_type: string
  sku?: string | null
  return_qty: number
  return_amount: string
  return_orders_count: number
  return_reasons: string[]
  last_return_date?: string | null
}

export interface AnalyticsReturnCustomerRowDto {
  customer_public_id?: string | null
  customer_name: string
  whatsapp?: string | null
  return_orders_count: number
  return_items_qty: number
  total_return_amount: string
  return_reasons: string[]
}

export interface AnalyticsItemsBucketDto {
  bucket_code: 'analytic'
  bucket_label: string
  transaction_kind: 'non_return'
  total_unique_items: number
  total_qty: number
  total_amount: string
  unique_customers_count: number
  items: AnalyticsItemRowDto[]
  customers: AnalyticsCustomerRowDto[]
}

export interface ReturnItemsBucketDto {
  bucket_code: 'return'
  bucket_label: string
  transaction_kind: 'return'
  total_unique_items: number
  total_qty: number
  total_amount: string
  unique_customers_count: number
  items: AnalyticsReturnItemRowDto[]
  customers: AnalyticsReturnCustomerRowDto[]
}

export interface AnalyticsReturnBucketSummaryDto {
  transaction_filter: AnalyticsTransactionFilter
  non_return_transactions_count: number
  return_transactions_count: number
  analytic_items_count: number
  return_items_count: number
  analytic_revenue_total: string
  return_amount_total: string
  net_after_return_total: string
}

export interface FinanceAnalyticsReportDto {
  period_label: string
  days_filter: string
  search_query?: string | null
  can_view_cost: boolean
  transaction_filter?: AnalyticsTransactionFilter
  top_selling_items: AnalyticsItemRowDto[]
  most_profitable_items: AnalyticsItemRowDto[]
  all_items_paginated: PaginatedAnalyticsItemsDto
  top_loyal_profitable_customers: AnalyticsCustomerRowDto[]
  worst_financial_customers: AnalyticsCustomerRowDto[]
  chart_series: AnalyticsChartSeriesDto
  bucket_summary?: AnalyticsReturnBucketSummaryDto
  analytic_items_bucket?: AnalyticsItemsBucketDto
  return_items_bucket?: ReturnItemsBucketDto
  is_cached_offline?: boolean
  cached_at?: number | null
}

export async function getFinanceAnalyticsReport(params?: {
  page?: number
  page_size?: number
  q?: string
  days?: string
  transaction_filter?: AnalyticsTransactionFilter
  branch_public_id?: string
}): Promise<FinanceAnalyticsReportDto> {
  const key = `analytics:${params?.days || 'all'}:${params?.transaction_filter || 'all'}:${params?.page || 1}:${(params?.q || '').trim().toLowerCase()}:${params?.branch_public_id || 'all'}`
  const readFallback = (): FinanceAnalyticsReportDto | null => {
    const exact = readTenantLocalCache<FinanceAnalyticsReportDto>(null, 'cash_summary', key)
    const cached = exact?.data
      ? exact
      : readTenantLocalCache<FinanceAnalyticsReportDto>(null, 'cash_summary', 'analytics:latest')
    if (!cached?.data) return null
    return {
      ...cached.data,
      is_cached_offline: true,
      cached_at: cached.updated_at || Date.now(),
    }
  }

  if (isDeviceOffline()) {
    const fb = readFallback()
    if (fb) return fb
  }

  try {
    const res = await apiRequest<FinanceAnalyticsReportDto>(
      `/v1/finance/analytics-report${buildQuery(params || {})}`,
    )
    writeTenantLocalCache(null, 'cash_summary', key, res)
    if (!params?.q && (!params?.page || params.page === 1)) {
      writeTenantLocalCache(null, 'cash_summary', 'analytics:latest', res)
    }
    return { ...res, is_cached_offline: false, cached_at: Date.now() }
  } catch (err) {
    if (isNetworkDisconnectError(err)) {
      const fb = readFallback()
      if (fb) return fb
    }
    throw err
  }
}

export interface SakJournalReconcileResponseDto {
  dry_run: boolean
  checked_count: number
  fixed_or_added_count: number
  removed_duplicates_count: number
  balanced_debit: string
  balanced_credit: string
  is_balanced: boolean
  message: string
  details?: Record<string, number>
}

export async function reconcileSakJournals(options?: {
  dryRun?: boolean
}): Promise<SakJournalReconcileResponseDto> {
  if (isDeviceOffline()) {
    throw new Error(
      'Sinkronisasi & perapian jurnal membutuhkan koneksi internet aktif ke server.',
    )
  }
  return apiRequest<SakJournalReconcileResponseDto>('/v1/accounting/reconcile', {
    method: 'POST',
    body: JSON.stringify({ dry_run: Boolean(options?.dryRun) }),
  })
}

export type PracticalPeriodType = 'today' | 'month' | 'custom'

export interface PracticalMetricDetailItemDto {
  label: string
  sublabel?: string | null
  amount?: string | null
  note?: string | null
}

export interface PracticalMetricCardDto {
  key: string
  title: string
  amount?: string | null
  secondary_label?: string | null
  secondary_amount?: string | null
  tone: 'primary' | 'deep' | 'warning' | 'danger' | 'muted'
  reason_summary: string
  highlights: string[]
  details: PracticalMetricDetailItemDto[]
}

export interface PracticalChartPointDto {
  date: string
  label: string
  income: string
  expense: string
  profit?: string | null
  loss?: string | null
  cash_net: string
}

export interface PracticalFinanceReportDto {
  period: PracticalPeriodType
  period_label: string
  start_date: string
  end_date: string
  branch_public_id?: string | null
  branch_name: string
  can_view_cost: boolean
  profit_amount?: string | null
  loss_amount?: string | null
  revenue_total: string
  expense_total: string
  cogs_total?: string | null
  opname_loss_total?: string | null
  new_debt_total: string
  debt_paid_total: string
  total_remaining_debt: string
  cash_in_period: string
  cash_out_period: string
  cash_ready_balance: string
  inventory_value_total?: string | null
  cards: PracticalMetricCardDto[]
  chart_series: PracticalChartPointDto[]
  is_cached_offline?: boolean
  cached_at?: number | null
}

export async function getPracticalFinanceReport(params?: {
  period?: PracticalPeriodType
  branch_public_id?: string
  reference_date?: string
  date_from?: string
  date_to?: string
}): Promise<PracticalFinanceReportDto> {
  const period: PracticalPeriodType =
    params?.period === 'month' ? 'month' : params?.period === 'custom' ? 'custom' : 'today'
  const cleanBranch = params?.branch_public_id?.trim() || ''
  const cleanRef = params?.reference_date?.trim() || ''
  const cleanFrom = params?.date_from?.trim() || ''
  const cleanTo = params?.date_to?.trim() || ''
  const cacheKey = `practical:${period}:${cleanBranch || 'all'}:${cleanRef || 'now'}:${cleanFrom || 'auto'}:${cleanTo || 'auto'}`

  const readFallback = (): PracticalFinanceReportDto | null => {
    const exact = readTenantLocalCache<PracticalFinanceReportDto>(null, 'cash_summary', cacheKey)
    const cached = exact?.data
      ? exact
      : readTenantLocalCache<PracticalFinanceReportDto>(
          null,
          'cash_summary',
          `practical:${period}:latest`,
        )
    if (!cached?.data) return null
    return {
      ...cached.data,
      is_cached_offline: true,
      cached_at: cached.updated_at || Date.now(),
    }
  }

  if (isDeviceOffline()) {
    const fb = readFallback()
    if (fb) return fb
  }

  try {
    const res = await apiRequest<PracticalFinanceReportDto>(
      `/v1/reports/practical${buildQuery({
        period,
        branch_public_id: cleanBranch || undefined,
        reference_date: cleanRef || undefined,
        date_from: cleanFrom || undefined,
        date_to: cleanTo || undefined,
      })}`,
    )
    writeTenantLocalCache(null, 'cash_summary', cacheKey, res)
    if (!cleanBranch && !cleanRef && !cleanFrom && !cleanTo) {
      writeTenantLocalCache(null, 'cash_summary', `practical:${period}:latest`, res)
    }
    return { ...res, is_cached_offline: false, cached_at: Date.now() }
  } catch (err) {
    if (isNetworkDisconnectError(err)) {
      const fb = readFallback()
      if (fb) return fb
    }
    throw err
  }
}

export async function exportPracticalFinancePdf(params?: {
  period?: PracticalPeriodType
  branch_public_id?: string
  reference_date?: string
  date_from?: string
  date_to?: string
}): Promise<'android_bridge' | 'android_url' | 'browser_preview' | 'browser_download'> {
  if (isDeviceOffline()) {
    throw new Error(
      'Cetak / simpan PDF membutuhkan koneksi internet untuk mengambil laporan penuh dari server.',
    )
  }
  const period: PracticalPeriodType =
    params?.period === 'month' ? 'month' : params?.period === 'custom' ? 'custom' : 'today'
  const qs = buildQuery({
    period,
    branch_public_id: params?.branch_public_id?.trim() || undefined,
    reference_date: params?.reference_date?.trim() || undefined,
    date_from: params?.date_from?.trim() || undefined,
    date_to: params?.date_to?.trim() || undefined,
  })
  const { blob, filename, absoluteUrl } = await apiFetchBinaryBlob(
    `/v1/reports/practical/export-pdf${qs}`,
    `niatra-laporan-praktis-${period}.pdf`,
  )
  return dispatchPdfToAndroidOrBrowser(blob, absoluteUrl, filename)
}
