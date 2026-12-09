import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { AppShell } from '../components/AppShell'
import { CardLoadingSkeleton } from '../components/CardLoadingSkeleton'
import { RupiahInput } from '../components/RupiahInput'
import { ApiError } from '../services/api'
import {
  confirmTenantBillingPayment,
  fetchBillingDueMonitoring,
  updateTenantGracePeriod,
} from '../services/superadminPackageService'
import type {
  BillingDueMonitoringItem,
  BillingDueMonitoringResponse,
  BillingLifecycleStatus,
  RentalDurationCode,
} from '../types/niatra'
import { getBusinessModeConfig } from '../utils/businessModeConfig'
import { formatTanggalId } from '../utils/dateId'
import { formatRupiah } from '../utils/formatters'
import { getStaggerStyle } from '../utils/staggerAnimation'

type BucketFilter = BillingLifecycleStatus | 'all'

export function SuperAdminDueMonitoringPage() {
  const [data, setData] = useState<BillingDueMonitoringResponse | null>(null)
  const [loading, setLoading] = useState(true)
  const [bucket, setBucket] = useState<BucketFilter>('all')
  const [expandedId, setExpandedId] = useState<string>('')
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null)
  const [submittingId, setSubmittingId] = useState<string | null>(null)

  // Form Konfirmasi Bayar & Perpanjang (per vendor yang dibuka)
  const [payAmount, setPayAmount] = useState('50000')
  const [payDuration, setPayDuration] = useState<RentalDurationCode>('1_month')
  const [payCustomDays, setPayCustomDays] = useState('30')
  const [payMethod, setPayMethod] = useState('transfer')
  const [payNotes, setPayNotes] = useState('')
  const [graceInput, setGraceInput] = useState('3')

  const loadMonitoring = useCallback(async () => {
    setLoading(true)
    try {
      const res = await fetchBillingDueMonitoring(7)
      setData(res)
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof ApiError ? err.message : 'Gagal memuat pantauan jatuh tempo tagihan.',
      })
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void loadMonitoring()
  }, [loadMonitoring])

  const filteredItems = useMemo(() => {
    const list = data?.items || []
    if (bucket === 'all') return list
    return list.filter((it) => it.lifecycle_status === bucket)
  }, [bucket, data])

  function openVendorCard(item: BillingDueMonitoringItem) {
    if (expandedId === item.tenant_public_id) {
      setExpandedId('')
      return
    }
    setExpandedId(item.tenant_public_id)
    setPayAmount(String(Math.round(Number(item.due_amount || 50000))))
    setPayDuration('1_month')
    setPayCustomDays('30')
    setPayMethod('transfer')
    setPayNotes('')
    setGraceInput(String(item.grace_period_days ?? 3))
  }

  async function handleSaveGrace(item: BillingDueMonitoringItem) {
    if (submittingId) return
    setSubmittingId(`grace:${item.tenant_public_id}`)
    setFeedback(null)
    try {
      const days = Math.max(0, Math.min(30, Number(graceInput || 0)))
      await updateTenantGracePeriod(item.tenant_public_id, days)
      await loadMonitoring()
      setFeedback({
        type: 'ok',
        text: `Masa tenggang "${item.tenant_name}" disimpan menjadi ${days} hari.`,
      })
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof ApiError ? err.message : 'Gagal menyimpan masa tenggang.',
      })
    } finally {
      setSubmittingId(null)
    }
  }

  async function handleConfirmPayment(
    event: FormEvent<HTMLFormElement>,
    item: BillingDueMonitoringItem,
  ) {
    event.preventDefault()
    if (submittingId) return
    setSubmittingId(`pay:${item.tenant_public_id}`)
    setFeedback(null)
    try {
      const res = await confirmTenantBillingPayment(item.tenant_public_id, {
        amount_paid: Number(payAmount || 0).toFixed(2),
        duration_code: payDuration,
        duration_days:
          payDuration === 'custom' ? Math.max(1, Number(payCustomDays || 30)) : undefined,
        plan_code: item.subscription_plan,
        payment_method: payMethod,
        payment_notes: payNotes.trim() || undefined,
      })
      await loadMonitoring()
      setFeedback({
        type: 'ok',
        text: `Pembayaran ${formatRupiah(res.payment.amount_paid)} untuk "${item.tenant_name}" dikonfirmasi (${res.payment.duration_days} hr). Status akun & login otomatis AKTIF kembali!`,
      })
      setExpandedId('')
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof ApiError ? err.message : 'Gagal mencatat konfirmasi pembayaran.',
      })
    } finally {
      setSubmittingId(null)
    }
  }

  function renderStatusBadge(item: BillingDueMonitoringItem) {
    if (item.lifecycle_status === 'expired_disabled') {
      return (
        <span className="rounded-full bg-[#FEE2E2] px-2.5 py-0.5 text-[10.5px] font-extrabold text-[#DC2626]">
          Lewat Tenggang &bull; Login Nonaktif
        </span>
      )
    }
    if (item.lifecycle_status === 'grace_period') {
      return (
        <span className="rounded-full bg-[#FEF3C7] px-2.5 py-0.5 text-[10.5px] font-extrabold text-[#B45309]">
          Masa Tenggang (Sisa {item.grace_days_remaining} hr)
        </span>
      )
    }
    if (item.lifecycle_status === 'due_soon') {
      return (
        <span className="rounded-full bg-[#D9F0FB] px-2.5 py-0.5 text-[10.5px] font-extrabold text-[#063A5E]">
          Segera Jatuh Tempo ({item.days_remaining} hr lagi)
        </span>
      )
    }
    return (
      <span className="rounded-full bg-[#EFF8FD] px-2.5 py-0.5 text-[10.5px] font-extrabold text-[#0A6EBD]">
        Aktif ({item.days_remaining} hr lagi)
      </span>
    )
  }

  return (
    <AppShell
      title="Pemantauan Jatuh Tempo"
      subtitle="Tagihan Sewa, Masa Tenggang & Reaktivasi Otomatis"
    >
      <div className="flex flex-col gap-[8px] lg:gap-4">
        <section className="pond-hero anim-panel-enter rounded-[16px] p-3 shadow-[var(--shadow-card)] lg:flex lg:items-center lg:justify-between lg:rounded-[20px] lg:p-5">
          <div>
            <p className="pond-meta font-bold uppercase tracking-wider text-[var(--aqua-soft)]">
              Kontrol Tagihan &amp; Akses Login
            </p>
            <h1 className="pond-h1 mt-0.5 text-white">Pemantauan Jatuh Tempo Tagihan</h1>
            <p className="mt-1 text-[12px] text-[var(--aqua-soft)]">
              Pantau tagihan akan jatuh tempo, masa tenggang, dan akses terkunci otomatis. Konfirmasi bayar langsung mengaktifkan login kembali.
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
              to="/superadmin/addon-orders"
              className="anim-bounce-btn inline-flex min-h-[44px] items-center justify-center rounded-[12px] border border-white/40 bg-white/15 px-3.5 text-[12.5px] font-extrabold text-white hover:bg-white/25"
            >
              ACC Add-On
            </Link>
            <Link
              to="/superadmin/mode-addons"
              className="anim-bounce-btn inline-flex min-h-[44px] items-center justify-center rounded-[12px] bg-white px-3.5 text-[12.5px] font-extrabold text-[#063A5E] hover:bg-[#D9F0FB]"
            >
              Mode, Add-On &amp; Sewa
            </Link>
          </div>
        </section>

        {feedback && (
          <div
            className={`rounded-[12px] px-3.5 py-2.5 text-[13px] font-semibold ${
              feedback.type === 'ok'
                ? 'border border-[var(--blue-pond)]/25 bg-[var(--aqua-soft)] text-[var(--blue-deep)]'
                : 'border border-[var(--danger)]/35 bg-[var(--danger-bg)] text-[var(--danger)]'
            }`}
          >
            {feedback.text}
          </div>
        )}

        {loading || !data ? (
          <CardLoadingSkeleton variant="list" rows={4} label="Menyiapkan data jatuh tempo..." />
        ) : (
          <>
            {/* Ringkasan Kelompok Tagihan (Filter Sentuh Nyaman 44px+) */}
            <section className="anim-stagger-group grid grid-cols-2 gap-2 lg:grid-cols-4 lg:gap-4">
              <button
                type="button"
                data-testid="bucket-due-soon"
                onClick={() => setBucket((prev) => (prev === 'due_soon' ? 'all' : 'due_soon'))}
                className={`pond-card anim-bounce-card anim-stagger-item flex min-h-[78px] flex-col justify-between border p-3 text-left ${
                  bucket === 'due_soon'
                    ? 'border-[#0A6EBD] bg-[#D9F0FB]'
                    : 'border-[var(--border)] bg-white'
                }`}
              >
                <p className="pond-meta font-bold text-[#063A5E]">Segera Jatuh Tempo (1–7 hr)</p>
                <p className="text-[20px] font-extrabold text-[#0A6EBD]">
                  {data.counts.due_soon} vendor
                </p>
                <p className="pond-meta font-bold text-[var(--text-muted)]">
                  {formatRupiah(data.totals.due_soon_amount)}
                </p>
              </button>

              <button
                type="button"
                data-testid="bucket-grace-period"
                onClick={() =>
                  setBucket((prev) => (prev === 'grace_period' ? 'all' : 'grace_period'))
                }
                className={`pond-card anim-bounce-card anim-stagger-item flex min-h-[78px] flex-col justify-between border p-3 text-left ${
                  bucket === 'grace_period'
                    ? 'border-[#F59E0B] bg-[#FEF3C7]'
                    : 'border-[#F59E0B]/40 bg-[#FEF3C7]/40'
                }`}
              >
                <p className="pond-meta font-bold text-[#B45309]">Dalam Masa Tenggang</p>
                <p className="text-[20px] font-extrabold text-[#B45309]">
                  {data.counts.grace_period} vendor
                </p>
                <p className="pond-meta font-bold text-[#92400E]">
                  {formatRupiah(data.totals.grace_period_amount)}
                </p>
              </button>

              <button
                type="button"
                data-testid="bucket-expired-disabled"
                onClick={() =>
                  setBucket((prev) =>
                    prev === 'expired_disabled' ? 'all' : 'expired_disabled',
                  )
                }
                className={`pond-card anim-bounce-card anim-stagger-item flex min-h-[78px] flex-col justify-between border p-3 text-left ${
                  bucket === 'expired_disabled'
                    ? 'border-[#DC2626] bg-[#FEE2E2]'
                    : 'border-[#DC2626]/35 bg-[#FEE2E2]/45'
                }`}
              >
                <p className="pond-meta font-bold text-[#DC2626]">Lewat Tenggang / Nonaktif</p>
                <p className="text-[20px] font-extrabold text-[#DC2626]">
                  {data.counts.expired_disabled} vendor
                </p>
                <p className="pond-meta font-bold text-[#991B1B]">
                  {formatRupiah(data.totals.expired_disabled_amount)}
                </p>
              </button>

              <button
                type="button"
                data-testid="bucket-all"
                onClick={() => setBucket('all')}
                className={`pond-card anim-bounce-card anim-stagger-item flex min-h-[78px] flex-col justify-between border p-3 text-left ${
                  bucket === 'all'
                    ? 'border-[#063A5E] bg-[#EFF8FD]'
                    : 'border-[var(--border)] bg-white'
                }`}
              >
                <p className="pond-meta font-bold text-[#5B7A8C]">Semua Vendor ({data.items.length})</p>
                <p className="text-[20px] font-extrabold text-[#063A5E]">
                  {data.counts.active} aktif sehat
                </p>
                <p className="pond-meta font-bold text-[#0A6EBD]">Tampilkan semua</p>
              </button>
            </section>

            {/* Daftar Ringkas Vendor (Judul, Sisa Hari/Tenggang, Nominal -> Ketuk untuk Detail & Bayar) */}
            <section className="space-y-2.5">
              {filteredItems.length === 0 ? (
                <div className="pond-card p-4 text-center text-[13px] font-semibold text-[var(--text-muted)]">
                  Tidak ada vendor pada kelompok status ini.
                </div>
              ) : (
                filteredItems.map((item, idx) => {
                  const isOpen = expandedId === item.tenant_public_id
                  return (
                    <article
                      key={item.tenant_public_id}
                      data-testid={`due-card-${item.tenant_public_id}`}
                      style={getStaggerStyle(idx)}
                      className="pond-card anim-stagger-card overflow-hidden border border-[var(--border)] bg-white p-3 lg:p-4"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => openVendorCard(item)}
                          className="min-h-[48px] min-w-0 flex-1 text-left"
                        >
                          <div className="flex flex-wrap items-center gap-1.5">
                            <p className="truncate text-[14.5px] font-extrabold text-[#0B2A3F]">
                              {item.tenant_name}
                            </p>
                            {renderStatusBadge(item)}
                          </div>
                          <p className="pond-meta mt-0.5 text-[var(--text-muted)]">
                            {getBusinessModeConfig(item.business_mode).shortBadge} &bull;{' '}
                            {item.branch_count} outlet &bull; Tempo {formatTanggalId(item.subscription_expires_at)}
                          </p>
                        </button>

                        <div className="flex items-center gap-2.5">
                          <div className="text-right">
                            <p className="pond-meta text-[var(--text-muted)]">Tagihan</p>
                            <p className="text-[14.5px] font-extrabold text-[#0A6EBD]">
                              {formatRupiah(item.due_amount)}
                            </p>
                          </div>
                          <button
                            type="button"
                            data-testid={`due-expand-${item.tenant_public_id}`}
                            onClick={() => openVendorCard(item)}
                            className="pond-btn-secondary anim-bounce-btn min-h-[44px] rounded-[12px] px-3 text-[12px] font-extrabold"
                          >
                            {isOpen ? 'Tutup' : 'Bayar / Detail'}
                          </button>
                        </div>
                      </div>

                      {isOpen && (
                        <div className="anim-panel-enter mt-3 space-y-3 border-t border-[var(--border)] pt-3">
                          <div className="grid grid-cols-1 gap-2 rounded-[12px] bg-[#EFF8FD] p-2.5 text-[12px] sm:grid-cols-2">
                            <div>
                              <p className="font-bold text-[#063A5E]">
                                Outlet: {item.branch_names.join(', ') || '-'}
                              </p>
                              <p className="pond-meta text-[var(--text-muted)]">
                                Paket: {item.subscription_plan} &bull; Batas Masa Tenggang:{' '}
                                {item.grace_expires_at ? formatTanggalId(item.grace_expires_at) : '-'}
                              </p>
                            </div>
                            <div className="flex flex-wrap items-center gap-2 sm:justify-end">
                              <label
                                htmlFor={`grace-${item.tenant_public_id}`}
                                className="text-[11.5px] font-bold text-[#063A5E]"
                              >
                                Masa Tenggang (hr):
                              </label>
                              <input
                                id={`grace-${item.tenant_public_id}`}
                                type="number"
                                min={0}
                                max={30}
                                value={graceInput}
                                onChange={(e) => setGraceInput(e.target.value)}
                                className="pond-input min-h-[44px] w-20 bg-white px-2.5 text-[13px] font-bold"
                              />
                              <button
                                type="button"
                                disabled={submittingId === `grace:${item.tenant_public_id}`}
                                onClick={() => void handleSaveGrace(item)}
                                className="pond-btn-secondary anim-bounce-btn min-h-[44px] rounded-[10px] px-3 text-[12px] font-extrabold"
                              >
                                Simpan
                              </button>
                            </div>
                          </div>

                          <form
                            onSubmit={(e) => void handleConfirmPayment(e, item)}
                            className="grid grid-cols-1 gap-2 rounded-[12px] border border-[#0A6EBD]/25 bg-white p-3 sm:grid-cols-2 lg:grid-cols-4"
                          >
                            <div>
                              <label className="mb-1 block text-[11.5px] font-bold text-[#063A5E]">
                                Nominal Bayar (Rp)
                              </label>
                              <RupiahInput
                                value={payAmount}
                                onChange={setPayAmount}
                                className="pond-input min-h-[44px] w-full px-3 text-[13px] font-bold"
                                required
                              />
                            </div>

                            <div>
                              <label className="mb-1 block text-[11.5px] font-bold text-[#063A5E]">
                                Perpanjang Durasi
                              </label>
                              <select
                                value={payDuration}
                                onChange={(e) => setPayDuration(e.target.value as RentalDurationCode)}
                                className="pond-input min-h-[44px] w-full bg-white px-3 text-[13px] font-bold"
                              >
                                <option value="1_month">1 Bulan (30 hr)</option>
                                <option value="3_months">3 Bulan (90 hr)</option>
                                <option value="6_months">6 Bulan (180 hr)</option>
                                <option value="1_year">1 Tahun (365 hr)</option>
                                <option value="custom">Kustom Hari</option>
                              </select>
                            </div>

                            {payDuration === 'custom' && (
                              <div>
                                <label className="mb-1 block text-[11.5px] font-bold text-[#063A5E]">
                                  Hari Kustom
                                </label>
                                <input
                                  type="number"
                                  min={1}
                                  max={3650}
                                  value={payCustomDays}
                                  onChange={(e) => setPayCustomDays(e.target.value)}
                                  className="pond-input min-h-[44px] w-full px-3 text-[13px] font-bold"
                                />
                              </div>
                            )}

                            <div>
                              <label className="mb-1 block text-[11.5px] font-bold text-[#063A5E]">
                                Metode Bayar
                              </label>
                              <select
                                value={payMethod}
                                onChange={(e) => setPayMethod(e.target.value)}
                                className="pond-input min-h-[44px] w-full bg-white px-3 text-[13px] font-bold"
                              >
                                <option value="transfer">Transfer Bank</option>
                                <option value="qris">QRIS</option>
                                <option value="cash">Tunai</option>
                              </select>
                            </div>

                            <div className="sm:col-span-2 lg:col-span-3">
                              <input
                                type="text"
                                value={payNotes}
                                onChange={(e) => setPayNotes(e.target.value)}
                                placeholder="Catatan konfirmasi pembayaran (opsional)..."
                                className="pond-input min-h-[44px] w-full px-3 text-[12.5px]"
                              />
                            </div>

                            <button
                              type="submit"
                              data-testid={`due-confirm-pay-${item.tenant_public_id}`}
                              disabled={submittingId === `pay:${item.tenant_public_id}`}
                              className="pond-btn-primary anim-bounce-btn flex min-h-[48px] items-center justify-center rounded-[12px] px-4 text-[13px] font-extrabold"
                            >
                              {submittingId === `pay:${item.tenant_public_id}`
                                ? 'Memproses...'
                                : 'Konfirmasi Bayar & Aktifkan'}
                            </button>
                          </form>

                          {item.recent_payments.length > 0 && (
                            <div className="space-y-1 text-[11.5px]">
                              <p className="font-extrabold text-[#063A5E]">
                                Pembayaran Terakhir:
                              </p>
                              {item.recent_payments.map((p) => (
                                <p key={p.public_id} className="text-[var(--text-muted)]">
                                  {formatTanggalId(p.created_at || p.period_start_at)} &bull;{' '}
                                  <strong className="text-[#0B2A3F]">
                                    {formatRupiah(p.amount_paid)}
                                  </strong>{' '}
                                  ({p.duration_days} hr s/d {formatTanggalId(p.period_end_at)})
                                </p>
                              ))}
                            </div>
                          )}
                        </div>
                      )}
                    </article>
                  )
                })
              )}
            </section>
          </>
        )}
      </div>
    </AppShell>
  )
}
