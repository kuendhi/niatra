import { apiRequest } from './api'
import { notifyMasterItemsMutated } from './masterItemService'
import {
  type PosBootstrapReceiptSettings,
  type PosSaleItemDto,
  type ThermalReceiptBridgePayload,
} from './posService'
import { isDeviceOffline, isNetworkDisconnectError } from '../utils/androidBridge'
import {
  readTenantLocalCache,
  writeTenantLocalCache,
} from '../utils/localOfflineStore'
import { formatTanggalId } from '../utils/dateId'
import { formatRupiah, normalizeWhatsappNumber } from '../utils/formatters'
import { resolveMediaUrl, sanitizeUniversalFooterNote } from '../utils/media'
import {
  formatPaymentMethodLabel,
  type CanonicalInvoicePaymentMethod,
} from '../utils/paymentMethods'
import type { ActivePaymentGatewaySummary, SignerInfoDto } from '../types/niatra'

export type BillingMode = 'one_time' | 'recurring'
export type RecurringFrequency =
  | 'weekly'
  | 'monthly'
  | 'quarterly'
  | 'semi_annual'
  | 'annual'
  | 'custom'
export type InvoiceItemType = 'goods' | 'service' | 'other'
export type InvoiceStatus = 'unpaid' | 'partial' | 'paid'
export type InvoicePaymentMethod = CanonicalInvoicePaymentMethod

export const INVOICE_PAYMENT_METHOD_LABELS: Record<InvoicePaymentMethod, string> = {
  qris: 'QRIS',
  cash: 'Tunai',
  transfer: 'Transfer Bank',
  payment_gateway: 'Payment Gateway',
  other: 'Lainnya',
}

export function formatInvoicePaymentMethodLabel(
  method?: InvoicePaymentMethod | string | null,
  customLabel?: string | null,
): string {
  if (!method) return '-'
  return formatPaymentMethodLabel(method, customLabel)
}

export const RECURRING_FREQUENCY_LABELS: Record<RecurringFrequency, string> = {
  weekly: 'Mingguan (7 Hari)',
  monthly: 'Bulanan',
  quarterly: '3 Bulanan',
  semi_annual: '6 Bulanan',
  annual: 'Tahunan',
  custom: 'Kustom (Hari)',
}

export interface CustomerInvoiceItemInputPayload {
  koi_item_public_id?: string | null
  item_code?: string | null
  barcode?: string | null
  item_name: string
  item_notes?: string | null
  item_type: InvoiceItemType
  qty: string
  unit: string
  unit_price: string
  unit_cost?: string
}

export interface CustomerInvoiceCreatePayload {
  branch_id?: string | null
  customer_id?: string | null
  customer_name?: string | null
  customer_whatsapp?: string | null
  customer_address?: string | null
  invoice_date?: string | null
  due_date?: string | null
  billing_mode: BillingMode
  recurring_frequency?: RecurringFrequency | null
  recurring_interval_days?: number | null
  next_run_date?: string | null
  is_recurring_active?: boolean
  initial_paid_amount?: string
  payment_method?: InvoicePaymentMethod
  payment_method_label?: string | null
  payment_account_id?: string | null
  notes?: string | null
  attachment_url?: string | null
  client_request_id?: string | null
  items: CustomerInvoiceItemInputPayload[]
}

export interface CustomerInvoicePayPayload {
  amount: string
  payment_method: InvoicePaymentMethod
  payment_method_label?: string | null
  payment_account_id?: string | null
  payment_date?: string | null
  notes?: string | null
  attachment_url?: string | null
}

export interface CustomerInvoicePaymentDto {
  public_id: string
  payment_date: string
  amount_received: string
  applied_amount: string
  overpaid_amount: string
  payment_method: InvoicePaymentMethod
  payment_method_label: string | null
  payment_account_id: string | null
  notes: string | null
  attachment_url?: string | null
  created_at: string
}

export interface CustomerInvoiceItemDto {
  id: number
  item_name: string
  item_notes?: string | null
  item_type: InvoiceItemType
  qty: string
  unit: string
  unit_price: string
  subtotal: string
  stock_action: 'deduct_warehouse' | 'created_warehouse_asset' | 'service_only' | string
  source_module: string | null
  source_ref_id: string | null
}

