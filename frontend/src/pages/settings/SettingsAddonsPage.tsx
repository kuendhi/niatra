import { useEffect, useState } from 'react'
import { AccessGuardNotice } from '../../components/AccessGuardNotice'
import { AppShell } from '../../components/AppShell'
import { CardLoadingSkeleton } from '../../components/CardLoadingSkeleton'
import {
  SettingsFeedbackBanner,
  SettingsPageHeader,
} from '../../components/settings/SettingsPageHeader'
import { ApiError, apiRequest } from '../../services/api'
import { useAuth } from '../../stores/authStore'
import type { TenantAddonsSummary } from '../../types/niatra'
import { formatTanggalId } from '../../utils/dateId'

export function SettingsAddonsPage() {
  const { user } = useAuth()
  const isOwner = user?.role === 'owner'

  const [summary, setSummary] = useState<TenantAddonsSummary | null>(null)
  const [loading, setLoading] = useState(isOwner)
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null)

  useEffect(() => {
    if (!isOwner) return
    let active = true
    setLoading(true)
    void apiRequest<TenantAddonsSummary>('/v1/settings/addons')
      .then((res) => {
        if (active) setSummary(res)
      })
      .catch((err) => {
        if (active) {
          setFeedback({
            type: 'err',
            text: err instanceof ApiError ? err.message : 'Gagal memuat status Paket & Add-On.',
          })
        }
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [isOwner])

  return (
    <AppShell title="Paket & Add-On" subtitle="Core ERP & Modul Berbayar">
      {!isOwner ? (
        <AccessGuardNotice
          badgeText="Khusus Pemilik (Owner)"
          title="Informasi Paket Terbatas"
          message="Hanya Pemilik (Owner) yang dapat melihat detail langganan Paket Utama & Add-On Farm."
        />
      ) : (
        <div className="flex flex-col gap-[8px] lg:gap-4">
          <SettingsPageHeader
            title="Paket Utama & Add-On Farm"
            subtitle="Ringkasan entitlement Core ERP, kuota cabang, dan status Add-On berbayar."
          />

          <SettingsFeedbackBanner feedback={feedback} />

          {loading || !summary ? (
            <CardLoadingSkeleton variant="detail" label="Menyiapkan status paket & add-on..." />
          ) : (
            <section className="pond-card p-3 lg:p-5">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-soft)] pb-3">
                <div>
                  <h2 className="pond-h2 text-[var(--blue-navy-text)]">Kuota Cabang Efektif</h2>
                  <p className="pond-meta text-[var(--text-muted)]">
                    Terpakai {summary.active_branch_count} dari maksimal{' '}
                    {summary.effective_max_branches} cabang aktif.
                  </p>
                </div>
                <span className="pond-chip pond-meta bg-[var(--blue-pond)] px-3 py-1 font-bold text-white">
                  Core ERP Aktif
                </span>
              </div>

              <div className="mt-3 grid grid-cols-1 gap-[6px] sm:grid-cols-2 lg:gap-3">
                {summary.addons.map((addon) => (
                  <article
                    key={addon.addon_code}
                    className="flex flex-col justify-between gap-2 rounded-[14px] border border-[var(--border)] bg-[var(--blue-water-bg-2)] p-3"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-[13px] font-extrabold text-[var(--blue-navy-text)]">
                          {addon.name}
                        </p>
                        <p className="pond-meta mt-0.5 text-[var(--text-muted)]">
                          {addon.description}
                        </p>
                      </div>
                      <span
                        className={`pond-chip pond-meta shrink-0 px-2.5 py-0.5 font-bold ${
                          addon.is_effectively_active
                            ? 'bg-[var(--aqua-soft)] text-[var(--blue-pond)]'
                            : 'border border-[var(--border)] bg-white text-[var(--text-muted)]'
                        }`}
                      >
                        {addon.is_effectively_active ? 'Aktif' : 'Belum Aktif'}
                      </span>
                    </div>
                    {addon.addon_code === 'multi_branch' && addon.is_effectively_active && (
                      <p className="pond-meta font-bold text-[var(--blue-deep)]">
                        Batas cabang Add-On: Maks {addon.max_branches} cabang
                      </p>
                    )}
                    {addon.expires_at && (
                      <p className="pond-meta text-[var(--text-muted)]">
                        Berlaku hingga: {formatTanggalId(addon.expires_at)}
                      </p>
                    )}
                  </article>
                ))}
              </div>
            </section>
          )}
        </div>
      )}
    </AppShell>
  )
}
