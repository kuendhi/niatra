import { useCallback, useEffect, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { AccessGuardNotice } from '../../components/AccessGuardNotice'
import { AppShell } from '../../components/AppShell'
import { getCustomers, type CustomerDto } from '../../services/customerService'
import { useAccess } from '../../utils/access'
import { formatRupiah } from '../../utils/formatters'

export function CustomersPage() {
  const { canAccess } = useAccess()
  const canView = canAccess('pos', 'view') || canAccess('finance_sak', 'view')
  const canCreate = canAccess('pos', 'create_edit') || canAccess('finance_sak', 'create_edit')
  const location = useLocation()
  const flashSuccess = (location.state as { successMessage?: string } | null)?.successMessage || ''

  const [search, setSearch] = useState('')
  const [items, setItems] = useState<CustomerDto[]>([])
  const [total, setTotal] = useState(0)
  const [loading, setLoading] = useState(true)
  const [errorMsg, setErrorMsg] = useState('')

  const loadCustomers = useCallback(async () => {
    if (!canView) return
    setLoading(true)
    setErrorMsg('')
    try {
      const res = await getCustomers({ search: search.trim() || undefined, page_size: 100 })
      setItems(res.items)
      setTotal(res.total)
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal memuat daftar pelanggan.')
    } finally {
      setLoading(false)
    }
  }, [canView, search])

  useEffect(() => {
    void loadCustomers()
  }, [loadCustomers])

  return (
    <AppShell title="Data Pelanggan" subtitle="Pembeli Koi & Pelanggan Tagihan Rutin">
      {!canView ? (
        <AccessGuardNotice
          badgeText="Akses Terbatas"
          title="Menu Pelanggan Tidak Dibuka"
          message="Peran akun Anda belum memiliki izin melihat Kasir POS atau Keuangan & SAK."
        />
      ) : (
        <div className="flex flex-col gap-[8px] lg:gap-4">
          <section className="pond-card flex flex-col gap-2 p-[8px] sm:p-3 lg:p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="min-w-0">
                <h1 className="pond-h1 text-[var(--blue-navy-text)]">
                  Pelanggan Farm ({total})
                </h1>
                <p className="pond-meta text-[var(--text-muted)]">
                  Ketuk nama pelanggan untuk melihat profil, langganan rutin, &amp; riwayat tagihan.
                </p>
              </div>
              {canCreate && (
                <Link
                  to="/app/customers/new"
                  className="pond-btn-primary inline-flex min-h-[42px] items-center justify-center px-3.5 text-[12.5px]"
                >
                  + Tambah Pelanggan
                </Link>
              )}
            </div>

            <div className="flex gap-[6px]">
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Cari nama, usaha, no. WhatsApp, atau kota..."
                aria-label="Cari pelanggan"
                className="pond-input min-h-[40px] flex-1 px-3 text-[12.5px]"
              />
            </div>
          </section>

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

          {loading ? (
            <div className="pond-card p-4 text-center text-[var(--text-muted)]">
              Memuat data pelanggan...
            </div>
          ) : items.length === 0 ? (
            <div className="pond-card p-4 text-center text-[var(--text-muted)]">
              Belum ada data pelanggan. Tambahkan pelanggan pertama untuk mulai mencatat tagihan rutin.
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-[6px] md:grid-cols-2 lg:gap-3">
              {items.map((cust) => {
                const unpaidNum = Number(cust.unpaid_recurring_total || 0)
                return (
                  <Link
                    key={cust.public_id}
                    to={`/app/customers/${cust.public_id}`}
                    className="pond-card flex items-start justify-between gap-2 p-[8px] transition hover:border-[var(--blue-pond)] hover:shadow-[var(--shadow-card-hover)] lg:p-3.5"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1">
                        {cust.active_recurring_count > 0 && (
                          <span className="pond-chip bg-[#0A6EBD] px-2 py-0.5 text-[10px] font-bold text-white">
                            {cust.active_recurring_count} Langganan Aktif
                          </span>
                        )}
                        {unpaidNum > 0 && (
                          <span className="pond-chip bg-[var(--danger-bg)] px-2 py-0.5 text-[10px] font-bold text-[#EF4444]">
                            Tagihan: {formatRupiah(cust.unpaid_recurring_total)}
                          </span>
                        )}
                      </div>
                      <p className="mt-1 truncate text-[14px] font-extrabold text-[var(--blue-navy-text)]">
                        {cust.name}
                      </p>
                      {(cust.company_name || cust.city) && (
                        <p className="pond-meta truncate font-semibold text-[var(--blue-deep)]">
                          {[cust.company_name, cust.city].filter(Boolean).join(' · ')}
                        </p>
                      )}
                      {cust.whatsapp && (
                        <p className="pond-meta mt-0.5 text-[var(--text-muted)]">
                          WA: {cust.whatsapp}
                        </p>
                      )}
                    </div>
                    <span className="shrink-0 self-center text-[12px] font-bold text-[var(--blue-pond)]">
                      Detail &rarr;
                    </span>
                  </Link>
                )
              })}
            </div>
          )}
        </div>
      )}
    </AppShell>
  )
}
