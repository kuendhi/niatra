import { useEffect, useState } from 'react'
import { AccessGuardNotice } from '../../components/AccessGuardNotice'
import { AppShell } from '../../components/AppShell'
import { CardLoadingSkeleton } from '../../components/CardLoadingSkeleton'
import { SettingsPageHeader } from '../../components/settings/SettingsPageHeader'
import { ApiError, apiRequest } from '../../services/api'
import { useAuth } from '../../stores/authStore'
import {
  getBusinessModeConfig,
  isModuleVisibleForBusinessMode,
} from '../../utils/businessModeConfig'
import { formatRupiah } from '../../utils/formatters'
import { getStaggerStyle } from '../../utils/staggerAnimation'
import type {
  AddonCatalogItem,
  SubscriptionPlanItem,
  TenantAddonsSummary,
} from '../../types/niatra'

const PLAN_LABELS: Record<string, string> = {
  BASIC: 'Paket Basic',
  BISNIS: 'Paket Bisnis',
  TANI_BUDIDAYA: 'Paket Tani & Budidaya (Pro)',
}

export function SettingsAddonsPage() {
  const { user } = useAuth()
  const isOwner = user?.role === 'owner'
  const [summary, setSummary] = useState<TenantAddonsSummary | null>(null)
  const [loading, setLoading] = useState(isOwner)
  const [errorMsg, setErrorMsg] = useState('')
  const [expandedPlanCode, setExpandedPlanCode] = useState<string | null>(null)
  const [showPlannedCatalog, setShowPlannedCatalog] = useState(false)

  useEffect(() => {
    if (!isOwner) return
    void (async () => {
      try {
        const res = await apiRequest<TenantAddonsSummary>('/v1/settings/addons')
        setSummary(res)
      } catch (err) {
        setErrorMsg(err instanceof ApiError ? err.message : 'Gagal memuat paket dan add-on.')
      } finally {
        setLoading(false)
      }
    })()
  }, [isOwner])

  const currentPlanCode = (summary?.current_plan_code || 'BASIC').toUpperCase()
  const businessMode = user?.tenant?.business_mode
  const modeCfg = getBusinessModeConfig(businessMode)
  const plans: SubscriptionPlanItem[] = summary?.available_plans || []
  const catalogAddons: AddonCatalogItem[] = (summary?.catalog_addons || []).filter(
    (c) => c.addon_code === 'core_erp' || isModuleVisibleForBusinessMode(businessMode, c.addon_code),
  )
  const visibleAddons = (summary?.addons || []).filter(
    (a) =>
      a.is_core ||
      (a.is_relevant_for_mode !== false &&
        isModuleVisibleForBusinessMode(businessMode, a.addon_code)),
  )
  const readyCatalog = catalogAddons.filter((c) => c.availability_status === 'tersedia')
  const plannedCatalog = catalogAddons.filter((c) => c.availability_status === 'rencana_addon')

  return (
    <AppShell title="Paket & Add-On" subtitle="Info Paket Usaha & Fitur Tambahan">
      <div className="flex flex-col gap-[8px] lg:gap-4">
        <SettingsPageHeader
          title="Paket & Add-On"
          subtitle="Rincian paket usaha Anda serta fitur tambahan yang tersedia & direncanakan."
        />

        {!isOwner ? (
          <AccessGuardNotice
            badgeText="Khusus Pemilik Usaha"
            title="Akses Paket & Add-On Terbatas"
            message="Halaman rincian paket dan add-on usaha hanya dapat dibuka oleh akun Pemilik (Owner)."
          />
        ) : loading ? (
          <CardLoadingSkeleton variant="list" rows={4} label="Menyiapkan info paket..." />
        ) : errorMsg ? (
          <div className="rounded-[14px] border border-[var(--danger)]/35 bg-[var(--danger-bg)] p-3 text-[13px] font-semibold text-[var(--danger)]">
            {errorMsg}
          </div>
        ) : (
        <div className="space-y-4">
          {/* Status Paket Aktif */}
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
                Maks. {summary?.effective_max_branches ?? 1} Cabang
              </span>
            </div>
            <p className="mt-1.5 text-[12.5px] leading-relaxed text-[var(--blue-navy-text)]">
              Semua paket otomatis membawa fitur dasar (Kasir POS, Gudang, Kuitansi, Piutang, dan
              Pembukuan SAK). Hubungi admin Niatra jika ingin pindah paket atau tambah add-on.
            </p>
          </div>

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
                                isModuleVisibleForBusinessMode(businessMode, feat.addon_code),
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
                                  {isReady ? 'Tersedia' : 'Segera Hadir'}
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

          {/* Status Modul Aktif di Akun Anda */}
          <section className="space-y-2">
            <h2 className="text-[14px] font-extrabold text-[var(--blue-navy-text)]">
              Status Modul Aktif Saat Ini
            </h2>
            {visibleAddons.map((addon, idx) => (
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
                </div>
                <span
                  className={`shrink-0 self-start rounded-full px-3 py-1 text-[11.5px] font-bold sm:self-auto ${
                    addon.is_effectively_active
                      ? 'bg-[var(--blue-pond)] text-white'
                      : 'border border-[var(--border)] bg-white text-[var(--text-muted)]'
                  }`}
                >
                  {addon.is_effectively_active ? 'Aktif' : 'Belum Aktif'}
                </span>
              </div>
            ))}
          </section>

          {/* Katalog Add-On Lengkap (Tersedia + Rencana) */}
          {catalogAddons.length > 0 && (
            <section className="space-y-2.5">
              <h2 className="text-[14px] font-extrabold text-[var(--blue-navy-text)]">
                Katalog Fitur &amp; Add-On Niatra
              </h2>

              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {readyCatalog.map((item) => (
                  <div
                    key={item.addon_code}
                    className="rounded-[14px] border border-[var(--border)] bg-white p-3"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <p className="text-[13px] font-extrabold text-[var(--blue-navy-text)]">
                        {item.name}
                      </p>
                      <span className="shrink-0 rounded-full bg-[var(--aqua-soft)] px-2 py-0.5 text-[10.5px] font-bold text-[var(--blue-deep)]">
                        Tersedia
                      </span>
                    </div>
                    <p className="mt-1 text-[12px] text-[var(--text-muted)]">{item.summary}</p>
                    <p className="mt-1.5 text-[12px] font-bold text-[var(--blue-pond)]">
                      {Number(item.monthly_price) > 0
                        ? `${formatRupiah(item.monthly_price)} / bln`
                        : 'Sudah termasuk di Paket Utama'}
                    </p>
                  </div>
                ))}
              </div>

              {plannedCatalog.length > 0 && (
                <div className="rounded-[14px] border border-[var(--border)] bg-[var(--blue-water-bg-2)] p-3">
                  <button
                    type="button"
                    onClick={() => setShowPlannedCatalog((prev) => !prev)}
                    className="anim-bounce-btn flex min-h-[44px] w-full items-center justify-between gap-2 text-left text-[13px] font-extrabold text-[var(--blue-deep)]"
                  >
                    <span>
                      Rencana Add-On Pengembangan ({plannedCatalog.length} Modul Baru)
                    </span>
                    <span className="rounded-full bg-white px-2.5 py-0.5 text-[11px] font-bold">
                      {showPlannedCatalog ? 'Tutup' : 'Lihat Daftar'}
                    </span>
                  </button>

                  {showPlannedCatalog && (
                    <div className="anim-panel-enter mt-2.5 grid grid-cols-1 gap-2 border-t border-[var(--border)] pt-2.5 sm:grid-cols-2">
                      {plannedCatalog.map((item) => (
                        <div
                          key={item.addon_code}
                          className="rounded-[12px] border border-[var(--border)] bg-white p-2.5"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <p className="text-[12.5px] font-extrabold text-[var(--blue-navy-text)]">
                              {item.name}
                            </p>
                            <span className="shrink-0 rounded-full bg-[var(--aqua-soft)] px-2 py-0.5 text-[10.5px] font-bold text-[var(--blue-deep)]">
                              Segera Hadir
                            </span>
                          </div>
                          <p className="mt-1 text-[12px] text-[var(--text-muted)]">{item.summary}</p>
                          <p className="mt-1 text-[11.5px] font-bold text-[var(--blue-pond)]">
                            Estimasi {formatRupiah(item.monthly_price)} / bln
                          </p>
                        </div>
                      ))}
                    </div>
                  )}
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
