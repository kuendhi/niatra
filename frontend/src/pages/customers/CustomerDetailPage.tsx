import { useCallback, useEffect, useState } from 'react'
import { Link, useLocation, useParams } from 'react-router-dom'
import { AccessGuardNotice } from '../../components/AccessGuardNotice'
import { AppShell } from '../../components/AppShell'
import { FinancePageHeader } from '../../components/finance/FinancePageHeader'
import { getCustomerDetail, type CustomerDetailDto } from '../../services/customerService'
import { billingCycleLabel } from '../../services/recurringService'
import { useAccess } from '../../utils/access'
import { formatRupiah } from '../../utils/formatters'

function formatWaHref(waRaw: string | null): string | null {
  if (!waRaw) return null
  const digits = waRaw.replace(/\D/g, '')
  if (!digits) return null
  const normalized = digits.startsWith('0') ? `62${digits.slice(1)}` : digits
  return `https://wa.me/${normalized}`
}

export function CustomerDetailPage() {
  const { publicId } = useParams<{ publicId: string }>()
  const { canAccess } = useAccess()
  const canView = canAccess('pos', 'view') || canAccess('finance_sak', 'view')
  const canCreateEdit = canAccess('pos', 'create_edit') || canAccess('finance_sak', 'create_edit')
  const canCreateFinance = canAccess('finance_sak', 'create_edit')
  const location = useLocation()
  const flashSuccess = (location.state as { successMessage?: string } | null)?.successMessage || ''

  const [detail, setDetail] = useState<CustomerDetailDto | null>(null)
  const [loading, setLoading] = useState(true)
  const [errorMsg, setErrorMsg] = useState('')

  const loadDetail = useCallback(async () => {
    if (!canView || !publicId) return
    setLoading(true)
    setErrorMsg('')
    try {
      const res = await getCustomerDetail(publicId)
      setDetail(res)
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal memuat detail pelanggan.')
    } finally {
      setLoading(false)
    }
  }, [canView, publicId])

  useEffect(() => {
    void loadDetail()
  }, [loadDetail])

  const cust = detail?.customer
  const waHref = formatWaHref(cust?.whatsapp || null)

  return (
    <AppShell title={cust?.name || 'Detail Pelanggan'} subtitle="Profil, Langganan & Riwayat">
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
              cust ? [cust.company_name, cust.city].filter(Boolean).join(' · ') || 'Pelanggan Farm' : undefined
            }
            backTo="/app/customers"
            backLabel="Pelanggan"
            primaryAction={
              cust && canCreateEdit ? (
                <Link
                  to={`/app/customers/${cust.public_id}/edit`}
                  className="pond-btn-secondary inline-flex min-h-[38px] items-center px-3 text-[12px]"
                >
                  Edit Profil
                </Link>
              ) : undefined
            }
          />

          {flashSuccess && (
            <div className="rounded-[12px] border border-[var(--blue-pond)]/35 bg-[var(--aqua-soft)] px-3 py-2 text-[12px] font-semibold text-[var(--blue-deep)]">
              {flashSuccess}
            </div>
          )}

          {errorMsg && (
            <div className="rounded-[12px] border border-[var(--danger)]/35 bg-[var(--danger-bg)] px-3 py-2 text-[12px] font-semibold text-[var(--danger)]">
              {errorMsg}
            </div>
          )}

          {loading || !detail || !cust ? (
            <div className="pond-card p-4 text-center text-[var(--text-muted)]">
              {loading ? 'Memuat detail pelanggan...' : 'Data pelanggan tidak ditemukan.'}
            </div>
          ) : (
            <>
              {/* Kartu Profil + Pintasan WhatsApp */}
              <section className="pond-card flex flex-wrap items-start justify-between gap-2 p-[8px] sm:p-3 lg:p-4">
                <div className="min-w-0 flex-1 space-y-0.5 text-[12.5px]">
                  <p className="text-[15px] font-extrabold text-[var(--blue-navy-text)]">
                    {cust.name}
                  </p>
                  {cust.company_name && (
                    <p className="font-semibold text-[var(--blue-deep)]">{cust.company_name}</p>
                  )}
                  <p className="text-[var(--text-muted)]">
                    WA: {cust.whatsapp || '-'} {cust.email ? `· ${cust.email}` : ''}
                  </p>
                  {(cust.address || cust.city) && (
                    <p className="text-[var(--text-muted)]">
                      {[cust.address, cust.city].filter(Boolean).join(', ')}
                    </p>
                  )}
                  {cust.notes && (
                    <p className="pond-meta italic text-[var(--blue-deep)]">{cust.notes}</p>
                  )}
                </div>

                <div className="flex flex-wrap gap-1.5">
                  {waHref && (
                    <a
                      href={waHref}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex min-h-[38px] items-center justify-center rounded-[10px] bg-[#0A6EBD] px-3 text-[12px] font-extrabold text-white transition hover:bg-[#085A9C]"
                    >
                      Chat WhatsApp
                    </a>
                  )}
                </div>
              </section>

              {/* 3 Kartu Statistik Kecil */}
              <section className="grid grid-cols-3 gap-[6px] lg:gap-3">
                <div className="pond-card p-[8px] lg:p-3.5">
                  <p className="pond-meta font-semibold text-[var(--text-muted)]">Belanja POS</p>
                  <p className="mt-0.5 text-[13px] font-extrabold text-[var(--blue-deep)] lg:text-[18px]">
                    {formatRupiah(detail.summary.total_pos_spent)}
                  </p>
                </div>
                <div className="pond-card p-[8px] lg:p-3.5">
                  <p className="pond-meta font-semibold text-[var(--text-muted)]">Langganan Aktif</p>
                  <p className="mt-0.5 text-[14px] font-extrabold text-[#0A6EBD] lg:text-[18px]">
                    {detail.summary.active_recurring_count} Jadwal
                  </p>
                </div>
                <div className="pond-card p-[8px] lg:p-3.5">
                  <p className="pond-meta font-semibold text-[var(--text-muted)]">Tagihan Aktif</p>
                  <p className="mt-0.5 text-[13px] font-extrabold text-[#EF4444] lg:text-[18px]">
                    {formatRupiah(detail.summary.unpaid_recurring_total)}
                  </p>
                </div>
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
                    {detail.recurring_schedules.map((sched) => (
                      <div
                        key={sched.public_id}
                        className="flex items-start justify-between gap-2 rounded-[12px] border border-[var(--border)] bg-[var(--blue-water-bg-2)] p-2.5"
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
                            Jadwal Berikutnya: {sched.next_run_date}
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
                    {detail.recurring_invoices.map((inv) => {
                      const isPaid = inv.status === 'paid'
                      return (
                        <div
                          key={inv.public_id}
                          className="flex flex-col justify-between gap-2 rounded-[12px] border border-[var(--border)] bg-white p-2.5"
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
                                {inv.title} · Jatuh tempo: {inv.due_date}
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

              {/* Blok Riwayat Transaksi POS */}
              <section className="pond-card flex flex-col gap-2 p-[8px] sm:p-3 lg:p-4">
                <h2 className="pond-h2 text-[var(--blue-navy-text)]">
                  Riwayat Transaksi POS ({detail.pos_sales.length})
                </h2>

                {detail.pos_sales.length === 0 ? (
                  <p className="pond-meta py-2 text-[var(--text-muted)]">
                    Belum ada riwayat pembelian POS Kasir atas nama/WA pelanggan ini.
                  </p>
                ) : (
                  <div className="divide-y divide-[var(--border-soft)]">
                    {detail.pos_sales.map((sale) => (
                      <div
                        key={sale.public_id}
                        className="flex items-center justify-between gap-2 py-2 text-[12.5px]"
                      >
                        <div className="min-w-0">
                          <p className="font-bold text-[var(--blue-navy-text)]">
                            {sale.invoice_number}
                          </p>
                          <p className="pond-meta text-[var(--text-muted)]">
                            {sale.sale_date.slice(0, 10)} · Status: {sale.payment_status}
                          </p>
                        </div>
                        <p className="shrink-0 font-extrabold text-[#0A6EBD]">
                          {formatRupiah(sale.grand_total)}
                        </p>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            </>
          )}
        </div>
      )}
    </AppShell>
  )
}
