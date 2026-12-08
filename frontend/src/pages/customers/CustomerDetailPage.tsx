import { useCallback, useEffect, useState } from 'react'
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom'
import { AccessGuardNotice } from '../../components/AccessGuardNotice'
import { AppShell } from '../../components/AppShell'
import { CardLoadingSkeleton } from '../../components/CardLoadingSkeleton'
import {
  CustomerCreditBadge,
  CustomerCreditBanner,
  formatDueDateShort,
  formatDueStatusText,
} from '../../components/CustomerCreditBanner'
import { CustomerTransactionDetailModal } from '../../components/CustomerTransactionDetailModal'
import { GpsAddressCaptureButton } from '../../components/GpsAddressCaptureButton'
import { ReceiptA4ModernPrint } from '../../components/ReceiptA4ModernPrint'
import { ShippingLabelA5Print } from '../../components/ShippingLabelA5Print'
import { VoiceMicButton } from '../../components/VoiceMicButton'
import { FinancePageHeader } from '../../components/finance/FinancePageHeader'
import { ReceiptPreviewModal, paymentMethodLabel } from '../../components/pos/ReceiptPreviewModal'
import {
  CUSTOMERS_UPDATED_EVENT,
  deleteCustomer,
  getCustomerDetail,
  refreshCustomerSuggestionsCache,
  updateCustomer,
  type CustomerDetailDto,
  type CustomerDto,
  type CustomerPosSaleHistoryDto,
} from '../../services/customerService'
import { useSyncStatus } from '../../stores/syncStore'
import {
  triggerReceiptPrint,
  type PosSaleDto,
  type SalePaymentMethod,
  type SalePaymentStatus,
} from '../../services/posService'
import { billingCycleLabel } from '../../services/recurringService'
import { useAccess } from '../../utils/access'
import { formatTanggalId } from '../../utils/dateId'
import { type SyncStatusEventDetail } from '../../utils/androidBridge'
import {
  formatCompactItemsSummary,
  formatRupiah,
  normalizeWhatsappNumber,
} from '../../utils/formatters'
import { getStaggerStyle } from '../../utils/staggerAnimation'

function formatWaHref(waRaw: string | null | undefined): string | null {
  if (!waRaw) return null
  const digits = waRaw.replace(/\D/g, '')
  if (!digits) return null
  const normalized = digits.startsWith('0') ? `62${digits.slice(1)}` : digits
  return `https://wa.me/${normalized}`
}

function buildWhatsappShareUrl(
  sale: CustomerPosSaleHistoryDto,
  customer: CustomerDto | null,
): string {
  const invoiceNo = sale.invoice_no || sale.invoice_number
  const vendorName = sale.vendor_info?.name || 'Niatra Farm'
  const dateText = formatTanggalId(sale.transaction_date || sale.sale_date)
  const itemsText = (sale.items || []).map(
    (it) =>
      `- ${it.item_name} (${it.qty} ${it.unit || 'pcs'}) = ${formatRupiah(
        it.subtotal || it.subtotal_price,
      )}`,
  )
  const debtNum = Number(sale.remaining_debt || 0)
  const statusLines =
    debtNum <= 0
      ? ['Status: *LUNAS*']
      : [
          `Sudah Dibayar / DP: ${formatRupiah(sale.paid_amount)}`,
          `Sisa Kekurangan / Piutang: *${formatRupiah(sale.remaining_debt)}*`,
          sale.due_date ? `Jatuh Tempo: ${formatDueDateShort(sale.due_date)}` : '',
        ].filter(Boolean)

  const lines = [
    `*${vendorName}*`,
    `No. Kuitansi: *${invoiceNo}*`,
    `Tanggal: ${dateText}`,
    `Pembeli: ${customer?.name || sale.shipping_recipient_name || 'Pelanggan'}`,
    ...(itemsText.length > 0 ? ['Rincian:', ...itemsText] : []),
    `Total Transaksi: *${formatRupiah(sale.grand_total)}*`,
    ...statusLines,
    sale.has_shipping
      ? `Pengiriman: ${sale.shipping_provider || 'Ekspedisi'}${
          sale.shipping_address ? ` (${sale.shipping_address})` : ''
        }`
      : '',
  ].filter(Boolean)

  const text = encodeURIComponent(lines.join('\n'))
  const normalizedPhone = normalizeWhatsappNumber(
    customer?.whatsapp || customer?.phone || sale.shipping_recipient_phone,
  )
  return normalizedPhone
    ? `https://wa.me/${normalizedPhone}?text=${text}`
    : `https://wa.me/?text=${text}`
}

