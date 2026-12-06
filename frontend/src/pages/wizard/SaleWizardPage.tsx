import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { AccessGuardNotice } from '../../components/AccessGuardNotice'
import { AppShell } from '../../components/AppShell'
import { CustomerCreditBanner } from '../../components/CustomerCreditBanner'
import { RupiahInput } from '../../components/RupiahInput'
import {
  SaleShippingSection,
  getTodayLocalIsoDate,
  isArrivalDateBeforeShipping,
} from '../../components/SaleShippingSection'
import { ShippingLabelA5Print } from '../../components/ShippingLabelA5Print'
import { SmartCustomerNameInput } from '../../components/SmartCustomerNameInput'
import { SmartItemNameInput, type StockChoiceResult } from '../../components/SmartItemNameInput'
import { TransactionImagePicker } from '../../components/TransactionImagePicker'
import { ReceiptPreviewModal } from '../../components/pos/ReceiptPreviewModal'
import { WizardShell } from '../../components/wizard/WizardShell'
import { type CustomerSuggestionDto } from '../../services/customerService'
import { getDatePresetRange } from '../../services/financeService'
import {
  centsToDecimalString,
  createPosSale,
  generateClientRequestId,
  getPosBootstrap,
  toMoneyCents,
  triggerReceiptPrint,
  type PosBootstrapDto,
  type PosSaleDto,
  type SaleDpChannel,
  type SalePaymentMethod,
  type ShippingPayer,
} from '../../services/posService'
import { useAccess } from '../../utils/access'
import { useSyncStatus } from '../../stores/syncStore'
import { type SyncStatusEventDetail } from '../../utils/androidBridge'
import {
  buildItemAntiLossMessage,
  buildSaleAntiLossMessage,
  checkItemAntiLoss,
  checkSaleAntiLoss,
  formatRupiahDot,
} from '../../utils/antiLoss'
import { formatRupiah, normalizeWhatsappNumber } from '../../utils/formatters'
import { resolveMediaUrl } from '../../utils/media'

interface WizardSaleRow {
  rowId: string
  sourceMode: 'direct' | 'catalog'
  koiItemPublicId: string | null
  warehousePublicId: string | null
  sourceModule: string | null
  sourceRefId: string | null
  useExistingStock: boolean
  stockBadge: string | null
  maxStock: number | null
  itemName: string
  qty: number
  unitPrice: string
  unitHpp: string
  attachmentUrl: string | null
  showCatalogPicker: boolean
}

function makeEmptyRow(): WizardSaleRow {
  return {
    rowId: generateClientRequestId(),
    sourceMode: 'direct',
    koiItemPublicId: null,
    warehousePublicId: null,
    sourceModule: 'core',
    sourceRefId: null,
    useExistingStock: false,
    stockBadge: null,
    maxStock: null,
    itemName: '',
    qty: 1,
    unitPrice: '',
    unitHpp: '',
    attachmentUrl: null,
    showCatalogPicker: false,
  }
}

