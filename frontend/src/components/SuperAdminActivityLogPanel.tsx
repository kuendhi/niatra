import { useCallback, useEffect, useState } from 'react'
import {
  fetchSuperAdminActivityLog,
  type SuperAdminActivityLogItem,
  type SuperAdminActivityPeriod,
} from '../services/superadminPackageService'
import type { SuperAdminTenant } from '../types/niatra'
import { formatTanggalId } from '../utils/dateId'
import { CardLoadingSkeleton } from './CardLoadingSkeleton'

interface SuperAdminActivityLogPanelProps {
  tenants: SuperAdminTenant[]
}

const PERIOD_OPTIONS: Array<{ key: SuperAdminActivityPeriod; label: string }> = [
  { key: 'day', label: 'Per Hari' },
  { key: 'month', label: 'Per Bulan' },
  { key: 'quarter', label: 'Per 3 Bulan' },
]

function formatWaktu(iso: string): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return iso
  const tanggal = formatTanggalId(iso.slice(0, 10))
  const jam = d.toLocaleTimeString('id-ID', {
    timeZone: 'Asia/Jakarta',
    hour: '2-digit',
    minute: '2-digit',
  })
  return `${tanggal} • ${jam} WIB`
}

function DataBlock({ title, value }: { title: string; value?: Record<string, unknown> | null }) {
  if (!value || Object.keys(value).length === 0) return null
  return (
    <div className="mt-2">
      <p className="text-[11px] font-extrabold text-[#063A5E]">{title}</p>
      <pre className="mt-1 max-h-[180px] overflow-auto rounded-[10px] border border-[#D6EBF7] bg-white p-2 text-[11px] leading-relaxed text-[#0B2A3F]">
        {JSON.stringify(value, null, 2)}
      </pre>
    </div>
  )
}