export interface CustomerInvoiceDto {
  public_id: string
  branch_id: string | null
  invoice_no: string
  customer_public_id: string
  customer_name: string
  customer_whatsapp: string | null
  auto_created_customer: boolean
  invoice_date: string
  due_date: string | null
  billing_mode: BillingMode
  recurring_frequency: RecurringFrequency | null
  recurring_interval_days: number | null
  next_run_date: string | null
  is_recurring_active: boolean
  parent_recurring_id: number | null
  total_amount: string
  paid_amount: string
  remaining_amount: string
  overpaid_amount?: string
  customer_deposit_balance?: string
  last_payment_method?: InvoicePaymentMethod | null
  last_payment_method_label?: string | null
  last_payment_attachment_url?: string | null
  status: InvoiceStatus
  notes: string | null
  can_edit?: boolean
  edit_blocked_reason?: string | null
  created_at: string
  items: CustomerInvoiceItemDto[]
  payments?: CustomerInvoicePaymentDto[]
  signer_info?: SignerInfoDto | null
}

export interface CustomerInvoiceUpdatePayload {
  branch_id?: string | null
  customer_id?: string | null
  customer_name?: string | null
  customer_whatsapp?: string | null
  customer_address?: string | null
  invoice_date?: string | null
  due_date?: string | null
  billing_mode?: BillingMode
  recurring_frequency?: RecurringFrequency | null
  recurring_interval_days?: number | null
  next_run_date?: string | null
  is_recurring_active?: boolean
  notes?: string | null
  items: CustomerInvoiceItemInputPayload[]
}

export interface CustomerInvoiceListResponseDto {
  items: CustomerInvoiceDto[]
  total_count: number
}

export interface CustomerInvoiceProcessRecurringResponseDto {
  processed_as_of: string
  generated_count: number
  generated_invoices: CustomerInvoiceDto[]
}

export interface CustomerInvoiceSummaryDto {
  active_recurring_count: number
  total_invoices_count: number
  total_invoices_amount: string
  paid_invoices_count: number
  paid_invoices_amount: string
  unpaid_invoices_count: number
  unpaid_invoices_amount: string
  collected_amount: string
  outstanding_amount: string
  month_label?: string | null
  unbilled_month_count?: number
  unbilled_month_amount?: string
  paid_customers_this_month_count?: number
  paid_amount_this_month?: string
  paid_amount_today?: string
  recurring_collected_amount?: string
  recurring_outstanding_amount?: string
  recurring_paid_this_month?: string
  recurring_paid_today?: string
  recurring_paid_count?: number
  recurring_unpaid_count?: number
  one_time_collected_amount?: string
  one_time_outstanding_amount?: string
  one_time_paid_this_month?: string
  one_time_paid_today?: string
  one_time_paid_count?: number
  one_time_unpaid_count?: number
  total_customer_deposit_balance?: string
  is_cached_offline?: boolean
}

export interface CustomerInvoiceImportRowErrorDto {
  row_number: number
  customer_name: string | null
  message: string
}

export interface CustomerInvoiceImportResultDto {
  filename: string
  file_format: string
  dry_run: boolean
  total_rows_read: number
  imported_count: number
  skipped_duplicate_count: number
  error_count: number
  total_amount: string
  errors: CustomerInvoiceImportRowErrorDto[]
  sample_invoices: string[]
  message: string
}

export type PriceEstimateStatus = 'draft' | 'converted'

export interface PriceEstimateItemInputPayload {
  item_name: string
  item_notes?: string | null
  item_type: InvoiceItemType
  qty: string
  unit: string
  unit_price: string
}

export interface PriceEstimateCreatePayload {
  branch_id?: string | null
  recipient_name?: string | null
  recipient_whatsapp?: string | null
  estimate_date?: string | null
  valid_until?: string | null
  notes?: string | null
  items: PriceEstimateItemInputPayload[]
}

export interface PriceEstimateItemDto {
  id: number
  item_name: string
  item_notes?: string | null
  item_type: InvoiceItemType
  qty: string
  unit: string
  unit_price: string
  subtotal: string
}

export interface PriceEstimateDto {
  public_id: string
  branch_id: string | null
  estimate_no: string
  recipient_name: string | null
  recipient_whatsapp: string | null
  estimate_date: string
  valid_until: string | null
  total_amount: string
  notes: string | null
  status: PriceEstimateStatus
  converted_invoice_public_id: string | null
  converted_invoice_no: string | null
  created_at: string
  items: PriceEstimateItemDto[]
  signer_info?: SignerInfoDto | null
}