function toPosSaleDto(
  sale: CustomerPosSaleHistoryDto,
  customer: CustomerDto | null,
): PosSaleDto {
  const invoiceNo = sale.invoice_no || sale.invoice_number
  const waText = decodeURIComponent(
    buildWhatsappShareUrl(sale, customer).split('text=')[1] || '',
  )
  return {
    public_id: sale.public_id,
    branch_id: customer?.branch_id || '',
    client_request_id: sale.public_id,
    invoice_number: invoiceNo,
    invoice_no: invoiceNo,
    transaction_code: invoiceNo,
    sale_date: sale.transaction_date || sale.sale_date,
    customer_public_id: customer?.public_id ?? null,
    customer_name: customer?.name || sale.shipping_recipient_name || 'Pelanggan',
    customer_company_name: customer?.company_name ?? null,
    customer_whatsapp:
      customer?.whatsapp || customer?.phone || sale.shipping_recipient_phone || null,
    shipping_recipient_name:
      sale.shipping_recipient_name || customer?.name || null,
    shipping_recipient_phone:
      sale.shipping_recipient_phone || customer?.whatsapp || customer?.phone || null,
    shipping_address: sale.shipping_address || customer?.address || null,
    vendor_info: sale.vendor_info
      ? {
          name: sale.vendor_info.name,
          address: sale.vendor_info.address,
          phone: sale.vendor_info.phone,
          whatsapp: sale.vendor_info.whatsapp,
          logo_url: sale.vendor_info.logo_url,
        }
      : null,
    shipping_provider: sale.shipping_provider ?? null,
    shipping_fee: sale.shipping_cost ?? '0.00',
    packing_name: null,
    packing_fee: sale.packing_cost ?? '0.00',
    has_shipping: Boolean(sale.has_shipping),
    shipping_payer: sale.shipping_payer || 'buyer',
    packing_payer: sale.packing_payer || 'buyer',
    estimated_shipping_days: sale.estimated_shipping_days ?? null,
    shipping_date: sale.shipping_date ?? null,
    estimated_arrival_date: sale.estimated_arrival_date ?? null,
    shipping_receipt_url: sale.shipping_receipt_url ?? null,
    subtotal_sales: sale.subtotal_amount ?? sale.grand_total,
    discount_amount: sale.discount_amount ?? '0.00',
    dpp_amount: sale.subtotal_amount ?? sale.grand_total,
    is_pkp_applied: Boolean(sale.is_pkp_applied),
    tax_percent: sale.tax_percent ?? '0.00',
    tax_amount: sale.tax_amount ?? '0.00',
    grand_total: sale.grand_total,
    total_hpp: null,
    gross_profit: null,
    payment_method: (sale.payment_method || 'cash') as SalePaymentMethod,
    payment_account_id: null,
    paid_amount: sale.paid_amount,
    remaining_debt: sale.remaining_debt,
    due_date: sale.due_date ?? null,
    payment_status: sale.payment_status as SalePaymentStatus,
    notes: sale.notes ?? null,
    attachment_url: sale.attachment_url ?? null,
    whatsapp_receipt_text: waText,
    can_view_cost: false,
    items: (sale.items || []).map((it) => ({
      id: it.id,
      source_mode: it.unit === 'ekor' ? 'catalog' : 'direct',
      koi_item_id: null,
      warehouse_id: null,
      item_name: it.item_name,
      qty: it.qty,
      unit_hpp: null,
      unit_price: it.unit_price,
      subtotal_hpp: null,
      subtotal_price: it.subtotal || it.subtotal_price,
      attachment_url: it.attachment_url ?? null,
    })),
    created_at: sale.transaction_date || sale.sale_date,
  }
}

