import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { AppShell } from '../components/AppShell'
import { CardLoadingSkeleton } from '../components/CardLoadingSkeleton'
import { RupiahInput } from '../components/RupiahInput'
import { toExactDecimalString } from '../services/addonStoreService'
import { ApiError } from '../services/api'
import {
  approveSuperAdminAddonOrder,
  fetchSuperAdminAddonOrders,
  rejectSuperAdminAddonOrder,
  verifySuperAdminAddonOrder,
} from '../services/superadminPackageService'
import type {
  AddonPurchaseOrder,
  SuperAdminAddonOrderListResponse,
} from '../types/niatra'
import { formatTanggalId } from '../utils/dateId'
import { formatRupiah } from '../utils/formatters'
import { getStaggerStyle } from '../utils/staggerAnimation'

type OrderFilter =
  | 'waiting_verification'
  | 'verified'
  | 'pending'
  | 'paid'
  | 'rejected'
  | 'all'

function getStatusPill(status: string): { label: string; className: string } {
  const s = (status || '').toLowerCase()
  if (s === 'waiting_verification') {
    return {
      label: 'Menunggu Verifikasi',
      className: 'border border-[#2EC5E6]/60 bg-[#E6F4FB] text-[#0A6EBD]',
    }
  }
  if (s === 'verified') {
    return {
      label: 'Transfer Terverifikasi (Siap ACC)',
      className: 'border border-[#0A6EBD]/30 bg-[#D9F0FB] text-[#063A5E]',
    }
  }
  if (s === 'pending') {
    return {
      label: 'Tagihan Belum Bayar',
      className: 'bg-[#FEF3C7] text-[#B45309]',
    }
  }
  if (s === 'rejected') {
    return {
      label: 'Ditolak',
      className: 'bg-[#FEE2E2] text-[#DC2626]',
    }
  }
  if (s === 'paid' || s === 'active') {
    return {
      label: 'Ter-ACC & Aktif',
      className: 'bg-[#0A6EBD] text-white',
    }
  }
  return {
    label: status || '-',
    className: 'bg-[#EFF8FD] text-[#5B7A8C]',
  }
}

function getPaymentMethodLabel(method: string): string {
  const m = (method || '').toLowerCase()
  if (m === 'transfer') return 'Transfer Bank'
  if (m === 'qris') return 'QRIS'
  if (m === 'cash') return 'Tunai'
  return method || '-'
}