export function SuperAdminActivityLogPanel({ tenants }: SuperAdminActivityLogPanelProps) {
  const [period, setPeriod] = useState<SuperAdminActivityPeriod>('month')
  const [tenantFilter, setTenantFilter] = useState('')
  const [items, setItems] = useState<SuperAdminActivityLogItem[]>([])
  const [total, setTotal] = useState(0)
  const [page, setPage] = useState(1)
  const [loading, setLoading] = useState(true)
  const [loadingMore, setLoadingMore] = useState(false)
  const [errorMsg, setErrorMsg] = useState('')
  const [expandedId, setExpandedId] = useState<number | null>(null)

  const loadPage = useCallback(
    async (nextPage: number, append: boolean) => {
      if (append) {
        setLoadingMore(true)
      } else {
        setLoading(true)
      }
      setErrorMsg('')
      try {
        const res = await fetchSuperAdminActivityLog({
          period,
          tenantPublicId: tenantFilter || undefined,
          page: nextPage,
          pageSize: 50,
        })
        setTotal(res.total)
        setPage(res.page)
        setItems((prev) => (append ? [...prev, ...res.items] : res.items))
        if (!append) setExpandedId(null)
      } catch (err) {
        setErrorMsg(
          err instanceof Error
            ? err.message
            : 'Gagal memuat log aktivitas. Coba tekan Muat Ulang.',
        )
      } finally {
        setLoading(false)
        setLoadingMore(false)
      }
    },
    [period, tenantFilter],
  )

  useEffect(() => {
    void loadPage(1, false)
  }, [loadPage])

  const hasMore = items.length < total

  return (
    <section
      data-testid="superadmin-activity-log"
      aria-label="Log Aktivitas Per Owner Akun"
      className="pond-card anim-panel-enter mt-3 p-3 lg:p-4"
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h2 className="pond-h2 text-[var(--blue-navy-text)]">Log Aktivitas Per Owner Akun</h2>
          <p className="mt-0.5 text-[12px] font-semibold text-[#5B7A8C]">
            Terbaru di atas &bull; Total {total} aktivitas
            {tenantFilter ? ' pada usaha terpilih' : ' semua usaha'}
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadPage(1, false)}
          disabled={loading}
          className="anim-bounce-btn inline-flex min-h-[44px] items-center rounded-[11px] border border-[#0A6EBD]/30 bg-white px-3 text-[12px] font-extrabold text-[#0A6EBD] hover:bg-[#D9F0FB] disabled:opacity-60"
        >
          {loading ? 'Memuat...' : 'Muat Ulang'}
        </button>
      </div>

      <div className="mt-2.5 grid grid-cols-3 gap-1.5" role="group" aria-label="Filter Periode">
        {PERIOD_OPTIONS.map((opt) => (
          <button
            key={opt.key}
            type="button"
            data-testid={`superadmin-activity-period-${opt.key}`}
            aria-pressed={period === opt.key}
            onClick={() => setPeriod(opt.key)}
            className={`anim-bounce-btn min-h-[48px] rounded-[12px] px-2 text-[12.5px] font-extrabold transition ${
              period === opt.key
                ? 'bg-[#0A6EBD] text-white shadow-sm'
                : 'border border-[#D6EBF7] bg-[#EFF8FD] text-[#063A5E] hover:bg-[#D9F0FB]'
            }`}
          >
            {opt.label}
          </button>
        ))}
      </div>

      <select
        aria-label="Filter Usaha / Owner"
        data-testid="superadmin-activity-tenant-filter"
        value={tenantFilter}
        onChange={(e) => setTenantFilter(e.target.value)}
        className="pond-input mt-2 min-h-[48px] w-full text-[13px] font-bold"
      >
        <option value="">Semua Usaha / Owner</option>
        {tenants.map((t) => (
          <option key={t.public_id} value={t.public_id}>
            {t.name}
            {t.owner_name ? ` — ${t.owner_name}` : ''}
          </option>
        ))}
      </select>

      {errorMsg && (
        <p
          role="alert"
          className="mt-2 rounded-[10px] border border-[#EF4444]/35 bg-[#FEE2E2] px-2.5 py-2 text-[12px] font-bold text-[#B91C1C]"
        >
          {errorMsg}
        </p>
      )}

      {loading && items.length === 0 ? (
        <div className="mt-3">
          <CardLoadingSkeleton variant="list" rows={3} label="Memuat log aktivitas..." />
        </div>
      ) : items.length === 0 && !errorMsg ? (
        <p className="mt-3 rounded-[10px] border border-dashed border-[#D6EBF7] bg-[#EFF8FD] px-3 py-3 text-[12px] font-semibold text-[#5B7A8C]">
          Belum ada aktivitas tercatat pada periode ini.
        </p>
      ) : (
        <ul className="mt-3 flex flex-col gap-1.5">
          {items.map((item) => {
            const isOpen = expandedId === item.id
            const displayName =
              item.actor_name || item.owner_name || item.tenant_name || 'Akun tidak dikenal'
            const panelId = `superadmin-activity-detail-${item.id}`
            return (
              <li
                key={item.id}
                className="overflow-hidden rounded-[12px] border border-[#D6EBF7] bg-white"
              >
                <button
                  type="button"
                  data-testid={`superadmin-activity-item-${item.id}`}
                  aria-expanded={isOpen}
                  aria-controls={panelId}
                  onClick={() => setExpandedId(isOpen ? null : item.id)}
                  className="flex min-h-[48px] w-full flex-col justify-center gap-0.5 px-3 py-2 text-left transition hover:bg-[#EFF8FD]/70"
                >
                  <span className="flex w-full items-center justify-between gap-2">
                    <span className="min-w-0 truncate text-[13px] font-extrabold text-[#063A5E]">
                      {displayName} — {item.summary}
                    </span>
                    <span className="shrink-0 text-[11px] font-bold text-[#0A6EBD]">
                      {isOpen ? 'Tutup' : 'Rincian'}
                    </span>
                  </span>
                  <span className="text-[11.5px] font-medium text-[#5B7A8C]">
                    {item.tenant_name || 'Semua usaha'} &bull; {formatWaktu(item.created_at)}
                    {item.is_owner_actor ? ' • oleh owner' : ''}
                  </span>
                </button>
                {isOpen && (
                  <div
                    id={panelId}
                    className="anim-panel-enter border-t border-[#EAF4FA] bg-[#EFF8FD] px-3 py-2.5"
                  >
                    <p className="text-[12px] font-semibold leading-relaxed text-[#0B2A3F]">
                      Usaha: <strong>{item.tenant_name || '-'}</strong>
                      <br />
                      Owner usaha: {item.owner_name || '-'}
                      {item.owner_identifier ? ` (${item.owner_identifier})` : ''}
                      <br />
                      Pelaku: {item.actor_name || '-'}
                      {item.actor_role ? ` • ${item.actor_role}` : ''}
                      <br />
                      Aktivitas: {item.action} &bull; Data: {item.entity_type}
                      {item.entity_public_id ? ` • ${item.entity_public_id}` : ''}
                      {item.ip_address ? <><br />IP: {item.ip_address}</> : null}
                    </p>
                    <DataBlock title="Data Sesudahnya:" value={item.after_data} />
                    <DataBlock title="Data Sebelumnya:" value={item.before_data} />
                  </div>
                )}
              </li>
            )
          })}
        </ul>
      )}

      {hasMore && (
        <button
          type="button"
          data-testid="superadmin-activity-load-more"
          disabled={loadingMore}
          onClick={() => void loadPage(page + 1, true)}
          className="anim-bounce-btn mt-3 inline-flex min-h-[48px] w-full items-center justify-center rounded-[12px] bg-[#0A6EBD] px-4 text-[13px] font-extrabold text-white hover:bg-[#063A5E] disabled:opacity-60"
        >
          {loadingMore ? 'Memuat...' : 'Muat Lebih Banyak'}
        </button>
      )}
    </section>
  )
}