export interface PriceEstimateListResponseDto {
  items: PriceEstimateDto[]
  total_count: number
}

const CACHE_NAMESPACE = 'customers_kol' as const
const CACHE_KEY_LIST = 'customer_invoices_list'
const CACHE_KEY_SUMMARY = 'customer_invoices_summary'

export async function getCustomerInvoices(params?: {
  status?: InvoiceStatus | ''
  billing_mode?: BillingMode | ''
  start_date?: string
  end_date?: string
  q?: string
  limit?: number
  offset?: number
}): Promise<CustomerInvoiceListResponseDto> {
  const qs = new URLSearchParams()
  if (params?.status) qs.set('status', params.status)
  if (params?.billing_mode) qs.set('billing_mode', params.billing_mode)
  if (params?.start_date) qs.set('start_date', params.start_date)
  if (params?.end_date) qs.set('end_date', params.end_date)
  if (params?.q) qs.set('q', params.q)
  if (params?.limit) qs.set('limit', String(params.limit))
  if (params?.offset) qs.set('offset', String(params.offset))
  const suffix = qs.toString() ? `?${qs.toString()}` : ''

  const hasFilter = Boolean(
    params?.status || params?.billing_mode || params?.start_date || params?.end_date || params?.q,
  )

  try {
    const res = await apiRequest<CustomerInvoiceListResponseDto>(`/v1/invoices${suffix}`)
    if (!hasFilter && !params?.offset) {
      writeTenantLocalCache(null, CACHE_NAMESPACE, CACHE_KEY_LIST, res)
    }
    return res
  } catch (err) {
    if (!hasFilter && isNetworkDisconnectError(err)) {
      const cached = readTenantLocalCache<CustomerInvoiceListResponseDto>(
        null,
        CACHE_NAMESPACE,
        CACHE_KEY_LIST,
      )
      if (cached?.data) return cached.data
    }
    throw err
  }
}

export async function getCustomerInvoiceDetail(publicId: string): Promise<CustomerInvoiceDto> {
  return apiRequest<CustomerInvoiceDto>(`/v1/invoices/${encodeURIComponent(publicId)}`)
}

export async function createCustomerInvoice(
  payload: CustomerInvoiceCreatePayload,
): Promise<CustomerInvoiceDto> {
  const created = await apiRequest<CustomerInvoiceDto>('/v1/invoices', {
    method: 'POST',
    body: JSON.stringify(payload),
  })
  notifyMasterItemsMutated()
  return created
}

export function isCustomerInvoiceEditable(inv: CustomerInvoiceDto): {
  canEdit: boolean
  blockedReason: string | null
} {
  if (inv.can_edit === false) {
    return {
      canEdit: false,
      blockedReason:
        inv.edit_blocked_reason ||
        'Terkunci sesuai SAK: sudah ada DP/pembayaran atau sudah lunas.',
    }
  }
  const paidNum = Number(inv.paid_amount || 0)
  const overpaidNum = Number(inv.overpaid_amount || 0)
  const remNum = Number(inv.remaining_amount || 0)
  const hasPayments = Boolean(inv.payments && inv.payments.length > 0)
  if (inv.status === 'paid' || (paidNum > 0 && remNum <= 0)) {
    return {
      canEdit: false,
      blockedReason: 'Terkunci sesuai SAK: tagihan ini sudah lunas.',
    }
  }
  if (inv.status === 'partial' || paidNum > 0 || overpaidNum > 0 || hasPayments) {
    return {
      canEdit: false,
      blockedReason:
        'Terkunci sesuai SAK: sudah ada DP / pembayaran cicilan.',
    }
  }
  if (remNum <= 0) {
    return {
      canEdit: false,
      blockedReason: 'Terkunci sesuai SAK: tidak ada sisa tagihan yang bisa diubah.',
    }
  }
  return { canEdit: true, blockedReason: null }
}

export async function updateCustomerInvoice(
  publicId: string,
  payload: CustomerInvoiceUpdatePayload,
): Promise<CustomerInvoiceDto> {
  if (isDeviceOffline()) {
    throw new Error(
      'Edit tagihan / invoice membutuhkan koneksi internet aktif agar jurnal SAK, stok & piutang tersinkron.',
    )
  }
  const updated = await apiRequest<CustomerInvoiceDto>(
    `/v1/invoices/${encodeURIComponent(publicId)}`,
    {
      method: 'PUT',
      body: JSON.stringify(payload),
    },
  )
  notifyMasterItemsMutated()
  return updated
}