export function SuperAdminAddonOrdersPage() {
  const [data, setData] = useState<SuperAdminAddonOrderListResponse | null>(null)
  const [loading, setLoading] = useState(true)
  const [statusFilter, setStatusFilter] = useState<OrderFilter>('waiting_verification')
  const [searchText, setSearchText] = useState('')
  const [expandedOrderId, setExpandedOrderId] = useState<string>('')
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null)
  const [busyOrderId, setBusyOrderId] = useState<string | null>(null)

  // State form verifikasi / ACC / tolak per order yang dibuka
  const [editAmount, setEditAmount] = useState('')
  const [editTxRef, setEditTxRef] = useState('')
  const [editStartDate, setEditStartDate] = useState('')
  const [editNotes, setEditNotes] = useState('')

  const loadOrders = useCallback(async (filterVal: OrderFilter, qVal: string) => {
    setLoading(true)
    try {
      const res = await fetchSuperAdminAddonOrders({
        status_filter: filterVal === 'all' ? '' : filterVal,
        q: qVal.trim(),
      })
      setData(res)
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof ApiError ? err.message : 'Gagal memuat daftar pesanan add-on.',
      })
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void loadOrders(statusFilter, searchText)
  }, [statusFilter, searchText, loadOrders])

  function handleToggleOrder(order: AddonPurchaseOrder) {
    if (expandedOrderId === order.public_id) {
      setExpandedOrderId('')
      return
    }
    setExpandedOrderId(order.public_id)
    setEditAmount(
      toExactDecimalString(
        Number(order.paid_amount || 0) > 0 ? order.paid_amount : order.total_price,
      ).replace(/\.00$/, ''),
    )
    setEditTxRef(order.external_tx_ref || '')
    setEditStartDate(order.requested_start_date || '')
    setEditNotes(order.verification_notes || '')
    setFeedback(null)
  }

  async function handleVerifyOrder(order: AddonPurchaseOrder) {
    if (busyOrderId) return
    setBusyOrderId(order.public_id)
    setFeedback(null)
    try {
      await verifySuperAdminAddonOrder(order.public_id, {
        verified_amount: toExactDecimalString(editAmount || order.total_price),
        external_tx_ref: editTxRef.trim() || null,
        verification_notes:
          editNotes.trim() || 'Pembayaran transfer telah dicek dan sesuai.',
        activate_now: false,
      })
      setFeedback({
        type: 'ok',
        text: `Pembayaran ${order.addon_name} (${order.tenant_name || 'Vendor'}) berhasil diverifikasi. Tekan "ACC & Aktifkan Add-On" untuk menyalakan fitur.`,
      })
      await loadOrders(statusFilter, searchText)
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof ApiError ? err.message : 'Gagal memverifikasi pembayaran add-on.',
      })
    } finally {
      setBusyOrderId(null)
    }
  }

  async function handleApproveOrder(order: AddonPurchaseOrder) {
    if (busyOrderId) return
    setBusyOrderId(order.public_id)
    setFeedback(null)
    try {
      const res = await approveSuperAdminAddonOrder(order.public_id, {
        paid_amount: toExactDecimalString(editAmount || order.total_price),
        external_tx_ref: editTxRef.trim() || null,
        verification_notes:
          editNotes.trim() || 'Pembayaran valid, add-on di-ACC dan diaktifkan.',
        start_date: editStartDate.trim() || null,
      })
      setFeedback({
        type: 'ok',
        text: `${order.addon_name} untuk ${order.tenant_name || 'Vendor'} resmi di-ACC & Aktif (sisa ${res.days_remaining ?? order.duration_days} hari)!`,
      })
      setExpandedOrderId('')
      await loadOrders(statusFilter, searchText)
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof ApiError ? err.message : 'Gagal ACC & mengaktifkan add-on.',
      })
    } finally {
      setBusyOrderId(null)
    }
  }

  async function handleRejectOrder(order: AddonPurchaseOrder) {
    if (busyOrderId) return
    const reason = editNotes.trim() || 'Bukti transfer / pembayaran belum ditemukan di mutasi.'
    setBusyOrderId(order.public_id)
    setFeedback(null)
    try {
      await rejectSuperAdminAddonOrder(order.public_id, {
        verification_notes: reason,
      })
      setFeedback({
        type: 'ok',
        text: `Pesanan ${order.addon_name} (${order.tenant_name || 'Vendor'}) ditolak dengan catatan: "${reason}".`,
      })
      setExpandedOrderId('')
      await loadOrders(statusFilter, searchText)
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof ApiError ? err.message : 'Gagal menolak pesanan add-on.',
      })
    } finally {
      setBusyOrderId(null)
    }
  }

  const items = data?.items || []

  const filterCards: Array<{
    key: OrderFilter
    label: string
    count: number | null
  }> = [
    {
      key: 'waiting_verification',
      label: 'Perlu Cek Bayar',
      count: data?.waiting_verification_count ?? 0,
    },
    {
      key: 'verified',
      label: 'Siap ACC',
      count: data?.verified_count ?? 0,
    },
    {
      key: 'pending',
      label: 'Belum Bayar',
      count: data?.pending_count ?? 0,
    },
    {
      key: 'paid',
      label: 'Sudah Aktif',
      count: data?.paid_count ?? 0,
    },
    {
      key: 'rejected',
      label: 'Ditolak',
      count: data?.rejected_count ?? 0,
    },
    {
      key: 'all',
      label: 'Semua Pesanan',
      count: null,
    },
  ]

  return (
    <AppShell
      title="Pesanan & ACC Add-On"
      subtitle="Verifikasi Pembayaran & Persetujuan Aktivasi Add-On Vendor"
    >
      <div className="flex flex-col gap-3">
        {/* Hero */}
        <section className="pond-hero anim-panel-enter rounded-[16px] p-3.5 text-white shadow-[var(--shadow-card)] lg:flex lg:items-center lg:justify-between lg:p-5">
          <div>
            <p className="text-[11px] font-bold uppercase tracking-wider text-[#D9F0FB]">
              Verifikasi Transfer &amp; ACC Aktivasi Add-On
            </p>
            <h1 className="mt-0.5 text-[20px] font-extrabold leading-tight">
              Pesanan &amp; ACC Add-On Vendor
            </h1>
            <p className="mt-1 text-[12.5px] text-[#E6F4FB]">
              Periksa pembayaran transfer dari pemilik usaha, lalu verifikasi dan ACC agar fitur add-on menyala sesuai jadwal.
            </p>
          </div>
          <div className="mt-2.5 flex flex-wrap gap-2 lg:mt-0">
            <Link
              to="/superadmin"
              className="anim-bounce-btn inline-flex min-h-[44px] items-center justify-center rounded-[12px] border border-white/40 bg-white/15 px-3.5 text-[12.5px] font-extrabold text-white hover:bg-white/25"
            >
              &larr; Daftar Vendor
            </Link>
            <Link
              to="/superadmin/due-monitoring"
              className="anim-bounce-btn inline-flex min-h-[44px] items-center justify-center rounded-[12px] border border-white/40 bg-white/15 px-3.5 text-[12.5px] font-extrabold text-white hover:bg-white/25"
            >
              Jatuh Tempo
            </Link>
            <Link
              to="/superadmin/mode-addons"
              className="anim-bounce-btn inline-flex min-h-[44px] items-center justify-center rounded-[12px] bg-white px-3.5 text-[12.5px] font-extrabold text-[#063A5E] hover:bg-[#D9F0FB]"
            >
              Mode &amp; Add-On
            </Link>
          </div>
        </section>

        {feedback && (
          <div
            role="status"
            className={`rounded-[12px] px-3.5 py-2.5 text-[13px] font-semibold ${
              feedback.type === 'ok'
                ? 'border border-[#0A6EBD]/25 bg-[#D9F0FB] text-[#063A5E]'
                : 'border border-[#EF4444]/35 bg-[#FEE2E2] text-[#DC2626]'
            }`}
          >
            {feedback.text}
          </div>
        )}

        {/* Filter Status Ringkas */}
        <section className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
          {filterCards.map((card) => {
            const active = statusFilter === card.key
            return (
              <button
                key={card.key}
                type="button"
                data-testid={`superadmin-addon-filter-${card.key}`}
                onClick={() => setStatusFilter(card.key)}
                className={`anim-bounce-btn flex min-h-[48px] flex-col items-start justify-center rounded-[12px] border px-3 py-2 text-left transition ${
                  active
                    ? 'border-[#0A6EBD] bg-[#0A6EBD] text-white shadow-sm'
                    : 'border-[#D6EBF7] bg-white text-[#0B2A3F] hover:bg-[#EFF8FD]'
                }`}
              >
                <span
                  className={`text-[11px] font-bold ${
                    active ? 'text-[#D9F0FB]' : 'text-[#5B7A8C]'
                  }`}
                >
                  {card.label}
                </span>
                <span className="mt-0.5 text-[17px] font-extrabold tabular-nums">
                  {card.count === null ? items.length : card.count}
                </span>
              </button>
            )
          })}
        </section>

        {/* Pencarian */}
        <section className="flex flex-col gap-2 rounded-[14px] border border-[var(--border)] bg-white p-3 sm:flex-row sm:items-center">
          <input
            type="text"
            value={searchText}
            onChange={(e) => setSearchText(e.target.value)}
            placeholder="Cari nama vendor, outlet, add-on, atau nomor referensi transfer..."
            className="pond-input min-h-[44px] flex-1 px-3"
          />
          <button
            type="button"
            onClick={() => void loadOrders(statusFilter, searchText)}
            className="anim-bounce-btn inline-flex min-h-[44px] items-center justify-center rounded-[12px] border border-[#0A6EBD] bg-[#EFF8FD] px-4 text-[13px] font-extrabold text-[#063A5E] hover:bg-[#D9F0FB]"
          >
            Muat Ulang
          </button>
        </section>

        {/* Daftar Pesanan Add-On */}
        {loading ? (
          <CardLoadingSkeleton variant="list" rows={4} label="Memuat pesanan add-on vendor..." />
        ) : items.length === 0 ? (
          <section className="rounded-[16px] border border-dashed border-[#B5D9EE] bg-white p-6 text-center">
            <p className="text-[14px] font-extrabold text-[#063A5E]">
              Tidak ada pesanan add-on di kategori ini
            </p>
            <p className="mt-1 text-[12.5px] text-[#5B7A8C]">
              Pilih kartu filter lain atau tunggu kiriman bukti transfer dari pemilik usaha.
            </p>
          </section>
        ) : (
          <section className="anim-stagger-group space-y-2.5">
            {items.map((order, idx) => {
              const pill = getStatusPill(order.payment_status)
              const isOpen = expandedOrderId === order.public_id
              const isBusy = busyOrderId === order.public_id
              const canVerify =
                order.payment_status === 'waiting_verification' ||
                order.payment_status === 'pending'
              const canApprove =
                order.payment_status === 'waiting_verification' ||
                order.payment_status === 'verified' ||
                order.payment_status === 'pending'
              const canReject =
                order.payment_status === 'waiting_verification' ||
                order.payment_status === 'verified' ||
                order.payment_status === 'pending'

              return (
                <article
                  key={order.public_id}
                  data-testid={`superadmin-addon-order-${order.public_id}`}
                  style={getStaggerStyle(idx)}
                  className="rounded-[16px] border border-[var(--border)] bg-white p-3.5 shadow-[var(--shadow-card)]"
                >
                  <div className="flex flex-col gap-2.5 sm:flex-row sm:items-start sm:justify-between">
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <h2 className="text-[15px] font-extrabold text-[#063A5E]">
                          {order.tenant_name || 'Vendor'}
                          {order.branch_name ? ` — ${order.branch_name}` : ''}
                        </h2>
                        <span
                          className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${pill.className}`}
                        >
                          {pill.label}
                        </span>
                      </div>

                      <p className="text-[13px] font-bold text-[#0B2A3F]">
                        {order.addon_name} &bull; {order.duration_days} hari &bull;{' '}
                        <span className="text-[#0A6EBD] tabular-nums">
                          {formatRupiah(order.total_price)}
                        </span>
                      </p>

                      <div className="flex flex-wrap gap-x-3 gap-y-1 text-[11.5px] font-semibold text-[#5B7A8C]">
                        <span>Metode: {getPaymentMethodLabel(order.payment_method)}</span>
                        {order.requested_start_date && (
                          <span>
                            Mulai Diminta: <strong>{formatTanggalId(order.requested_start_date)}</strong>
                          </span>
                        )}
                        {order.external_tx_ref && (
                          <span>
                            Ref: <strong className="text-[#063A5E]">{order.external_tx_ref}</strong>
                          </span>
                        )}
                        <span>Dipesan: {formatTanggalId(order.created_at)}</span>
                      </div>

                      {order.payment_notes && (
                        <p className="rounded-[10px] bg-[#EFF8FD] px-2.5 py-1.5 text-[12px] text-[#063A5E]">
                          Catatan Vendor: {order.payment_notes}
                        </p>
                      )}

                      {order.verification_notes && (
                        <p className="rounded-[10px] border border-[#D6EBF7] bg-[#F8FCFF] px-2.5 py-1.5 text-[12px] text-[#0B2A3F]">
                          Catatan Verifikasi: {order.verification_notes}
                        </p>
                      )}

                      {order.activated_at && (
                        <p className="text-[12px] font-bold text-[#0A6EBD]">
                          Aktif {formatTanggalId(order.period_start_at || order.activated_at)} s/d{' '}
                          {formatTanggalId(order.period_end_at)} (
                          {typeof order.days_remaining === 'number'
                            ? `sisa ${order.days_remaining} hari`
                            : 'aktif'}
                          )
                        </p>
                      )}
                    </div>

                    {(canVerify || canApprove || canReject) && (
                      <button
                        type="button"
                        data-testid={`superadmin-addon-toggle-${order.public_id}`}
                        onClick={() => handleToggleOrder(order)}
                        className="pond-btn-primary anim-bounce-btn min-h-[44px] shrink-0 px-4 text-[12.5px] font-extrabold"
                      >
                        {isOpen ? 'Tutup Panel Cek' : 'Periksa & ACC'}
                      </button>
                    )}
                  </div>

                  {isOpen && (canVerify || canApprove || canReject) && (
                    <div className="anim-panel-enter mt-3 space-y-3 border-t border-[#EAF4FA] pt-3">
                      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
                        <div>
                          <label className="mb-1 block text-[11.5px] font-bold text-[#0B2A3F]">
                            Nominal Masuk (Rp)
                          </label>
                          <RupiahInput
                            value={editAmount}
                            onChange={setEditAmount}
                            inputClassName="pond-input min-h-[44px] w-full px-3"
                            placeholder="50000"
                          />
                        </div>

                        <div>
                          <label className="mb-1 block text-[11.5px] font-bold text-[#0B2A3F]">
                            No. Referensi / Mutasi Bank
                          </label>
                          <input
                            type="text"
                            maxLength={120}
                            value={editTxRef}
                            onChange={(e) => setEditTxRef(e.target.value)}
                            placeholder="Mis. TRF-2026-001"
                            className="pond-input min-h-[44px] w-full px-3"
                          />
                        </div>

                        <div>
                          <label className="mb-1 block text-[11.5px] font-bold text-[#0B2A3F]">
                            Tanggal Mulai Aktif
                          </label>
                          <input
                            type="date"
                            value={editStartDate}
                            onChange={(e) => setEditStartDate(e.target.value)}
                            className="pond-input min-h-[44px] w-full px-3"
                          />
                        </div>

                        <div>
                          <label className="mb-1 block text-[11.5px] font-bold text-[#0B2A3F]">
                            Catatan Verifikasi / Alasan Tolak
                          </label>
                          <input
                            type="text"
                            maxLength={255}
                            value={editNotes}
                            onChange={(e) => setEditNotes(e.target.value)}
                            placeholder="Dana masuk sesuai mutasi BCA"
                            className="pond-input min-h-[44px] w-full px-3"
                          />
                        </div>
                      </div>

                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                        {canVerify && (
                          <button
                            type="button"
                            data-testid={`superadmin-addon-verify-btn-${order.public_id}`}
                            disabled={isBusy}
                            onClick={() => void handleVerifyOrder(order)}
                            className="anim-bounce-btn flex min-h-[48px] items-center justify-center rounded-[12px] border-2 border-[#0A6EBD] bg-[#EFF8FD] px-3 text-[13px] font-extrabold text-[#063A5E] hover:bg-[#D9F0FB] disabled:opacity-50"
                          >
                            {isBusy ? 'Menyimpan...' : '1. Verifikasi Pembayaran'}
                          </button>
                        )}

                        {canApprove && (
                          <button
                            type="button"
                            data-testid={`superadmin-addon-approve-btn-${order.public_id}`}
                            disabled={isBusy}
                            onClick={() => void handleApproveOrder(order)}
                            className="pond-btn-primary anim-bounce-btn flex min-h-[48px] items-center justify-center px-3 text-[13px] font-extrabold disabled:opacity-50"
                          >
                            {isBusy ? 'Mengaktifkan...' : '2. ACC & Aktifkan Add-On'}
                          </button>
                        )}

                        {canReject && (
                          <button
                            type="button"
                            data-testid={`superadmin-addon-reject-btn-${order.public_id}`}
                            disabled={isBusy}
                            onClick={() => void handleRejectOrder(order)}
                            className="anim-bounce-btn flex min-h-[48px] items-center justify-center rounded-[12px] border border-[#EF4444]/40 bg-[#FEE2E2] px-3 text-[13px] font-extrabold text-[#DC2626] hover:bg-[#FECACA] disabled:opacity-50"
                          >
                            Tolak Pesanan
                          </button>
                        )}
                      </div>
                    </div>
                  )}
                </article>
              )
            })}
          </section>
        )}
      </div>
    </AppShell>
  )
}
