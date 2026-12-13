import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { AppShell } from '../components/AppShell'
import { BottomSheetModal } from '../components/BottomSheetModal'
import { CardLoadingSkeleton } from '../components/CardLoadingSkeleton'
import { SuperAdminActivityLogPanel } from '../components/SuperAdminActivityLogPanel'
import { ApiError, apiRequest } from '../services/api'
import {
  BUSINESS_MODE_OPTIONS,
  getBusinessModeConfig,
  isModuleVisibleForBusinessMode,
  type BusinessMode,
} from '../utils/businessModeConfig'
import { formatRupiah } from '../utils/formatters'
import { getStaggerStyle } from '../utils/staggerAnimation'
import { useAuth } from '../stores/authStore'
import type {
  PackagesCatalogResponse,
  SuperAdminTenant,
  TenantAddonsSummary,
} from '../types/niatra'

export function SuperAdminPage() {
  const { user } = useAuth()

  const [tenants, setTenants] = useState<SuperAdminTenant[]>([])
  const [loading, setLoading] = useState(true)
  const [showCreateModal, setShowCreateModal] = useState(false)
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null)
  const [submitting, setSubmitting] = useState(false)

  // Form Buat Vendor Baru
  const [farmName, setFarmName] = useState('')
  const [city, setCity] = useState('')
  const [phoneWa, setPhoneWa] = useState('')
  const [mainBranchName, setMainBranchName] = useState('Cabang Utama')
  const [ownerName, setOwnerName] = useState('')
  const [ownerIdentifier, setOwnerIdentifier] = useState('')
  const [ownerPassword, setOwnerPassword] = useState('')
  const [subscriptionPlan, setSubscriptionPlan] = useState('BASIC')
  const [businessMode, setBusinessMode] = useState<BusinessMode>('koi_farm')
  const [durationDays, setDurationDays] = useState('30')
  const [maxBranches, setMaxBranches] = useState('1')
  const [updatingModeId, setUpdatingModeId] = useState<string | null>(null)

  // State Reset Sandi Bottom-Sheet
  const [resetTarget, setResetTarget] = useState<SuperAdminTenant | null>(null)
  const [newOwnerPassword, setNewOwnerPassword] = useState('')

  // State Paket & Add-On Bottom-Sheet
  const [addonTarget, setAddonTarget] = useState<SuperAdminTenant | null>(null)
  const [addonLoading, setAddonLoading] = useState(false)
  const [addonFlags, setAddonFlags] = useState<Record<string, boolean>>({})
  const [addonMaxBranches, setAddonMaxBranches] = useState('1')
  const [addonItems, setAddonItems] = useState<TenantAddonsSummary['addons']>([])
  const [addonSelectedPlan, setAddonSelectedPlan] = useState('BASIC')
  const [packagesCatalog, setPackagesCatalog] = useState<PackagesCatalogResponse | null>(null)
  const [showPackagesPanel, setShowPackagesPanel] = useState(false)

  const loadTenants = useCallback(async () => {
    setLoading(true)
    try {
      const [list, catalog] = await Promise.all([
        apiRequest<SuperAdminTenant[]>('/superadmin/tenants'),
        apiRequest<PackagesCatalogResponse>('/superadmin/packages').catch(() => null),
      ])
      setTenants(list)
      if (catalog) {
        setPackagesCatalog(catalog)
      }
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : 'Gagal memuat daftar vendor.'
      setFeedback({ type: 'err', text: msg })
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void loadTenants()
  }, [loadTenants])

  const summary = useMemo(() => {
    const total = tenants.length
    const active = tenants.filter(
      (t) => t.is_active && t.subscription_status === 'AKTIF' && t.days_remaining > 0,
    ).length
    const warningOrStopped = tenants.filter(
      (t) => !t.is_active || t.subscription_status !== 'AKTIF' || t.days_remaining <= 7,
    ).length
    const marketplaceOn = tenants.filter((t) => t.is_public_marketplace).length
    return { total, active, warningOrStopped, marketplaceOn }
  }, [tenants])

  async function handleCreateVendor(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (submitting) return
    setSubmitting(true)
    setFeedback(null)

    try {
      await apiRequest<SuperAdminTenant>('/superadmin/tenants', {
        method: 'POST',
        body: JSON.stringify({
          farm_name: farmName,
          city: city || null,
          phone_wa: phoneWa || null,
          main_branch_name: mainBranchName,
          owner_name: ownerName,
          owner_identifier: ownerIdentifier,
          owner_pin: ownerPassword,
          subscription_plan: subscriptionPlan,
          business_mode: businessMode,
          duration_days: Number(durationDays) || 30,
          max_branches: Number(maxBranches) || 1,
        }),
      })
      setFeedback({ type: 'ok', text: `Vendor "${farmName}" berhasil dibuat.` })
      setFarmName('')
      setCity('')
      setPhoneWa('')
      setMainBranchName('Cabang Utama')
      setOwnerName('')
      setOwnerIdentifier('')
      setOwnerPassword('')
      setBusinessMode('koi_farm')
      setDurationDays('30')
      setMaxBranches('1')
      setShowCreateModal(false)
      await loadTenants()
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : 'Gagal membuat vendor.'
      setFeedback({ type: 'err', text: msg })
    } finally {
      setSubmitting(false)
    }
  }

  async function handleExtend30Days(tenant: SuperAdminTenant) {
    setFeedback(null)
    try {
      await apiRequest<SuperAdminTenant>(`/superadmin/tenants/${tenant.public_id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          extend_days: 30,
          subscription_status: 'AKTIF',
          is_active: true,
        }),
      })
      setFeedback({ type: 'ok', text: `Masa sewa "${tenant.name}" diperpanjang +30 hari.` })
      await loadTenants()
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : 'Gagal memperpanjang sewa.'
      setFeedback({ type: 'err', text: msg })
    }
  }

  async function handleToggleSuspend(tenant: SuperAdminTenant) {
    setFeedback(null)
    const willSuspend = tenant.subscription_status === 'AKTIF' && tenant.is_active
    try {
      await apiRequest<SuperAdminTenant>(`/superadmin/tenants/${tenant.public_id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          subscription_status: willSuspend ? 'SUSPENDED' : 'AKTIF',
          is_active: !willSuspend,
        }),
      })
      setFeedback({
        type: 'ok',
        text: willSuspend
          ? `Akun "${tenant.name}" berhasil di-suspend.`
          : `Akun "${tenant.name}" diaktifkan kembali.`,
      })
      await loadTenants()
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : 'Gagal mengubah status vendor.'
      setFeedback({ type: 'err', text: msg })
    }
  }

  async function handleResetPassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!resetTarget || submitting) return
    setSubmitting(true)
    setFeedback(null)
    try {
      await apiRequest<{ status: string; message: string }>(
        `/superadmin/tenants/${resetTarget.public_id}/reset-owner-password`,
        {
          method: 'POST',
          body: JSON.stringify({ new_pin: newOwnerPassword }),
        },
      )
      setFeedback({ type: 'ok', text: `PIN 6 angka owner "${resetTarget.name}" berhasil direset.` })
      setResetTarget(null)
      setNewOwnerPassword('')
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : 'Gagal mereset PIN.'
      setFeedback({ type: 'err', text: msg })
    } finally {
      setSubmitting(false)
    }
  }

  async function openAddonManager(tenant: SuperAdminTenant) {
    setAddonTarget(tenant)
    setAddonLoading(true)
    setFeedback(null)
    try {
      const summaryData = await apiRequest<TenantAddonsSummary>(
        `/v1/settings/addons?tenant_id=${encodeURIComponent(tenant.public_id)}`,
      )
      setAddonItems(summaryData.addons)
      setAddonSelectedPlan(summaryData.current_plan_code || tenant.subscription_plan || 'BASIC')
      const map: Record<string, boolean> = {}
      summaryData.addons.forEach((a) => {
        map[a.addon_code] = a.is_enabled
      })
      setAddonFlags(map)
      setAddonMaxBranches(String(summaryData.effective_max_branches || tenant.max_branches || 1))
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof ApiError ? err.message : 'Gagal memuat paket add-on vendor.',
      })
      setAddonTarget(null)
    } finally {
      setAddonLoading(false)
    }
  }

  async function handleSaveAddons(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!addonTarget || submitting) return
    setSubmitting(true)
    setFeedback(null)
    try {
      const maxB = Math.max(1, Number(addonMaxBranches || 1))
      await apiRequest<TenantAddonsSummary>(
        `/v1/superadmin/tenants/${addonTarget.public_id}/addons`,
        {
          method: 'PUT',
          body: JSON.stringify({
            addons: addonItems.map((item) => {
              const modeRelevant =
                item.is_relevant_for_mode ??
                isModuleVisibleForBusinessMode(addonTarget.business_mode, item.addon_code)
              return {
                addon_code: item.addon_code,
                is_enabled: item.is_core
                  ? true
                  : modeRelevant && Boolean(addonFlags[item.addon_code]),
                max_branches: item.addon_code === 'multi_branch' ? maxB : item.max_branches,
              }
            }),
          }),
        },
      )
      setFeedback({
        type: 'ok',
        text: `Paket & Add-On "${addonTarget.name}" berhasil diperbarui.`,
      })
      setAddonTarget(null)
      await loadTenants()
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof ApiError ? err.message : 'Gagal memperbarui add-on vendor.',
      })
    } finally {
      setSubmitting(false)
    }
  }

  async function handleApplyPackage() {
    if (!addonTarget || submitting) return
    setSubmitting(true)
    setFeedback(null)
    try {
      const updated = await apiRequest<TenantAddonsSummary>(
        `/superadmin/tenants/${addonTarget.public_id}/apply-package`,
        {
          method: 'POST',
          body: JSON.stringify({
            plan_code: addonSelectedPlan,
          }),
        },
      )
      setAddonItems(updated.addons)
      const map: Record<string, boolean> = {}
      updated.addons.forEach((a) => {
        map[a.addon_code] = a.is_enabled
      })
      setAddonFlags(map)
      setAddonMaxBranches(String(updated.effective_max_branches || 1))
      setAddonSelectedPlan(updated.current_plan_code || addonSelectedPlan)
      setFeedback({
        type: 'ok',
        text: `Paket "${addonSelectedPlan}" berhasil diterapkan ke "${addonTarget.name}".`,
      })
      await loadTenants()
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof ApiError ? err.message : 'Gagal menerapkan paket default.',
      })
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <AppShell title="Panel Super Admin" subtitle={user?.full_name || 'Pemilik SaaS Niatra'}>
      <div className="flex flex-col gap-[8px] lg:gap-4">
        <section className="pond-hero anim-panel-enter rounded-[16px] p-3 shadow-[var(--shadow-card)] lg:flex lg:items-center lg:justify-between lg:rounded-[20px] lg:p-5">
          <div>
            <p className="pond-meta font-bold uppercase tracking-wider text-[var(--aqua-soft)]">
              Kontrol Vendor &amp; Masa Sewa SaaS
            </p>
            <h1 className="pond-h1 mt-0.5 text-white">Manajemen Farm Koi Niatra</h1>
          </div>
          <div className="mt-2.5 grid grid-cols-2 gap-2 lg:mt-0 lg:flex lg:shrink-0 lg:items-center">
            <Link
              to="/superadmin/addon-orders"
              data-testid="superadmin-addon-orders-link"
              className="anim-bounce-btn flex min-h-[44px] items-center justify-center rounded-[14px] border border-white/40 bg-white/15 px-3.5 py-2 text-[12px] font-extrabold text-white hover:bg-white/25 lg:text-[13px]"
            >
              ACC Add-On
            </Link>
            <Link
              to="/superadmin/due-monitoring"
              data-testid="superadmin-due-monitoring-link"
              className="anim-bounce-btn flex min-h-[44px] items-center justify-center rounded-[14px] border border-white/40 bg-white/15 px-3.5 py-2 text-[12px] font-extrabold text-white hover:bg-white/25 lg:text-[13px]"
            >
              Jatuh Tempo
            </Link>
            <Link
              to="/superadmin/mode-addons"
              data-testid="superadmin-mode-addons-link"
              className="anim-bounce-btn flex min-h-[44px] items-center justify-center rounded-[14px] border border-white/40 bg-white/15 px-3.5 py-2 text-[12px] font-extrabold text-white hover:bg-white/25 lg:text-[13px]"
            >
              Mode &amp; Add-On
            </Link>
            <Link
              to="/superadmin/packages"
              data-testid="superadmin-manage-packages-link"
              className="anim-bounce-btn flex min-h-[44px] items-center justify-center rounded-[14px] border border-white/40 bg-white/15 px-3.5 py-2 text-[12px] font-extrabold text-white hover:bg-white/25 lg:text-[13px]"
            >
              Kelola Paket &amp; Fitur
            </Link>
            <Link
              to="/superadmin/vendor-ai"
              data-testid="superadmin-vendor-ai-link"
              className="anim-bounce-btn flex min-h-[44px] items-center justify-center rounded-[14px] border border-white/40 bg-white/15 px-3.5 py-2 text-[12px] font-extrabold text-white hover:bg-white/25 lg:text-[13px]"
            >
              API AI Vendor
            </Link>
            <button
              type="button"
              onClick={() => setShowCreateModal(true)}
              className="anim-bounce-btn flex min-h-[44px] w-full items-center justify-center rounded-[14px] bg-[var(--white)] px-4 py-2 text-[12px] font-extrabold text-[var(--blue-pond)] shadow-sm hover:bg-[var(--aqua-soft)] lg:w-auto lg:text-[14px]"
            >
              + Tambah Vendor Baru
            </button>
          </div>
        </section>

        {/* Grid Statistik 2 Kolom Rapat di HP (gap 6px), 4 Kolom di PC */}
        <section className="anim-stagger-group grid grid-cols-2 gap-[6px] lg:grid-cols-4 lg:gap-4">
          <div className="pond-card anim-stagger-item p-2.5 lg:p-4">
            <p className="pond-meta font-semibold text-[var(--text-muted)]">Total Vendor</p>
            <p className="pond-h1 mt-0.5 text-[var(--blue-navy-text)]">{summary.total}</p>
          </div>
          <div className="pond-card anim-stagger-item p-2.5 lg:p-4">
            <p className="pond-meta font-semibold text-[var(--blue-pond)]">Sewa Aktif</p>
            <p className="pond-h1 mt-0.5 text-[var(--blue-pond)]">{summary.active}</p>
          </div>
          <div className="pond-card anim-stagger-item p-2.5 lg:p-4">
            <p className="pond-meta font-semibold text-[var(--danger)]">Hampir / Habis</p>
            <p className="pond-h1 mt-0.5 text-[var(--danger)]">{summary.warningOrStopped}</p>
          </div>
          <div className="pond-card anim-stagger-item p-2.5 lg:p-4">
            <p className="pond-meta font-semibold text-[var(--text-muted)]">Marketplace ON</p>
            <p className="pond-h1 mt-0.5 text-[var(--blue-deep)]">{summary.marketplaceOn}</p>
          </div>
        </section>

        {/* Ringkasan Paket Default & Katalog Add-On (Collapsible) */}
        {packagesCatalog && (
          <section className="pond-card p-2.5 lg:p-4">
            <button
              type="button"
              onClick={() => setShowPackagesPanel((prev) => !prev)}
              className="anim-bounce-btn flex min-h-[44px] w-full items-center justify-between gap-2 text-left"
            >
              <div className="min-w-0">
                <p className="text-[13.5px] font-extrabold text-[var(--blue-navy-text)]">
                  Paket Default ({packagesCatalog.plans.length}) &amp; Katalog Add-On ({packagesCatalog.catalog_addons.length})
                </p>
                <p className="pond-meta text-[var(--text-muted)]">
                  Basic, Bisnis, Tani &amp; Budidaya — cek rincian fitur tersedia &amp; rencana add-on
                </p>
              </div>
              <span className="shrink-0 rounded-full bg-[var(--aqua-soft)] px-3 py-1 text-[11.5px] font-bold text-[var(--blue-deep)]">
                {showPackagesPanel ? 'Tutup' : 'Lihat Detail'}
              </span>
            </button>

            {showPackagesPanel && (
              <div className="anim-panel-enter mt-3 space-y-3 border-t border-[var(--border)] pt-3">
                <div className="grid grid-cols-1 gap-2 lg:grid-cols-3">
                  {packagesCatalog.plans.map((plan) => {
                    const readyCount = plan.features.filter(
                      (f) => f.availability_status === 'tersedia',
                    ).length
                    const plannedCount = plan.features.filter(
                      (f) => f.availability_status === 'rencana_addon',
                    ).length
                    return (
                      <div
                        key={plan.plan_code}
                        className="rounded-[12px] border border-[var(--border)] bg-[var(--blue-water-bg-2)] p-2.5"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <p className="text-[13px] font-extrabold text-[var(--blue-navy-text)]">
                            {plan.name}
                          </p>
                          <span className="rounded-full bg-white px-2 py-0.5 text-[10.5px] font-bold text-[var(--blue-pond)]">
                            {plan.plan_code}
                          </span>
                        </div>
                        <p className="mt-1 text-[14px] font-extrabold text-[var(--blue-pond)]">
                          {formatRupiah(plan.monthly_price)}/bln · {plan.default_max_branches} cabang
                        </p>
                        <p className="mt-1 text-[11.5px] text-[var(--text-muted)]">
                          {readyCount} fitur aktif · {plannedCount} rencana add-on
                        </p>
                      </div>
                    )
                  })}
                </div>

                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
                  {packagesCatalog.catalog_addons.map((item) => (
                    <div
                      key={item.addon_code}
                      className="flex items-start justify-between gap-2 rounded-[10px] border border-[var(--border)] bg-white p-2 text-[11.5px]"
                    >
                      <div className="min-w-0">
                        <p className="font-bold text-[var(--blue-navy-text)]">{item.name}</p>
                        <p className="text-[11px] text-[var(--text-muted)]">
                          {Number(item.monthly_price) > 0
                            ? `${formatRupiah(item.monthly_price)}/bln`
                            : 'Termasuk Core'}
                        </p>
                      </div>
                      <span
                        className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold ${
                          item.availability_status === 'tersedia'
                            ? 'bg-[var(--aqua-soft)] text-[var(--blue-deep)]'
                            : 'bg-[var(--blue-water-bg-2)] text-[var(--text-muted)]'
                        }`}
                      >
                        {item.availability_status === 'tersedia' ? 'Tersedia' : 'Rencana'}
                      </span>
                    </div>
                  ))}
                </div>
                <div className="flex justify-end pt-1">
                  <Link
                    to="/superadmin/packages"
                    className="pond-btn-primary inline-flex min-h-[44px] items-center justify-center px-4 text-[12.5px]"
                  >
                    Buka Halaman Kelola Paket &amp; Fitur/Add-On &rarr;
                  </Link>
                </div>
              </div>
            )}
          </section>
        )}

        {feedback && (
          <div
            role="status"
            aria-live="polite"
            className={`pond-body rounded-[14px] border p-2.5 font-semibold lg:p-3.5 ${
              feedback.type === 'ok'
                ? 'border-[var(--blue-pond)]/30 bg-[var(--aqua-soft)] text-[var(--blue-deep)]'
                : 'border-[var(--danger)]/35 bg-[var(--danger-bg)] text-[var(--danger)]'
            }`}
          >
            {feedback.text}
          </div>
        )}

        <section className="flex flex-col gap-[6px] lg:gap-3">
          <h2 className="pond-h2 text-[var(--blue-navy-text)]">Daftar Vendor / Farm Koi</h2>
          {loading ? (
            <div className="grid grid-cols-1 gap-[6px] lg:grid-cols-2 lg:gap-4">
              <CardLoadingSkeleton variant="list" rows={3} label="Menyiapkan daftar vendor..." />
              <CardLoadingSkeleton variant="list" rows={3} label="Menyiapkan status langganan..." />
            </div>
          ) : tenants.length === 0 ? (
            <div className="pond-card pond-body p-3 text-[var(--text-muted)]">
              Belum ada vendor terdaftar.
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-[6px] lg:grid-cols-2 lg:gap-4">
              {tenants.map((tenant, idx) => {
                const isHealthy =
                  tenant.is_active &&
                  tenant.subscription_status === 'AKTIF' &&
                  tenant.days_remaining > 0
                return (
                  <article
                    key={tenant.public_id}
                    style={getStaggerStyle(idx)}
                    className="pond-card anim-stagger-card p-2.5 lg:p-4"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <h3 className="pond-h2 truncate text-[var(--blue-navy-text)]">
                          {tenant.name}
                        </h3>
                        <p className="pond-meta truncate text-[var(--text-muted)]">
                          Owner: {tenant.owner_name || '-'} ({tenant.owner_identifier || '-'})
                        </p>
                      </div>
                      <div className="flex shrink-0 flex-col items-end gap-1">
                        <span
                          className={`pond-chip pond-meta px-2 py-0.5 font-bold ${
                            isHealthy
                              ? 'bg-[var(--aqua-soft)] text-[var(--blue-pond)]'
                              : 'bg-[var(--danger-bg)] text-[var(--danger)]'
                          }`}
                        >
                          {tenant.subscription_status}
                          {!tenant.is_active ? ' (Off)' : ''}
                        </span>
                        <span className="pond-chip pond-meta bg-[#EFF8FD] px-2 py-0.5 font-bold text-[#063A5E]">
                          {getBusinessModeConfig(tenant.business_mode).label}
                        </span>
                      </div>
                    </div>

                    <div className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-[12px] border border-[var(--border)] bg-[#F7FBFE] px-2.5 py-2">
                      <label
                        htmlFor={`mode-${tenant.public_id}`}
                        className="text-[11.5px] font-bold text-[#063A5E]"
                      >
                        Mode Usaha:
                      </label>
                      <select
                        id={`mode-${tenant.public_id}`}
                        data-testid={`superadmin-business-mode-${tenant.public_id}`}
                        disabled={updatingModeId === tenant.public_id}
                        value={getBusinessModeConfig(tenant.business_mode).mode}
                        onChange={async (e) => {
                          const nextMode = e.target.value as BusinessMode
                          setUpdatingModeId(tenant.public_id)
                          setFeedback(null)
                          try {
                            const updated = await apiRequest<SuperAdminTenant>(
                              `/superadmin/tenants/${tenant.public_id}/business-mode`,
                              {
                                method: 'PUT',
                                body: JSON.stringify({ business_mode: nextMode }),
                              },
                            )
                            setTenants((prev) =>
                              prev.map((row) =>
                                row.public_id === updated.public_id ? updated : row,
                              ),
                            )
                            setFeedback({
                              type: 'ok',
                              text: `Mode usaha "${tenant.name}" diubah ke ${getBusinessModeConfig(nextMode).label} dan add-on otomatis disinkronkan.`,
                            })
                          } catch (err) {
                            setFeedback({
                              type: 'err',
                              text:
                                err instanceof ApiError
                                  ? err.message
                                  : 'Gagal memperbarui mode usaha vendor.',
                            })
                          } finally {
                            setUpdatingModeId(null)
                          }
                        }}
                        className="pond-input min-h-[44px] min-w-[170px] flex-1 px-2.5 text-[12.5px] font-bold text-[#063A5E] disabled:opacity-60 sm:flex-initial"
                      >
                        {BUSINESS_MODE_OPTIONS.map((opt) => (
                          <option key={opt.mode} value={opt.mode}>
                            {opt.label}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="mt-2 grid grid-cols-3 gap-1 rounded-[12px] bg-[var(--blue-water-bg-2)] p-2 text-center">
                      <div>
                        <p className="pond-meta text-[var(--text-muted)]">Paket</p>
                        <p className="pond-body font-extrabold text-[var(--blue-navy-text)]">
                          {tenant.subscription_plan}
                        </p>
                      </div>
                      <div>
                        <p className="pond-meta text-[var(--text-muted)]">Cabang</p>
                        <p className="pond-body font-extrabold text-[var(--blue-navy-text)]">
                          {tenant.branch_count}/{tenant.max_branches}
                        </p>
                      </div>
                      <div>
                        <p className="pond-meta text-[var(--text-muted)]">Sisa Sewa</p>
                        <p
                          className={`pond-body font-extrabold ${
                            tenant.days_remaining <= 7
                              ? 'text-[var(--warning)]'
                              : 'text-[var(--blue-pond)]'
                          }`}
                        >
                          {tenant.days_remaining} hari
                        </p>
                      </div>
                    </div>

                    <div className="mt-2 grid grid-cols-2 gap-1.5 sm:grid-cols-5">
                      <button
                        type="button"
                        onClick={() => void handleExtend30Days(tenant)}
                        className="pond-btn-primary min-h-[44px] px-2 py-1.5 text-[11px] lg:text-[12.5px]"
                      >
                        +30 Hari
                      </button>
                      <button
                        type="button"
                        onClick={() => void openAddonManager(tenant)}
                        className="min-h-[44px] rounded-[12px] border border-[var(--blue-pond)]/35 bg-[var(--aqua-soft)] px-2 py-1.5 text-[11px] font-bold text-[var(--blue-pond)] hover:brightness-95 lg:text-[12.5px]"
                      >
                        Paket &amp; Add-On
                      </button>
                      <Link
                        to={`/superadmin/vendor-ai?tenant_id=${encodeURIComponent(tenant.public_id)}`}
                        data-testid={`superadmin-vendor-ai-btn-${tenant.public_id}`}
                        className="anim-bounce-btn inline-flex min-h-[44px] items-center justify-center rounded-[12px] border border-[#2EC5E6]/70 bg-[#E6F4FB] px-2 py-1.5 text-[11px] font-extrabold text-[#063A5E] hover:bg-[#D9F0FB] lg:text-[12.5px]"
                      >
                        API AI
                      </Link>
                      <button
                        type="button"
                        onClick={() => void handleToggleSuspend(tenant)}
                        className={`min-h-[44px] rounded-[12px] px-2 py-1.5 text-[11px] font-bold lg:text-[12.5px] ${
                          tenant.subscription_status === 'AKTIF' && tenant.is_active
                            ? 'bg-[var(--danger-bg)] text-[var(--danger)] hover:brightness-95'
                            : 'bg-[var(--aqua-soft)] text-[var(--blue-pond)] hover:brightness-95'
                        }`}
                      >
                        {tenant.subscription_status === 'AKTIF' && tenant.is_active
                          ? 'Suspend'
                          : 'Aktifkan'}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setResetTarget(tenant)
                          setNewOwnerPassword('')
                        }}
                        className="pond-btn-secondary col-span-2 min-h-[44px] px-2 py-1.5 text-[11px] sm:col-span-1 lg:text-[12.5px]"
                      >
                        Reset PIN
                      </button>
                    </div>
                  </article>
                )
              })}
            </div>
          )}
        </section>

        {/* Log Aktivitas Per Owner Akun (terbaru paling atas) */}
        <SuperAdminActivityLogPanel tenants={tenants} />
      </div>

      {/* Bottom-Sheet / Modal Tambah Vendor Baru */}
      <BottomSheetModal
        open={showCreateModal}
        title="Buat Akun Farm & Sewa Baru"
        onClose={() => setShowCreateModal(false)}
      >
        <form onSubmit={(e) => void handleCreateVendor(e)} method="POST" className="space-y-3">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="flex flex-col gap-1">
              <label htmlFor="farm_name" className="text-xs font-bold text-[var(--blue-navy-text)]">
                Nama Farm Koi *
              </label>
              <input
                id="farm_name"
                name="farm_name"
                type="text"
                required
                value={farmName}
                onChange={(e) => setFarmName(e.target.value)}
                className="pond-input px-3 py-2"
              />
            </div>
            <div className="flex flex-col gap-1">
              <label htmlFor="city" className="text-xs font-bold text-[var(--blue-navy-text)]">
                Kota
              </label>
              <input
                id="city"
                name="city"
                type="text"
                value={city}
                onChange={(e) => setCity(e.target.value)}
                className="pond-input px-3 py-2"
              />
            </div>
            <div className="flex flex-col gap-1">
              <label htmlFor="phone_wa" className="text-xs font-bold text-[var(--blue-navy-text)]">
                No. WhatsApp
              </label>
              <input
                id="phone_wa"
                name="phone_wa"
                type="tel"
                value={phoneWa}
                onChange={(e) => setPhoneWa(e.target.value)}
                className="pond-input px-3 py-2"
              />
            </div>
            <div className="flex flex-col gap-1">
              <label htmlFor="main_branch_name" className="text-xs font-bold text-[var(--blue-navy-text)]">
                Nama Cabang Utama *
              </label>
              <input
                id="main_branch_name"
                name="main_branch_name"
                type="text"
                required
                value={mainBranchName}
                onChange={(e) => setMainBranchName(e.target.value)}
                className="pond-input px-3 py-2"
              />
            </div>
            <div className="flex flex-col gap-1">
              <label htmlFor="owner_name" className="text-xs font-bold text-[var(--blue-navy-text)]">
                Nama Pemilik (Owner) *
              </label>
              <input
                id="owner_name"
                name="owner_name"
                type="text"
                required
                value={ownerName}
                onChange={(e) => setOwnerName(e.target.value)}
                className="pond-input px-3 py-2"
              />
            </div>
            <div className="flex flex-col gap-1">
              <label htmlFor="owner_identifier" className="text-xs font-bold text-[var(--blue-navy-text)]">
                Email / HP Login Owner *
              </label>
              <input
                id="owner_identifier"
                name="owner_identifier"
                type="text"
                required
                autoCorrect="off"
                autoCapitalize="none"
                spellCheck={false}
                value={ownerIdentifier}
                onChange={(e) => setOwnerIdentifier(e.target.value)}
                className="pond-input px-3 py-2"
              />
            </div>
            <div className="flex flex-col gap-1">
              <label htmlFor="owner_password" className="text-xs font-bold text-[var(--blue-navy-text)]">
                PIN Owner Awal (6 Angka) *
              </label>
              <input
                id="owner_password"
                name="owner_pin"
                type="password"
                inputMode="numeric"
                pattern="\d{6}"
                maxLength={6}
                required
                autoComplete="new-password"
                value={ownerPassword}
                onChange={(e) => setOwnerPassword(e.target.value.replace(/\D/g, '').slice(0, 6))}
                placeholder="Contoh: 123456"
                className="pond-input px-3 py-2 text-[15px] font-bold tracking-[0.2em]"
              />
            </div>
            <div className="flex flex-col gap-1">
              <label htmlFor="subscription_plan" className="text-xs font-bold text-[var(--blue-navy-text)]">
                Paket Default *
              </label>
              <select
                id="subscription_plan"
                name="subscription_plan"
                required
                value={subscriptionPlan}
                onChange={(e) => {
                  const nextCode = e.target.value
                  setSubscriptionPlan(nextCode)
                  const matched = packagesCatalog?.plans.find((p) => p.plan_code === nextCode)
                  if (matched) {
                    setMaxBranches(String(matched.default_max_branches))
                  } else if (nextCode === 'BISNIS') {
                    setMaxBranches('3')
                  } else if (nextCode === 'TANI_BUDIDAYA') {
                    setMaxBranches('5')
                  } else {
                    setMaxBranches('1')
                  }
                }}
                className="pond-input min-h-[44px] px-3 py-2"
              >
                {(packagesCatalog?.plans &&
                packagesCatalog.plans.some((p) => p.is_active !== false)
                  ? packagesCatalog.plans.filter((p) => p.is_active !== false)
                  : [
                      { plan_code: 'BASIC', name: 'Paket Basic (1 Cabang)' },
                      { plan_code: 'BISNIS', name: 'Paket Bisnis (3 Cabang)' },
                      { plan_code: 'TANI_BUDIDAYA', name: 'Paket Tani & Budidaya (5 Cabang)' },
                    ]
                ).map((plan) => (
                  <option key={plan.plan_code} value={plan.plan_code}>
                    {plan.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="flex flex-col gap-1">
              <label htmlFor="business_mode" className="text-xs font-bold text-[var(--blue-navy-text)]">
                Mode Usaha Vendor *
              </label>
              <select
                id="business_mode"
                name="business_mode"
                value={businessMode}
                onChange={(e) => setBusinessMode(e.target.value as BusinessMode)}
                className="pond-input min-h-[44px] px-3 py-2"
              >
                {BUSINESS_MODE_OPTIONS.map((opt) => (
                  <option key={opt.mode} value={opt.mode}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
            <div className="flex flex-col gap-1">
              <label htmlFor="duration_days" className="text-xs font-bold text-[var(--blue-navy-text)]">
                Durasi Sewa (Hari) *
              </label>
              <input
                id="duration_days"
                name="duration_days"
                type="number"
                min={1}
                max={3650}
                required
                value={durationDays}
                onChange={(e) => setDurationDays(e.target.value)}
                className="pond-input px-3 py-2"
              />
            </div>
            <div className="flex flex-col gap-1">
              <label htmlFor="max_branches" className="text-xs font-bold text-[var(--blue-navy-text)]">
                Maksimal Cabang *
              </label>
              <input
                id="max_branches"
                name="max_branches"
                type="number"
                min={1}
                max={100}
                required
                value={maxBranches}
                onChange={(e) => setMaxBranches(e.target.value)}
                className="pond-input px-3 py-2"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="pond-btn-primary flex w-full items-center justify-center px-5 py-3 text-base disabled:opacity-60"
          >
            {submitting ? 'Menyimpan...' : 'Simpan Vendor Baru'}
          </button>
        </form>
      </BottomSheetModal>

      {/* Bottom-Sheet / Modal Reset PIN Owner */}
      <BottomSheetModal
        open={Boolean(resetTarget)}
        title={`Reset PIN — ${resetTarget?.name || ''}`}
        onClose={() => setResetTarget(null)}
      >
        <form onSubmit={(e) => void handleResetPassword(e)} method="POST" className="space-y-4">
          <div className="flex flex-col gap-1">
            <label htmlFor="reset-owner-pass" className="text-sm font-bold text-[var(--blue-navy-text)]">
              PIN Baru Owner (6 Angka) *
            </label>
            <input
              id="reset-owner-pass"
              name="new_pin"
              type="password"
              inputMode="numeric"
              pattern="\d{6}"
              maxLength={6}
              required
              autoComplete="new-password"
              value={newOwnerPassword}
              onChange={(e) => setNewOwnerPassword(e.target.value.replace(/\D/g, '').slice(0, 6))}
              placeholder="Contoh: 123456"
              className="pond-input w-full px-3.5 py-2.5 text-[16px] font-bold tracking-[0.25em]"
            />
          </div>
          <button
            type="submit"
            disabled={submitting}
            className="pond-btn-primary flex w-full items-center justify-center px-5 py-3 text-base disabled:opacity-60"
          >
            {submitting ? 'Menyimpan...' : 'Simpan PIN Baru'}
          </button>
        </form>
      </BottomSheetModal>

      {/* Bottom-Sheet Kontrol Paket & Add-On Vendor */}
      <BottomSheetModal
        open={Boolean(addonTarget)}
        title={`Paket & Add-On: ${addonTarget?.name || ''}`}
        onClose={() => setAddonTarget(null)}
      >
        {addonLoading ? (
          <CardLoadingSkeleton variant="list" wrapped={false} rows={4} label="Menyiapkan daftar Add-On..." />
        ) : (
          <form onSubmit={(e) => void handleSaveAddons(e)} className="space-y-3">
            {/* Terapkan Cepat Paket Default */}
            <div className="rounded-[12px] border border-[var(--blue-pond)]/25 bg-[var(--aqua-soft)] p-2.5">
              <p className="text-[12px] font-extrabold text-[var(--blue-deep)]">
                Terapkan Paket Default Vendor
              </p>
              <div className="mt-1.5 flex flex-col gap-2 sm:flex-row">
                <select
                  aria-label="Pilih Paket Default Vendor"
                  value={addonSelectedPlan}
                  onChange={(e) => setAddonSelectedPlan(e.target.value)}
                  className="pond-input min-h-[44px] flex-1 bg-white px-3 text-[13px] font-bold"
                >
                  {(packagesCatalog?.plans &&
                  packagesCatalog.plans.some((p) => p.is_active !== false)
                    ? packagesCatalog.plans.filter((p) => p.is_active !== false)
                    : [
                        { plan_code: 'BASIC', name: 'Paket Basic (1 Cabang)' },
                        { plan_code: 'BISNIS', name: 'Paket Bisnis (3 Cabang)' },
                        { plan_code: 'TANI_BUDIDAYA', name: 'Paket Tani & Budidaya (5 Cabang)' },
                      ]
                  ).map((p) => (
                    <option key={p.plan_code} value={p.plan_code}>
                      {p.name}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => void handleApplyPackage()}
                  className="anim-bounce-btn min-h-[44px] shrink-0 rounded-[12px] bg-[var(--blue-pond)] px-4 text-[12.5px] font-extrabold text-white hover:bg-[var(--blue-deep)] disabled:opacity-60"
                >
                  Terapkan Paket
                </button>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 rounded-[12px] border border-[var(--border)] bg-[#EFF8FD] px-3 py-2">
              <span className="text-[12px] font-bold text-[#063A5E]">
                Mode Usaha Aktif: {getBusinessModeConfig(addonTarget?.business_mode).label}
              </span>
              <span className="pond-chip bg-white px-2.5 py-0.5 text-[11px] font-extrabold text-[var(--blue-pond)]">
                Add-On otomatis mengikuti mode usaha
              </span>
            </div>

            <div className="space-y-2">
              {addonItems.map((item) => {
                const modeRelevant =
                  item.is_relevant_for_mode ??
                  isModuleVisibleForBusinessMode(addonTarget?.business_mode, item.addon_code)
                const enabled = item.is_core
                  ? true
                  : modeRelevant && Boolean(addonFlags[item.addon_code])
                return (
                  <div
                    key={item.addon_code}
                    className={`flex items-center justify-between gap-2 rounded-[12px] border p-2.5 ${
                      modeRelevant
                        ? 'border-[var(--border)] bg-[var(--blue-water-bg-2)]'
                        : 'border-slate-200 bg-slate-50 opacity-80'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <p className="text-[13px] font-bold text-[var(--blue-navy-text)]">
                          {item.name}
                        </p>
                        <span
                          className={`rounded-full px-2 py-0.5 text-[10px] font-extrabold ${
                            !modeRelevant
                              ? 'bg-slate-200 text-slate-600'
                              : enabled
                                ? 'bg-emerald-100 text-emerald-800'
                                : 'bg-amber-100 text-amber-800'
                          }`}
                        >
                          {!modeRelevant
                            ? `Nonaktif di Mode ${getBusinessModeConfig(addonTarget?.business_mode).shortBadge}`
                            : enabled
                              ? 'Aktif'
                              : 'Nonaktif'}
                        </span>
                      </div>
                      <p className="pond-meta text-[var(--text-muted)]">{item.description}</p>
                    </div>
                    <input
                      type="checkbox"
                      disabled={item.is_core || !modeRelevant}
                      checked={enabled}
                      onChange={(e) =>
                        setAddonFlags((prev) => ({
                          ...prev,
                          [item.addon_code]: e.target.checked,
                        }))
                      }
                      className="h-5 w-5 shrink-0 accent-[var(--blue-pond)] disabled:cursor-not-allowed"
                    />
                  </div>
                )
              })}
            </div>

            {packagesCatalog &&
              packagesCatalog.catalog_addons.some(
                (a) => a.availability_status === 'rencana_addon',
              ) && (
                <div className="rounded-[12px] border border-[var(--border)] bg-white p-2.5 text-[11.5px] text-[var(--text-muted)]">
                  <p className="font-bold text-[var(--blue-navy-text)]">
                    Rencana Add-On Segera Hadir (Otomatis ikut paket jika rilis):
                  </p>
                  <p className="mt-0.5">
                    {packagesCatalog.catalog_addons
                      .filter((a) => a.availability_status === 'rencana_addon')
                      .map((a) => a.name)
                      .join(' · ')}
                  </p>
                </div>
              )}

            {Boolean(addonFlags.multi_branch) && (
              <div>
                <label
                  htmlFor="addon-max-branches"
                  className="mb-1 block text-[12.5px] font-bold text-[var(--blue-navy-text)]"
                >
                  Batas Kuota Cabang Maksimal
                </label>
                <input
                  id="addon-max-branches"
                  type="number"
                  min={1}
                  max={200}
                  value={addonMaxBranches}
                  onChange={(e) => setAddonMaxBranches(e.target.value)}
                  className="pond-input w-full px-3 text-[14px] font-bold"
                />
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="pond-btn-primary w-full text-[14px] disabled:opacity-60"
            >
              {submitting ? 'Menyimpan...' : 'Simpan Paket & Add-On'}
            </button>
          </form>
        )}
      </BottomSheetModal>
    </AppShell>
  )
}