export async function payCustomerInvoice(
  publicId: string,
  payload: CustomerInvoicePayPayload,
): Promise<CustomerInvoiceDto> {
  return apiRequest<CustomerInvoiceDto>(`/v1/invoices/${encodeURIComponent(publicId)}/pay`, {
    method: 'PATCH',
    body: JSON.stringify(payload),
  })
}

export async function processDueRecurringInvoices(
  asOfDate?: string,
): Promise<CustomerInvoiceProcessRecurringResponseDto> {
  if (isDeviceOffline()) {
    return {
      processed_as_of: asOfDate || new Date().toISOString().slice(0, 10),
      generated_count: 0,
      generated_invoices: [],
    }
  }
  return apiRequest<CustomerInvoiceProcessRecurringResponseDto>('/v1/invoices/process-recurring', {
    method: 'POST',
    body: JSON.stringify(asOfDate ? { as_of_date: asOfDate } : {}),
  })
}

export async function getCustomerInvoiceSummary(): Promise<CustomerInvoiceSummaryDto> {
  try {
    const res = await apiRequest<CustomerInvoiceSummaryDto>('/v1/invoices/summary')
    writeTenantLocalCache(null, CACHE_NAMESPACE, CACHE_KEY_SUMMARY, res)
    return { ...res, is_cached_offline: false }
  } catch (err) {
    if (isNetworkDisconnectError(err)) {
      const cached = readTenantLocalCache<CustomerInvoiceSummaryDto>(
        null,
        CACHE_NAMESPACE,
        CACHE_KEY_SUMMARY,
      )
      if (cached?.data) {
        return { ...cached.data, is_cached_offline: true }
      }
    }
    throw err
  }
}

export async function importCustomerInvoicesFile(
  file: File,
  options?: {
    dryRun?: boolean
    defaultBillingMode?: BillingMode
    defaultRecurringFrequency?: RecurringFrequency
    defaultInvoiceDate?: string
  },
): Promise<CustomerInvoiceImportResultDto> {
  const formData = new FormData()
  formData.append('file', file)
  const qs = new URLSearchParams()
  if (options?.dryRun) qs.set('dry_run', 'true')
  if (options?.defaultBillingMode) qs.set('default_billing_mode', options.defaultBillingMode)
  if (options?.defaultRecurringFrequency) {
    qs.set('default_recurring_frequency', options.defaultRecurringFrequency)
  }
  if (options?.defaultInvoiceDate) qs.set('default_invoice_date', options.defaultInvoiceDate)
  const suffix = qs.toString() ? `?${qs.toString()}` : ''
  return apiRequest<CustomerInvoiceImportResultDto>(`/v1/invoices/import${suffix}`, {
    method: 'POST',
    body: formData,
  })
}

export function invoiceStatusMeta(status: InvoiceStatus): {
  label: string
  className: string
} {
  if (status === 'paid') {
    return {
      label: 'Lunas (Selesai)',
      className: 'bg-[#D9F0FB] text-[#063A5E]',
    }
  }
  if (status === 'partial') {
    return {
      label: 'Cicilan / DP',
      className: 'bg-[#FEF3C7] text-[#B45309]',
    }
  }
  return {
    label: 'Belum Lunas',
    className: 'bg-[#FEE2E2] text-[#DC2626]',
  }
}

function formatInvoiceDateIndo(raw: string | null | undefined): string {
  return formatTanggalId(raw)
}

export interface InvoicePaymentShareInfo {
  bankName?: string | null
  bankAccountNumber?: string | null
  bankAccountHolder?: string | null
  paymentAccounts?: Array<{
    bank_name: string
    account_number: string
    account_holder?: string | null
  }> | null
  hasQris?: boolean
  qrisImageUrl?: string | null
  paymentGateways?: ActivePaymentGatewaySummary[] | null
}