export function CustomerDetailPage() {
  const { publicId } = useParams<{ publicId: string }>()
  const navigate = useNavigate()
  const { canAccess } = useAccess()
  const { isOnline, pendingCount, syncing } = useSyncStatus()
  const canView = canAccess('pos', 'view') || canAccess('finance_sak', 'view')
  const canCreateEdit = canAccess('pos', 'create_edit') || canAccess('finance_sak', 'create_edit')
  const canDelete = canAccess('pos', 'delete') || canAccess('finance_sak', 'delete')
  const canCreateFinance = canAccess('finance_sak', 'create_edit')
  const location = useLocation()
  const flashSuccess = (location.state as { successMessage?: string } | null)?.successMessage || ''

  const [detail, setDetail] = useState<CustomerDetailDto | null>(null)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [receiptSale, setReceiptSale] = useState<PosSaleDto | null>(null)
  const [shippingLabelSale, setShippingLabelSale] = useState<PosSaleDto | null>(null)
  const [detailSale, setDetailSale] = useState<CustomerPosSaleHistoryDto | null>(null)
  const [a4ReceiptSale, setA4ReceiptSale] = useState<CustomerPosSaleHistoryDto | null>(null)
  const [errorMsg, setErrorMsg] = useState('')
  const [successMsg, setSuccessMsg] = useState(flashSuccess)

  // State form lengkapi / edit profil langsung di /app/customers/:publicId
  const [name, setName] = useState('')
  const [companyName, setCompanyName] = useState('')
  const [whatsapp, setWhatsapp] = useState('')
  const [email, setEmail] = useState('')
  const [city, setCity] = useState('')
  const [address, setAddress] = useState('')
  const [notes, setNotes] = useState('')

  const syncFormFromCustomer = useCallback((res: CustomerDetailDto) => {
    const c = res.customer
    setName(c.name)
    setCompanyName(c.company_name || '')
    setWhatsapp(c.whatsapp || c.phone || '')
    setEmail(c.email || '')
    setCity(c.city || '')
    setAddress(c.address || '')
    setNotes(c.notes || '')
  }, [])

  const loadDetail = useCallback(async () => {
    if (!canView || !publicId) return
    setLoading(true)
    setErrorMsg('')
    try {
      const res = await getCustomerDetail(publicId)
      setDetail(res)
      syncFormFromCustomer(res)
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal memuat detail pelanggan.')
    } finally {
      setLoading(false)
    }
  }, [canView, publicId, syncFormFromCustomer])

  useEffect(() => {
    void loadDetail()
  }, [loadDetail])

  useEffect(() => {
    if (!detail || location.hash !== '#riwayat') return
    const el = document.getElementById('riwayat')
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' })
    }
  }, [detail, location.hash])

  useEffect(() => {
    if (!canView || !publicId) return
    const handleReload = () => {
      void loadDetail()
    }
    const handleNetwork = (ev: Event) => {
      const detailEv = (ev as CustomEvent<{ online?: boolean }>).detail
      if (detailEv?.online !== false) handleReload()
    }
    const handleSyncDone = (ev: Event) => {
      const detailEv = (ev as CustomEvent<SyncStatusEventDetail>).detail
      if (Array.isArray(detailEv?.synced_ids) && detailEv.synced_ids.length > 0) handleReload()
    }
    window.addEventListener('online', handleReload)
    window.addEventListener('niatra-network-change', handleNetwork)
    window.addEventListener('niatra-sync-status', handleSyncDone)
    window.addEventListener(CUSTOMERS_UPDATED_EVENT, handleReload)
    return () => {
      window.removeEventListener('online', handleReload)
      window.removeEventListener('niatra-network-change', handleNetwork)
      window.removeEventListener('niatra-sync-status', handleSyncDone)
      window.removeEventListener(CUSTOMERS_UPDATED_EVENT, handleReload)
    }
  }, [canView, loadDetail, publicId])

  async function handleSaveProfile(event: React.FormEvent) {
    event.preventDefault()
    if (!canCreateEdit || !publicId || saving) return
    setErrorMsg('')
    setSuccessMsg('')

    const cleanName = name.trim()
    if (cleanName.length < 2) {
      setErrorMsg('Nama pembeli / pelanggan wajib minimal 2 huruf.')
      return
    }

    setSaving(true)
    try {
      const updated = await updateCustomer(publicId, {
        name: cleanName,
        company_name: companyName.trim() || null,
        whatsapp: whatsapp.trim() || null,
        phone: whatsapp.trim() || null,
        email: email.trim() || null,
        city: city.trim() || null,
        address: address.trim() || null,
        notes: notes.trim() || null,
      })
      void refreshCustomerSuggestionsCache()
      await loadDetail()
      setSuccessMsg(
        updated.offline_queued
          ? `Perubahan profil '${cleanName}' tersimpan offline di HP & akan otomatis disinkronkan saat online.`
          : `Profil member '${cleanName}' berhasil diperbarui.`,
      )
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal menyimpan profil pelanggan.')
    } finally {
      setSaving(false)
    }
  }

  function handleThermalPrint(sale: CustomerPosSaleHistoryDto) {
    setErrorMsg('')
    setSuccessMsg('')
    const posDto = toPosSaleDto(sale, detail?.customer || null)
    const mode = triggerReceiptPrint(
      {
        paperSize: '58mm',
        farmName: sale.vendor_info?.name || 'Niatra Farm',
        farmAddress: sale.vendor_info?.address ?? null,
        storeWhatsapp: sale.vendor_info?.whatsapp ?? sale.vendor_info?.phone ?? null,
        show_whatsapp: Boolean(
          sale.vendor_info?.whatsapp || sale.vendor_info?.phone,
        ),
        headerNote: null,
        footerNote: null,
        sale: posDto,
      },
      (res) => {
        if (res.success) {
          setSuccessMsg(
            `Struk ${posDto.invoice_number} dicetak ke ${res.printerName || 'Printer Thermal'}.`,
          )
        } else {
          setErrorMsg(res.message)
        }
      },
    )
    if (mode === 'browser') {
      setDetailSale(null)
      setReceiptSale(posDto)
    } else {
      setSuccessMsg(
        `Mengirim struk ${posDto.invoice_number} ke printer thermal Bluetooth...`,
      )
    }
  }

  function handleSendSaleWhatsapp(sale: CustomerPosSaleHistoryDto) {
    const url = buildWhatsappShareUrl(sale, detail?.customer || null)
    window.open(url, '_blank', 'noopener,noreferrer')
  }

  function handleOpenShippingLabelA5(sale: CustomerPosSaleHistoryDto) {
    setShippingLabelSale(toPosSaleDto(sale, detail?.customer || null))
  }

  async function handleDeactivate() {
    if (!canDelete || !publicId || deleting) return
    setDeleting(true)
    setErrorMsg('')
    try {
      await deleteCustomer(publicId)
      void refreshCustomerSuggestionsCache()
      navigate('/app/customers', {
        replace: true,
        state: { successMessage: `Member '${name || 'Pelanggan'}' dinonaktifkan.` },
      })
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal menonaktifkan pelanggan.')
    } finally {
      setDeleting(false)
    }
  }

  const cust = detail?.customer
  const waHref = formatWaHref(whatsapp || cust?.whatsapp || cust?.phone)

  return (
    <AppShell title={cust?.name || 'Detail Pelanggan'} subtitle="Profil Member, Toko & Riwayat">
      {!canView ? (
        <AccessGuardNotice
          badgeText="Akses Terbatas"
          title="Detail Pelanggan Tidak Dibuka"
          message="Peran akun Anda belum memiliki izin melihat data pelanggan."
        />
      ) : (
        <div className="flex flex-col gap-[8px] lg:gap-4">
          <FinancePageHeader
            title={cust?.name || 'Detail Pelanggan'}
            subtitle={
              cust
                ? [cust.company_name, cust.city].filter(Boolean).join(' · ') || 'Profil Member Farm'
                : undefined
            }
            backTo="/app/customers"
            backLabel="Data Pelanggan"
            primaryAction={
              waHref ? (
                <a
                  href={waHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex min-h-[38px] items-center justify-center rounded-[10px] bg-[#0A6EBD] px-3 text-[12px] font-extrabold text-white transition hover:bg-[#085A9C]"
                >
                  Chat WhatsApp
                </a>
              ) : undefined
            }
          />

          {(!isOnline || detail?.is_cached_offline || pendingCount > 0 || syncing) && (
            <div
              data-testid="customer-detail-sync-banner"
              className="flex flex-col gap-2 rounded-[12px] border border-[#2EC5E6]/60 bg-[#E6F4FB] px-3 py-2 text-[#063A5E] sm:flex-row sm:items-center sm:justify-between"
            >
              <p className="text-[12px] font-bold">
                {syncing
                  ? 'Menyinkronkan detail & piutang pelanggan...'
                  : cust?.public_id.startsWith('offline-cust-')
                    ? 'Pelanggan baru tersimpan offline — menunggu kirim ke server untuk sinkron riwayat nota.'
                    : !isOnline || detail?.is_cached_offline
                      ? 'Mode Offline — menampilkan profil & ringkasan terakhir yang tersimpan di HP.'
                      : `${pendingCount} perubahan lokal menunggu sinkronisasi otomatis.`}
              </p>
              <button
                type="button"
                onClick={() => void loadDetail()}
                className="inline-flex min-h-[44px] shrink-0 items-center justify-center rounded-[12px] bg-[#0A6EBD] px-3.5 text-[12px] font-bold text-white hover:bg-[#063A5E]"
              >
                Segarkan
              </button>
            </div>
          )}

          {successMsg && (
            <div className="rounded-[12px] border border-[var(--blue-pond)]/35 bg-[var(--aqua-soft)] px-3 py-2 text-[12px] font-semibold text-[var(--blue-deep)]">
              {successMsg}
            </div>
          )}

          {errorMsg && (
            <div
              role="alert"
              className="rounded-[12px] border border-[var(--danger)]/35 bg-[var(--danger-bg)] px-3 py-2 text-[12px] font-semibold text-[var(--danger)]"
            >
              {errorMsg}
            </div>
          )}

          {loading ? (
            <div className="flex flex-col gap-3">
              <CardLoadingSkeleton variant="detail" label="Menyiapkan profil & status piutang pelanggan..." />
              <div className="grid grid-cols-2 gap-[6px] sm:grid-cols-3 lg:grid-cols-5 lg:gap-3">
                <CardLoadingSkeleton variant="metric" label="Total Transaksi" />
                <CardLoadingSkeleton variant="metric" label="Total Belanja" />
                <CardLoadingSkeleton variant="metric" label="Sisa Piutang" />
                <CardLoadingSkeleton variant="metric" label="Jatuh Tempo" />
                <CardLoadingSkeleton variant="metric" label="Kolektibilitas" className="col-span-2 sm:col-span-1" />
              </div>
              <CardLoadingSkeleton variant="list" rows={4} label="Menyiapkan riwayat transaksi..." />
            </div>
          ) : !detail || !cust ? (
            <div className="pond-card p-4 text-center text-[var(--text-muted)]">
              Data pelanggan tidak ditemukan.
            </div>
          ) : (
            <>
              {/* Banner Status Kolektibilitas & Rekomendasi */}
              <CustomerCreditBanner
                credit={detail.summary}
                customerName={cust.name}
                testId="customer-detail-credit-banner"
              />

              {/* Ringkasan Keuangan, Piutang, Jatuh Tempo & Kolektibilitas */}
              <section className="anim-stagger-group grid grid-cols-2 gap-[6px] sm:grid-cols-3 lg:grid-cols-5 lg:gap-3">
                <div className="pond-card anim-stagger-item p-[8px] lg:p-3.5">
                  <p className="pond-meta font-semibold text-[var(--text-muted)]">Total Transaksi</p>
                  <p className="mt-0.5 text-[14px] font-extrabold text-[#063A5E] lg:text-[17px]">
                    {detail.summary.pos_transaction_count} Nota ·{' '}
                    {formatRupiah(detail.summary.total_pos_spent)}
                  </p>
                  <p className="mt-0.5 text-[10px] font-medium text-[var(--text-muted)]">
                    Gabungan POS, Tagihan, &amp; Rutin
                  </p>
                </div>
                <div className="pond-card anim-stagger-item p-[8px] lg:p-3.5">
                  <p className="pond-meta font-semibold text-[var(--text-muted)]">Sudah Dibayar</p>
                  <p className="mt-0.5 text-[14px] font-extrabold text-[#0A6EBD] lg:text-[17px]">
                    {formatRupiah(
                      detail.summary.total_pos_paid ?? detail.summary.total_pos_spent,
                    )}
                  </p>
                </div>
                <div className="pond-card anim-stagger-item p-[8px] lg:p-3.5">
                  <p className="pond-meta font-semibold text-[var(--text-muted)]">
                    Sisa Hutang / Piutang
                  </p>
                  <p
                    className={`mt-0.5 text-[14px] font-extrabold lg:text-[17px] ${
                      Number(detail.summary.total_pos_debt || 0) > 0
                        ? 'text-[#DC2626]'
                        : 'text-[#0A6EBD]'
                    }`}
                  >
                    {formatRupiah(detail.summary.total_pos_debt || '0.00')}
                  </p>
                </div>
                <div className="pond-card anim-stagger-item p-[8px] lg:p-3.5">
                  <p className="pond-meta font-semibold text-[var(--text-muted)]">
                    Jatuh Tempo Terdekat
                  </p>
                  <p className="mt-0.5 text-[13px] font-extrabold text-[#063A5E] lg:text-[15px]">
                    {formatDueDateShort(detail.summary.nearest_due_date)}
                  </p>
                  {(detail.summary.max_overdue_days ?? 0) > 0 && (
                    <p className="text-[10.5px] font-bold text-[#DC2626]">
                      Lewat {detail.summary.max_overdue_days} hari
                    </p>
                  )}
                </div>
                <div className="pond-card anim-stagger-item col-span-2 p-[8px] sm:col-span-1 lg:p-3.5">
                  <p className="pond-meta font-semibold text-[var(--text-muted)]">
                    Status Kolektibilitas
                  </p>
                  <div className="mt-1">
                    <CustomerCreditBadge credit={detail.summary} />
                  </div>
                </div>
              </section>

              {(detail.unpaid_pos_sales?.length ?? 0) > 0 && (
                <section className="pond-card flex flex-col gap-2 border-[#DC2626]/35 p-[8px] sm:p-3 lg:p-4">
                  <h2 className="pond-h2 text-[#DC2626]">
                    Nota Belum Lunas / DP ({detail.unpaid_pos_sales?.length})
                  </h2>
                  <div className="divide-y divide-[var(--border-soft)]">
                    {detail.unpaid_pos_sales?.map((inv, idx) => (
                      <div
                        key={inv.public_id}
                        style={getStaggerStyle(idx)}
                        className="anim-stagger-card flex flex-wrap items-center justify-between gap-2 py-2 text-[12px]"
                      >
                        <div className="min-w-0 flex-1">
                          <p className="font-extrabold text-[#063A5E]">{inv.invoice_number}</p>
                          <p className="pond-meta text-[var(--text-muted)]">
                            Total {formatRupiah(inv.grand_total)} · Dibayar{' '}
                            {formatRupiah(inv.paid_amount)}
                          </p>
                          <p
                            className={`text-[11px] font-bold ${
                              (inv.overdue_days ?? 0) > 0 ? 'text-[#DC2626]' : 'text-[#D97706]'
                            }`}
                          >
                            Sisa {formatRupiah(inv.remaining_debt)} ·{' '}
                            {formatDueStatusText(inv.due_date, inv.overdue_days ?? 0)}
                          </p>
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5">
                          {canCreateFinance && (
                            <Link
                              to={`/app/finance/receivables/${inv.public_id}/pay`}
                              className="pond-btn-primary inline-flex min-h-[34px] items-center px-3 text-[11px]"
                            >
                              Bayar Piutang
                            </Link>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                </section>
              )}

              {/* Form Penuh Lengkapi / Perbarui Profil Pelanggan */}
              <section className="pond-card p-[8px] sm:p-3 lg:p-4">
                <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="pond-h2 text-[var(--blue-navy-text)]">
                      Lengkapi &amp; Edit Profil Member
                    </h2>
                    <p className="pond-meta text-[var(--text-muted)]">
                      Isi Nama Perusahaan/Toko, WhatsApp, Email, dan Alamat pelanggan Anda.
                    </p>
                  </div>
                  {cust.is_incomplete && (
                    <span className="pond-chip bg-[#FEF3C7] px-2.5 py-0.5 text-[10.5px] font-bold text-[#B45309]">
                      Perlu Dilengkapi
                    </span>
                  )}
                </div>

                <form onSubmit={(e) => void handleSaveProfile(e)} className="flex flex-col gap-2.5">
                  <div className="grid grid-cols-1 gap-[6px] sm:grid-cols-2 sm:gap-2">
                    <div>
                      <label htmlFor="det-name" className="pond-meta font-bold text-[var(--blue-navy-text)]">
                        Nama Pembeli / Pelanggan *
                      </label>
                      <input
                        id="det-name"
                        type="text"
                        required
                        disabled={!canCreateEdit}
                        value={name}
                        onChange={(e) => setName(e.target.value)}
                        className="pond-input mt-0.5 w-full px-3 font-bold"
                      />
                    </div>
                    <div>
                      <label htmlFor="det-company" className="pond-meta font-bold text-[var(--blue-navy-text)]">
                        Nama Perusahaan / Toko
                      </label>
                      <input
                        id="det-company"
                        type="text"
                        disabled={!canCreateEdit}
                        value={companyName}
                        onChange={(e) => setCompanyName(e.target.value)}
                        placeholder="Contoh: Toko Koi Jaya"
                        className="pond-input mt-0.5 w-full px-3"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 gap-[6px] sm:grid-cols-3 sm:gap-2">
                    <div>
                      <label htmlFor="det-wa" className="pond-meta font-bold text-[var(--blue-navy-text)]">
                        Nomor HP / WhatsApp
                      </label>
                      <input
                        id="det-wa"
                        type="tel"
                        disabled={!canCreateEdit}
                        value={whatsapp}
                        onChange={(e) => setWhatsapp(e.target.value)}
                        placeholder="081234567890"
                        className="pond-input mt-0.5 w-full px-3"
                      />
                    </div>
                    <div>
                      <label htmlFor="det-email" className="pond-meta font-bold text-[var(--blue-navy-text)]">
                        Alamat Email
                      </label>
                      <input
                        id="det-email"
                        type="email"
                        disabled={!canCreateEdit}
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder="nama@email.com"
                        className="pond-input mt-0.5 w-full px-3"
                      />
                    </div>
                    <div>
                      <label htmlFor="det-city" className="pond-meta font-bold text-[var(--blue-navy-text)]">
                        Kota / Kabupaten
                      </label>
                      <input
                        id="det-city"
                        type="text"
                        disabled={!canCreateEdit}
                        value={city}
                        onChange={(e) => setCity(e.target.value)}
                        placeholder="Contoh: Blitar"
                        className="pond-input mt-0.5 w-full px-3"
                      />
                    </div>
                  </div>

                  <div className="flex flex-col gap-1.5">
                    <label htmlFor="det-address" className="pond-meta font-bold text-[var(--blue-navy-text)]">
                      Alamat Lengkap
                    </label>
                    <textarea
                      id="det-address"
                      rows={2}
                      disabled={!canCreateEdit}
                      value={address}
                      onChange={(e) => setAddress(e.target.value)}
                      placeholder="Alamat pengiriman atau lokasi usaha pelanggan"
                      className="pond-input w-full p-2.5"
                    />
                    <GpsAddressCaptureButton
                      value={address}
                      disabled={!canCreateEdit}
                      onChange={(nextAddress) => setAddress(nextAddress)}
                      label="Ambil Alamat GPS"
                    />
                  </div>

                  <div className="flex flex-col gap-1.5">
                    <label htmlFor="det-notes" className="pond-meta font-bold text-[var(--blue-navy-text)]">
                      Catatan
                    </label>
                    <textarea
                      id="det-notes"
                      rows={2}
                      disabled={!canCreateEdit}
                      value={notes}
                      onChange={(e) => setNotes(e.target.value)}
                      placeholder="Catatan tambahan"
                      className="pond-input w-full p-2.5"
                    />
                    <VoiceMicButton
                      value={notes}
                      disabled={!canCreateEdit}
                      onChange={setNotes}
                      label="Dikte Catatan Pelanggan"
                    />
                  </div>

                  {canCreateEdit && (
                    <div className="flex flex-wrap gap-2 pt-1">
                      <button
                        type="submit"
                        data-testid="customer-save-btn"
                        disabled={saving}
                        className="pond-btn-primary min-h-[44px] flex-1 px-4 text-[13.5px] disabled:opacity-55"
                      >
                        {saving ? 'Menyimpan Perubahan...' : 'Simpan Perubahan'}
                      </button>
                      {canDelete && (
                        <button
                          type="button"
                          disabled={deleting}
                          onClick={() => void handleDeactivate()}
                          className="min-h-[44px] rounded-[12px] border border-[#EF4444]/40 bg-[#FEE2E2] px-3.5 text-[12px] font-bold text-[#EF4444]"
                        >
                          {deleting ? 'Menonaktifkan...' : 'Nonaktifkan'}
                        </button>
                      )}
                    </div>
                  )}
                </form>
              </section>

              {/* Blok Jadwal Tagihan Rutin */}
              <section className="pond-card flex flex-col gap-2 p-[8px] sm:p-3 lg:p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="pond-h2 text-[var(--blue-navy-text)]">
                    Jadwal Tagihan Rutin (Pemasukan Tetap)
                  </h2>
                  {canCreateFinance && (
                    <Link
                      to={`/app/finance/recurring-incomes/new?customer=${cust.public_id}`}
                      className="pond-btn-primary inline-flex min-h-[38px] items-center px-3 text-[12px]"
                    >
                      + Tambah Tagihan Rutin
                    </Link>
                  )}
                </div>

                {detail.recurring_schedules.length === 0 ? (
                  <p className="pond-meta py-2 text-[var(--text-muted)]">
                    Belum ada jadwal tagihan rutin untuk pelanggan ini.
                  </p>
                ) : (
                  <div className="grid grid-cols-1 gap-[6px] md:grid-cols-2">
                    {detail.recurring_schedules.map((sched, idx) => (
                      <div
                        key={sched.public_id}
                        style={getStaggerStyle(idx)}
                        className="anim-stagger-card flex items-start justify-between gap-2 rounded-[12px] border border-[var(--border)] bg-[var(--blue-water-bg-2)] p-2.5"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5">
                            <span
                              className={`pond-chip px-2 py-0.5 text-[10px] font-bold ${
                                sched.is_active
                                  ? 'bg-[#0A6EBD] text-white'
                                  : 'bg-slate-200 text-slate-700'
                              }`}
                            >
                              {sched.is_active ? 'Aktif' : 'Nonaktif'}
                            </span>
                            <span className="pond-meta font-semibold text-[var(--blue-deep)]">
                              {billingCycleLabel(sched.billing_cycle)}
                            </span>
                          </div>
                          <p className="mt-1 truncate text-[13px] font-bold text-[var(--blue-navy-text)]">
                            {sched.title}
                          </p>
                          <p className="pond-meta text-[var(--text-muted)]">
                            Jadwal Berikutnya: {formatTanggalId(sched.next_run_date)}
                          </p>
                        </div>
                        <p className="shrink-0 text-[13.5px] font-extrabold text-[#0A6EBD]">
                          {formatRupiah(sched.amount)}
                        </p>
                      </div>
                    ))}
                  </div>
                )}
              </section>

              {/* Blok Daftar Tagihan & Kuitansi Rutin */}
              <section className="pond-card flex flex-col gap-2 p-[8px] sm:p-3 lg:p-4">
                <h2 className="pond-h2 text-[var(--blue-navy-text)]">
                  Daftar Tagihan &amp; Kuitansi Rutin ({detail.recurring_invoices.length})
                </h2>

                {detail.recurring_invoices.length === 0 ? (
                  <p className="pond-meta py-2 text-[var(--text-muted)]">
                    Belum ada tagihan rutin yang diterbitkan untuk pelanggan ini.
                  </p>
                ) : (
                  <div className="grid grid-cols-1 gap-[6px] md:grid-cols-2">
                    {detail.recurring_invoices.map((inv, idx) => {
                      const isPaid = inv.status === 'paid'
                      return (
                        <div
                          key={inv.public_id}
                          style={getStaggerStyle(idx)}
                          className="anim-stagger-card flex flex-col justify-between gap-2 rounded-[12px] border border-[var(--border)] bg-white p-2.5"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-1">
                                <span
                                  className={`pond-chip px-2 py-0.5 text-[10px] font-bold ${
                                    isPaid
                                      ? 'bg-[#0A6EBD] text-white'
                                      : 'bg-[var(--danger-bg)] text-[#EF4444]'
                                  }`}
                                >
                                  {isPaid ? 'Lunas' : 'Belum Lunas'}
                                </span>
                                <span className="pond-meta font-bold text-[var(--blue-deep)]">
                                  {inv.period_label}
                                </span>
                              </div>
                              <p className="mt-1 text-[12.5px] font-extrabold text-[var(--blue-navy-text)]">
                                {inv.invoice_number}
                              </p>
                              <p className="pond-meta truncate text-[var(--text-muted)]">
                                {inv.title} · Jatuh tempo: {formatTanggalId(inv.due_date)}
                              </p>
                            </div>
                            <p
                              className={`shrink-0 text-[14px] font-extrabold ${
                                isPaid ? 'text-[#0A6EBD]' : 'text-[#EF4444]'
                              }`}
                            >
                              {formatRupiah(inv.grand_total)}
                            </p>
                          </div>

                          <div className="flex flex-wrap gap-1.5 border-t border-[var(--border-soft)] pt-2">
                            <Link
                              to={`/app/finance/documents/a4/${inv.public_id}`}
                              className="pond-btn-secondary inline-flex min-h-[36px] flex-1 items-center justify-center px-2.5 text-[11.5px]"
                            >
                              Invoice A4
                            </Link>
                            {!isPaid && canCreateFinance && (
                              <Link
                                to={`/app/finance/recurring-invoices/${inv.public_id}/pay`}
                                className="pond-btn-primary inline-flex min-h-[36px] flex-1 items-center justify-center px-2.5 text-[11.5px]"
                              >
                                Tandai Lunas
                              </Link>
                            )}
                          </div>
                        </div>
                      )
                    })}
                  </div>
                )}
              </section>

              {/* Blok Daftar Tagihan & Kuitansi Pelanggan */}
              <section
                data-testid="customer-invoices-section"
                className="pond-card flex flex-col gap-2 p-[8px] sm:p-3 lg:p-4"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="pond-h2 text-[var(--blue-navy-text)]">
                      Tagihan &amp; Kuitansi Pelanggan ({detail.customer_invoices?.length ?? 0})
                    </h2>
                    <p className="pond-meta text-[var(--text-muted)]">
                      Faktur satu kali, tagihan bulanan, dan riwayat pembayarannya.
                    </p>
                  </div>
                  {canCreateFinance && (
                    <Link
                      to="/app/finance/invoices"
                      className="pond-btn-secondary inline-flex min-h-[44px] items-center px-3 text-[12px]"
                    >
                      Buka Menu Tagihan
                    </Link>
                  )}
                </div>

                {(detail.customer_invoices?.length ?? 0) === 0 ? (
                  <p className="pond-meta py-2 text-[var(--text-muted)]">
                    Belum ada tagihan atau kuitansi yang tercatat untuk pelanggan ini.
                  </p>
                ) : (
                  <div className="grid grid-cols-1 gap-[6px] md:grid-cols-2">
                    {detail.customer_invoices?.map((cinv, idx) => {
                      const isPaid = cinv.status === 'paid'
                      const isPartial = cinv.status === 'partial'
                      const remDebt = Number(cinv.remaining_amount || 0)
                      return (
                        <div
                          key={cinv.public_id}
                          style={getStaggerStyle(idx)}
                          className="anim-stagger-card flex flex-col justify-between gap-2 rounded-[12px] border border-[var(--border)] bg-white p-2.5"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0 flex-1">
                              <div className="flex flex-wrap items-center gap-1">
                                <span
                                  className={`pond-chip px-2 py-0.5 text-[10px] font-bold ${
                                    isPaid
                                      ? 'bg-[#0A6EBD] text-white'
                                      : isPartial
                                        ? 'bg-[#FEF3C7] text-[#B45309]'
                                        : 'bg-[var(--danger-bg)] text-[#EF4444]'
                                  }`}
                                >
                                  {isPaid ? 'Lunas' : isPartial ? 'Cicilan / DP' : 'Belum Lunas'}
                                </span>
                                <span className="pond-meta font-semibold text-[var(--blue-deep)]">
                                  {formatTanggalId(cinv.invoice_date)}
                                </span>
                              </div>
                              <p className="mt-1 truncate text-[13px] font-extrabold text-[var(--blue-navy-text)]">
                                {cinv.invoice_no}
                              </p>
                              {(cinv.items_summary?.length ?? 0) > 0 && (
                                <p className="mt-0.5 truncate text-[11px] font-semibold text-[#0A6EBD]">
                                  {cinv.items_summary?.join(', ')}
                                </p>
                              )}
                              <p className="pond-meta text-[var(--text-muted)]">
                                Dibayar {formatRupiah(cinv.paid_amount)}
                                {remDebt > 0 ? ` · Sisa ${formatRupiah(cinv.remaining_amount)}` : ''}
                                {cinv.due_date ? ` · Tempo ${formatTanggalId(cinv.due_date)}` : ''}
                              </p>
                            </div>
                            <p
                              className={`shrink-0 text-[14px] font-extrabold ${
                                isPaid ? 'text-[#0A6EBD]' : 'text-[#EF4444]'
                              }`}
                            >
                              {formatRupiah(cinv.total_amount)}
                            </p>
                          </div>

                          {(cinv.payments?.length ?? 0) > 0 && (
                            <div className="flex flex-wrap gap-1 border-t border-[var(--border-soft)] pt-1.5">
                              {cinv.payments?.map((pm) => (
                                <span
                                  key={pm.public_id}
                                  className="pond-chip bg-[#EFF8FD] px-2 py-0.5 text-[10px] font-bold text-[#063A5E]"
                                >
                                  {paymentMethodLabel(pm.payment_method, pm.payment_method_label)} ·{' '}
                                  {formatRupiah(pm.amount)}
                                </span>
                              ))}
                            </div>
                          )}
                        </div>
                      )
                    })}
                  </div>
                )}
              </section>

              {(detail.operational_incomes?.length ?? 0) > 0 && (
                <section
                  data-testid="customer-incomes-section"
                  className="pond-card flex flex-col gap-2 p-[8px] sm:p-3 lg:p-4"
                >
                  <h2 className="pond-h2 text-[var(--blue-navy-text)]">
                    Riwayat Pemasukan Jasa &amp; Lainnya ({detail.operational_incomes?.length})
                  </h2>
                  <div className="divide-y divide-[var(--border-soft)]">
                    {detail.operational_incomes?.map((inc, idx) => (
                      <div
                        key={inc.public_id}
                        style={getStaggerStyle(idx)}
                        className="anim-stagger-card flex items-start justify-between gap-2 py-2 text-[12px]"
                      >
                        <div className="min-w-0 flex-1">
                          <p className="font-extrabold text-[#063A5E]">{inc.title}</p>
                          <p className="pond-meta text-[var(--text-muted)]">
                            {formatTanggalId(inc.income_date)} ·{' '}
                            {inc.category_name || inc.category_account_code} ·{' '}
                            {paymentMethodLabel(inc.payment_method)}
                          </p>
                          {inc.notes && (
                            <p className="pond-meta truncate text-[var(--text-muted)]">
                              {inc.notes}
                            </p>
                          )}
                        </div>
                        <p className="shrink-0 text-[13.5px] font-extrabold text-[#0A6EBD]">
                          {formatRupiah(inc.amount)}
                        </p>
                      </div>
                    ))}
                  </div>
                </section>
              )}

              {/* Blok Riwayat Transaksi POS */}
              <section id="riwayat" className="pond-card flex flex-col gap-2 p-[8px] sm:p-3 lg:p-4">
                <h2 className="pond-h2 text-[var(--blue-navy-text)]">
                  Riwayat Transaksi POS ({detail.pos_sales.length})
                </h2>

                {detail.pos_sales.length === 0 ? (
                  <p className="pond-meta py-2 text-[var(--text-muted)]">
                    Belum ada riwayat pembelian POS Kasir atas nama/WA pelanggan ini.
                  </p>
                ) : (
                  <div className="divide-y divide-[var(--border-soft)]">
                    {detail.pos_sales.map((sale, idx) => {
                      const compactItems = formatCompactItemsSummary(
                        (sale.items || []).map((it) => it.item_name),
                        46,
                      )
                      return (
                      <div
                        key={sale.public_id}
                        data-testid={`customer-tx-card-${sale.public_id}`}
                        style={getStaggerStyle(idx)}
                        className="anim-stagger-card flex flex-col gap-2 py-3 text-[12.5px]"
                      >
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div className="min-w-0 flex-1">
                            <p className="font-extrabold text-[var(--blue-navy-text)]">
                              {sale.invoice_no || sale.invoice_number}
                            </p>
                            {compactItems && (
                              <p
                                data-testid="customer-pos-item-summary"
                                className="mt-0.5 truncate text-[11px] font-semibold text-[#0A6EBD]"
                              >
                                Item: {compactItems}
                              </p>
                            )}
                            <p className="pond-meta text-[var(--text-muted)]">
                              {formatTanggalId(sale.sale_date)} · Status: {sale.payment_status}
                              {Number(sale.remaining_debt) > 0
                                ? ` · Sisa ${formatRupiah(sale.remaining_debt)}`
                                : ' · Lunas'}
                              {sale.due_date ? ` (Tempo ${formatDueDateShort(sale.due_date)})` : ''}
                              {sale.has_shipping
                                ? ` · Kirim: ${sale.shipping_provider || 'Ekspedisi'}`
                                : ''}
                            </p>
                          </div>
                          <p className="shrink-0 text-[14px] font-extrabold text-[#0A6EBD]">
                            {formatRupiah(sale.grand_total)}
                          </p>
                        </div>

                        <div className="grid grid-cols-2 gap-1.5 sm:flex sm:flex-wrap">
                          <button
                            type="button"
                            data-testid="tx-action-detail"
                            onClick={() => setDetailSale(sale)}
                            className="min-h-[38px] rounded-[10px] border border-[var(--border)] bg-[#EFF8FD] px-2.5 text-[11px] font-bold text-[#063A5E] hover:bg-[#D9F0FB]"
                          >
                            Cetak Detail
                          </button>
                          <button
                            type="button"
                            data-testid="tx-action-thermal"
                            onClick={() => handleThermalPrint(sale)}
                            className="min-h-[38px] rounded-[10px] border border-[var(--border)] bg-white px-2.5 text-[11px] font-bold text-[#063A5E] hover:bg-[#EFF8FD]"
                          >
                            Cetak Thermal
                          </button>
                          <button
                            type="button"
                            data-testid="tx-action-a4-qr"
                            onClick={() => setA4ReceiptSale(sale)}
                            className="min-h-[38px] rounded-[10px] bg-[#0A6EBD] px-2.5 text-[11px] font-extrabold text-white hover:bg-[#085A9C]"
                          >
                            Kuitansi A4 + QR
                          </button>
                          <button
                            type="button"
                            data-testid="tx-action-whatsapp"
                            onClick={() => handleSendSaleWhatsapp(sale)}
                            className="min-h-[38px] rounded-[10px] border border-[#0A6EBD]/40 bg-[#E6F4FB] px-2.5 text-[11px] font-extrabold text-[#0A6EBD] hover:bg-[#D9F0FB]"
                          >
                            Kirim via WA
                          </button>
                          {sale.has_shipping && (
                            <button
                              type="button"
                              data-testid="tx-action-shipping-a5"
                              onClick={() => handleOpenShippingLabelA5(sale)}
                              className="col-span-2 min-h-[38px] rounded-[10px] border border-[#063A5E] bg-[#063A5E] px-2.5 text-[11px] font-extrabold text-white hover:bg-[#0A3552] sm:col-span-1"
                            >
                              Resi A5
                            </button>
                          )}
                        </div>
                      </div>
                      )
                    })}
                  </div>
                )}
              </section>
            </>
          )}
        </div>
      )}

      <CustomerTransactionDetailModal
        open={detailSale !== null}
        sale={detailSale}
        customer={detail?.customer ?? null}
        onClose={() => setDetailSale(null)}
        onPrintThermal={handleThermalPrint}
        onOpenA4={(s) => setA4ReceiptSale(s)}
        onSendWa={handleSendSaleWhatsapp}
        onOpenShippingA5={handleOpenShippingLabelA5}
      />

      <ReceiptA4ModernPrint
        open={a4ReceiptSale !== null}
        sale={a4ReceiptSale}
        customer={detail?.customer ?? null}
        onClose={() => setA4ReceiptSale(null)}
      />

      <ReceiptPreviewModal
        open={receiptSale !== null}
        sale={receiptSale}
        settings={null}
        primaryActionLabel="Tutup"
        onClose={() => setReceiptSale(null)}
        onOpenShippingLabel={(s) => setShippingLabelSale(s)}
      />

      <ShippingLabelA5Print
        open={shippingLabelSale !== null}
        sale={shippingLabelSale}
        settings={null}
        onClose={() => setShippingLabelSale(null)}
      />
    </AppShell>
  )
}
