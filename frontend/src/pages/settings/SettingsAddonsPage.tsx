import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { AccessGuardNotice } from '../../components/AccessGuardNotice'
import { AppShell } from '../../components/AppShell'
import { BottomSheetModal } from '../../components/BottomSheetModal'
import { CardLoadingSkeleton } from '../../components/CardLoadingSkeleton'
import { SettingsPageHeader } from '../../components/settings/SettingsPageHeader'
import {
  confirmOutletAddonOrder,
  getOutletAddonStore,
  listOutletBranches,
  purchaseOutletAddon,
  sumDecimalStringsToRupiahNumber,
  toExactDecimalString,
} from '../../services/addonStoreService'
import { ApiError, apiRequest } from '../../services/api'
import { generateClientRequestId } from '../../services/posService'
import { useAuth } from '../../stores/authStore'
import { getBusinessModeConfig } from '../../utils/businessModeConfig'
import { formatTanggalId } from '../../utils/dateId'
import { formatRupiah } from '../../utils/formatters'
import { getStaggerStyle } from '../../utils/staggerAnimation'
import type {
  AddonDurationOption,
  AddonPurchaseOrder,
  AddonStoreCatalogResponse,
  AddonStoreItem,
  BranchItem,
  TenantAddonsSummary,
} from '../../types/niatra'

const PLAN_LABELS: Record<string, string> = {
  BASIC: 'Paket Basic',
  BISNIS: 'Paket Bisnis',
  TANI_BUDIDAYA: 'Paket Tani & Budidaya (Pro)',
}

interface AddonCartEntry {
  addonCode: string
  addonName: string
  option: AddonDurationOption
}

function getTodayWibDateStr(): string {
  try {
    return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta' }).format(new Date())
  } catch {
    return new Date().toISOString().slice(0, 10)
  }
}

function parseCentsScaled(raw: string | number | undefined | null): number {
  const clean = toExactDecimalString(raw ?? '0.00')
  const [wholePart = '0', fracPart = '00'] = clean.split('.')
  const whole = Number.parseInt(wholePart, 10) || 0
  const frac = Number.parseInt((fracPart + '00').slice(0, 2), 10) || 0
  return whole * 100 + frac
}

function computeOptionEffectiveMonthlyString(opt: AddonDurationOption): string {
  if (opt.effective_monthly_price !== undefined && opt.effective_monthly_price !== null) {
    return toExactDecimalString(opt.effective_monthly_price)
  }
  const finalCents = parseCentsScaled(opt.final_price)
  const divisorByCode: Record<string, number> = {
    '1_month': 1,
    '3_months': 3,
    '6_months': 6,
    '1_year': 12,
  }
  const months = divisorByCode[opt.duration_code]
  const monthlyCents = months
    ? Math.round(finalCents / months)
    : Math.round((finalCents * 30) / Math.max(1, Number(opt.duration_days) || 30))
  const whole = Math.floor(monthlyCents / 100)
  const frac = String(Math.abs(monthlyCents % 100)).padStart(2, '0')
  return `${whole}.${frac}`
}

function computeLowestMonthlyForItem(item: AddonStoreItem): {
  priceStr: string
  durationLabel: string
  maxDiscountStr: string
} {
  if (
    item.lowest_monthly_price !== undefined &&
    item.lowest_monthly_price !== null &&
    item.duration_options.length > 0
  ) {
    return {
      priceStr: toExactDecimalString(item.lowest_monthly_price),
      durationLabel: item.lowest_monthly_duration_label || '',
      maxDiscountStr: toExactDecimalString(item.max_discount_amount ?? '0.00'),
    }
  }
  if (!item.duration_options || item.duration_options.length === 0) {
    return {
      priceStr: toExactDecimalString(item.monthly_price),
      durationLabel: '1 Bulan',
      maxDiscountStr: '0.00',
    }
  }
  let bestOpt = item.duration_options[0]
  let bestMonthlyStr = computeOptionEffectiveMonthlyString(bestOpt)
  let bestCents = parseCentsScaled(bestMonthlyStr)
  let maxDiscCents = parseCentsScaled(bestOpt.discount_amount)
  let maxDiscStr = toExactDecimalString(bestOpt.discount_amount)

  for (const opt of item.duration_options.slice(1)) {
    const mStr = computeOptionEffectiveMonthlyString(opt)
    const mCents = parseCentsScaled(mStr)
    if (mCents < bestCents) {
      bestCents = mCents
      bestMonthlyStr = mStr
      bestOpt = opt
    }
    const dCents = parseCentsScaled(opt.discount_amount)
    if (dCents > maxDiscCents) {
      maxDiscCents = dCents
      maxDiscStr = toExactDecimalString(opt.discount_amount)
    }
  }

  return {
    priceStr: bestMonthlyStr,
    durationLabel: bestOpt.label,
    maxDiscountStr: maxDiscStr,
  }
}

function optionKey(opt: AddonDurationOption): string {
  return `${opt.duration_code}:${opt.duration_days}`
}

function getOrderStatusBadge(status: string): { label: string; className: string } {
  const s = (status || '').toLowerCase()
  if (s === 'waiting_verification') {
    return {
      label: 'Menunggu Verifikasi & ACC',
      className: 'bg-[#E0F2FE] text-[#0A6EBD] border border-[#2EC5E6]/50',
    }
  }
  if (s === 'verified') {
    return {
      label: 'Terverifikasi (Menunggu ACC)',
      className: 'bg-[#D9F0FB] text-[#063A5E] border border-[#0A6EBD]/30',
    }
  }
  if (s === 'rejected') {
    return {
      label: 'Ditolak Admin',
      className: 'bg-[#FEE2E2] text-[#DC2626]',
    }
  }
  if (s === 'pending') {
    return {
      label: 'Menunggu Pembayaran',
      className: 'bg-[#FEF3C7] text-[#B45309]',
    }
  }
  return {
    label: 'Lunas & Aktif',
    className: 'bg-[#D9F0FB] text-[#063A5E]',
  }
}