export function SaleWizardPage() {
  const { canAccess } = useAccess()
  const { isOnline, pendingCount, syncing } = useSyncStatus()
  const canCreate = canAccess('pos', 'create_edit')

  const [boot, setBoot] = useState<PosBootstrapDto | null>(null)
  const [step, setStep] = useState<1 | 2 | 3>(1)

  const [rows, setRows] = useState<WizardSaleRow[]>(() => [makeEmptyRow()])
  const [deliveryMode, setDeliveryMode] = useState<'pickup' | 'delivery'>('pickup')
  const [customerPublicId, setCustomerPublicId] = useState<string | null>(null)
  const [customerName, setCustomerName] = useState('')
  const [matchedCustomerCredit, setMatchedCustomerCredit] =
    useState<CustomerSuggestionDto | null>(null)
  const [customerWa, setCustomerWa] = useState('')
  const [shippingAddress, setShippingAddress] = useState('')
  const [shippingProvider, setShippingProvider] = useState('')
  const [shippingFeeInput, setShippingFeeInput] = useState('')
  const [shippingPayer, setShippingPayer] = useState<ShippingPayer>('buyer')
  const [packingName, setPackingName] = useState('')
  const [packingFeeInput, setPackingFeeInput] = useState('')
  const [packingPayer, setPackingPayer] = useState<ShippingPayer>('buyer')
  const [estimatedShippingDays, setEstimatedShippingDays] = useState('')
  const [shippingDate, setShippingDate] = useState(() => getTodayLocalIsoDate())
  const [estimatedArrivalDate, setEstimatedArrivalDate] = useState('')
  const [shippingReceiptUrl, setShippingReceiptUrl] = useState<string | null>(null)
  const [shippingImageBusy, setShippingImageBusy] = useState(false)
  const [discountInput, setDiscountInput] = useState('')

  const [paymentMethod, setPaymentMethod] = useState<SalePaymentMethod>('cash')
  const [dpChannel, setDpChannel] = useState<SaleDpChannel>('cash')
  const [selectedAccountId, setSelectedAccountId] = useState('')
  const [dpAmountInput, setDpAmountInput] = useState('')
  const [dueDate, setDueDate] = useState(() => {
    const dt = new Date()
    dt.setDate(dt.getDate() + 7)
    return dt.toISOString().slice(0, 10)
  })
  const [showQrisBox, setShowQrisBox] = useState(false)

  const [submitting, setSubmitting] = useState(false)
  const [imageBusyCount, setImageBusyCount] = useState(0)
  const [errorMsg, setErrorMsg] = useState('')
  const [createdSale, setCreatedSale] = useState<PosSaleDto | null>(null)
  const [shippingLabelSale, setShippingLabelSale] = useState<PosSaleDto | null>(null)
  const [printFeedback, setPrintFeedback] = useState('')
  const [receiptModalOpen, setReceiptModalOpen] = useState(false)
  const [clientRequestId, setClientRequestId] = useState(() => generateClientRequestId())

  const loadBootstrap = useCallback(() => {
    if (!canCreate) return
    getPosBootstrap()
      .then((res) => {
        setBoot(res)
        if (res.active_payment_methods.length > 0) {
          setPaymentMethod(res.active_payment_methods[0])
        }
        if (res.payment_accounts.length > 0) {
          setSelectedAccountId(res.payment_accounts[0].public_id)
        }
      })
      .catch(() => {
        // Bekerja aman dengan default tunai bila offline & belum ter-cache
      })
  }, [canCreate])

  useEffect(() => {
    loadBootstrap()
  }, [loadBootstrap])

  useEffect(() => {
    if (!canCreate) return
    const handleNetwork = (ev: Event) => {
      const detail = (ev as CustomEvent<{ online?: boolean }>).detail
      if (detail?.online !== false) loadBootstrap()
    }
    const handleSyncDone = (ev: Event) => {
      const detail = (ev as CustomEvent<SyncStatusEventDetail>).detail
      if (Array.isArray(detail?.synced_ids) && detail.synced_ids.length > 0) loadBootstrap()
    }
    window.addEventListener('online', loadBootstrap)
    window.addEventListener('niatra-network-change', handleNetwork)
    window.addEventListener('niatra-sync-status', handleSyncDone)
    return () => {
      window.removeEventListener('online', loadBootstrap)
      window.removeEventListener('niatra-network-change', handleNetwork)
      window.removeEventListener('niatra-sync-status', handleSyncDone)
    }
  }, [canCreate, loadBootstrap])

  const canViewCost = boot ? boot.can_view_cost : canAccess('pos', 'view_cost')

  const subtotalCents = useMemo(
    () =>
      rows.reduce((sum, r) => sum + toMoneyCents(r.unitPrice) * Math.max(1, r.qty), 0),
    [rows],
  )
  const discountCents = Math.min(Math.max(0, toMoneyCents(discountInput)), subtotalCents)
  const dppSalesCents = subtotalCents - discountCents
  const hasShipping = deliveryMode === 'delivery'
  const hasInvalidShippingDate = isArrivalDateBeforeShipping(
    hasShipping,
    shippingDate,
    estimatedArrivalDate,
  )
  const rawShippingCents = hasShipping ? Math.max(0, toMoneyCents(shippingFeeInput)) : 0
  const rawPackingCents = hasShipping ? Math.max(0, toMoneyCents(packingFeeInput)) : 0
  const shippingCents = shippingPayer === 'buyer' ? rawShippingCents : 0
  const packingCents = packingPayer === 'buyer' ? rawPackingCents : 0
  const vendorShippingCents = shippingPayer === 'vendor' ? rawShippingCents : 0
  const vendorPackingCents = packingPayer === 'vendor' ? rawPackingCents : 0
  const dppCents = dppSalesCents + packingCents
  const isPkpActive = Boolean(boot?.settings.is_pkp && boot?.settings.tax_enabled)
  const taxRate = isPkpActive ? Number(boot?.settings.tax_percent || 0) : 0
  const taxCents = isPkpActive ? Math.round((dppCents * taxRate) / 100) : 0
  const grandTotalCents = dppCents + taxCents + shippingCents

  const rowAntiLossResults = useMemo(
    () =>
      rows.map((r) => {
        const hppNum = canViewCost ? Math.max(0, toMoneyCents(r.unitHpp)) / 100 : 0
        const priceNum = Math.max(0, toMoneyCents(r.unitPrice)) / 100
        return checkItemAntiLoss(hppNum, priceNum)
      }),
    [canViewCost, rows],
  )

  const hasAnyRowAntiLoss = useMemo(
    () =>
      rows.some(
        (r, idx) =>
          canViewCost && toMoneyCents(r.unitHpp) > 0 && rowAntiLossResults[idx]?.isLoss,
      ),
    [canViewCost, rowAntiLossResults, rows],
  )

  const totalHppCents = useMemo(
    () =>
      rows.reduce(
        (sum, r) =>
          sum + (canViewCost ? Math.max(0, toMoneyCents(r.unitHpp)) : 0) * Math.max(1, r.qty),
        0,
      ),
    [canViewCost, rows],
  )

  const saleAntiLoss = useMemo(
    () => checkSaleAntiLoss(totalHppCents / 100, subtotalCents / 100, discountCents / 100),
    [discountCents, subtotalCents, totalHppCents],
  )

  function updateRow(rowId: string, patch: Partial<WizardSaleRow>) {
    setRows((prev) => prev.map((r) => (r.rowId === rowId ? { ...r, ...patch } : r)))
  }

  function handleNextFromStep1() {
    setErrorMsg('')
    for (let i = 0; i < rows.length; i += 1) {
      const r = rows[i]
      if (!r.itemName.trim()) {
        setErrorMsg(`Nama barang/ikan pada baris ${i + 1} belum diisi.`)
        return
      }
      if (toMoneyCents(r.unitPrice) <= 0) {
        setErrorMsg(`Harga jual pada baris ${i + 1} wajib lebih dari Rp 0.`)
        return
      }
      if (r.maxStock !== null && r.qty > r.maxStock) {
        setErrorMsg(`Stok '${r.itemName}' di gudang/panen tersisa ${r.maxStock}.`)
        return
      }
      if (canViewCost && toMoneyCents(r.unitHpp) > 0 && rowAntiLossResults[i]?.isLoss) {
        setErrorMsg(buildItemAntiLossMessage(rowAntiLossResults[i].minPrice, canViewCost))
        return
      }
    }
    setStep(2)
  }

  async function handleSaveSale() {
    if (!canCreate || submitting) return
    setErrorMsg('')
    if (hasAnyRowAntiLoss || saleAntiLoss.isLoss) {
      setErrorMsg(buildSaleAntiLossMessage(saleAntiLoss.minTotalSales, canViewCost))
      return
    }
    if (hasInvalidShippingDate) {
      setErrorMsg('Perkiraan tanggal sampai tidak boleh lebih awal dari tanggal pengiriman.')
      return
    }
    if (shippingImageBusy) {
      setErrorMsg('Tunggu proses kompresi foto resi selesai.')
      return
    }

    const activeBranchId = boot?.default_branch_id || null
    const needAccount =
      paymentMethod === 'transfer' ||
      (paymentMethod === 'tempo' && dpChannel === 'transfer')

    const firstRowAttachment = rows.find((r) => Boolean(r.attachmentUrl))?.attachmentUrl || null

    setSubmitting(true)
    try {
      const created = await createPosSale({
        client_request_id: clientRequestId,
        branch_public_id: activeBranchId,
        customer_public_id: customerPublicId,
        customer_name:
          deliveryMode === 'delivery' && customerName.trim()
            ? customerName.trim()
            : customerName.trim() || 'Pembeli Langsung',
        customer_whatsapp:
          hasShipping && customerWa.trim() ? customerWa.trim() : null,
        shipping_recipient_name: hasShipping
          ? customerName.trim() || 'Pembeli Langsung'
          : null,
        shipping_recipient_phone:
          hasShipping && customerWa.trim() ? customerWa.trim() : null,
        shipping_address:
          hasShipping && shippingAddress.trim()
            ? shippingAddress.trim()
            : null,
        has_shipping: hasShipping,
        shipping_provider:
          hasShipping && shippingProvider.trim()
            ? shippingProvider.trim()
            : null,
        shipping_fee: centsToDecimalString(rawShippingCents),
        shipping_payer: shippingPayer,
        packing_name:
          hasShipping && packingName.trim() ? packingName.trim() : null,
        packing_fee: centsToDecimalString(rawPackingCents),
        packing_payer: packingPayer,
        estimated_shipping_days:
          hasShipping && estimatedShippingDays.trim() !== ''
            ? Number(estimatedShippingDays)
            : null,
        shipping_date: hasShipping && shippingDate ? shippingDate : null,
        estimated_arrival_date:
          hasShipping && estimatedArrivalDate ? estimatedArrivalDate : null,
        shipping_receipt_url: hasShipping ? shippingReceiptUrl : null,
        discount_amount: centsToDecimalString(discountCents),
        payment_method: paymentMethod,
        dp_payment_channel: paymentMethod === 'tempo' ? dpChannel : null,
        payment_account_public_id:
          needAccount && selectedAccountId ? selectedAccountId : null,
        paid_amount:
          paymentMethod === 'tempo'
            ? centsToDecimalString(Math.max(0, toMoneyCents(dpAmountInput)))
            : centsToDecimalString(grandTotalCents),
        due_date:
          paymentMethod === 'tempo' ? dueDate || getDatePresetRange('today').endDate : null,
        attachment_url: firstRowAttachment,
        items: rows.map((r) => ({
          source_mode: r.sourceMode,
          koi_item_public_id: r.sourceMode === 'catalog' ? r.koiItemPublicId : null,
          warehouse_public_id: r.warehousePublicId,
          item_name: r.itemName.trim(),
          qty: Math.max(1, r.qty),
          unit_hpp:
            r.sourceMode === 'catalog'
              ? null
              : canViewCost && toMoneyCents(r.unitHpp) > 0
                ? centsToDecimalString(toMoneyCents(r.unitHpp))
                : '0.00',
          unit_price: centsToDecimalString(toMoneyCents(r.unitPrice)),
          attachment_url: r.attachmentUrl,
          source_module: r.sourceModule,
          source_ref_id: r.sourceRefId,
          use_existing_stock: r.useExistingStock,
        })),
      })
      setCreatedSale(created)
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal menyimpan penjualan.')
    } finally {
      setSubmitting(false)
    }
  }

  function handleResetWizard() {
    setRows([makeEmptyRow()])
    setDeliveryMode('pickup')
    setCustomerPublicId(null)
    setCustomerName('')
    setMatchedCustomerCredit(null)
    setCustomerWa('')
    setShippingAddress('')
    setShippingProvider('')
    setShippingFeeInput('')
    setShippingPayer('buyer')
    setPackingName('')
    setPackingFeeInput('')
    setPackingPayer('buyer')
    setEstimatedShippingDays('')
    setShippingDate(getTodayLocalIsoDate())
    setEstimatedArrivalDate('')
    setShippingReceiptUrl(null)
    setDiscountInput('')
    setPaymentMethod(boot?.active_payment_methods[0] || 'cash')
    setDpAmountInput('')
    setShowQrisBox(false)
    setCreatedSale(null)
    setPrintFeedback('')
    setErrorMsg('')
    setStep(1)
    setClientRequestId(generateClientRequestId())
  }

  function handlePrintThermal() {
    if (!createdSale) return
    const fallbackSettings = boot?.settings || {
      farm_name: 'Niatra Farm',
      farm_address: null,
      store_whatsapp: null,
      logo_url: null,
      is_pkp: false,
      tax_enabled: false,
      tax_percent: '0.00',
      umkm_final_tax_enabled: false,
      umkm_final_tax_percent: '0.50',
      receipt_paper_size: '58mm' as const,
      receipt_show_logo: true,
      receipt_show_whatsapp: true,
      receipt_header_note: null,
      receipt_footer_note: null,
      qris_image_url: null,
    }
    const mode = triggerReceiptPrint(
      {
        paperSize: fallbackSettings.receipt_paper_size,
        farmName: fallbackSettings.farm_name,
        farmAddress: fallbackSettings.farm_address,
        storeWhatsapp: fallbackSettings.store_whatsapp,
        show_whatsapp: fallbackSettings.receipt_show_whatsapp,
        headerNote: fallbackSettings.receipt_header_note,
        footerNote: fallbackSettings.receipt_footer_note,
        sale: createdSale,
      },
      (res) => setPrintFeedback(res.message),
    )
    if (mode === 'browser') {
      setReceiptModalOpen(true)
    } else {
      setPrintFeedback('Mengirim struk ke printer Bluetooth...')
    }
  }

  async function handleSendWa() {
    if (!createdSale) return
    const wa = normalizeWhatsappNumber(createdSale.customer_whatsapp)
    if (wa) {
      window.open(
        `https://wa.me/${wa}?text=${encodeURIComponent(createdSale.whatsapp_receipt_text)}`,
        '_blank',
        'noopener,noreferrer',
      )
      return
    }
    try {
      await navigator.clipboard.writeText(createdSale.whatsapp_receipt_text)
      setPrintFeedback('Nomor WA kosong — teks nota berhasil disalin, tinggal tempel di WhatsApp.')
    } catch {
      setPrintFeedback('Silakan salin isi nota dari pratinjau cetak.')
    }
  }

  if (!canCreate) {
    return (
      <AppShell title="Wizard Penjualan" subtitle="Catat Penjualan Cepat">
        <AccessGuardNotice
          badgeText="Akses Terbatas"
          title="Tidak Dapat Mencatat Penjualan"
          message="Peran akun Anda tidak memiliki izin mencatat transaksi Kasir POS."
        />
      </AppShell>
    )
  }

  const stepPrompts: Record<1 | 2 | 3, string> = {
    1: 'Jual apa hari ini?',
    2: 'Dikirim ke mana & siapa pembelinya?',
    3: 'Pembeli bayar pakai apa?',
  }

  const availableMethods: SalePaymentMethod[] =
    boot && boot.active_payment_methods.length > 0
      ? boot.active_payment_methods
      : ['cash', 'transfer', 'qris', 'tempo']

  return (
    <WizardShell
      title="Catat Penjualan"
      subtitle="Panduan Kasir Langkah Demi Langkah"
      currentStep={step}
      totalSteps={3}
      stepPrompt={stepPrompts[step]}
      onBack={() => setStep((s) => (s > 1 ? ((s - 1) as 1 | 2) : 1))}
      fullModeTo="/app/pos"
      fullModeLabel="Buka Mode Lengkap"
      isCompleted={Boolean(createdSale)}
    >
      {(!isOnline || boot?.isCachedOffline || pendingCount > 0 || syncing) && (
        <div
          data-testid="wizard-sale-sync-banner"
          className="rounded-[12px] border border-[#2EC5E6]/60 bg-[#E6F4FB] px-3 py-2 text-[12px] font-semibold text-[#063A5E]"
        >
          {syncing
            ? 'Menyinkronkan penjualan offline ke server...'
            : !isOnline || boot?.isCachedOffline
              ? 'Mode Offline — penjualan tetap bisa dicatat sekarang & dikirim otomatis saat sinyal internet kembali.'
              : `${pendingCount} transaksi lokal menunggu sinkronisasi otomatis.`}
        </div>
      )}

      {errorMsg && (
        <div
          role="alert"
          className="rounded-[12px] border border-[var(--danger)]/35 bg-[var(--danger-bg)] px-3 py-2 text-[12.5px] font-semibold text-[var(--danger)]"
        >
          {errorMsg}
        </div>
      )}

      {createdSale ? (
        <section
          data-testid="wizard-sale-success"
          className="pond-card flex flex-col items-center gap-3 p-4 text-center lg:p-6"
        >
          <span className="flex h-14 w-14 items-center justify-center rounded-full bg-[#0A6EBD] text-white shadow-sm">
            <svg
              aria-hidden="true"
              viewBox="0 0 24 24"
              className="h-7 w-7"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.6"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="m5 13 4 4L19 7" />
            </svg>
          </span>
          <div>
            <div className="flex flex-wrap items-center justify-center gap-1.5">
              <h2 className="text-[19px] font-extrabold text-[#063A5E]">
                Penjualan Berhasil Dicatat!
              </h2>
              {createdSale.offline_queued && (
                <span className="pond-chip bg-[#063A5E] px-2.5 py-0.5 text-[10.5px] font-bold text-white">
                  Tersimpan Offline
                </span>
              )}
            </div>
            <p className="mt-1 text-[13px] font-semibold text-[#5B7A8C]">
              Nota {createdSale.invoice_number} · {createdSale.customer_name}
            </p>
            <p className="mt-1 text-[22px] font-extrabold text-[#0A6EBD]">
              {formatRupiah(createdSale.grand_total)}
            </p>
          </div>

          {printFeedback && (
            <p className="w-full rounded-[10px] bg-[#D9F0FB] px-3 py-2 text-[12px] font-semibold text-[#063A5E]">
              {printFeedback}
            </p>
          )}

          <div className="grid w-full grid-cols-1 gap-[6px] sm:grid-cols-2">
            <button
              type="button"
              onClick={handlePrintThermal}
              className="pond-btn-primary min-h-[48px] px-4 text-[13.5px]"
            >
              Cetak Struk Thermal
            </button>
            <button
              type="button"
              onClick={() => void handleSendWa()}
              className="pond-btn-secondary min-h-[48px] px-4 text-[13.5px]"
            >
              Kirim Nota ke WA
            </button>
            <button
              type="button"
              onClick={() => setReceiptModalOpen(true)}
              className="min-h-[44px] rounded-[12px] border border-[var(--border)] bg-[#EFF8FD] px-4 text-[12.5px] font-bold text-[#063A5E] hover:bg-[#D9F0FB] sm:col-span-2"
            >
              Lihat / Cetak Data Lengkap Nota
            </button>
            {createdSale.has_shipping && (
              <button
                type="button"
                data-testid="wizard-print-shipping-a5-btn"
                onClick={() => setShippingLabelSale(createdSale)}
                className="min-h-[48px] rounded-[14px] border-2 border-[#063A5E] bg-[#0A6EBD] px-4 text-[13.5px] font-extrabold text-white shadow-sm hover:bg-[#085A9C] sm:col-span-2"
              >
                Cetak Resi Pengiriman (A5 Landscape)
              </button>
            )}
          </div>

          <div className="grid w-full grid-cols-2 gap-[6px] pt-1">
            <button
              type="button"
              onClick={handleResetWizard}
              className="min-h-[44px] rounded-[12px] border border-[#0A6EBD] bg-[#EFF8FD] px-3 text-[12.5px] font-extrabold text-[#0A6EBD]"
            >
              Catat Penjualan Lagi
            </button>
            <Link
              to="/app/dashboard"
              className="inline-flex min-h-[44px] items-center justify-center rounded-[12px] border border-[var(--border)] bg-white px-3 text-[12.5px] font-bold text-[#063A5E]"
            >
              Kembali ke Dashboard
            </Link>
          </div>
        </section>
      ) : step === 1 ? (
        <section className="flex flex-col gap-[8px]">
          {rows.map((row, idx) => (
            <div key={row.rowId} className="pond-card flex flex-col gap-2.5 p-[8px] sm:p-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[12px] font-extrabold text-[#063A5E]">
                  Barang / Ikan #{idx + 1}
                </span>
                <div className="flex items-center gap-1.5">
                  {boot && boot.catalog_items.length > 0 && (
                    <button
                      type="button"
                      onClick={() =>
                        updateRow(row.rowId, { showCatalogPicker: !row.showCatalogPicker })
                      }
                      className="rounded-[8px] bg-[#D9F0FB] px-2.5 py-1 text-[11px] font-bold text-[#0A6EBD]"
                    >
                      {row.showCatalogPicker ? 'Tutup Katalog' : 'Pilih dari Katalog'}
                    </button>
                  )}
                  {rows.length > 1 && (
                    <button
                      type="button"
                      onClick={() =>
                        setRows((prev) => prev.filter((item) => item.rowId !== row.rowId))
                      }
                      className="rounded-[8px] bg-[var(--danger-bg)] px-2 py-1 text-[11px] font-bold text-[var(--danger)]"
                    >
                      Hapus
                    </button>
                  )}
                </div>
              </div>

              {row.showCatalogPicker && boot && boot.catalog_items.length > 0 && (
                <div className="max-h-44 space-y-1 overflow-y-auto rounded-[12px] border border-[#2EC5E6] bg-[#EFF8FD] p-2">
                  {boot.catalog_items.map((koi) => (
                    <button
                      key={koi.public_id}
                      type="button"
                      onClick={() =>
                        updateRow(row.rowId, {
                          sourceMode: 'catalog',
                          koiItemPublicId: koi.public_id,
                          itemName: `${koi.name} (${koi.size_cm}cm)`,
                          unitPrice: String(Math.round(Number(koi.promo_price || koi.sell_price))),
                          unitHpp: koi.cost_price ? String(Math.round(Number(koi.cost_price))) : '',
                          showCatalogPicker: false,
                        })
                      }
                      className="flex w-full items-center justify-between rounded-[10px] bg-white px-2.5 py-2 text-left text-[12px] hover:bg-[#D9F0FB]"
                    >
                      <span className="truncate font-bold text-[#0B2A3F]">
                        {koi.name} · {koi.size_cm}cm (Stok {koi.stock_qty})
                      </span>
                      <span className="shrink-0 font-extrabold text-[#0A6EBD]">
                        {formatRupiah(koi.promo_price || koi.sell_price)}
                      </span>
                    </button>
                  ))}
                </div>
              )}

              <div>
                <label className="pond-meta font-bold text-[#0B2A3F]">Nama Barang / Ikan</label>
                <SmartItemNameInput
                  testId={`wizard-sale-item-name-${idx}`}
                  value={row.itemName}
                  onChange={(nextName) =>
                    updateRow(row.rowId, {
                      itemName: nextName,
                      sourceMode: 'direct',
                      koiItemPublicId: null,
                      warehousePublicId: null,
                      sourceModule: 'core',
                      sourceRefId: null,
                      useExistingStock: false,
                      stockBadge: null,
                      maxStock: null,
                    })
                  }
                  activeStockBadge={row.stockBadge}
                  onClearStockLink={() =>
                    updateRow(row.rowId, {
                      sourceMode: 'direct',
                      koiItemPublicId: null,
                      warehousePublicId: null,
                      sourceModule: 'core',
                      sourceRefId: null,
                      useExistingStock: false,
                      stockBadge: null,
                      maxStock: null,
                    })
                  }
                  onSelectStockAction={(choice: StockChoiceResult) => {
                    if (choice.action === 'new_item' || !choice.stockItem) {
                      updateRow(row.rowId, {
                        sourceMode: 'direct',
                        koiItemPublicId: null,
                        warehousePublicId: null,
                        sourceModule: 'core',
                        sourceRefId: null,
                        useExistingStock: false,
                        stockBadge: null,
                        maxStock: null,
                      })
                      return
                    }
                    const st = choice.stockItem
                    updateRow(row.rowId, {
                      itemName: st.item_name,
                      sourceMode: st.stock_source === 'koi_catalog' ? 'catalog' : 'direct',
                      koiItemPublicId: st.koi_item_public_id,
                      warehousePublicId: st.warehouse_public_id,
                      sourceModule: st.source_module,
                      sourceRefId: st.source_ref_id,
                      useExistingStock: st.stock_source === 'warehouse_stock',
                      maxStock: st.available_qty,
                      stockBadge: `Terhubung: ${st.source_badge} (${st.warehouse_name || 'Gudang'}) · Sisa ${st.available_qty} ${st.unit_label}`,
                      unitPrice:
                        st.sell_price && Number(st.sell_price) > 0
                          ? String(Math.round(Number(st.sell_price)))
                          : row.unitPrice,
                      unitHpp:
                        st.unit_cost && canViewCost
                          ? String(Math.round(Number(st.unit_cost)))
                          : row.unitHpp,
                    })
                  }}
                  placeholder="Contoh: Ikan Koi Kohaku 35cm / Pelet 1 Sak"
                  className="pond-input mt-0.5 min-h-[46px] w-full px-3 text-[14px] font-bold"
                />
              </div>

              <div className="grid grid-cols-1 gap-[6px] sm:grid-cols-2">
                <div>
                  <label className="pond-meta font-bold text-[#0B2A3F]">Jumlah (Ekor / Buah)</label>
                  <div className="mt-0.5 flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => updateRow(row.rowId, { qty: Math.max(1, row.qty - 1) })}
                      className="flex h-[46px] w-[46px] shrink-0 items-center justify-center rounded-[12px] border border-[var(--border)] bg-[#EFF8FD] text-[18px] font-extrabold text-[#063A5E]"
                    >
                      −
                    </button>
                    <input
                      type="number"
                      min={1}
                      value={row.qty}
                      onChange={(e) =>
                        updateRow(row.rowId, { qty: Math.max(1, Number(e.target.value) || 1) })
                      }
                      className="pond-input min-h-[46px] w-full text-center text-[16px] font-extrabold"
                    />
                    <button
                      type="button"
                      onClick={() => updateRow(row.rowId, { qty: row.qty + 1 })}
                      className="flex h-[46px] w-[46px] shrink-0 items-center justify-center rounded-[12px] border border-[var(--border)] bg-[#EFF8FD] text-[18px] font-extrabold text-[#063A5E]"
                    >
                      +
                    </button>
                  </div>
                </div>

                <div>
                  <label className="pond-meta font-bold text-[#0B2A3F]">
                    Harga Jual per Buah
                  </label>
                  <RupiahInput
                    testId={`wizard-sale-item-price-${idx}`}
                    value={row.unitPrice}
                    onChange={(raw) => updateRow(row.rowId, { unitPrice: raw })}
                    placeholder="250.000"
                    className="mt-0.5 min-h-[46px]"
                    inputClassName="text-[16px] font-extrabold text-[#0A6EBD]"
                  />
                  {(() => {
                    const rowHppNum = canViewCost ? Math.max(0, toMoneyCents(row.unitHpp)) / 100 : 0
                    const rowPriceNum = Math.max(0, toMoneyCents(row.unitPrice)) / 100
                    const rowCheck = rowAntiLossResults[idx]
                    if (!rowCheck || rowHppNum <= 0) return null
                    if (row.unitPrice.trim() !== '' && rowCheck.isLoss) {
                      return (
                        <div
                          role="alert"
                          data-testid={`wizard-sale-item-antiloss-${idx}`}
                          className="mt-1.5 rounded-[10px] border border-[#EF4444]/40 bg-[#FEE2E2] px-2.5 py-1.5 text-[11.5px] font-bold text-[#EF4444]"
                        >
                          {buildItemAntiLossMessage(rowCheck.minPrice, canViewCost)}
                        </div>
                      )
                    }
                    if (canViewCost && rowPriceNum === 0) {
                      return (
                        <p className="mt-1 text-[11px] font-semibold text-[#5B7A8C]">
                          Minimal untung +2%: Rp {formatRupiahDot(rowCheck.minPrice)}
                        </p>
                      )
                    }
                    if (canViewCost && rowPriceNum > 0 && !rowCheck.isLoss) {
                      return (
                        <p
                          data-testid={`wizard-sale-item-margin-ok-${idx}`}
                          className="mt-1 text-[11px] font-bold text-[#0A6EBD]"
                        >
                          Estimasi untung: +{rowCheck.marginPercent}% (Aman)
                        </p>
                      )
                    }
                    return null
                  })()}
                </div>
              </div>

              {canViewCost && (
                <div>
                  <label className="pond-meta font-bold text-[#5B7A8C]">
                    Harga Modal / HPP per Buah (Opsional)
                  </label>
                  <RupiahInput
                    testId="wizard-sale-hpp-input"
                    value={row.unitHpp}
                    onChange={(raw) => updateRow(row.rowId, { unitHpp: raw })}
                    placeholder="150.000"
                    className="mt-0.5 min-h-[42px]"
                    inputClassName="text-[13.5px] font-bold"
                  />
                </div>
              )}

              <TransactionImagePicker
                compact
                attachmentUrl={row.attachmentUrl}
                onChange={(url) => updateRow(row.rowId, { attachmentUrl: url })}
                onProcessingChange={(busy) =>
                  setImageBusyCount((c) => Math.max(0, c + (busy ? 1 : -1)))
                }
                label="Tambah Foto Item / Ikan (Opsional)"
                testId={`wizard-sale-image-${idx}`}
              />
            </div>
          ))}

          <button
            type="button"
            data-testid="wizard-sale-add-row-btn"
            disabled={hasAnyRowAntiLoss}
            onClick={() => setRows((prev) => [...prev, makeEmptyRow()])}
            className="pond-btn-secondary min-h-[42px] w-full border-dashed text-[12.5px] disabled:cursor-not-allowed disabled:opacity-50"
          >
            + Tambah Barang Lain
          </button>

          <button
            type="button"
            data-testid="wizard-sale-next-1-btn"
            disabled={imageBusyCount > 0 || hasAnyRowAntiLoss}
            onClick={handleNextFromStep1}
            className="pond-btn-primary min-h-[48px] w-full px-4 text-[14.5px] disabled:cursor-not-allowed disabled:opacity-55"
          >
            {imageBusyCount > 0
              ? 'Memproses Gambar...'
              : `Lanjut (${formatRupiah(centsToDecimalString(subtotalCents))}) →`}
          </button>
        </section>
      ) : step === 2 ? (
        <section className="pond-card flex flex-col gap-3 p-[8px] sm:p-3 lg:p-4">
          <div>
            <label className="pond-meta font-bold text-[#0B2A3F]">
              Nama Pembeli {deliveryMode === 'pickup' ? '(Opsional)' : ''}
            </label>
            <SmartCustomerNameInput
              testId="wizard-sale-customer-name"
              value={customerName}
              customerPublicId={customerPublicId}
              onCreditMatchChange={setMatchedCustomerCredit}
              onChange={(nextName, pickedId, pickedItem) => {
                setCustomerName(nextName)
                setCustomerPublicId(pickedId)
                if (pickedItem) {
                  const pickedWa = pickedItem.phone || pickedItem.whatsapp || ''
                  if (pickedWa && !customerWa.trim()) {
                    setCustomerWa(pickedWa)
                  }
                  if (pickedItem.address && !shippingAddress.trim()) {
                    setShippingAddress(pickedItem.address)
                  }
                }
              }}
              placeholder="Contoh: Pak Budi / Pembeli Umum"
              className="pond-input mt-0.5 min-h-[44px] w-full px-3"
            />
            <CustomerCreditBanner
              credit={matchedCustomerCredit}
              customerName={matchedCustomerCredit?.name || customerName}
              testId="wizard-customer-credit-banner"
            />
          </div>

          <SaleShippingSection
            hasShipping={hasShipping}
            onHasShippingChange={(next) => setDeliveryMode(next ? 'delivery' : 'pickup')}
            shippingProvider={shippingProvider}
            onShippingProviderChange={setShippingProvider}
            shippingFeeInput={shippingFeeInput}
            onShippingFeeChange={setShippingFeeInput}
            shippingPayer={shippingPayer}
            onShippingPayerChange={setShippingPayer}
            packingName={packingName}
            onPackingNameChange={setPackingName}
            packingFeeInput={packingFeeInput}
            onPackingFeeChange={setPackingFeeInput}
            packingPayer={packingPayer}
            onPackingPayerChange={setPackingPayer}
            estimatedShippingDays={estimatedShippingDays}
            onEstimatedShippingDaysChange={setEstimatedShippingDays}
            shippingDate={shippingDate}
            onShippingDateChange={setShippingDate}
            estimatedArrivalDate={estimatedArrivalDate}
            onEstimatedArrivalDateChange={setEstimatedArrivalDate}
            shippingReceiptUrl={shippingReceiptUrl}
            onShippingReceiptUrlChange={setShippingReceiptUrl}
            shippingRecipientPhone={customerWa}
            onShippingRecipientPhoneChange={setCustomerWa}
            shippingAddress={shippingAddress}
            onShippingAddressChange={setShippingAddress}
            onImageBusyChange={setShippingImageBusy}
            shippingRates={boot?.shipping_rates ?? []}
            packingFees={boot?.packing_fees ?? []}
            testIdPrefix="wizard-shipping"
          />

          <button
            type="button"
            data-testid="wizard-sale-next-2-btn"
            disabled={hasInvalidShippingDate || shippingImageBusy}
            onClick={() => setStep(3)}
            className="pond-btn-primary mt-1 min-h-[48px] w-full px-4 text-[14.5px] disabled:cursor-not-allowed disabled:opacity-55"
          >
            {shippingImageBusy
              ? 'Memproses Foto Resi...'
              : 'Lanjut ke Pembayaran \u2192'}
          </button>
        </section>
      ) : (
        <section className="pond-card flex flex-col gap-3 p-[8px] sm:p-3 lg:p-4">
          <CustomerCreditBanner
            credit={matchedCustomerCredit}
            customerName={matchedCustomerCredit?.name || customerName}
            testId="wizard-step3-credit-banner"
          />
          {/* Ringkasan Angka Besar */}
          <div className="rounded-[14px] border border-[#2EC5E6] bg-[#EFF8FD] p-3">
            <div className="flex justify-between text-[12.5px] text-[#5B7A8C]">
              <span>Total Belanja ({rows.length} item)</span>
              <span className="font-bold text-[#0B2A3F]">
                {formatRupiah(centsToDecimalString(subtotalCents))}
              </span>
            </div>
            {discountCents > 0 && (
              <div className="mt-1 flex justify-between text-[12.5px] text-[#EF4444]">
                <span>Diskon Penjualan</span>
                <span className="font-bold">
                  -{formatRupiah(centsToDecimalString(discountCents))}
                </span>
              </div>
            )}
            {(shippingCents > 0 || packingCents > 0) && (
              <div className="mt-1 flex justify-between text-[12.5px] text-[#5B7A8C]">
                <span>Ongkir &amp; Packing (Pembeli)</span>
                <span className="font-bold text-[#0B2A3F]">
                  {formatRupiah(centsToDecimalString(shippingCents + packingCents))}
                </span>
              </div>
            )}
            {(vendorShippingCents > 0 || vendorPackingCents > 0) && (
              <div className="mt-1 flex justify-between text-[12px] text-[#0A6EBD]">
                <span>Ditanggung Vendor (Non-Tagihan)</span>
                <span className="font-bold">
                  {formatRupiah(
                    centsToDecimalString(vendorShippingCents + vendorPackingCents),
                  )}
                </span>
              </div>
            )}
            {isPkpActive && taxCents > 0 && (
              <div className="mt-1 flex justify-between text-[12.5px] text-[#5B7A8C]">
                <span>PPN ({boot?.settings.tax_percent}%)</span>
                <span className="font-bold text-[#0B2A3F]">
                  {formatRupiah(centsToDecimalString(taxCents))}
                </span>
              </div>
            )}
            <div className="mt-2 flex items-baseline justify-between border-t border-[#D6EBF7] pt-2">
              <span className="text-[13px] font-extrabold text-[#063A5E]">TOTAL BAYAR</span>
              <span className="text-[22px] font-extrabold text-[#063A5E]">
                {formatRupiah(centsToDecimalString(grandTotalCents))}
              </span>
            </div>
          </div>

          {/* Pilihan Besar Metode Bayar */}
          <div>
            <p className="pond-meta font-bold text-[#0B2A3F]">Pilih Cara Bayar:</p>
            <div className="mt-1 grid grid-cols-2 gap-[6px]">
              {availableMethods.map((method) => {
                const selected = paymentMethod === method
                const label =
                  method === 'cash'
                    ? 'Tunai'
                    : method === 'transfer'
                      ? 'Transfer Bank'
                      : method === 'qris'
                        ? 'QRIS'
                        : 'DP / Kasbon'
                return (
                  <button
                    key={method}
                    type="button"
                    onClick={() => {
                      setPaymentMethod(method)
                      setShowQrisBox(method === 'qris')
                    }}
                    className={`min-h-[48px] rounded-[12px] border px-3 text-[13.5px] font-extrabold transition ${
                      selected
                        ? 'border-[#0A6EBD] bg-[#0A6EBD] text-white shadow-sm'
                        : 'border-[var(--border)] bg-white text-[#063A5E] hover:bg-[#EFF8FD]'
                    }`}
                  >
                    {label}
                  </button>
                )
              })}
            </div>
          </div>

          {(paymentMethod === 'transfer' ||
            (paymentMethod === 'tempo' && dpChannel === 'transfer')) &&
            boot &&
            boot.payment_accounts.length > 0 && (
              <div>
                <p className="pond-meta font-bold text-[#0B2A3F]">Pilih Rekening Tujuan:</p>
                <div className="mt-1 flex flex-wrap gap-[6px]">
                  {boot.payment_accounts.map((acc) => (
                    <button
                      key={acc.public_id}
                      type="button"
                      onClick={() => setSelectedAccountId(acc.public_id)}
                      className={`pond-chip border px-3 py-1.5 text-[11.5px] font-bold ${
                        selectedAccountId === acc.public_id
                          ? 'border-[#0A6EBD] bg-[#0A6EBD] text-white'
                          : 'border-[var(--border)] bg-[#EFF8FD] text-[#063A5E]'
                      }`}
                    >
                      {acc.bank_name} · {acc.account_number}
                    </button>
                  ))}
                </div>
              </div>
            )}

          {paymentMethod === 'qris' && boot?.settings.qris_image_url && (
            <div className="flex flex-col items-center gap-2 rounded-[12px] border border-[#2EC5E6] bg-white p-3">
              <button
                type="button"
                onClick={() => setShowQrisBox((prev) => !prev)}
                className="text-[12px] font-extrabold text-[#0A6EBD] underline"
              >
                {showQrisBox ? 'Sembunyikan Gambar QRIS' : 'Tampilkan Gambar QRIS'}
              </button>
              {showQrisBox && (
                <img
                  src={resolveMediaUrl(boot.settings.qris_image_url)}
                  alt="QRIS Pembayaran"
                  className="max-h-56 w-auto rounded-[10px] border border-[#D6EBF7] object-contain"
                />
              )}
            </div>
          )}

          {paymentMethod === 'tempo' && (
            <div className="space-y-2 rounded-[12px] border border-[#D6EBF7] bg-[#EFF8FD] p-3">
              <div className="grid grid-cols-1 gap-[6px] sm:grid-cols-2">
                <div>
                  <label className="pond-meta font-bold text-[#0B2A3F]">
                    Uang Muka / DP Diterima
                  </label>
                  <RupiahInput
                    value={dpAmountInput}
                    onChange={setDpAmountInput}
                    placeholder="0"
                    className="mt-0.5 min-h-[42px]"
                  />
                </div>
                <div>
                  <label className="pond-meta font-bold text-[#0B2A3F]">Tanggal Jatuh Tempo</label>
                  <input
                    type="date"
                    value={dueDate}
                    onChange={(e) => setDueDate(e.target.value)}
                    className="pond-input mt-0.5 w-full px-3"
                  />
                </div>
              </div>
              <div className="flex gap-[6px]">
                {(['cash', 'transfer', 'qris'] as SaleDpChannel[]).map((ch) => (
                  <button
                    key={ch}
                    type="button"
                    onClick={() => setDpChannel(ch)}
                    className={`min-h-[36px] flex-1 rounded-[10px] border text-[11.5px] font-bold ${
                      dpChannel === ch
                        ? 'border-[#0A6EBD] bg-[#0A6EBD] text-white'
                        : 'border-[var(--border)] bg-white text-[#063A5E]'
                    }`}
                  >
                    DP {ch === 'cash' ? 'Tunai' : ch === 'transfer' ? 'Transfer' : 'QRIS'}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Diskon Opsional */}
          <div>
            <label className="pond-meta font-bold text-[#0B2A3F]">
              Diskon Penjualan (Opsional)
            </label>
            <RupiahInput
              testId="wizard-sale-discount-input"
              value={discountInput}
              onChange={setDiscountInput}
              placeholder="0"
              className="mt-0.5 min-h-[42px]"
            />
            {(saleAntiLoss.isLoss || hasAnyRowAntiLoss) && (
              <div
                role="alert"
                data-testid="wizard-sale-step3-antiloss-alert"
                className="mt-1.5 rounded-[10px] border border-[#EF4444]/40 bg-[#FEE2E2] px-2.5 py-2 text-[11.5px] font-bold text-[#EF4444]"
              >
                {buildSaleAntiLossMessage(saleAntiLoss.minTotalSales, canViewCost)}
              </div>
            )}
            {canViewCost && totalHppCents > 0 && !saleAntiLoss.isLoss && !hasAnyRowAntiLoss && (
              <p className="mt-1 text-[11px] font-bold text-[#0A6EBD]">
                Estimasi untung bersih: +{saleAntiLoss.marginPercent}% (Aman)
              </p>
            )}
          </div>

          <button
            type="button"
            data-testid="wizard-sale-submit-btn"
            disabled={
              submitting ||
              saleAntiLoss.isLoss ||
              hasAnyRowAntiLoss ||
              hasInvalidShippingDate ||
              shippingImageBusy
            }
            onClick={() => void handleSaveSale()}
            className="pond-btn-primary mt-1 min-h-[48px] w-full px-4 text-[15px] disabled:cursor-not-allowed disabled:opacity-55"
          >
            {submitting ? 'Menyimpan Penjualan...' : 'Simpan Penjualan'}
          </button>
        </section>
      )}

      <ReceiptPreviewModal
        open={receiptModalOpen}
        sale={createdSale}
        settings={boot?.settings || null}
        primaryActionLabel="Catat Penjualan Lagi"
        onClose={() => setReceiptModalOpen(false)}
        onOpenShippingLabel={(s) => setShippingLabelSale(s)}
        onPrimaryAction={() => {
          setReceiptModalOpen(false)
          handleResetWizard()
        }}
      />

      <ShippingLabelA5Print
        open={shippingLabelSale !== null}
        sale={shippingLabelSale}
        settings={boot?.settings || null}
        onClose={() => setShippingLabelSale(null)}
      />
    </WizardShell>
  )
}
