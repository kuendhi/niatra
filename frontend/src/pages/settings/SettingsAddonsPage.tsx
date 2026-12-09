import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { AccessGuardNotice } from '../../components/AccessGuardNotice'
import { AppShell } from '../../components/AppShell'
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
import {
  getBusinessModeConfig,
  isModuleVisibleForBusinessMode,
} from '../../utils/businessModeConfig'
import { formatTanggalId } from '../../utils/dateId'
import { formatRupiah } from '../../utils/formatters'
import { getStaggerStyle } from '../../utils/staggerAnimation'
import type {
  AddonDurationOption,
  AddonPurchaseOrder,
  AddonStoreCatalogResponse,
  AddonStoreItem,
  BranchItem,
  SubscriptionPlanItem,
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
      label: params.isEffectivelyActive ? 'Aktif (Paket Utama)' : 'Aktif',
      badgeClass: 'bg-[var(--blue-pond)] text-white',
    }
  }
  if (params.isEffectivelyActive) {
    const days = params.daysRemaining ?? 0
    if (params.countdownStatus === 'expiring_soon') {
      return {
        label: `Segera Berakhir · Sisa ${days} Hari`,
        badgeClass: 'bg-[#FEF3C7] text-[#B45309] border border-[#F59E0B]/40',
      }
    }
    return {
      label: `Aktif · Sisa ${days} Hari`,
      badgeClass: 'bg-[var(--blue-pond)] text-white',
    }
  }
  if (params.isExpired || params.countdownStatus === 'expired') {
    return {
      label: 'Kedaluwarsa (0 Hari)',
      badgeClass: 'bg-[#FEE2E2] text-[#DC2626]',
    }
  }
  return {
    label: 'Belum Aktif',
    badgeClass: 'border border-[var(--border)] bg-white text-[var(--text-muted)]',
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
  const [selectedDurations, setSelectedDurations] = useState<Record<string, string>>({})
  const [cart, setCart] = useState<AddonCartEntry[]>([])
  const [requestedStartDate, setRequestedStartDate] = useState<string>(() => getTodayWibDateStr())
  const [paymentMethod, setPaymentMethod] = useState<'transfer' | 'qris' | 'cash'>('transfer')
  const [transferRef, setTransferRef] = useState('')
  const [paymentNotes, setPaymentNotes] = useState('')
  const [submittingCheckout, setSubmittingCheckout] = useState(false)
  const [confirmingOrderId, setConfirmingOrderId] = useState<string | null>(null)

  const [expandedPlanCode, setExpandedPlanCode] = useState<string | null>(null)
  const [showOrdersHistory, setShowOrdersHistory] = useState(false)
  const [showPlannedCatalog, setShowPlannedCatalog] = useState(false)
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
        if (storeRes.recent_orders.some((o) => o.payment_status === 'pending')) {
          setShowOrdersHistory(true)
        }
        setErrorMsg('')
      } catch (err) {
        setErrorMsg(err instanceof ApiError ? err.message : 'Gagal memuat paket dan add-on.')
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
    setNoticeMsg('')
    await loadAll(nextBranchId, false)
  }

  function getSelectedOptionForItem(item: AddonStoreItem): AddonDurationOption | null {
    if (!item.duration_options || item.duration_options.length === 0) return null
    const chosenCode = selectedDurations[item.addon_code] || '1_month'
    return (
      item.duration_options.find((opt) => opt.duration_code === chosenCode) ||
      item.duration_options[0]
    )
  }

  function handleSelectDuration(item: AddonStoreItem, opt: AddonDurationOption) {
    setSelectedDurations((prev) => ({ ...prev, [item.addon_code]: opt.duration_code }))
    setCart((prev) =>
      prev.map((entry) =>
        entry.addonCode === item.addon_code ? { ...entry, option: opt } : entry,
      ),
    )
  }

  function handleToggleCartItem(item: AddonStoreItem) {
    setErrorMsg('')
    setNoticeMsg('')
    const opt = getSelectedOptionForItem(item)
    if (!opt || !item.purchasable) return
    setCart((prev) => {
      const exists = prev.some((entry) => entry.addonCode === item.addon_code)
      if (exists) {
        return prev.filter((entry) => entry.addonCode !== item.addon_code)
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
          `Pembayaran ${results.length} add-on berhasil! Status langsung Aktif & hitung mundur${
            typeof firstDays === 'number' ? ` (sisa ${firstDays} hari)` : ''
          } dimulai sesuai jadwal.`,
        )
        await refreshUser(true)
      } else if (anyWaitingVerification) {
        setNoticeMsg(
          `${results.length} pesanan dikirim! Status: Menunggu Verifikasi Pembayaran & ACC Super Admin sebelum add-on aktif.`,
        )
        setShowOrdersHistory(true)
      } else {
        setNoticeMsg(
          `${results.length} pesanan add-on disimpan sebagai Tagihan Tertunda. Ketuk "Bayar & Aktifkan" setelah pembayaran dilakukan.`,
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
          ? 'Konfirmasi transfer dikirim dari Pengaturan Outlet'
          : 'Konfirmasi bayar dari Pengaturan Outlet',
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
  const plans: SubscriptionPlanItem[] = summary?.available_plans || []
  const storeItems: AddonStoreItem[] = store?.items || []
  const purchasableStoreItems = storeItems.filter((item) => item.purchasable)
  const plannedStoreItems = storeItems.filter((item) => item.availability_status === 'rencana_addon')
  const visibleAddons = (summary?.addons || []).filter(
    (a) =>
      a.is_core ||
      (a.is_relevant_for_mode !== false &&
        isModuleVisibleForBusinessMode(effectiveMode, a.addon_code)),
  )
  const storeItemByCode = new Map(storeItems.map((it) => [it.addon_code, it]))
  const recentOrders = store?.recent_orders || []
  const pendingOrdersCount = recentOrders.filter((o) => o.payment_status === 'pending').length
  const waitingVerifyOrdersCount = recentOrders.filter(
    (o) => o.payment_status === 'waiting_verification' || o.payment_status === 'verified',
  ).length

  return (
    <AppShell title="Paket & Add-On" subtitle="Belanja Add-On & Masa Aktif Outlet">
      <div className="flex flex-col gap-[8px] lg:gap-4">
        <SettingsPageHeader
          title="Paket & Belanja Add-On"
          subtitle="Pilih fitur tambahan, tentukan durasi sewa, lalu pantau sisa hari aktifnya."
        />

        {!isOwner ? (
          <AccessGuardNotice
            badgeText="Khusus Pemilik Usaha"
            title="Akses Paket & Add-On Terbatas"
            message="Halaman rincian paket dan belanja add-on usaha hanya dapat dibuka oleh akun Pemilik (Owner)."
          />
        ) : loading ? (
          <CardLoadingSkeleton variant="list" rows={4} label="Menyiapkan toko add-on outlet..." />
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

          {/* Status Paket Aktif + Pilihan Outlet */}
          <div className="anim-panel-enter rounded-[16px] border border-[var(--blue-pond)]/25 bg-[var(--aqua-soft)] p-3.5 text-[var(--blue-deep)]">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="text-[11px] font-bold uppercase tracking-wide text-[var(--blue-pond)]">
                  Paket Usaha Aktif &bull; Mode: {modeCfg.label}
                </p>
                <p className="text-[16px] font-extrabold text-[var(--blue-navy-text)]">
                  {PLAN_LABELS[currentPlanCode] || currentPlanCode}
                </p>
              </div>
              <span className="rounded-full bg-[var(--blue-pond)] px-3 py-1 text-[12px] font-extrabold text-white">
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

            <p className="mt-1.5 text-[12.5px] leading-relaxed text-[var(--blue-navy-text)]">
              Add-on yang sudah dibayar langsung <strong>Aktif</strong> hari ini juga dan
              menampilkan hitung mundur sisa harinya.
            </p>
          </div>

          {/* Katalog Belanja Add-On Siap Pakai (Ala Keranjang) */}
          <section className="space-y-2.5" data-testid="addon-store-section">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-[14.5px] font-extrabold text-[var(--blue-navy-text)]">
                  Belanja Add-On Tambahan ({modeCfg.label})
                </h2>
                <p className="text-[12px] text-[var(--text-muted)]">
                  Pilih modul dan durasi sewa, lalu masukkan ke keranjang untuk langsung mengaktifkan.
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
              <div className="rounded-[14px] border border-[var(--border)] bg-white p-3.5 text-[12.5px] text-[var(--text-muted)]">
                Belum ada add-on berbayar tambahan yang tersedia untuk mode usaha ini.
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-2.5 lg:grid-cols-2">
                {purchasableStoreItems.map((item, idx) => {
                  const chosenOpt = getSelectedOptionForItem(item)
                  const inCart = cart.some((entry) => entry.addonCode === item.addon_code)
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
                          Math.max(5, Math.round((item.days_remaining / item.total_duration_days) * 100)),
                        )
                      : 0

                  return (
                    <article
                      key={item.addon_code}
                      data-testid={`addon-store-card-${item.addon_code}`}
                      style={getStaggerStyle(idx)}
                      className={`anim-stagger-card flex flex-col justify-between gap-2.5 rounded-[16px] border p-3.5 ${
                        inCart
                          ? 'border-[#0A6EBD] bg-[#EFF8FD] ring-1 ring-[#0A6EBD]/30'
                          : 'border-[var(--border)] bg-white'
                      }`}
                    >
                      <div className="space-y-2">
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div className="min-w-0 flex-1">
                            <span className="inline-block rounded-full bg-[var(--aqua-soft)] px-2 py-0.5 text-[10.5px] font-bold text-[var(--blue-deep)]">
                              Tersedia
                            </span>
                            <h3 className="mt-1 text-[14.5px] font-extrabold text-[var(--blue-navy-text)]">
                              {item.name}
                            </h3>
                          </div>
                          <span
                            data-testid={`addon-status-badge-${item.addon_code}`}
                            className={`shrink-0 rounded-full px-2.5 py-1 text-[11px] font-extrabold ${badge.badgeClass}`}
                          >
                            {badge.label}
                          </span>
                        </div>

                        <p className="text-[12px] leading-snug text-[var(--text-muted)]">
                          {item.summary}
                        </p>

                        {/* Panel Hitung Mundur Saat Add-On Aktif */}
                        {item.is_effectively_active &&
                          item.days_remaining !== null &&
                          item.days_remaining !== undefined && (
                            <div
                              data-testid={`addon-countdown-${item.addon_code}`}
                              className="rounded-[12px] border border-[#2EC5E6]/50 bg-[#EFF8FD] p-2.5"
                            >
                              <div className="flex flex-wrap items-center justify-between gap-1 text-[11.5px] font-bold text-[#063A5E]">
                                <span>
                                  Sisa Masa Aktif:{' '}
                                  <strong className="text-[13px] text-[#0A6EBD]">
                                    {item.days_remaining} hari
                                  </strong>
                                </span>
                                {item.total_duration_days ? (
                                  <span className="text-[11px] text-[#5B7A8C]">
                                    Dari {item.total_duration_days} hari
                                  </span>
                                ) : null}
                              </div>
                              <div className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-[#D6EBF7]">
                                <div
                                  className="h-full rounded-full bg-[#0A6EBD] transition-all"
                                  style={{ width: `${progressPct}%` }}
                                />
                              </div>
                              <p className="mt-1 text-[11px] font-medium text-[#5B7A8C]">
                                Mulai bayar: <strong>{formatTanggalId(item.started_at)}</strong> &bull;
                                Habis: <strong>{formatTanggalId(item.expires_at)}</strong>
                              </p>
                            </div>
                          )}

                        {/* Pilihan Durasi Sewa */}
                        <div>
                          <p className="mb-1 text-[11.5px] font-bold text-[#063A5E]">
                            Pilih Durasi Sewa:
                          </p>
                          <div className="grid grid-cols-2 gap-1.5">
                            {item.duration_options.map((opt) => {
                              const isSelected = chosenOpt?.duration_code === opt.duration_code
                              const hasDiscount = Number(opt.discount_amount) > 0
                              return (
                                <button
                                  key={opt.duration_code}
                                  type="button"
                                  data-testid={`addon-dur-${item.addon_code}-${opt.duration_code}`}
                                  onClick={() => handleSelectDuration(item, opt)}
                                  className={`anim-bounce-btn flex min-h-[48px] flex-col items-start justify-center rounded-[12px] border px-2.5 py-1.5 text-left transition ${
                                    isSelected
                                      ? 'border-[#0A6EBD] bg-[#0A6EBD] text-white'
                                      : 'border-[#D6EBF7] bg-[#F8FCFF] text-[#0B2A3F] hover:border-[#0A6EBD]/50'
                                  }`}
                                >
                                  <span className="text-[11.5px] font-extrabold">
                                    {opt.label} ({opt.duration_days} hr)
                                  </span>
                                  <span
                                    className={`text-[12px] font-extrabold tabular-nums ${
                                      isSelected ? 'text-white' : 'text-[#0A6EBD]'
                                    }`}
                                  >
                                    {formatRupiah(opt.final_price)}
                                  </span>
                                  {hasDiscount && (
                                    <span
                                      className={`text-[10px] font-bold ${
                                        isSelected ? 'text-[#D9F0FB]' : 'text-[#063A5E]'
                                      }`}
                                    >
                                      Hemat {formatRupiah(opt.discount_amount)}
                                    </span>
                                  )}
                                </button>
                              )
                            })}
                          </div>
                        </div>
                      </div>

                      <button
                        type="button"
                        data-testid={`addon-cart-toggle-${item.addon_code}`}
                        onClick={() => handleToggleCartItem(item)}
                        className={`anim-bounce-btn flex min-h-[48px] w-full items-center justify-center rounded-[12px] px-3 text-[13px] font-extrabold transition ${
                          inCart
                            ? 'border-2 border-[#0A6EBD] bg-white text-[#0A6EBD] hover:bg-[#D9F0FB]'
                            : 'pond-btn-primary'
                        }`}
                      >
                        {inCart
                          ? `Sudah di Keranjang (${chosenOpt?.label || '1 Bulan'}) · Ketuk untuk Hapus`
                          : item.is_effectively_active
                            ? `+ Perpanjang (${chosenOpt ? formatRupiah(chosenOpt.final_price) : ''})`
                            : `+ Masuk Keranjang (${chosenOpt ? formatRupiah(chosenOpt.final_price) : ''})`}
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
                        Durasi: {entry.option.label} ({entry.option.duration_days} hari)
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
                    Jika perpanjang add-on yang masih aktif, masa sewa otomatis disambung dari tanggal habisnya.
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
                  akan dicek dulu oleh Super Admin (<strong>Verifikasi Pembayaran &rarr; ACC &amp; Aktifkan</strong>) sebelum fitur add-on menyala.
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
                    ? 'Memproses Aktivasi...'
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

          {/* Status Modul Aktif di Akun Anda */}
          <section className="space-y-2">
            <h2 className="text-[14px] font-extrabold text-[var(--blue-navy-text)]">
              Status Modul &amp; Hitung Mundur Outlet
            </h2>
            {visibleAddons.map((addon, idx) => {
              const storeMatch = storeItemByCode.get(addon.addon_code)
              const daysRem = storeMatch?.days_remaining ?? addon.days_remaining ?? null
              const cdStatus = storeMatch?.countdown_status ?? addon.countdown_status
              const startedAt = storeMatch?.started_at ?? addon.started_at
              const expiresAt = storeMatch?.expires_at ?? addon.expires_at
              const effectiveActive =
                storeMatch !== undefined ? storeMatch.is_effectively_active : addon.is_effectively_active
              const badge = getCountdownBadgeInfo({
                isCore: addon.is_core,
                isEffectivelyActive: effectiveActive,
                countdownStatus: cdStatus,
                daysRemaining: daysRem,
                isExpired: storeMatch?.is_expired ?? addon.is_expired,
              })
              return (
                <div
                  key={addon.addon_code}
                  style={getStaggerStyle(idx)}
                  className="anim-stagger-card flex flex-col gap-2 rounded-[14px] border border-[var(--border)] bg-[var(--blue-water-bg-2)] p-3 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="min-w-0">
                    <p className="text-[13.5px] font-extrabold text-[var(--blue-navy-text)]">
                      {addon.name}
                    </p>
                    <p className="text-[12.5px] text-[var(--text-muted)]">{addon.description}</p>
                    {effectiveActive && !addon.is_core && expiresAt && (
                      <p className="mt-1 text-[11.5px] font-bold text-[#063A5E]">
                        Mulai: {formatTanggalId(startedAt)} &bull; Habis: {formatTanggalId(expiresAt)}
                      </p>
                    )}
                  </div>
                  <span
                    className={`shrink-0 self-start rounded-full px-3 py-1 text-[11.5px] font-bold sm:self-auto ${badge.badgeClass}`}
                  >
                    {badge.label}
                  </span>
                </div>
              )
            })}
          </section>

          {/* 3 Paket Default Vendor */}
          {plans.length > 0 && (
            <section className="space-y-2.5">
              <h2 className="text-[14px] font-extrabold text-[var(--blue-navy-text)]">
                Pilihan Paket Usaha (Mewarisi Fitur Utama)
              </h2>
              <div className="grid grid-cols-1 gap-2.5 lg:grid-cols-3">
                {plans.map((plan, idx) => {
                  const isCurrent = plan.plan_code === currentPlanCode
                  const isExpanded = expandedPlanCode === plan.plan_code
                  return (
                    <article
                      key={plan.plan_code}
                      style={getStaggerStyle(idx)}
                      className={`anim-bounce-card anim-stagger-card rounded-[16px] border p-3.5 ${
                        isCurrent
                          ? 'border-[var(--blue-pond)] bg-[var(--blue-water-bg-2)] ring-1 ring-[var(--blue-pond)]/30'
                          : 'border-[var(--border)] bg-white'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <span className="inline-block rounded-full bg-[var(--aqua-soft)] px-2.5 py-0.5 text-[11px] font-bold text-[var(--blue-deep)]">
                            {plan.badge_label || 'Paket'}
                          </span>
                          <h3 className="mt-1 text-[14.5px] font-extrabold text-[var(--blue-navy-text)]">
                            {plan.name}
                          </h3>
                        </div>
                        {isCurrent && (
                          <span className="shrink-0 rounded-full bg-[var(--blue-pond)] px-2.5 py-0.5 text-[11px] font-bold text-white">
                            Dipakai
                          </span>
                        )}
                      </div>

                      <p className="mt-1.5 text-[16px] font-extrabold text-[var(--blue-pond)]">
                        {formatRupiah(plan.monthly_price)}
                        <span className="text-[11.5px] font-semibold text-[var(--text-muted)]">
                          {' '}
                          / bulan
                        </span>
                      </p>
                      <p className="mt-0.5 text-[12px] font-semibold text-[var(--text-muted)]">
                        Termasuk maks. {plan.default_max_branches} cabang usaha
                      </p>
                      <p className="mt-1.5 text-[12.5px] leading-snug text-[var(--blue-navy-text)]">
                        {plan.description}
                      </p>

                      <button
                        type="button"
                        onClick={() =>
                          setExpandedPlanCode(isExpanded ? null : plan.plan_code)
                        }
                        className="anim-bounce-btn mt-3 flex min-h-[44px] w-full items-center justify-center rounded-[12px] border border-[var(--border)] bg-[var(--blue-water-bg-2)] px-3 text-[12.5px] font-bold text-[var(--blue-deep)] hover:bg-[var(--aqua-soft)]"
                      >
                        {isExpanded
                          ? 'Tutup Rincian Fitur'
                          : `Lihat Rincian (${plan.features.length} Fitur)`}
                      </button>

                      {isExpanded && (
                        <ul className="anim-panel-enter mt-2.5 space-y-1.5 border-t border-[var(--border)] pt-2.5">
                          {plan.features
                            .filter(
                              (feat) =>
                                feat.addon_code === 'core_erp' ||
                                isModuleVisibleForBusinessMode(effectiveMode, feat.addon_code),
                            )
                            .map((feat) => {
                            const isReady = feat.availability_status === 'tersedia'
                            return (
                              <li
                                key={feat.addon_code}
                                className="flex items-start justify-between gap-2 text-[12px]"
                              >
                                <div className="min-w-0">
                                  <p className="font-bold text-[var(--blue-navy-text)]">
                                    {feat.feature_name}
                                  </p>
                                  {feat.note && (
                                    <p className="text-[11.5px] text-[var(--text-muted)]">
                                      {feat.note}
                                    </p>
                                  )}
                                </div>
                                <span
                                  className={`shrink-0 rounded-full px-2 py-0.5 text-[10.5px] font-bold ${
                                    isReady
                                      ? 'bg-[var(--aqua-soft)] text-[var(--blue-deep)]'
                                      : 'bg-[var(--blue-water-bg-2)] text-[var(--text-muted)]'
                                  }`}
                                >
                                  {isReady ? 'Tersedia' : 'Rencana'}
                                </span>
                              </li>
                            )
                          })}
                        </ul>
                      )}
                    </article>
                  )
                })}
              </div>
            </section>
          )}

          {/* Rencana Add-On (Pengembangan — Tidak Bisa Dibeli Dulu) */}
          {plannedStoreItems.length > 0 && (
            <section
              data-testid="addon-planned-section"
              className="rounded-[14px] border border-[var(--border)] bg-[var(--blue-water-bg-2)] p-3"
            >
              <button
                type="button"
                onClick={() => setShowPlannedCatalog((prev) => !prev)}
                className="anim-bounce-btn flex min-h-[44px] w-full items-center justify-between gap-2 text-left text-[13px] font-extrabold text-[var(--blue-deep)]"
              >
                <span>
                  Rencana Add-On Pengembangan ({plannedStoreItems.length} Modul Baru)
                </span>
                <span className="rounded-full bg-white px-2.5 py-0.5 text-[11px] font-bold">
                  {showPlannedCatalog ? 'Tutup' : 'Lihat Daftar'}
                </span>
              </button>

              {showPlannedCatalog && (
                <div className="anim-panel-enter mt-2.5 space-y-2 border-t border-[var(--border)] pt-2.5">
                  <p className="text-[11.5px] font-semibold text-[#5B7A8C]">
                    Modul di bawah ini sedang dalam tahap pengembangan (rencana) dan belum bisa
                    dibeli sampai resmi dirilis.
                  </p>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    {plannedStoreItems.map((item) => (
                      <div
                        key={item.addon_code}
                        className="rounded-[12px] border border-[var(--border)] bg-white p-2.5"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <p className="text-[12.5px] font-extrabold text-[var(--blue-navy-text)]">
                            {item.name}
                          </p>
                          <span className="shrink-0 rounded-full bg-[#FEF3C7] px-2 py-0.5 text-[10.5px] font-bold text-[#B45309]">
                            Rencana · Belum Bisa Dibeli
                          </span>
                        </div>
                        <p className="mt-1 text-[12px] text-[var(--text-muted)]">{item.summary}</p>
                        <p className="mt-1 text-[11.5px] font-bold text-[var(--blue-pond)]">
                          Estimasi {formatRupiah(item.monthly_price)} / bln
                        </p>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </section>
          )}
        </div>
        )}
      </div>
    </AppShell>
  )
}