function getCountdownBadgeInfo(params: {
  isCore?: boolean
  isEffectivelyActive: boolean
  countdownStatus?: string
  daysRemaining?: number | null
  isExpired?: boolean
}): { label: string; badgeClass: string } {
  if (params.isCore || params.countdownStatus === 'included_no_expiry') {
    return {
      label: params.isEffectivelyActive ? 'Aktif (Paket)' : 'Aktif',
      badgeClass: 'bg-[var(--blue-pond)] text-white',
    }
  }
  if (params.isEffectivelyActive) {
    const days = params.daysRemaining ?? 0
    if (params.countdownStatus === 'expiring_soon') {
      return {
        label: `Sisa ${days} Hari`,
        badgeClass: 'bg-[#FEF3C7] text-[#B45309] border border-[#F59E0B]/40',
      }
    }
    return {
      label: `Aktif · ${days} Hr`,
      badgeClass: 'bg-[var(--blue-pond)] text-white',
    }
  }
  if (params.isExpired || params.countdownStatus === 'expired') {
    return {
      label: 'Kedaluwarsa',
      badgeClass: 'bg-[#FEE2E2] text-[#DC2626]',
    }
  }
  return {
    label: 'Siap Pakai',
    badgeClass: 'bg-[#D9F0FB] text-[#063A5E]',
  }
}

