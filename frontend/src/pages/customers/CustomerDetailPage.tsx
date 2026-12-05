import { useCallback, useEffect, useState } from 'react'
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom'
import { AccessGuardNotice } from '../../components/AccessGuardNotice'
import { AppShell } from '../../components/AppShell'
import {
  CustomerCreditBadge,
  CustomerCreditBanner,
  formatDueDateShort,
  formatDueStatusText,
} from '../../components/CustomerCreditBanner'
import { ShippingLabelA5Print } from '../../components/ShippingLabelA5Print'
import { FinancePageHeader } from '../../components/finance/FinancePageHeader'
import { ReceiptPreviewModal } from '../../components/pos/ReceiptPreviewModal'
import {
  deleteCustomer,
  getCustomerDetail,
  refreshCustomerSuggestionsCache,
  updateCustomer,
  type CustomerDetailDto,
} from '../../services/customerService'
import { getPosSaleDetail, type PosSaleDto } from '../../services/posService'
import { billingCycleLabel } from '../../services/recurringService'
import { useAccess } from '../../utils/access'
import { formatRupiah } from '../../utils/formatters'

function formatWaHref(waRaw: string | null | undefined): string | null {
  if (!waRaw) return null
  const digits = waRaw.replace(/\D/g, '')
  if (!digits) return null
  const normalized = digits.startsWith('0') ? `62${digits.slice(1)}` : digits
  return `https://wa.me/${normalized}`
}

export function CustomerDetailPage() {
  const { publicId } = useParams<{ publicId: string }>()
  const navigate = useNavigate()
  const { canAccess } = useAccess()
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
      await updateCustomer(publicId, {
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
      setSuccessMsg(`Profil member '${cleanName}' berhasil diperbarui.`)
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal menyimpan profil pelanggan.')
    } finally {
      setSaving(false)
    }
  }

  async function handleOpenSaleDetail(salePublicId: string, openShippingLabel: boolean) {
    setErrorMsg('')
    try {
      const fullSale = await getPosSaleDetail(salePublicId)
      if (openShippingLabel) {
        setShippingLabelSale(fullSale)
      } else {
        setReceiptSale(fullSale)
      }
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Gagal memuat detail transaksi penjualan.',
      )
    }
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

          {loading || !detail || !cust ? (
            <div className="pond-card p-4 text-center text-[var(--text-muted)]">
              {loading ? 'Memuat detail pelanggan...' : 'Data pelanggan tidak ditemukan.'}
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
              <section className="grid grid-cols-2 gap-[6px] sm:grid-cols-3 lg:grid-cols-5 lg:gap-3">
                <div className="pond-card p-[8px] lg:p-3.5">
                  <p className="pond-meta font-semibold text-[var(--text-muted)]">Total Transaksi</p>
                  <p className="mt-0.5 text-[14px] font-extrabold text-[#063A5E] lg:text-[17px]">
                    {detail.summary.pos_transaction_count} Nota ·{' '}
                    {formatRupiah(detail.summary.total_pos_spent)}
                  </p>
                </div>
                <div className="pond-card p-[8px] lg:p-3.5">
                  <p className="pond-meta font-semibold text-[var(--text-muted)]">Sudah Dibayar</p>
                  <p className="mt-0.5 text-[14px] font-extrabold text-[#0A6EBD] lg:text-[17px]">
                    {formatRupiah(
                      detail.summary.total_pos_paid ?? detail.summary.total_pos_spent,
                    )}
                  </p>
                </div>
                <div className="pond-card p-[8px] lg:p-3.5">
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
                <div className="pond-card p-[8px] lg:p-3.5">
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
                <div className="pond-card col-span-2 p-[8px] sm:col-span-1 lg:p-3.5">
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
                    {detail.unpaid_pos_sales?.map((inv) => (
                      <div
                        key={inv.public_id}
                        className="flex flex-wrap items-center justify-between gap-2 py-2 text-[12px]"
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

                  <div>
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
                      className="pond-input mt-0.5 w-full p-2.5"
                    />
                  </div>

                  <div>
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
                      className="pond-input mt-0.5 w-full p-2.5"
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
                        className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-[12.5px]"
                      >
                        <div className="min-w-0 flex-1">
                          <p className="font-bold text-[var(--blue-navy-text)]">
                            {sale.invoice_number}
                          </p>
                          <p className="pond-meta text-[var(--text-muted)]">
                            {sale.sale_date.slice(0, 10)} · Status: {sale.payment_status}
                            {Number(sale.remaining_debt) > 0
                              ? ` · Sisa ${formatRupiah(sale.remaining_debt)}`
                              : ' · Lunas'}
                            {sale.due_date ? ` (Tempo ${formatDueDateShort(sale.due_date)})` : ''}
                            {sale.has_shipping
                              ? ` · Kirim: ${sale.shipping_provider || 'Ekspedisi'}`
                              : ''}
                          </p>
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <p className="mr-1 shrink-0 font-extrabold text-[#0A6EBD]">
                            {formatRupiah(sale.grand_total)}
                          </p>
                          <button
                            type="button"
                            onClick={() => void handleOpenSaleDetail(sale.public_id, false)}
                            className="min-h-[34px] rounded-[8px] border border-[var(--border)] bg-[#EFF8FD] px-2.5 text-[11px] font-bold text-[#063A5E] hover:bg-[#D9F0FB]"
                          >
                            Kwitansi / Detail
                          </button>
                          {sale.has_shipping && (
                            <button
                              type="button"
                              onClick={() => void handleOpenSaleDetail(sale.public_id, true)}
                              className="min-h-[34px] rounded-[8px] bg-[#0A6EBD] px-2.5 text-[11px] font-extrabold text-white hover:bg-[#085A9C]"
                            >
                              Resi A5
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            </>
          )}
        </div>
      )}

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
