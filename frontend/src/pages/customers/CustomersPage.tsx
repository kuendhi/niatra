import { useCallback, useEffect, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { AccessGuardNotice } from '../../components/AccessGuardNotice'
import { AppShell } from '../../components/AppShell'
import { CardLoadingSkeleton } from '../../components/CardLoadingSkeleton'
import {
  CustomerCreditBadge,
  formatDueStatusText,
} from '../../components/CustomerCreditBanner'
import {
  CUSTOMERS_UPDATED_EVENT,
  getCustomers,
  type CustomerDto,
} from '../../services/customerService'
import { useSyncStatus } from '../../stores/syncStore'
import { useAccess } from '../../utils/access'
import { type SyncStatusEventDetail } from '../../utils/androidBridge'
import { formatRupiah } from '../../utils/formatters'
import { getStaggerStyle } from '../../utils/staggerAnimation'

function formatWaHref(waRaw: string | null | undefined): string | null {
  if (!waRaw) return null
  const digits = waRaw.replace(/\D/g, '')
  if (!digits) return null
  const normalized = digits.startsWith('0') ? `62${digits.slice(1)}` : digits
  return `https://wa.me/${normalized}`
}

export function CustomersPage() {
  const { canAccess } = useAccess()
  const { isOnline, pendingCount, syncing } = useSyncStatus()
  const canView = canAccess('pos', 'view') || canAccess('finance_sak', 'view')
  const canCreate = canAccess('pos', 'create_edit') || canAccess('finance_sak', 'create_edit')
  const location = useLocation()
  const flashSuccess = (location.state as { successMessage?: string } | null)?.successMessage || ''

  const [search, setSearch] = useState('')
  const [filterMode, setFilterMode] = useState<
    'all' | 'has_debt' | 'overdue' | 'recommended' | 'incomplete'
  >('all')
  const [items, setItems] = useState<CustomerDto[]>([])
  const [total, setTotal] = useState(0)
  const [loading, setLoading] = useState(true)
  const [isCachedOffline, setIsCachedOffline] = useState(false)
  const [cachedAt, setCachedAt] = useState<number | null>(null)
  const [errorMsg, setErrorMsg] = useState('')

  const loadCustomers = useCallback(async () => {
    if (!canView) return
    setLoading(true)
    setErrorMsg('')
    try {
      const res = await getCustomers({
        q: search.trim() || undefined,
        incomplete_only: filterMode === 'incomplete' ? true : undefined,
        has_debt: filterMode === 'has_debt' ? true : undefined,
        overdue_only: filterMode === 'overdue' ? true : undefined,
        recommended_only: filterMode === 'recommended' ? true : undefined,
        page_size: 100,
      })
      setItems(res.items)
      setTotal(res.total)
      setIsCachedOffline(Boolean(res.is_cached_offline))
      setCachedAt(res.cached_at ?? null)
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal memuat daftar pelanggan.')
    } finally {
      setLoading(false)
    }
  }, [canView, filterMode, search])

  useEffect(() => {
    void loadCustomers()
  }, [loadCustomers])

  useEffect(() => {
    if (!canView) return
    const handleReload = () => {
      void loadCustomers()
    }
    const handleNetwork = (ev: Event) => {
      const detail = (ev as CustomEvent<{ online?: boolean }>).detail
      if (detail?.online !== false) handleReload()
    }
    const handleSyncDone = (ev: Event) => {
      const detail = (ev as CustomEvent<SyncStatusEventDetail>).detail
      if (Array.isArray(detail?.synced_ids) && detail.synced_ids.length > 0) handleReload()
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
  }, [canView, loadCustomers])

  return (
    <AppShell title="Data Pelanggan" subtitle="Member Pembeli & Pelanggan Tagihan Rutin">
      {!canView ? (
        <AccessGuardNotice
          badgeText="Akses Terbatas"
          title="Menu Data Pelanggan Tidak Dibuka"
          message="Peran akun Anda belum memiliki izin melihat Kasir POS atau Keuangan & SAK."
        />
      ) : (
        <div className="flex flex-col gap-[8px] lg:gap-4">
          <section className="pond-card flex flex-col gap-2 p-[8px] sm:p-3 lg:p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="min-w-0">
                <h1 className="text-[16px] font-extrabold leading-tight text-[var(--blue-navy-text)] lg:text-[22px]">
                  Data Pelanggan ({total})
                </h1>
                <p className="pond-meta text-[var(--text-muted)]">
                  Pembeli baru dari kasir/wizard otomatis tersimpan sebagai member di sini.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <Link
                  to="/app/customers/receivables"
                  data-testid="customers-receivables-link"
                  className="pond-btn-secondary inline-flex min-h-[42px] items-center justify-center px-3 text-[12px]"
                >
                  Detail Piutang
                </Link>
                {canCreate && (
                  <Link
                    to="/app/customers/new"
                    data-testid="customers-add-btn"
                    className="pond-btn-primary inline-flex min-h-[42px] items-center justify-center px-3.5 text-[12.5px]"
                  >
                    + Tambah Pelanggan
                  </Link>
                )}
              </div>
            </div>

            <div className="flex flex-col gap-[6px] sm:flex-row sm:items-center">
              <input
                type="search"
                data-testid="customers-search-input"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Cari nama, toko/perusahaan, no. WA, atau email..."
                aria-label="Cari pelanggan"
                className="pond-input min-h-[40px] flex-1 px-3 text-[12.5px]"
              />
              <div className="flex flex-wrap gap-[6px]">
                <button
                  type="button"
                  data-testid="customers-filter-all"
                  onClick={() => setFilterMode('all')}
                  className={`pond-chip anim-bounce-btn min-h-[36px] border px-3 text-[11px] font-bold ${
                    filterMode === 'all'
                      ? 'border-[#0A6EBD] bg-[#0A6EBD] text-white'
                      : 'border-[var(--border)] bg-white text-[#0B2A3F]'
                  }`}
                >
                  Semua
                </button>
                <button
                  type="button"
                  data-testid="customers-filter-debt"
                  onClick={() => setFilterMode('has_debt')}
                  className={`pond-chip anim-bounce-btn min-h-[36px] border px-3 text-[11px] font-bold ${
                    filterMode === 'has_debt'
                      ? 'border-[#D97706] bg-[#D97706] text-white'
                      : 'border-[#D97706]/40 bg-[#FEF3C7] text-[#B45309]'
                  }`}
                >
                  Ada Hutang/DP
                </button>
                <button
                  type="button"
                  data-testid="customers-filter-overdue"
                  onClick={() => setFilterMode('overdue')}
                  className={`pond-chip anim-bounce-btn min-h-[36px] border px-3 text-[11px] font-bold ${
                    filterMode === 'overdue'
                      ? 'border-[#DC2626] bg-[#DC2626] text-white'
                      : 'border-[#DC2626]/40 bg-[#FEE2E2] text-[#DC2626]'
                  }`}
                >
                  Tunggakan (KOL 1–5)
                </button>
                <button
                  type="button"
                  data-testid="customers-filter-recommended"
                  onClick={() => setFilterMode('recommended')}
                  className={`pond-chip anim-bounce-btn min-h-[36px] border px-3 text-[11px] font-bold ${
                    filterMode === 'recommended'
                      ? 'border-[#0A6EBD] bg-[#0A6EBD] text-white'
                      : 'border-[#0A6EBD]/35 bg-[#E6F4FB] text-[#0A6EBD]'
                  }`}
                >
                  Direkomendasikan
                </button>
                <button
                  type="button"
                  data-testid="customers-filter-incomplete"
                  onClick={() => setFilterMode('incomplete')}
                  className={`pond-chip anim-bounce-btn min-h-[36px] border px-3 text-[11px] font-bold ${
                    filterMode === 'incomplete'
                      ? 'border-[#063A5E] bg-[#063A5E] text-white'
                      : 'border-[var(--border)] bg-[#EFF8FD] text-[#063A5E]'
                  }`}
                >
                  Perlu Dilengkapi
                </button>
              </div>
            </div>
          </section>

          {(!isOnline || isCachedOffline || pendingCount > 0 || syncing) && (
            <div
              data-testid="customers-sync-banner"
              className="flex flex-col gap-2 rounded-[12px] border border-[#2EC5E6]/60 bg-[#E6F4FB] px-3 py-2 text-[#063A5E] sm:flex-row sm:items-center sm:justify-between"
            >
              <div className="min-w-0">
                <p className="text-[12px] font-extrabold">
                  {syncing
                    ? 'Menyinkronkan data pelanggan & piutang...'
                    : !isOnline || isCachedOffline
                      ? 'Mode Offline — menampilkan daftar pelanggan tersimpan di HP'
                      : `${pendingCount} perubahan lokal menunggu sinkronisasi otomatis`}
                </p>
                {cachedAt && (
                  <p className="text-[11px] font-medium text-[#355E78]">
                    Data lokal terakhir: {new Date(cachedAt).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })}
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={() => void loadCustomers()}
                className="inline-flex min-h-[44px] shrink-0 items-center justify-center rounded-[12px] bg-[#0A6EBD] px-3.5 text-[12px] font-bold text-white hover:bg-[#063A5E]"
              >
                Segarkan
              </button>
            </div>
          )}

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
            <div className="grid grid-cols-1 gap-[6px] md:grid-cols-2 lg:gap-3">
              <CardLoadingSkeleton variant="list" rows={3} label="Menyiapkan daftar pelanggan..." />
              <CardLoadingSkeleton variant="list" rows={3} label="Menyiapkan ringkasan piutang..." />
            </div>
          ) : items.length === 0 ? (
            <div className="pond-card p-4 text-center text-[var(--text-muted)]">
              {filterMode === 'incomplete'
                ? 'Semua member pelanggan sudah memiliki profil kontak atau toko lengkap.'
                : 'Belum ada data pelanggan. Nama pembeli non-umum saat transaksi POS/Wizard otomatis tersimpan di sini.'}
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-[6px] md:grid-cols-2 lg:gap-3">
              {items.map((cust, idx) => {
                const unpaidNum = Number(cust.unpaid_recurring_total || 0)
                const debtNum = Number(cust.total_debt || 0)
                const waNumber = cust.whatsapp || cust.phone || null
                const waHref = formatWaHref(waNumber)
                const ordersCount = cust.total_orders ?? 0
                const totalSpent = cust.total_spent ?? '0.00'
                const overdueDays = cust.max_overdue_days ?? 0
                return (
                  <div
                    key={cust.public_id}
                    data-testid={`customer-card-${cust.public_id}`}
                    style={getStaggerStyle(idx)}
                    className={`pond-card anim-stagger-card flex flex-col justify-between gap-2 p-[8px] transition hover:border-[var(--blue-pond)] hover:shadow-[var(--shadow-card-hover)] lg:p-3.5 ${
                      overdueDays > 21 ? 'border-[#DC2626]/50' : ''
                    }`}
                  >
                    <Link
                      to={`/app/customers/${cust.public_id}`}
                      className="block min-w-0 flex-1"
                    >
                      <div className="flex flex-wrap items-center gap-1">
                        <CustomerCreditBadge credit={cust} />
                        {cust.company_name && (
                          <span className="pond-chip bg-[#D9F0FB] px-2 py-0.5 text-[10px] font-bold text-[#063A5E]">
                            {cust.company_name}
                          </span>
                        )}
                        {cust.is_incomplete && (
                          <span className="pond-chip bg-[#FEF3C7] px-2 py-0.5 text-[10px] font-bold text-[#B45309]">
                            Lengkapi Profil
                          </span>
                        )}
                        {cust.active_recurring_count > 0 && (
                          <span className="pond-chip bg-[#0A6EBD] px-2 py-0.5 text-[10px] font-bold text-white">
                            {cust.active_recurring_count} Rutin
                          </span>
                        )}
                        {unpaidNum > 0 && (
                          <span className="pond-chip bg-[var(--danger-bg)] px-2 py-0.5 text-[10px] font-bold text-[#DC2626]">
                            Rutin: {formatRupiah(cust.unpaid_recurring_total)}
                          </span>
                        )}
                      </div>

                      <p className="mt-1 truncate text-[14px] font-extrabold text-[var(--blue-navy-text)]">
                        {cust.name}
                      </p>

                      <p className="pond-meta text-[var(--text-muted)]">
                        {ordersCount} transaksi · Belanja{' '}
                        <strong className="text-[#063A5E]">{formatRupiah(totalSpent)}</strong>
                      </p>

                      {debtNum > 0 && (
                        <div className="mt-1 rounded-[8px] border border-[#DC2626]/25 bg-[#FEE2E2]/65 px-2 py-1 text-[11px]">
                          <p className="font-extrabold text-[#DC2626]">
                            Sisa Hutang: {formatRupiah(cust.total_debt || '0')}
                          </p>
                          <p
                            className={`text-[10.5px] font-semibold ${
                              overdueDays > 0 ? 'text-[#991B1B]' : 'text-[#B45309]'
                            }`}
                          >
                            {formatDueStatusText(
                              cust.nearest_due_date,
                              overdueDays,
                              cust.days_until_due,
                            )}
                          </p>
                        </div>
                      )}

                      {(waNumber || cust.city) && (
                        <p className="pond-meta mt-0.5 truncate text-[var(--text-muted)]">
                          {[waNumber ? `WA: ${waNumber}` : null, cust.city]
                            .filter(Boolean)
                            .join(' · ')}
                        </p>
                      )}
                    </Link>

                    <div className="flex items-center justify-between gap-2 border-t border-[var(--border-soft)] pt-1.5">
                      {waHref ? (
                        <a
                          href={waHref}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex min-h-[44px] items-center rounded-[10px] bg-[#E6F4FB] px-3 text-[11.5px] font-extrabold text-[#0A6EBD] hover:bg-[#D9F0FB]"
                        >
                          Chat WA
                        </a>
                      ) : (
                        <span className="pond-meta text-[10.5px] text-[var(--text-muted)]">
                          Kontak belum diisi
                        </span>
                      )}
                      <Link
                        to={`/app/customers/${cust.public_id}`}
                        className="inline-flex min-h-[44px] items-center rounded-[10px] px-2.5 text-[12px] font-extrabold text-[#0A6EBD] hover:bg-[#EFF8FD]"
                      >
                        {cust.is_incomplete ? 'Lengkapi Profil →' : 'Detail & Edit →'}
                      </Link>
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </div>
      )}
    </AppShell>
  )
}