export function SettingsAddonsPage() {
  const { user, refreshUser } = useAuth()
  const isOwner = user?.role === 'owner'
  const [summary, setSummary] = useState<TenantAddonsSummary | null>(null)
  const [store, setStore] = useState<AddonStoreCatalogResponse | null>(null)
  const [branches, setBranches] = useState<BranchItem[]>([])
  const [selectedBranchId, setSelectedBranchId] = useState<string>('')
  const [loading, setLoading] = useState(isOwner)
  const [errorMsg, setErrorMsg] = useState('')
  const [noticeMsg, setNoticeMsg] = useState('')

  const todayWibDate = useMemo(() => getTodayWibDateStr(), [])
  const [activeModalAddonCode, setActiveModalAddonCode] = useState<string | null>(null)
  const [selectedOptionKeys, setSelectedOptionKeys] = useState<Record<string, string>>({})
  const [cart, setCart] = useState<AddonCartEntry[]>([])
  const [requestedStartDate, setRequestedStartDate] = useState<string>(() => getTodayWibDateStr())
  const [paymentMethod, setPaymentMethod] = useState<'transfer' | 'qris' | 'cash'>('transfer')
  const [transferRef, setTransferRef] = useState('')
  const [paymentNotes, setPaymentNotes] = useState('')
  const [submittingCheckout, setSubmittingCheckout] = useState(false)
  const [confirmingOrderId, setConfirmingOrderId] = useState<string | null>(null)
  const [showOrdersHistory, setShowOrdersHistory] = useState(false)
  const cartSectionRef = useRef<HTMLDivElement | null>(null)

  const loadAll = useCallback(
    async (branchIdParam?: string, silent = false) => {
      if (!isOwner) return
      if (!silent) setLoading(true)
      try {
        const targetBranch = branchIdParam ?? selectedBranchId
        const [sumRes, storeRes, branchRes] = await Promise.all([
          apiRequest<TenantAddonsSummary>('/v1/settings/addons'),
          getOutletAddonStore({
            branchPublicId: targetBranch || undefined,
          }),
          listOutletBranches().catch(() => [] as BranchItem[]),
        ])
        setSummary(sumRes)
        setStore(storeRes)
        setBranches(branchRes)
        if (!targetBranch && storeRes.branch_public_id) {
          setSelectedBranchId(storeRes.branch_public_id)
        }
        if (
          storeRes.recent_orders.some(
            (o) =>
              o.payment_status === 'pending' ||
              o.payment_status === 'waiting_verification' ||
              o.payment_status === 'verified',
          )
        ) {
          setShowOrdersHistory(true)
        }
        setErrorMsg('')
      } catch (err) {
        setErrorMsg(err instanceof ApiError ? err.message : 'Gagal memuat katalog add-on.')
      } finally {
        setLoading(false)
      }
    },
    [isOwner, selectedBranchId],
  )

  useEffect(() => {
    void loadAll()
  }, [loadAll])

  async function handleSwitchBranch(nextBranchId: string) {
    setSelectedBranchId(nextBranchId)
    setCart([])
    setActiveModalAddonCode(null)
    setNoticeMsg('')
    await loadAll(nextBranchId, false)
  }

  function getSelectedOptionForItem(item: AddonStoreItem): AddonDurationOption | null {
    if (!item.duration_options || item.duration_options.length === 0) return null
    const chosenKey = selectedOptionKeys[item.addon_code]
    if (chosenKey) {
      const matched = item.duration_options.find((opt) => optionKey(opt) === chosenKey)
      if (matched) return matched
    }
    const lowest = computeLowestMonthlyForItem(item)
    const cheapestMatch = item.duration_options.find(
      (opt) => computeOptionEffectiveMonthlyString(opt) === lowest.priceStr,
    )
    return cheapestMatch || item.duration_options[0]
  }

  function openDurationModal(item: AddonStoreItem) {
    setErrorMsg('')
    const currentCartEntry = cart.find((entry) => entry.addonCode === item.addon_code)
    if (currentCartEntry) {
      setSelectedOptionKeys((prev) => ({
        ...prev,
        [item.addon_code]: optionKey(currentCartEntry.option),
      }))
    } else if (!selectedOptionKeys[item.addon_code]) {
      const defaultOpt = getSelectedOptionForItem(item)
      if (defaultOpt) {
        setSelectedOptionKeys((prev) => ({
          ...prev,
          [item.addon_code]: optionKey(defaultOpt),
        }))
      }
    }
    setActiveModalAddonCode(item.addon_code)
  }

  function handleSelectDurationInModal(item: AddonStoreItem, opt: AddonDurationOption) {
    setSelectedOptionKeys((prev) => ({ ...prev, [item.addon_code]: optionKey(opt) }))
    setCart((prev) =>
      prev.map((entry) =>
        entry.addonCode === item.addon_code ? { ...entry, option: opt } : entry,
      ),
    )
  }

  function handleAddToCartAndProceed(item: AddonStoreItem) {
    setErrorMsg('')
    setNoticeMsg('')
    const opt = getSelectedOptionForItem(item)
    if (!opt || !item.purchasable) return
    setCart((prev) => {
      const exists = prev.some((entry) => entry.addonCode === item.addon_code)
      if (exists) {
        return prev.map((entry) =>
          entry.addonCode === item.addon_code
            ? { addonCode: item.addon_code, addonName: item.name, option: opt }
            : entry,
        )
      }
      return [
        ...prev,
        {
          addonCode: item.addon_code,
          addonName: item.name,
          option: opt,
        },
      ]
    })
    setActiveModalAddonCode(null)
    window.setTimeout(() => {
      cartSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
    }, 80)
  }

  function handleRemoveFromCartInModal(addonCode: string) {
    setCart((prev) => prev.filter((entry) => entry.addonCode !== addonCode))
    setActiveModalAddonCode(null)
  }

  const cartTotalRupiah = useMemo(
    () => sumDecimalStringsToRupiahNumber(cart.map((entry) => entry.option.final_price)),
    [cart],
  )

  async function handleCheckoutCart(mode: 'paid' | 'pending') {
    if (cart.length === 0 || submittingCheckout) return
    setSubmittingCheckout(true)
    setErrorMsg('')
    setNoticeMsg('')
    try {
      const isManualVerificationMethod = paymentMethod === 'transfer' || paymentMethod === 'cash'
      const submitStatus: 'pending' | 'waiting_verification' | 'paid' =
        mode === 'pending'
          ? 'pending'
          : isManualVerificationMethod
            ? 'waiting_verification'
            : 'paid'
      const billingChannel =
        paymentMethod === 'qris'
          ? 'qris_outlet'
          : isManualVerificationMethod
            ? 'manual_transfer'
            : 'outlet_settings'

      const results = []
      for (const entry of cart) {
        const res = await purchaseOutletAddon({
          addon_code: entry.addonCode,
          duration_code: entry.option.duration_code,
          duration_days: entry.option.duration_days,
          branch_public_id: selectedBranchId || store?.branch_public_id || null,
          requested_start_date: requestedStartDate || todayWibDate,
          payment_status: submitStatus,
          payment_method: paymentMethod,
          paid_amount:
            mode === 'paid' ? toExactDecimalString(entry.option.final_price) : null,
          billing_channel: billingChannel,
          product_ref: entry.option.product_ref,
          external_tx_ref: transferRef.trim() || null,
          payment_notes: paymentNotes.trim(),
          client_request_id: generateClientRequestId(),
        })
        results.push(res)
      }

      setCart([])
      setPaymentNotes('')
      setTransferRef('')

      const anyActivated = results.some(
        (r) => r.order.payment_status === 'paid' || r.order.payment_status === 'active',
      )
      const anyWaitingVerification = results.some(
        (r) => r.order.payment_status === 'waiting_verification',
      )

      if (anyActivated && !anyWaitingVerification) {
        const firstDays = results[0]?.days_remaining
        setNoticeMsg(
          `Pembayaran ${results.length} add-on berhasil! Status langsung Aktif${
            typeof firstDays === 'number' ? ` (sisa ${firstDays} hari)` : ''
          }.`,
        )
        await refreshUser(true)
      } else if (anyWaitingVerification) {
        setNoticeMsg(
          `${results.length} pesanan dikirim ke antrean Super Admin (Menunggu Verifikasi Bayar & ACC) sebelum add-on aktif.`,
        )
        setShowOrdersHistory(true)
      } else {
        setNoticeMsg(
          `${results.length} pesanan add-on disimpan sebagai Tagihan Tertunda. Ketuk "Sudah Transfer · Ajukan ACC" setelah membayar.`,
        )
        setShowOrdersHistory(true)
      }
      await loadAll(selectedBranchId || undefined, true)
    } catch (err) {
      setErrorMsg(
        err instanceof ApiError
          ? err.message
          : 'Gagal memproses pembelian add-on. Coba lagi.',
      )
    } finally {
      setSubmittingCheckout(false)
    }
  }

  async function handleConfirmPendingOrder(order: AddonPurchaseOrder) {
    if (confirmingOrderId) return
    setConfirmingOrderId(order.public_id)
    setErrorMsg('')
    setNoticeMsg('')
    try {
      const isManual =
        order.payment_method === 'transfer' || order.payment_method === 'cash'
      const res = await confirmOutletAddonOrder(order.public_id, {
        payment_status: isManual ? 'waiting_verification' : 'paid',
        paid_amount: toExactDecimalString(order.total_price),
        billing_channel: isManual
          ? 'manual_transfer'
          : order.billing_channel || 'outlet_settings',
        external_tx_ref: order.external_tx_ref || null,
        payment_notes: isManual
          ? 'Konfirmasi transfer dikirim dari Marketplace Add-On'
          : 'Konfirmasi bayar dari Marketplace Add-On',
      })
      if (res.order.payment_status === 'waiting_verification') {
        setNoticeMsg(
          `${order.addon_name} sudah dikirim untuk Verifikasi Pembayaran & ACC Super Admin.`,
        )
      } else {
        setNoticeMsg(
          `${order.addon_name} sudah dibayar & langsung Aktif (sisa ${res.days_remaining ?? order.duration_days} hari).`,
        )
        await refreshUser(true)
      }
      await loadAll(selectedBranchId || undefined, true)
    } catch (err) {
      setErrorMsg(
        err instanceof ApiError ? err.message : 'Gagal mengonfirmasi pembayaran add-on.',
      )
    } finally {
      setConfirmingOrderId(null)
    }
  }

  const currentPlanCode = (summary?.current_plan_code || 'BASIC').toUpperCase()
  const effectiveMode = store?.business_mode || user?.tenant?.business_mode
  const modeCfg = getBusinessModeConfig(effectiveMode)
  const storeItems: AddonStoreItem[] = store?.items || []
  const purchasableStoreItems = storeItems.filter((item) => item.purchasable)
  const activeModalItem = useMemo(
    () =>
      activeModalAddonCode
        ? purchasableStoreItems.find((it) => it.addon_code === activeModalAddonCode) || null
        : null,
    [activeModalAddonCode, purchasableStoreItems],
  )
  const activeModalSelectedOpt = activeModalItem ? getSelectedOptionForItem(activeModalItem) : null
  const activeModalLowest = activeModalItem ? computeLowestMonthlyForItem(activeModalItem) : null
  const activeModalInCart = activeModalItem
    ? cart.some((entry) => entry.addonCode === activeModalItem.addon_code)
    : false

  const recentOrders = store?.recent_orders || []
  const pendingOrdersCount = recentOrders.filter((o) => o.payment_status === 'pending').length
  const waitingVerifyOrdersCount = recentOrders.filter(
    (o) => o.payment_status === 'waiting_verification' || o.payment_status === 'verified',
  ).length

  return (
    <AppShell title="Belanja Add-On" subtitle="Marketplace Fitur Tambahan Outlet">
      <div className="flex flex-col gap-[8px] lg:gap-4">
        <SettingsPageHeader
          title="Belanja Add-On Outlet"
          subtitle="Pilih add-on yang dibutuhkan, ketuk kartu untuk memilih durasi hemat, lalu lanjut bayar."
        />

        {!isOwner ? (
          <AccessGuardNotice
            badgeText="Khusus Pemilik Usaha"
            title="Akses Belanja Add-On Terbatas"
            message="Halaman belanja add-on hanya dapat dibuka oleh akun Pemilik (Owner)."
          />
        ) : loading ? (
          <CardLoadingSkeleton variant="list" rows={4} label="Menyiapkan etalase add-on..." />
        ) : (
          <div className="space-y-4">
            {errorMsg && (
              <div
                role="alert"
                className="rounded-[14px] border border-[var(--danger)]/35 bg-[var(--danger-bg)] p-3 text-[13px] font-semibold text-[var(--danger)]"
              >
                {errorMsg}
              </div>
            )}

            {noticeMsg && (
              <div
                role="status"
                data-testid="addons-purchase-success-banner"
                className="anim-panel-enter rounded-[14px] border border-[#0A6EBD]/35 bg-[#D9F0FB] p-3 text-[13px] font-bold text-[#063A5E]"
              >
                {noticeMsg}
              </div>
            )}

            {/* Info Ringkas Outlet & Paket Saat Ini */}
            <div className="anim-panel-enter rounded-[16px] border border-[var(--blue-pond)]/25 bg-[var(--aqua-soft)] p-3 text-[var(--blue-deep)] lg:p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="text-[11px] font-bold uppercase tracking-wide text-[var(--blue-pond)]">
                    Paket Aktif &bull; Mode: {modeCfg.label}
                  </p>
                  <p className="text-[15.5px] font-extrabold text-[var(--blue-navy-text)]">
                    {PLAN_LABELS[currentPlanCode] || user?.tenant?.subscription_plan_name || currentPlanCode}
                  </p>
                </div>
                <span className="rounded-full bg-[var(--blue-pond)] px-3 py-1 text-[11.5px] font-extrabold text-white">
                  Maks. {store?.effective_max_branches ?? summary?.effective_max_branches ?? 1} Cabang
                </span>
              </div>

              {branches.length > 1 && (
                <div className="mt-2.5 flex flex-col gap-1 border-t border-[#0A6EBD]/15 pt-2.5 sm:flex-row sm:items-center sm:justify-between">
                  <label
                    htmlFor="addon-outlet-select"
                    className="text-[12px] font-bold text-[#063A5E]"
                  >
                    Outlet yang Dikelola:
                  </label>
                  <select
                    id="addon-outlet-select"
                    value={selectedBranchId}
                    onChange={(e) => void handleSwitchBranch(e.target.value)}
                    className="pond-input min-h-[44px] bg-white px-3 text-[13px] font-bold text-[#063A5E] sm:w-72"
                  >
                    {branches.map((b) => (
                      <option key={b.public_id} value={b.public_id}>
                        {b.name} {b.is_main ? '(Utama)' : ''}
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>

            {/* Grid Kartu Ala Marketplace (Add-On Saja) */}
            <section className="space-y-2.5" data-testid="addon-store-section">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-[15px] font-extrabold text-[var(--blue-navy-text)]">
                    Katalog Add-On ({purchasableStoreItems.length} Fitur Siap Pakai)
                  </h2>
                  <p className="text-[12px] text-[var(--text-muted)]">
                    Ketuk kartu add-on untuk melihat pilihan durasi &amp; promo dari Super Admin.
                  </p>
                </div>
                {cart.length > 0 && (
                  <button
                    type="button"
                    data-testid="addon-jump-cart-btn"
                    onClick={() =>
                      cartSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
                    }
                    className="anim-bounce-btn min-h-[44px] rounded-[12px] bg-[#0A6EBD] px-3.5 text-[12.5px] font-extrabold text-white shadow-xs"
                  >
                    Keranjang ({cart.length}) &bull; {formatRupiah(cartTotalRupiah)}
                  </button>
                )}
              </div>

              {purchasableStoreItems.length === 0 ? (
                <div className="rounded-[14px] border border-[var(--border)] bg-white p-4 text-[12.5px] text-[var(--text-muted)]">
                  Belum ada add-on berbayar tambahan yang tersedia untuk mode usaha ini.
                </div>
              ) : (
                <div className="grid grid-cols-2 gap-[6px] sm:gap-2.5 lg:grid-cols-3 lg:gap-4">
                  {purchasableStoreItems.map((item, idx) => {
                    const cartEntry = cart.find((entry) => entry.addonCode === item.addon_code)
                    const inCart = Boolean(cartEntry)
                    const lowest = computeLowestMonthlyForItem(item)
                    const hasMaxDiscount = parseCentsScaled(lowest.maxDiscountStr) > 0
                    const badge = getCountdownBadgeInfo({
                      isCore: item.is_core,
                      isEffectivelyActive: item.is_effectively_active,
                      countdownStatus: item.countdown_status,
                      daysRemaining: item.days_remaining,
                      isExpired: item.is_expired,
                    })
                    const progressPct =
                      item.is_effectively_active &&
                      item.days_remaining &&
                      item.total_duration_days &&
                      item.total_duration_days > 0
                        ? Math.min(
                            100,
                            Math.max(
                              5,
                              Math.round((item.days_remaining / item.total_duration_days) * 100),
                            ),
                          )
                        : 0

                    return (
                      <article
                        key={item.addon_code}
                        data-testid={`addon-store-card-${item.addon_code}`}
                        style={getStaggerStyle(idx)}
                        className={`anim-bounce-card anim-stagger-card flex flex-col justify-between rounded-[16px] border p-2.5 lg:p-4 ${
                          inCart
                            ? 'border-[#0A6EBD] bg-[#EFF8FD] ring-1 ring-[#0A6EBD]/35'
                            : 'border-[var(--border)] bg-white'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => openDurationModal(item)}
                          className="flex flex-1 flex-col text-left focus:outline-none"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-1">
                            <span
                              data-testid={`addon-status-badge-${item.addon_code}`}
                              className={`rounded-full px-2 py-0.5 text-[10px] font-extrabold ${badge.badgeClass}`}
                            >
                              {badge.label}
                            </span>
                            {inCart && (
                              <span className="rounded-full bg-[#063A5E] px-2 py-0.5 text-[10px] font-extrabold text-white">
                                Di Keranjang
                              </span>
                            )}
                          </div>

                          <h3 className="mt-2 line-clamp-2 text-[13px] font-extrabold leading-snug text-[var(--blue-navy-text)] lg:text-[15px]">
                            {item.name}
                          </h3>

                          <p className="mt-1 line-clamp-2 text-[11px] leading-snug text-[var(--text-muted)] lg:text-[12.5px]">
                            {item.summary}
                          </p>

                          {/* Harga Termurah Per Bulan Ala Marketplace */}
                          <div className="mt-2.5 rounded-[12px] border border-[#D6EBF7] bg-[#F5FBFF] px-2.5 py-2">
                            <p className="text-[10px] font-bold uppercase tracking-wide text-[#5B7A8C]">
                              Mulai dari (Termurah)
                            </p>
                            <p
                              data-testid={`addon-lowest-monthly-${item.addon_code}`}
                              className="mt-0.5 text-[14px] font-extrabold text-[#0A6EBD] tabular-nums lg:text-[16px]"
                            >
                              {formatRupiah(lowest.priceStr)}
                              <span className="text-[11px] font-bold text-[#063A5E]"> / bln</span>
                            </p>
                            {(lowest.durationLabel || hasMaxDiscount) && (
                              <p className="mt-0.5 text-[10px] font-bold text-[#063A5E]">
                                {lowest.durationLabel ? `Paket ${lowest.durationLabel}` : ''}
                                {lowest.durationLabel && hasMaxDiscount ? ' · ' : ''}
                                {hasMaxDiscount
                                  ? `Hemat s/d ${formatRupiah(lowest.maxDiscountStr)}`
                                  : ''}
                              </p>
                            )}
                          </div>

                          {/* Ringkasan Hitung Mundur Mini Bila Sedang Aktif */}
                          {item.is_effectively_active &&
                            item.days_remaining !== null &&
                            item.days_remaining !== undefined && (
                              <div
                                data-testid={`addon-countdown-${item.addon_code}`}
                                className="mt-2 w-full rounded-[10px] border border-[#2EC5E6]/45 bg-[#EFF8FD] px-2 py-1.5"
                              >
                                <div className="flex items-center justify-between text-[10.5px] font-bold text-[#063A5E]">
                                  <span>Sisa {item.days_remaining} hari</span>
                                  <span>{formatTanggalId(item.expires_at)}</span>
                                </div>
                                <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-[#D6EBF7]">
                                  <div
                                    className="h-full rounded-full bg-[#0A6EBD]"
                                    style={{ width: `${progressPct}%` }}
                                  />
                                </div>
                              </div>
                            )}
                        </button>

                        <button
                          type="button"
                          data-testid={`addon-open-modal-${item.addon_code}`}
                          onClick={() => openDurationModal(item)}
                          className={`anim-bounce-btn mt-2.5 flex min-h-[44px] w-full items-center justify-center rounded-[12px] px-2.5 text-[12px] font-extrabold transition lg:text-[13px] ${
                            inCart
                              ? 'border-2 border-[#0A6EBD] bg-white text-[#0A6EBD] hover:bg-[#D9F0FB]'
                              : 'pond-btn-primary'
                          }`}
                        >
                          {inCart && cartEntry
                            ? `Terpilih: ${cartEntry.option.label}`
                            : item.is_effectively_active
                              ? 'Perpanjang Durasi'
                              : 'Pilih Durasi & Beli'}
                        </button>
                      </article>
                    )
                  })}
                </div>
              )}
            </section>

            {/* Keranjang & Konfirmasi Pembayaran Add-On */}
            {cart.length > 0 && (
              <section
                ref={cartSectionRef}
                data-testid="addon-checkout-cart"
                className="anim-panel-enter space-y-3 rounded-[16px] border-2 border-[#0A6EBD] bg-white p-3.5 shadow-[0_6px_20px_rgba(6,58,94,0.10)]"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#EAF4FA] pb-2.5">
                  <div>
                    <h2 className="text-[15px] font-extrabold text-[#063A5E]">
                      Keranjang Belanja Add-On ({cart.length} Item)
                    </h2>
                    <p className="text-[12px] text-[#5B7A8C]">
                      Outlet: <strong>{store?.branch_name || 'Outlet Utama'}</strong> &bull; Mulai:{' '}
                      <strong>{formatTanggalId(requestedStartDate || todayWibDate)}</strong>
                    </p>
                  </div>
                  <span className="text-[17px] font-extrabold text-[#0A6EBD] tabular-nums">
                    {formatRupiah(cartTotalRupiah)}
                  </span>
                </div>

                <div className="space-y-2">
                  {cart.map((entry) => (
                    <div
                      key={entry.addonCode}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-[12px] border border-[#D6EBF7] bg-[#EFF8FD] px-3 py-2"
                    >
                      <div className="min-w-0 flex-1">
                        <p className="text-[13px] font-extrabold text-[#0B2A3F]">
                          {entry.addonName}
                        </p>
                        <p className="text-[11.5px] font-semibold text-[#5B7A8C]">
                          Durasi: {entry.option.label} ({entry.option.duration_days} hari) &bull;{' '}
                          {formatRupiah(computeOptionEffectiveMonthlyString(entry.option))} / bln
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="text-[13px] font-extrabold text-[#063A5E] tabular-nums">
                          {formatRupiah(entry.option.final_price)}
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            setCart((prev) =>
                              prev.filter((it) => it.addonCode !== entry.addonCode),
                            )
                          }
                          className="min-h-[44px] rounded-[10px] border border-[#EF4444]/35 bg-[#FEE2E2] px-3 text-[11.5px] font-bold text-[#DC2626]"
                        >
                          Hapus
                        </button>
                      </div>
                    </div>
                  ))}
                </div>

                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  <div>
                    <label
                      htmlFor="addon-requested-start-date"
                      className="mb-1 block text-[12px] font-bold text-[#0B2A3F]"
                    >
                      Tanggal Mulai Aktif
                    </label>
                    <input
                      id="addon-requested-start-date"
                      data-testid="addon-requested-start-date"
                      type="date"
                      min={todayWibDate}
                      value={requestedStartDate}
                      onChange={(e) => setRequestedStartDate(e.target.value || todayWibDate)}
                      className="pond-input min-h-[44px] w-full px-3"
                    />
                    <p className="mt-1 text-[11px] font-medium text-[#5B7A8C]">
                      Jika perpanjang add-on aktif, masa sewa otomatis disambung dari tanggal habisnya.
                    </p>
                  </div>

                  <div>
                    <label className="mb-1 block text-[12px] font-bold text-[#0B2A3F]">
                      Metode Pembayaran
                    </label>
                    <div className="grid grid-cols-3 gap-1.5">
                      {(
                        [
                          { code: 'transfer', label: 'Transfer' },
                          { code: 'qris', label: 'QRIS' },
                          { code: 'cash', label: 'Tunai' },
                        ] as const
                      ).map((m) => (
                        <button
                          key={m.code}
                          type="button"
                          data-testid={`addon-method-${m.code}`}
                          onClick={() => setPaymentMethod(m.code)}
                          className={`min-h-[44px] rounded-[10px] border px-2 text-[12px] font-bold ${
                            paymentMethod === m.code
                              ? 'border-[#0A6EBD] bg-[#0A6EBD] text-white'
                              : 'border-[#D6EBF7] bg-white text-[#063A5E]'
                          }`}
                        >
                          {m.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div>
                    <label
                      htmlFor="addon-transfer-ref"
                      className="mb-1 block text-[12px] font-bold text-[#0B2A3F]"
                    >
                      Referensi Transfer / Nama Pengirim (Opsional)
                    </label>
                    <input
                      id="addon-transfer-ref"
                      data-testid="addon-transfer-ref"
                      type="text"
                      maxLength={120}
                      value={transferRef}
                      onChange={(e) => setTransferRef(e.target.value)}
                      placeholder="Mis. BCA a.n. Budi / Ref 8821"
                      className="pond-input min-h-[44px] w-full px-3"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="addon-payment-notes"
                      className="mb-1 block text-[12px] font-bold text-[#0B2A3F]"
                    >
                      Catatan Pembayaran (Opsional)
                    </label>
                    <input
                      id="addon-payment-notes"
                      type="text"
                      maxLength={200}
                      value={paymentNotes}
                      onChange={(e) => setPaymentNotes(e.target.value)}
                      placeholder="Mis. Jam transfer / cabang pengirim"
                      className="pond-input min-h-[44px] w-full px-3"
                    />
                  </div>
                </div>

                {(paymentMethod === 'transfer' || paymentMethod === 'cash') && (
                  <div className="rounded-[12px] border border-[#0A6EBD]/25 bg-[#E6F4FB] px-3 py-2 text-[12px] font-semibold text-[#063A5E]">
                    Pembayaran <strong>{paymentMethod === 'transfer' ? 'Transfer Bank' : 'Tunai'}</strong> sebesar{' '}
                    <strong className="text-[#0A6EBD] tabular-nums">{formatRupiah(cartTotalRupiah)}</strong>{' '}
                    akan dicek terlebih dahulu oleh Super Admin (<strong>Verifikasi Bayar &rarr; ACC &amp; Aktifkan</strong>) sebelum add-on menyala.
                  </div>
                )}

                <div className="grid grid-cols-1 gap-2 pt-1 sm:grid-cols-2">
                  <button
                    type="button"
                    data-testid="addon-checkout-pay-btn"
                    disabled={submittingCheckout}
                    onClick={() => void handleCheckoutCart('paid')}
                    className="pond-btn-primary anim-bounce-btn flex min-h-[48px] w-full items-center justify-center px-4 text-[13.5px] font-extrabold disabled:opacity-50"
                  >
                    {submittingCheckout
                      ? 'Memproses Pesanan...'
                      : paymentMethod === 'transfer' || paymentMethod === 'cash'
                        ? `Ajukan Pembayaran & ACC (${formatRupiah(cartTotalRupiah)})`
                        : `Bayar & Aktifkan Sekarang (${formatRupiah(cartTotalRupiah)})`}
                  </button>
                  <button
                    type="button"
                    data-testid="addon-checkout-pending-btn"
                    disabled={submittingCheckout}
                    onClick={() => void handleCheckoutCart('pending')}
                    className="anim-bounce-btn flex min-h-[48px] w-full items-center justify-center rounded-[12px] border border-[#0A6EBD] bg-[#EFF8FD] px-4 text-[12.5px] font-bold text-[#063A5E] hover:bg-[#D9F0FB] disabled:opacity-50"
                  >
                    Simpan Tagihan (Bayar Nanti)
                  </button>
                </div>
              </section>
            )}

            {/* Riwayat Pesanan & Konfirmasi Tagihan Tertunda */}
            {recentOrders.length > 0 && (
              <section className="rounded-[14px] border border-[var(--border)] bg-white p-3">
                <button
                  type="button"
                  onClick={() => setShowOrdersHistory((prev) => !prev)}
                  className="anim-bounce-btn flex min-h-[44px] w-full items-center justify-between gap-2 text-left text-[13.5px] font-extrabold text-[#063A5E]"
                >
                  <span>
                    Riwayat Pesanan Add-On ({recentOrders.length}
                    {waitingVerifyOrdersCount > 0
                      ? ` · ${waitingVerifyOrdersCount} Menunggu Verifikasi/ACC`
                      : ''}
                    {pendingOrdersCount > 0 ? ` · ${pendingOrdersCount} Menunggu Bayar` : ''})
                  </span>
                  <span className="rounded-full bg-[#EFF8FD] px-2.5 py-0.5 text-[11px] font-bold text-[#0A6EBD]">
                    {showOrdersHistory ? 'Tutup' : 'Lihat Riwayat'}
                  </span>
                </button>

                {showOrdersHistory && (
                  <div className="anim-panel-enter mt-2.5 space-y-2 border-t border-[#EAF4FA] pt-2.5">
                    {recentOrders.map((ord) => {
                      const isPending = ord.payment_status === 'pending'
                      const isConfirming = confirmingOrderId === ord.public_id
                      const badge = getOrderStatusBadge(ord.payment_status)
                      const isManualPending =
                        isPending &&
                        (ord.payment_method === 'transfer' || ord.payment_method === 'cash')
                      return (
                        <div
                          key={ord.public_id}
                          data-testid={`addon-order-row-${ord.public_id}`}
                          className="flex flex-col gap-2 rounded-[12px] border border-[#D6EBF7] bg-[#F8FCFF] p-2.5 sm:flex-row sm:items-center sm:justify-between"
                        >
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <p className="text-[13px] font-extrabold text-[#0B2A3F]">
                                {ord.addon_name}
                              </p>
                              <span
                                className={`rounded-full px-2 py-0.5 text-[10.5px] font-bold ${badge.className}`}
                              >
                                {badge.label}
                              </span>
                            </div>
                            <p className="mt-0.5 text-[11.5px] font-semibold text-[#5B7A8C]">
                              {ord.duration_days} hari &bull;{' '}
                              <strong className="text-[#0A6EBD]">
                                {formatRupiah(ord.total_price)}
                              </strong>
                              {ord.requested_start_date && !ord.activated_at
                                ? ` · Jadwal Mulai ${formatTanggalId(ord.requested_start_date)}`
                                : ''}
                              {ord.activated_at
                                ? ` · Aktif ${formatTanggalId(ord.activated_at)} s/d ${formatTanggalId(ord.period_end_at)}`
                                : ''}
                            </p>
                            {(ord.external_tx_ref || ord.verification_notes) && (
                              <p className="mt-0.5 text-[11px] font-medium text-[#5B7A8C]">
                                {ord.external_tx_ref ? `Ref: ${ord.external_tx_ref}` : ''}
                                {ord.external_tx_ref && ord.verification_notes ? ' · ' : ''}
                                {ord.verification_notes ? `Catatan Admin: ${ord.verification_notes}` : ''}
                              </p>
                            )}
                          </div>

                          {isPending && (
                            <button
                              type="button"
                              data-testid={`addon-confirm-order-btn-${ord.public_id}`}
                              disabled={isConfirming}
                              onClick={() => void handleConfirmPendingOrder(ord)}
                              className="pond-btn-primary anim-bounce-btn min-h-[44px] shrink-0 px-3.5 text-[12px] font-extrabold disabled:opacity-50"
                            >
                              {isConfirming
                                ? 'Mengirim...'
                                : isManualPending
                                  ? 'Sudah Transfer · Ajukan ACC'
                                  : 'Bayar & Aktifkan'}
                            </button>
                          )}
                        </div>
                      )
                    })}
                  </div>
                )}
              </section>
            )}
          </div>
        )}
      </div>

      {/* Pop-Up Pilihan Durasi Add-On Sesuai Skema Super Admin */}
      <BottomSheetModal
        open={Boolean(activeModalItem)}
        title={activeModalItem ? `Pilih Durasi: ${activeModalItem.name}` : 'Pilih Durasi Add-On'}
        onClose={() => setActiveModalAddonCode(null)}
      >
        {activeModalItem && (
          <div className="space-y-3" data-testid={`addon-duration-modal-${activeModalItem.addon_code}`}>
            <div className="rounded-[12px] border border-[#D6EBF7] bg-[#EFF8FD] p-3">
              <p className="text-[12.5px] leading-snug text-[#0B2A3F]">
                {activeModalItem.description || activeModalItem.summary}
              </p>
              {activeModalItem.is_effectively_active && activeModalItem.expires_at && (
                <p className="mt-1.5 text-[11.5px] font-bold text-[#0A6EBD]">
                  Status saat ini: Aktif (sisa {activeModalItem.days_remaining ?? 0} hari, habis{' '}
                  {formatTanggalId(activeModalItem.expires_at)}) — perpanjangan disambung otomatis.
                </p>
              )}
            </div>

            <div className="space-y-2">
              <p className="text-[12px] font-extrabold text-[#063A5E]">
                Pilih Paket Durasi (Skema Harga &amp; Diskon Super Admin):
              </p>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {activeModalItem.duration_options.map((opt) => {
                  const isSelected =
                    activeModalSelectedOpt !== null &&
                    optionKey(activeModalSelectedOpt) === optionKey(opt)
                  const hasDiscount = parseCentsScaled(opt.discount_amount) > 0
                  const effMonthlyStr = computeOptionEffectiveMonthlyString(opt)
                  const isCheapest =
                    activeModalLowest !== null && effMonthlyStr === activeModalLowest.priceStr

                  return (
                    <button
                      key={optionKey(opt)}
                      type="button"
                      data-testid={`addon-dur-${activeModalItem.addon_code}-${opt.duration_code}`}
                      onClick={() => handleSelectDurationInModal(activeModalItem, opt)}
                      className={`anim-bounce-btn flex min-h-[76px] flex-col justify-between rounded-[14px] border p-3 text-left transition ${
                        isSelected
                          ? 'border-[#0A6EBD] bg-[#0A6EBD] text-white shadow-sm'
                          : 'border-[#D6EBF7] bg-[#F8FCFF] text-[#0B2A3F] hover:border-[#0A6EBD]/60'
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-1">
                        <span className="text-[13px] font-extrabold">
                          {opt.label} ({opt.duration_days} hr)
                        </span>
                        {isCheapest && (
                          <span
                            className={`rounded-full px-2 py-0.5 text-[10px] font-extrabold ${
                              isSelected
                                ? 'bg-white text-[#0A6EBD]'
                                : 'bg-[#D9F0FB] text-[#063A5E]'
                            }`}
                          >
                            Termurah / bln
                          </span>
                        )}
                      </div>

                      <div className="mt-1 flex flex-wrap items-baseline gap-1.5">
                        <span
                          className={`text-[15px] font-extrabold tabular-nums ${
                            isSelected ? 'text-white' : 'text-[#0A6EBD]'
                          }`}
                        >
                          {formatRupiah(opt.final_price)}
                        </span>
                        {hasDiscount && (
                          <span
                            className={`text-[11px] line-through tabular-nums ${
                              isSelected ? 'text-[#D9F0FB]' : 'text-[#5B7A8C]'
                            }`}
                          >
                            {formatRupiah(opt.list_price)}
                          </span>
                        )}
                      </div>

                      <div className="mt-1 flex flex-wrap items-center justify-between gap-1 text-[11px] font-bold">
                        <span className={isSelected ? 'text-[#E6F4FB]' : 'text-[#063A5E]'}>
                          {formatRupiah(effMonthlyStr)} / bln
                        </span>
                        {hasDiscount && (
                          <span
                            className={`rounded-full px-2 py-0.5 text-[10px] font-extrabold ${
                              isSelected
                                ? 'bg-[#063A5E] text-white'
                                : 'bg-[#E6F4FB] text-[#0A6EBD]'
                            }`}
                          >
                            Hemat {formatRupiah(opt.discount_amount)}
                          </span>
                        )}
                      </div>

                      {opt.terms_note && (
                        <p
                          className={`mt-1 line-clamp-2 text-[10.5px] ${
                            isSelected ? 'text-[#D9F0FB]' : 'text-[#5B7A8C]'
                          }`}
                        >
                          {opt.terms_note}
                        </p>
                      )}
                    </button>
                  )
                })}
              </div>
            </div>

            <div className="flex flex-col gap-2 pt-1">
              <button
                type="button"
                data-testid={`addon-cart-toggle-${activeModalItem.addon_code}`}
                disabled={!activeModalSelectedOpt}
                onClick={() => handleAddToCartAndProceed(activeModalItem)}
                className="pond-btn-primary anim-bounce-btn flex min-h-[48px] w-full items-center justify-center px-4 text-[13.5px] font-extrabold disabled:opacity-50"
              >
                {activeModalInCart
                  ? `Simpan Durasi & Lanjut Checkout (${activeModalSelectedOpt ? formatRupiah(activeModalSelectedOpt.final_price) : ''})`
                  : `+ Masukkan Keranjang & Lanjut Bayar (${activeModalSelectedOpt ? formatRupiah(activeModalSelectedOpt.final_price) : ''})`}
              </button>

              {activeModalInCart && (
                <button
                  type="button"
                  onClick={() => handleRemoveFromCartInModal(activeModalItem.addon_code)}
                  className="flex min-h-[44px] w-full items-center justify-center rounded-[12px] border border-[#EF4444]/35 bg-[#FEE2E2] px-4 text-[12.5px] font-bold text-[#DC2626]"
                >
                  Keluarkan dari Keranjang
                </button>
              )}
            </div>
          </div>
        )}
      </BottomSheetModal>
    </AppShell>
  )
}