function buildAbsoluteMediaShareUrl(rawPath: string | null | undefined): string {
  const resolved = resolveMediaUrl(rawPath)
  if (!resolved) return ''
  if (/^https?:\/\//i.test(resolved)) return resolved
  if (typeof window !== 'undefined' && window.location?.origin) {
    return `${window.location.origin}${resolved.startsWith('/') ? resolved : `/${resolved}`}`
  }
  return resolved
}

export function buildInvoicePaymentInfoLines(paymentInfo?: InvoicePaymentShareInfo | null): string[] {
  if (!paymentInfo) return []
  const out: string[] = []
  const seenAccounts = new Set<string>()
  const pushAccount = (
    bank?: string | null,
    number?: string | null,
    holder?: string | null,
  ) => {
    const cleanBank = (bank || '').trim()
    const cleanNum = (number || '').trim()
    const cleanHolder = (holder || '').trim()
    if (!cleanBank || !cleanNum) return
    const key = `${cleanBank.toUpperCase()}::${cleanNum}`
    if (seenAccounts.has(key)) return
    seenAccounts.add(key)
    out.push(
      `- Transfer ${cleanBank}: *${cleanNum}*${cleanHolder ? ` (a.n. ${cleanHolder})` : ''}`,
    )
  }

  for (const acc of paymentInfo.paymentAccounts || []) {
    pushAccount(acc.bank_name, acc.account_number, acc.account_holder)
  }
  pushAccount(
    paymentInfo.bankName,
    paymentInfo.bankAccountNumber,
    paymentInfo.bankAccountHolder,
  )

  const qrisAbsUrl = buildAbsoluteMediaShareUrl(paymentInfo.qrisImageUrl)
  if (qrisAbsUrl) {
    out.push(`- QRIS Outlet: Siap scan (${qrisAbsUrl})`)
  } else if (paymentInfo.hasQris) {
    out.push('- QRIS Outlet: Tersedia pembayaran QRIS di outlet')
  }

  const activeGateways = (paymentInfo.paymentGateways || []).filter((g) => g.is_active)
  for (const gw of activeGateways) {
    const modeLabel = gw.environment === 'production' ? 'Online' : 'Sandbox'
    const merchant = gw.merchant_code ? ` · Kode: ${gw.merchant_code}` : ''
    out.push(`- Payment Gateway (${gw.display_name} · ${modeLabel}${merchant}): Aktif`)
  }
  return out
}

export function buildInvoiceWhatsappText(
  invoice: CustomerInvoiceDto,
  vendorName: string,
  vendorWhatsapp?: string | null,
  paymentInfo?: InvoicePaymentShareInfo | null,
): string {
  const safeVendorName = (vendorName || 'Usaha Niatra').trim() || 'Usaha Niatra'
  const safeVendorContact = (vendorWhatsapp || '').trim()

  const itemLines = invoice.items
    .map((it, idx) => {
      const base = `${idx + 1}. ${it.item_name} (${Number(it.qty)} ${it.unit} x ${formatRupiah(it.unit_price)}) = ${formatRupiah(it.subtotal)}`
      return it.item_notes && it.item_notes.trim()
        ? `${base}\n   Ket: ${it.item_notes.trim()}`
        : base
    })
    .join('\n')

  const isPaid = invoice.status === 'paid' || Number(invoice.remaining_amount) <= 0
  const statusText = isPaid
    ? 'SUDAH LUNAS (SELESAI)'
    : invoice.status === 'partial'
      ? `CICILAN / DP (Sisa Belum Lunas: ${formatRupiah(invoice.remaining_amount)})`
      : `BELUM LUNAS (Sisa Belum Lunas: ${formatRupiah(invoice.remaining_amount)})`

  const issuedText = formatInvoiceDateIndo(invoice.invoice_date)
  const dueText = invoice.due_date ? formatInvoiceDateIndo(invoice.due_date) : 'Segera / Tunai'
  const recText =
    invoice.billing_mode === 'recurring' && invoice.recurring_frequency
      ? `\nJadwal Rutin: ${RECURRING_FREQUENCY_LABELS[invoice.recurring_frequency] || invoice.recurring_frequency}`
      : ''

  const lines: string[] = [
    `*KUITANSI / TAGIHAN RESMI — ${safeVendorName}*`,
  ]
  if (safeVendorContact) {
    lines.push(`Kontak Outlet: ${safeVendorContact}`)
  }
  lines.push(
    `No. Kuitansi: *${invoice.invoice_no}*`,
    `Tanggal Terbit: ${issuedText}`,
    `Pelanggan: *${invoice.customer_name}*`,
    `Jatuh Tempo: ${dueText}${recText}`,
    '',
    '*Rincian Barang / Jasa:*',
    itemLines || '-',
    '',
    `Total Tagihan: *${formatRupiah(invoice.total_amount)}*`,
    `Sudah Dibayar: ${formatRupiah(invoice.paid_amount)}`,
    `Sisa Tagihan: *${formatRupiah(invoice.remaining_amount)}*`,
    `Status: *${statusText}*`,
  )
  if (invoice.last_payment_method) {
    lines.push(
      `Cara Bayar: ${formatInvoicePaymentMethodLabel(invoice.last_payment_method, invoice.last_payment_method_label)}`,
    )
  }
  if (Number(invoice.overpaid_amount || 0) > 0) {
    lines.push(
      `Kelebihan / Titipan Pelanggan: ${formatRupiah(invoice.overpaid_amount || '0')}`,
    )
  }
  if (!isPaid) {
    const channelLines = buildInvoicePaymentInfoLines(paymentInfo)
    if (channelLines.length > 0) {
      lines.push('', '*Info Cara Pembayaran:*', ...channelLines)
    }
  }
  if (invoice.notes && invoice.notes.trim()) {
    lines.push('', `Catatan: ${invoice.notes.trim()}`)
  }
  lines.push(
    '',
    `Terima kasih atas kepercayaan Anda kepada ${safeVendorName}${safeVendorContact ? ` (${safeVendorContact})` : ''}.`,
  )
  return lines.join('\n')
}

export function buildInvoiceWhatsappUrl(
  invoice: CustomerInvoiceDto,
  vendorName: string,
  vendorWhatsapp?: string | null,
  paymentInfo?: InvoicePaymentShareInfo | null,
): string {
  const message = encodeURIComponent(
    buildInvoiceWhatsappText(invoice, vendorName, vendorWhatsapp, paymentInfo),
  )
  const phone = normalizeWhatsappNumber(invoice.customer_whatsapp)
  if (phone) {
    return `https://wa.me/${phone}?text=${message}`
  }
  return `https://wa.me/?text=${message}`
}

export function buildInvoiceThermalReceiptPayload(
  invoice: CustomerInvoiceDto,
  settings: PosBootstrapReceiptSettings | null,
  fallbackFarmName: string,
): ThermalReceiptBridgePayload {
  const saleItems: PosSaleItemDto[] = invoice.items.map((it, idx) => ({
    id: it.id || idx + 1,
    source_mode: 'direct',
    koi_item_id: null,
    warehouse_id: null,
    item_name: `${it.item_name}${it.item_notes && it.item_notes.trim() ? ` [${it.item_notes.trim()}]` : ''} (${Number(it.qty)} ${it.unit})`,
    qty: Math.max(1, Math.round(Number(it.qty) || 1)),
    unit_hpp: null,
    unit_price: it.unit_price,
    subtotal_hpp: null,
    subtotal_price: it.subtotal,
    source_module: it.source_module,
    source_ref_id: it.source_ref_id,
    attachment_url: null,
  }))

  const farmName = settings?.farm_name || fallbackFarmName || 'Usaha Niatra'
  const waText = buildInvoiceWhatsappText(invoice, farmName, settings?.store_whatsapp ?? null)
  const isPaid = invoice.status === 'paid' || Number(invoice.remaining_amount) <= 0

  return {
    paperSize: settings?.receipt_paper_size || '58mm',
    farmName,
    farmAddress: settings?.farm_address ?? null,
    storeWhatsapp: settings?.store_whatsapp ?? null,
    show_whatsapp: settings?.receipt_show_whatsapp ?? true,
    headerNote: settings?.receipt_header_note || 'KUITANSI / TAGIHAN RESMI',
    footerNote: sanitizeUniversalFooterNote(
      settings?.receipt_footer_note,
      `Status: ${isPaid ? 'LUNAS' : 'BELUM LUNAS'} | Terima kasih.`,
    ),
    sale: {
      public_id: invoice.public_id,
      branch_id: invoice.branch_id || '',
      client_request_id: invoice.public_id,
      invoice_number: invoice.invoice_no,
      sale_date: invoice.created_at || invoice.invoice_date,
      customer_public_id: invoice.customer_public_id || null,
      customer_name: invoice.customer_name,
      customer_whatsapp: invoice.customer_whatsapp,
      shipping_recipient_name: null,
      shipping_recipient_phone: null,
      shipping_address: null,
      shipping_provider: null,
      shipping_fee: '0.00',
      packing_name: null,
      packing_fee: '0.00',
      has_shipping: false,
      shipping_payer: 'buyer',
      packing_payer: 'buyer',
      estimated_shipping_days: null,
      shipping_date: null,
      estimated_arrival_date: invoice.due_date,
      shipping_receipt_url: null,
      subtotal_sales: invoice.total_amount,
      discount_amount: '0.00',
      dpp_amount: invoice.total_amount,
      is_pkp_applied: Boolean(settings?.is_pkp),
      tax_percent: '0.00',
      tax_amount: '0.00',
      grand_total: invoice.total_amount,
      total_hpp: null,
      gross_profit: null,
      payment_method:
        invoice.last_payment_method &&
        invoice.last_payment_method !== 'other'
          ? invoice.last_payment_method
          : invoice.status === 'paid'
            ? 'cash'
            : 'tempo',
      payment_account_id: null,
      paid_amount: invoice.paid_amount,
      remaining_debt: invoice.remaining_amount,
      due_date: invoice.due_date,
      payment_status: invoice.status,
      notes: invoice.notes,
      attachment_url: null,
      whatsapp_receipt_text: waText,
      can_view_cost: false,
      items: saleItems.map((it) => ({
        ...it,
        unit_price: it.unit_price,
        subtotal_price: it.subtotal_price,
      })),
      created_at: invoice.created_at,
    },
  }
}

export async function getPriceEstimates(params?: {
  q?: string
  limit?: number
}): Promise<PriceEstimateListResponseDto> {
  const qs = new URLSearchParams()
  if (params?.q) qs.set('q', params.q)
  if (params?.limit) qs.set('limit', String(params.limit))
  const suffix = qs.toString() ? `?${qs.toString()}` : ''
  return apiRequest<PriceEstimateListResponseDto>(`/v1/invoices/estimates${suffix}`)
}

export async function createPriceEstimate(
  payload: PriceEstimateCreatePayload,
): Promise<PriceEstimateDto> {
  return apiRequest<PriceEstimateDto>('/v1/invoices/estimates', {
    method: 'POST',
    body: JSON.stringify(payload),
  })
}

export async function markPriceEstimateConverted(
  estimatePublicId: string,
  invoicePublicId: string,
  invoiceNo?: string | null,
): Promise<PriceEstimateDto> {
  return apiRequest<PriceEstimateDto>(
    `/v1/invoices/estimates/${encodeURIComponent(estimatePublicId)}/mark-converted`,
    {
      method: 'PATCH',
      body: JSON.stringify({
        invoice_public_id: invoicePublicId,
        invoice_no: invoiceNo || null,
      }),
    },
  )
}

export async function deletePriceEstimate(estimatePublicId: string): Promise<void> {
  await apiRequest<void>(`/v1/invoices/estimates/${encodeURIComponent(estimatePublicId)}`, {
    method: 'DELETE',
  })
}

export function buildEstimateWhatsappText(
  estimate: PriceEstimateDto,
  vendorName: string,
  vendorWhatsapp?: string | null,
): string {
  const safeVendorName = (vendorName || 'Usaha Niatra').trim() || 'Usaha Niatra'
  const safeVendorContact = (vendorWhatsapp || '').trim()
  const recipient = (estimate.recipient_name || '').trim() || 'Calon Pembeli / Umum'

  const itemLines = estimate.items
    .map((it, idx) => {
      const base = `${idx + 1}. ${it.item_name} (${Number(it.qty)} ${it.unit} x ${formatRupiah(it.unit_price)}) = ${formatRupiah(it.subtotal)}`
      return it.item_notes && it.item_notes.trim()
        ? `${base}\n   Ket: ${it.item_notes.trim()}`
        : base
    })
    .join('\n')

  const lines: string[] = [
    `*PERKIRAAN HARGA (BUKAN BUKTI BAYAR) — ${safeVendorName}*`,
  ]
  if (safeVendorContact) {
    lines.push(`Kontak Outlet: ${safeVendorContact}`)
  }
  lines.push(
    `No. Perkiraan: *${estimate.estimate_no}*`,
    `Tanggal: ${formatTanggalId(estimate.estimate_date)}`,
    `Untuk: *${recipient}*`,
  )
  if (estimate.valid_until) {
    lines.push(`Berlaku Sampai: ${formatTanggalId(estimate.valid_until)}`)
  }
  lines.push(
    '',
    '*Rincian Perkiraan Item / Jasa:*',
    itemLines,
    '',
    `Total Perkiraan Harga: *${formatRupiah(estimate.total_amount)}*`,
  )
  if (estimate.notes && estimate.notes.trim()) {
    lines.push('', `Catatan: ${estimate.notes.trim()}`)
  }
  lines.push(
    '',
    '_Catatan: Dokumen ini hanya perkiraan / penawaran harga sementara, BUKAN bukti bayar dan belum dicatat sebagai transaksi._',
  )
  return lines.join('\n')
}

export function buildEstimateWhatsappUrl(
  estimate: PriceEstimateDto,
  vendorName: string,
  vendorWhatsapp?: string | null,
): string {
  const message = encodeURIComponent(
    buildEstimateWhatsappText(estimate, vendorName, vendorWhatsapp),
  )
  const phone = normalizeWhatsappNumber(estimate.recipient_whatsapp)
  if (phone) {
    return `https://wa.me/${phone}?text=${message}`
  }
  return `https://wa.me/?text=${message}`
}

export function buildEstimateThermalReceiptPayload(
  estimate: PriceEstimateDto,
  settings: PosBootstrapReceiptSettings | null,
  fallbackFarmName: string,
): ThermalReceiptBridgePayload {
  const saleItems: PosSaleItemDto[] = estimate.items.map((it, idx) => ({
    id: it.id || idx + 1,
    source_mode: 'direct',
    koi_item_id: null,
    warehouse_id: null,
    item_name: `${it.item_name}${it.item_notes && it.item_notes.trim() ? ` [${it.item_notes.trim()}]` : ''} (${Number(it.qty)} ${it.unit})`,
    qty: Math.max(1, Math.round(Number(it.qty) || 1)),
    unit_hpp: null,
    unit_price: it.unit_price,
    subtotal_hpp: null,
    subtotal_price: it.subtotal,
    source_module: 'price_estimate',
    source_ref_id: estimate.estimate_no,
    attachment_url: null,
  }))

  const farmName = settings?.farm_name || fallbackFarmName || 'Usaha Niatra'
  const waText = buildEstimateWhatsappText(estimate, farmName, settings?.store_whatsapp ?? null)
  const recipient = (estimate.recipient_name || '').trim() || 'Calon Pembeli / Umum'

  return {
    paperSize: settings?.receipt_paper_size || '58mm',
    farmName,
    farmAddress: settings?.farm_address ?? null,
    storeWhatsapp: settings?.store_whatsapp ?? null,
    show_whatsapp: settings?.receipt_show_whatsapp ?? true,
    headerNote: 'PERKIRAAN HARGA (BUKAN BUKTI BAYAR)',
    footerNote: 'Estimasi/Penawaran sementara. Bukan bukti pembayaran sah.',
    sale: {
      public_id: estimate.public_id,
      branch_id: estimate.branch_id || '',
      client_request_id: estimate.public_id,
      invoice_number: estimate.estimate_no,
      sale_date: estimate.created_at || estimate.estimate_date,
      customer_public_id: null,
      customer_name: recipient,
      customer_whatsapp: estimate.recipient_whatsapp,
      shipping_recipient_name: null,
      shipping_recipient_phone: null,
      shipping_address: null,
      shipping_provider: null,
      shipping_fee: '0.00',
      packing_name: null,
      packing_fee: '0.00',
      has_shipping: false,
      shipping_payer: 'buyer',
      packing_payer: 'buyer',
      estimated_shipping_days: null,
      shipping_date: null,
      estimated_arrival_date: estimate.valid_until,
      shipping_receipt_url: null,
      subtotal_sales: estimate.total_amount,
      discount_amount: '0.00',
      dpp_amount: estimate.total_amount,
      is_pkp_applied: false,
      tax_percent: '0.00',
      tax_amount: '0.00',
      grand_total: estimate.total_amount,
      total_hpp: null,
      gross_profit: null,
      payment_method: 'cash',
      payment_account_id: null,
      paid_amount: '0.00',
      remaining_debt: '0.00',
      due_date: estimate.valid_until,
      payment_status: 'unpaid',
      notes: estimate.notes,
      attachment_url: null,
      whatsapp_receipt_text: waText,
      can_view_cost: false,
      items: saleItems,
      created_at: estimate.created_at,
    },
  }
}
