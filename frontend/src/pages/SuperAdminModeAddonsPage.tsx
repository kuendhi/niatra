import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { AppShell } from '../components/AppShell'
import { CardLoadingSkeleton } from '../components/CardLoadingSkeleton'
import { RupiahInput } from '../components/RupiahInput'
import { ApiError, apiRequest } from '../services/api'
import {
  assignVendorRentalContract,
  deleteRentalPricingRule,
  fetchRentalPricingCatalog,
  fetchSuperAdminPackagesCatalog,
  fetchVendorRentalContracts,
  previewVendorRentalQuote,
  upsertRentalPricingRule,
} from '../services/superadminPackageService'
import type {
  AddonCatalogItem,
  RentalDurationCode,
  RentalDurationPreset,
  RentalPricingRule,
  RentalQuote,
  RentalScopeType,
  SubscriptionPlanItem,
  SuperAdminBranchItem,
  SuperAdminTenant,
  TenantAddonItem,
  TenantAddonsSummary,
  VendorRentalContract,
} from '../types/niatra'
import {
  BUSINESS_MODE_OPTIONS,
  getBusinessModeConfig,
  isModuleVisibleForBusinessMode,
  type BusinessMode,
} from '../utils/businessModeConfig'
import { formatTanggalId } from '../utils/dateId'
import { formatRupiah } from '../utils/formatters'
import { getStaggerStyle } from '../utils/staggerAnimation'

export function SuperAdminModeAddonsPage() {
  const [tenants, setTenants] = useState<SuperAdminTenant[]>([])
  const [plans, setPlans] = useState<SubscriptionPlanItem[]>([])
  const [catalogAddons, setCatalogAddons] = useState<AddonCatalogItem[]>([])
  const [rentalDurations, setRentalDurations] = useState<RentalDurationPreset[]>([])
  const [rentalRules, setRentalRules] = useState<RentalPricingRule[]>([])
  const [rentalContracts, setRentalContracts] = useState<VendorRentalContract[]>([])
  const [loading, setLoading] = useState(true)
  const [search, setSearch] = useState('')
  const [selectedTenantId, setSelectedTenantId] = useState<string>('')
  const [expandedVendorId, setExpandedVendorId] = useState<string>('')
  const [addonSummary, setAddonSummary] = useState<TenantAddonsSummary | null>(null)
  const [addonLoading, setAddonLoading] = useState(false)
  const [savingKey, setSavingKey] = useState<string | null>(null)
  const [maxBranchesInput, setMaxBranchesInput] = useState('1')
  const [showPlannedAddons, setShowPlannedAddons] = useState(false)
  const [showRentalHistory, setShowRentalHistory] = useState(false)
  const [showPricingRules, setShowPricingRules] = useState(false)
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null)

  // State Paket Sewa & Durasi Fleksibel
  const [rentalPlanCode, setRentalPlanCode] = useState('BASIC')
  const [rentalDurationCode, setRentalDurationCode] = useState<RentalDurationCode>('1_month')
  const [rentalCustomDays, setRentalCustomDays] = useState('45')
  const [rentalBranchId, setRentalBranchId] = useState('')
  const [rentalAddons, setRentalAddons] = useState<string[]>([])
  const [rentalCustomPrice, setRentalCustomPrice] = useState('')
  const [rentalTermsNotes, setRentalTermsNotes] = useState('')
  const [rentalQuote, setRentalQuote] = useState<RentalQuote | null>(null)
  const [quoteLoading, setQuoteLoading] = useState(false)

  // State Form Aturan Variasi Harga per Scope (Mode / Add-On / Outlet / Vendor)
  const [ruleScopeType, setRuleScopeType] = useState<RentalScopeType>('mode')
  const [ruleScopeTarget, setRuleScopeTarget] = useState('koi_farm')
  const [ruleDurationCode, setRuleDurationCode] = useState<RentalDurationCode>('3_months')
  const [ruleDurationDays, setRuleDurationDays] = useState('90')
  const [ruleName, setRuleName] = useState('')
  const [rulePriceAmount, setRulePriceAmount] = useState('0')
  const [ruleTermsNote, setRuleTermsNote] = useState('')

  const loadHubData = useCallback(async () => {
    setLoading(true)
    try {
      const [tenantList, catalog, pricingCat] = await Promise.all([
        apiRequest<SuperAdminTenant[]>('/superadmin/tenants'),
        fetchSuperAdminPackagesCatalog(),
        fetchRentalPricingCatalog(),
      ])
      setTenants(tenantList)
      setPlans(catalog.plans || [])
      setCatalogAddons(catalog.catalog_addons || [])
      setRentalDurations(pricingCat.durations || [])
      setRentalRules(pricingCat.rules || [])
      if (tenantList.length > 0) {
        setSelectedTenantId((prev) =>
          prev && tenantList.some((t) => t.public_id === prev) ? prev : tenantList[0].public_id,
        )
        setExpandedVendorId((prev) =>
          prev && tenantList.some((t) => t.public_id === prev) ? prev : tenantList[0].public_id,
        )
      }
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof ApiError ? err.message : 'Gagal memuat data mode & add-on vendor.',
      })
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void loadHubData()
  }, [loadHubData])

  const loadTenantAddons = useCallback(async (tenantPublicId: string) => {
    if (!tenantPublicId) {
      setAddonSummary(null)
      setRentalContracts([])
      return
    }
    setAddonLoading(true)
    try {
      const [summary, contracts, pricingCat] = await Promise.all([
        apiRequest<TenantAddonsSummary>(
          `/v1/settings/addons?tenant_id=${encodeURIComponent(tenantPublicId)}`,
        ),
        fetchVendorRentalContracts(tenantPublicId),
        fetchRentalPricingCatalog(tenantPublicId),
      ])
      setAddonSummary(summary)
      setRentalContracts(contracts || [])
      setRentalRules(pricingCat.rules || [])
      setRentalDurations(pricingCat.durations || [])
      setMaxBranchesInput(String(summary.effective_max_branches || 1))
      setRentalPlanCode(summary.current_plan_code || 'BASIC')
      setRentalAddons(
        summary.addons
          .filter((a) => !a.is_core && a.is_effectively_active)
          .map((a) => a.addon_code),
      )
      setRentalBranchId('')
      setRentalCustomPrice('')
      setRentalQuote(null)
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof ApiError ? err.message : 'Gagal memuat status add-on vendor.',
      })
    } finally {
      setAddonLoading(false)
    }
  }, [])

  useEffect(() => {
    if (selectedTenantId) {
      void loadTenantAddons(selectedTenantId)
    }
  }, [selectedTenantId, loadTenantAddons])

  const filteredTenants = useMemo(() => {
    const kw = search.trim().toLowerCase()
    if (!kw) return tenants
    return tenants.filter((t) =>
      `${t.name} ${t.city || ''} ${t.owner_name || ''} ${t.subscription_plan}`
        .toLowerCase()
        .includes(kw),
    )
  }, [search, tenants])

  const activeTenant = useMemo(
    () => tenants.find((t) => t.public_id === selectedTenantId) || null,
    [selectedTenantId, tenants],
  )

  const readyCatalogAddons = useMemo(
    () => catalogAddons.filter((c) => c.availability_status === 'tersedia'),
    [catalogAddons],
  )
  const plannedCatalogAddons = useMemo(
    () => catalogAddons.filter((c) => c.availability_status === 'rencana_addon'),
    [catalogAddons],
  )

  async function handlePreviewQuote() {
    if (!activeTenant) return
    setQuoteLoading(true)
    setFeedback(null)
    try {
      const cleanCustom = rentalCustomPrice.trim()
      const q = await previewVendorRentalQuote(activeTenant.public_id, {
        plan_code: rentalPlanCode,
        duration_code: rentalDurationCode,
        duration_days:
          rentalDurationCode === 'custom' ? Math.max(1, Number(rentalCustomDays || 30)) : undefined,
        branch_public_id: rentalBranchId || null,
        addon_codes: rentalAddons,
        custom_override_total: cleanCustom ? `${Number(cleanCustom).toFixed(2)}` : null,
        custom_terms_notes: rentalTermsNotes.trim() || undefined,
      })
      setRentalQuote(q)
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof ApiError ? err.message : 'Gagal menghitung simulasi harga sewa.',
      })
    } finally {
      setQuoteLoading(false)
    }
  }

  async function handleAssignRentalContract(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!activeTenant || savingKey) return
    setSavingKey('rental:assign')
    setFeedback(null)
    try {
      const cleanCustom = rentalCustomPrice.trim()
      const created = await assignVendorRentalContract(activeTenant.public_id, {
        plan_code: rentalPlanCode,
        duration_code: rentalDurationCode,
        duration_days:
          rentalDurationCode === 'custom' ? Math.max(1, Number(rentalCustomDays || 30)) : undefined,
        branch_public_id: rentalBranchId || null,
        addon_codes: rentalAddons,
        custom_override_total: cleanCustom ? `${Number(cleanCustom).toFixed(2)}` : null,
        custom_terms_notes: rentalTermsNotes.trim() || undefined,
        override_max_branches: rentalAddons.includes('multi_branch')
          ? Math.max(2, Number(maxBranchesInput || 3))
          : undefined,
      })
      setRentalContracts((prev) => [created, ...prev])
      setRentalQuote(null)
      await Promise.all([loadHubData(), loadTenantAddons(activeTenant.public_id)])
      setFeedback({
        type: 'ok',
        text: `Paket sewa ${created.plan_code} (${created.duration_days} hari) senilai ${formatRupiah(created.final_total_price)} berhasil ditetapkan untuk "${activeTenant.name}".`,
      })
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof ApiError ? err.message : 'Gagal menetapkan paket sewa vendor.',
      })
    } finally {
      setSavingKey(null)
    }
  }

  async function handleSavePricingRule(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (savingKey) return
    const targetVal =
      ruleScopeType === 'vendor'
        ? activeTenant?.public_id || ruleScopeTarget
        : ruleScopeType === 'outlet'
          ? ruleScopeTarget
          : ruleScopeTarget
    if (!targetVal.trim()) {
      setFeedback({ type: 'err', text: 'Pilih target cakupan aturan harga terlebih dahulu.' })
      return
    }
    setSavingKey('rental:rule')
    setFeedback(null)
    try {
      const saved = await upsertRentalPricingRule({
        scope_type: ruleScopeType,
        scope_target: targetVal.trim(),
        tenant_id:
          ruleScopeType === 'vendor' || ruleScopeType === 'outlet'
            ? activeTenant?.public_id || null
            : null,
        rule_name:
          ruleName.trim() || `Aturan ${ruleScopeType.toUpperCase()} (${ruleDurationCode})`,
        duration_code: ruleDurationCode,
        duration_days:
          ruleDurationCode === 'custom' ? Math.max(1, Number(ruleDurationDays || 30)) : undefined,
        price_amount: Number(rulePriceAmount || 0).toFixed(2),
        terms_note: ruleTermsNote.trim(),
        is_active: true,
      })
      setRentalRules((prev) => {
        const filtered = prev.filter((r) => r.public_id !== saved.public_id)
        return [saved, ...filtered]
      })
      setRuleName('')
      setRuleTermsNote('')
      setFeedback({
        type: 'ok',
        text: `Aturan harga "${saved.rule_name}" berhasil disimpan (${formatRupiah(saved.price_amount)}).`,
      })
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof ApiError ? err.message : 'Gagal menyimpan aturan variasi harga.',
      })
    } finally {
      setSavingKey(null)
    }
  }

  async function handleDeletePricingRule(publicId: string) {
    setSavingKey(`delrule:${publicId}`)
    setFeedback(null)
    try {
      await deleteRentalPricingRule(publicId)
      setRentalRules((prev) => prev.filter((r) => r.public_id !== publicId))
      setFeedback({ type: 'ok', text: 'Aturan variasi harga dihapus.' })
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof ApiError ? err.message : 'Gagal menghapus aturan harga.',
      })
    } finally {
      setSavingKey(null)
    }
  }

  async function handleChangeVendorMode(tenant: SuperAdminTenant, nextMode: BusinessMode) {
    setSavingKey(`vendor:${tenant.public_id}`)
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
        prev.map((row) => (row.public_id === updated.public_id ? updated : row)),
      )
      if (selectedTenantId === updated.public_id) {
        await loadTenantAddons(updated.public_id)
      }
      setFeedback({
        type: 'ok',
        text: `Mode usaha vendor "${updated.name}" diubah ke ${getBusinessModeConfig(nextMode).label} dan add-on otomatis disinkronkan.`,
      })
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof ApiError ? err.message : 'Gagal memperbarui mode usaha vendor.',
      })
    } finally {
      setSavingKey(null)
    }
  }

  async function handleChangeBranchMode(
    tenant: SuperAdminTenant,
    branch: SuperAdminBranchItem,
    nextValue: string,
  ) {
    setSavingKey(`branch:${branch.public_id}`)
    setFeedback(null)
    const modePayload = nextValue === 'inherit' ? null : nextValue
    try {
      const updatedBranch = await apiRequest<SuperAdminBranchItem>(
        `/superadmin/tenants/${tenant.public_id}/branches/${branch.public_id}/business-mode`,
        {
          method: 'PUT',
          body: JSON.stringify({ business_mode: modePayload }),
        },
      )
      setTenants((prev) =>
        prev.map((tRow) => {
          if (tRow.public_id !== tenant.public_id) return tRow
          const nextBranches = (tRow.branches || []).map((b) =>
            b.public_id === updatedBranch.public_id ? updatedBranch : b,
          )
          return { ...tRow, branches: nextBranches }
        }),
      )
      setFeedback({
        type: 'ok',
        text: updatedBranch.uses_vendor_default
          ? `Outlet "${updatedBranch.name}" kembali mengikuti mode vendor (${getBusinessModeConfig(updatedBranch.effective_business_mode).label}).`
          : `Outlet "${updatedBranch.name}" memakai mode khusus: ${getBusinessModeConfig(updatedBranch.effective_business_mode).label}.`,
      })
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof ApiError ? err.message : 'Gagal memperbarui mode outlet.',
      })
    } finally {
      setSavingKey(null)
    }
  }

  async function handleToggleRuntimeAddon(item: TenantAddonItem) {
    if (!activeTenant || !addonSummary || item.is_core) return
    const relevant =
      item.is_relevant_for_mode ??
      isModuleVisibleForBusinessMode(activeTenant.business_mode, item.addon_code)
    if (!relevant) return

    setSavingKey(`addon:${item.addon_code}`)
    setFeedback(null)
    const nextEnabled = !item.is_enabled
    const maxB = Math.max(1, Number(maxBranchesInput || 1))
    try {
      const updated = await apiRequest<TenantAddonsSummary>(
        `/v1/superadmin/tenants/${activeTenant.public_id}/addons`,
        {
          method: 'PUT',
          body: JSON.stringify({
            addons: addonSummary.addons.map((row) => ({
              addon_code: row.addon_code,
              is_enabled: row.is_core
                ? true
                : row.addon_code === item.addon_code
                  ? nextEnabled
                  : Boolean(row.is_enabled),
              max_branches:
                row.addon_code === 'multi_branch' ? maxB : row.max_branches,
            })),
          }),
        },
      )
      setAddonSummary(updated)
      setMaxBranchesInput(String(updated.effective_max_branches || 1))
      setFeedback({
        type: 'ok',
        text: `${item.name} untuk "${activeTenant.name}" berhasil ${nextEnabled ? 'diaktifkan' : 'dinonaktifkan'}.`,
      })
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof ApiError ? err.message : 'Gagal mengubah status add-on.',
      })
    } finally {
      setSavingKey(null)
    }
  }

  async function handleSaveMaxBranches() {
    if (!activeTenant || !addonSummary) return
    setSavingKey('addon:max_branches')
    setFeedback(null)
    const maxB = Math.max(1, Math.min(200, Number(maxBranchesInput || 1)))
    try {
      const updated = await apiRequest<TenantAddonsSummary>(
        `/v1/superadmin/tenants/${activeTenant.public_id}/addons`,
        {
          method: 'PUT',
          body: JSON.stringify({
            addons: addonSummary.addons.map((row) => ({
              addon_code: row.addon_code,
              is_enabled: row.is_core ? true : Boolean(row.is_enabled),
              max_branches: row.addon_code === 'multi_branch' ? maxB : row.max_branches,
            })),
          }),
        },
      )
      setAddonSummary(updated)
      setMaxBranchesInput(String(updated.effective_max_branches || maxB))
      setTenants((prev) =>
        prev.map((t) =>
          t.public_id === activeTenant.public_id
            ? { ...t, max_branches: updated.effective_max_branches }
            : t,
        ),
      )
      setFeedback({
        type: 'ok',
        text: `Batas cabang "${activeTenant.name}" disimpan: maksimal ${updated.effective_max_branches} cabang.`,
      })
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof ApiError ? err.message : 'Gagal memperbarui kuota cabang.',
      })
    } finally {
      setSavingKey(null)
    }
  }

  return (
    <AppShell
      title="Mode Usaha & Add-On"
      subtitle="Kontrol Vendor, Outlet & Fitur Tersedia / Rencana"
    >
      <div className="flex flex-col gap-[8px] lg:gap-4">
        <section className="pond-hero anim-panel-enter rounded-[16px] p-3 shadow-[var(--shadow-card)] lg:flex lg:items-center lg:justify-between lg:rounded-[20px] lg:p-5">
          <div>
            <p className="pond-meta font-bold uppercase tracking-wider text-[var(--aqua-soft)]">
              Pusat Kontrol Super Admin
            </p>
            <h1 className="pond-h1 mt-0.5 text-white">
              Mode Usaha Vendor/Outlet &amp; Add-On
            </h1>
            <p className="mt-1 text-[12px] text-[var(--aqua-soft)]">
              Atur mode usaha per vendor atau tiap outlet, lalu kelola Add-On Aktif &amp; Rencana Pengembangan.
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
              to="/superadmin/due-monitoring"
              className="anim-bounce-btn inline-flex min-h-[44px] items-center justify-center rounded-[12px] border border-white/40 bg-white/15 px-3.5 text-[12.5px] font-extrabold text-white hover:bg-white/25"
            >
              Pantau Jatuh Tempo
            </Link>
            <Link
              to="/superadmin/packages"
              className="anim-bounce-btn inline-flex min-h-[44px] items-center justify-center rounded-[12px] bg-white px-3.5 text-[12.5px] font-extrabold text-[#063A5E] hover:bg-[#D9F0FB]"
            >
              Katalog Paket &amp; Harga
            </Link>
            <Link
              to={
                activeTenant
                  ? `/superadmin/vendor-ai?tenant_id=${encodeURIComponent(activeTenant.public_id)}`
                  : '/superadmin/vendor-ai'
              }
              className="anim-bounce-btn inline-flex min-h-[44px] items-center justify-center rounded-[12px] border border-[#2EC5E6] bg-[#EFF8FD] px-3.5 text-[12.5px] font-extrabold text-[#063A5E] hover:bg-[#D9F0FB]"
            >
              Kelola API AI Vendor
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

        {loading ? (
          <CardLoadingSkeleton variant="list" rows={4} label="Memuat data vendor, outlet & add-on..." />
        ) : (
          <div className="grid grid-cols-1 gap-3 lg:grid-cols-12 lg:gap-4">
            {/* Kolom Kiri: Switch Mode per Vendor & Outlet */}
            <section className="pond-card flex flex-col gap-3 p-3 lg:col-span-6 lg:p-4">
              <div>
                <h2 className="text-[15px] font-extrabold text-[#063A5E]">
                  1. Switch Mode Usaha per Vendor &amp; Outlet
                </h2>
                <p className="pond-meta text-[var(--text-muted)]">
                  Ketuk kartu vendor untuk membuka &amp; mengganti mode usaha per outlet/cabang. Outlet tanpa pengaturan khusus otomatis mengikuti mode vendor.
                </p>
              </div>

              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Cari nama vendor, kota, atau owner..."
                className="pond-input min-h-[44px] w-full px-3 text-[13px]"
              />

              <div className="space-y-2">
                {filteredTenants.length === 0 ? (
                  <div className="rounded-[12px] border border-[var(--border)] bg-[#EFF8FD] p-3 text-[12.5px] text-[var(--text-muted)]">
                    Tidak ada vendor yang cocok dengan pencarian.
                  </div>
                ) : (
                  filteredTenants.map((tenant, idx) => {
                    const isExpanded = expandedVendorId === tenant.public_id
                    const isSelected = selectedTenantId === tenant.public_id
                    const vendorModeCfg = getBusinessModeConfig(tenant.business_mode)
                    const branches = tenant.branches || []

                    return (
                      <div
                        key={tenant.public_id}
                        data-testid={`mode-hub-vendor-${tenant.public_id}`}
                        style={getStaggerStyle(idx)}
                        className={`anim-stagger-card rounded-[14px] border p-3 transition-colors ${
                          isSelected
                            ? 'border-[#0A6EBD] bg-[#EFF8FD]'
                            : 'border-[var(--border)] bg-white'
                        }`}
                      >
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedTenantId(tenant.public_id)
                              setExpandedVendorId((prev) =>
                                prev === tenant.public_id ? '' : tenant.public_id,
                              )
                            }}
                            className="min-h-[44px] min-w-0 flex-1 text-left"
                          >
                            <div className="flex flex-wrap items-center gap-1.5">
                              <p className="truncate text-[14px] font-extrabold text-[#0B2A3F]">
                                {tenant.name}
                              </p>
                              <span className="rounded-full bg-[#D9F0FB] px-2.5 py-0.5 text-[10.5px] font-extrabold text-[#063A5E]">
                                {vendorModeCfg.label}
                              </span>
                            </div>
                            <p className="pond-meta text-[var(--text-muted)]">
                              {tenant.city || 'Indonesia'} &bull; {branches.length || tenant.branch_count} outlet &bull; Paket {tenant.subscription_plan}
                            </p>
                          </button>

                          <button
                            type="button"
                            onClick={() => {
                              setSelectedTenantId(tenant.public_id)
                              setExpandedVendorId((prev) =>
                                prev === tenant.public_id ? '' : tenant.public_id,
                              )
                            }}
                            className="pond-btn-secondary anim-bounce-btn inline-flex min-h-[44px] shrink-0 items-center px-3 text-[12px] font-extrabold"
                          >
                            {isExpanded ? 'Tutup' : 'Atur Outlet'}
                          </button>
                        </div>

                        {/* Switch Cepat Mode Vendor */}
                        <div className="mt-2 flex flex-wrap items-center gap-2 border-t border-[var(--border-soft)] pt-2">
                          <label
                            htmlFor={`hub-vendor-mode-${tenant.public_id}`}
                            className="text-[11.5px] font-bold text-[#063A5E]"
                          >
                            Mode Vendor:
                          </label>
                          <select
                            id={`hub-vendor-mode-${tenant.public_id}`}
                            data-testid={`hub-vendor-mode-select-${tenant.public_id}`}
                            disabled={savingKey === `vendor:${tenant.public_id}`}
                            value={vendorModeCfg.mode}
                            onChange={(e) => {
                              setSelectedTenantId(tenant.public_id)
                              void handleChangeVendorMode(tenant, e.target.value as BusinessMode)
                            }}
                            className="pond-input min-h-[44px] flex-1 bg-white px-2.5 text-[12.5px] font-bold text-[#063A5E]"
                          >
                            {BUSINESS_MODE_OPTIONS.map((opt) => (
                              <option key={opt.mode} value={opt.mode}>
                                {opt.label}
                              </option>
                            ))}
                          </select>
                        </div>

                        {/* Daftar Outlet/Cabang (Terlipat secara bertahap) */}
                        {isExpanded && (
                          <div className="anim-panel-enter mt-2.5 space-y-2 border-t border-[var(--border)] pt-2.5">
                            <p className="text-[11.5px] font-extrabold uppercase tracking-wide text-[#0A6EBD]">
                              Pengaturan Mode per Outlet / Cabang ({branches.length})
                            </p>
                            {branches.length === 0 ? (
                              <p className="text-[12px] text-[var(--text-muted)]">
                                Belum ada data cabang terdaftar.
                              </p>
                            ) : (
                              branches.map((branch) => {
                                const selectVal = branch.uses_vendor_default
                                  ? 'inherit'
                                  : String(branch.effective_business_mode)
                                const effCfg = getBusinessModeConfig(
                                  branch.effective_business_mode,
                                )
                                return (
                                  <div
                                    key={branch.public_id}
                                    data-testid={`hub-branch-row-${branch.public_id}`}
                                    className="flex flex-col gap-1.5 rounded-[12px] border border-[var(--border)] bg-white p-2.5 sm:flex-row sm:items-center sm:justify-between"
                                  >
                                    <div className="min-w-0">
                                      <p className="truncate text-[13px] font-bold text-[#0B2A3F]">
                                        {branch.name}{' '}
                                        {branch.is_main && (
                                          <span className="ml-1 rounded-full bg-[#E6F4FB] px-2 py-0.5 text-[10px] font-extrabold text-[#0A6EBD]">
                                            Utama
                                          </span>
                                        )}
                                      </p>
                                      <p className="pond-meta text-[var(--text-muted)]">
                                        {branch.uses_vendor_default
                                          ? `Ikut mode vendor (${effCfg.label})`
                                          : `Override khusus outlet (${effCfg.label})`}
                                      </p>
                                    </div>

                                    <select
                                      aria-label={`Mode usaha outlet ${branch.name}`}
                                      data-testid={`hub-branch-mode-select-${branch.public_id}`}
                                      disabled={savingKey === `branch:${branch.public_id}`}
                                      value={selectVal}
                                      onChange={(e) =>
                                        void handleChangeBranchMode(
                                          tenant,
                                          branch,
                                          e.target.value,
                                        )
                                      }
                                      className="pond-input min-h-[44px] bg-[#EFF8FD] px-2.5 text-[12px] font-bold text-[#063A5E]"
                                    >
                                      <option value="inherit">
                                        Ikut Mode Vendor ({vendorModeCfg.shortBadge})
                                      </option>
                                      {BUSINESS_MODE_OPTIONS.map((opt) => (
                                        <option key={opt.mode} value={opt.mode}>
                                          Khusus: {opt.label}
                                        </option>
                                      ))}
                                    </select>
                                  </div>
                                )
                              })
                            )}
                          </div>
                        )}
                      </div>
                    )
                  })
                )}
              </div>
            </section>

            {/* Kolom Kanan: Manajemen Add-On Tersedia/Aktif & Rencana Add-On */}
            <section className="flex flex-col gap-3 lg:col-span-6 lg:gap-4">
              {/* Bagian A: Add-On Tersedia / Aktif */}
              <div className="pond-card flex flex-col gap-3 p-3 lg:p-4">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <h2 className="text-[15px] font-extrabold text-[#063A5E]">
                      2. Add-On Tersedia &amp; Aktif
                    </h2>
                    <p className="pond-meta text-[var(--text-muted)]">
                      {activeTenant
                        ? `Vendor dipilih: ${activeTenant.name} (${getBusinessModeConfig(activeTenant.business_mode).label})`
                        : 'Pilih salah satu vendor di sebelah kiri.'}
                    </p>
                  </div>
                  {activeTenant && (
                    <span className="rounded-full bg-[#D9F0FB] px-3 py-1 text-[11px] font-extrabold text-[#063A5E]">
                      Paket {addonSummary?.current_plan_code || activeTenant.subscription_plan}
                    </span>
                  )}
                </div>

                {!activeTenant ? (
                  <div className="rounded-[12px] border border-[var(--border)] bg-[#EFF8FD] p-3 text-[12.5px] text-[var(--text-muted)]">
                    Pilih vendor terlebih dahulu untuk mengatur add-on aktif.
                  </div>
                ) : addonLoading || !addonSummary ? (
                  <CardLoadingSkeleton variant="list" wrapped={false} rows={4} label="Memuat status add-on..." />
                ) : (
                  <div className="space-y-2">
                    {addonSummary.addons.map((item) => {
                      const modeRelevant =
                        item.is_relevant_for_mode ??
                        isModuleVisibleForBusinessMode(
                          activeTenant.business_mode,
                          item.addon_code,
                        )
                      const isActive = item.is_core
                        ? true
                        : modeRelevant && Boolean(item.is_effectively_active)
                      const isSaving = savingKey === `addon:${item.addon_code}`

                      return (
                        <div
                          key={item.addon_code}
                          data-testid={`hub-addon-card-${item.addon_code}`}
                          className={`flex flex-wrap items-center justify-between gap-2.5 rounded-[12px] border p-2.5 ${
                            !modeRelevant
                              ? 'border-slate-200 bg-slate-50 opacity-85'
                              : isActive
                                ? 'border-[#0A6EBD]/35 bg-[#EFF8FD]'
                                : 'border-[var(--border)] bg-white'
                          }`}
                        >
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <p className="text-[13px] font-extrabold text-[#0B2A3F]">
                                {item.name}
                              </p>
                              <span
                                className={`rounded-full px-2 py-0.5 text-[10px] font-extrabold ${
                                  !modeRelevant
                                    ? 'bg-slate-200 text-slate-600'
                                    : isActive
                                      ? 'bg-[#0A6EBD] text-white'
                                      : 'bg-[#D9F0FB] text-[#063A5E]'
                                }`}
                              >
                                {!modeRelevant
                                  ? `Off di Mode ${getBusinessModeConfig(activeTenant.business_mode).shortBadge}`
                                  : isActive
                                    ? 'Aktif'
                                    : 'Nonaktif'}
                              </span>
                            </div>
                            <p className="pond-meta text-[var(--text-muted)]">{item.description}</p>
                          </div>

                          <button
                            type="button"
                            disabled={item.is_core || !modeRelevant || isSaving}
                            data-testid={`hub-addon-toggle-${item.addon_code}`}
                            onClick={() => void handleToggleRuntimeAddon(item)}
                            className={`anim-bounce-btn inline-flex min-h-[44px] shrink-0 items-center justify-center rounded-[12px] px-3.5 text-[12px] font-extrabold disabled:cursor-not-allowed disabled:opacity-55 ${
                              isActive
                                ? 'border border-[#0A6EBD]/35 bg-white text-[#063A5E] hover:bg-[#D9F0FB]'
                                : 'bg-[#0A6EBD] text-white hover:bg-[#063A5E]'
                            }`}
                          >
                            {item.is_core
                              ? 'Bawaan Inti'
                              : !modeRelevant
                                ? 'Terkunci Mode'
                                : isSaving
                                  ? 'Menyimpan...'
                                  : isActive
                                    ? 'Nonaktifkan'
                                    : 'Aktifkan'}
                          </button>
                        </div>
                      )
                    })}

                    {addonSummary.addons.some(
                      (a) => a.addon_code === 'multi_branch' && a.is_effectively_active,
                    ) && (
                      <div className="flex flex-wrap items-center gap-2 rounded-[12px] border border-[var(--border)] bg-[#EFF8FD] p-2.5">
                        <label
                          htmlFor="hub-max-branches"
                          className="text-[12px] font-bold text-[#063A5E]"
                        >
                          Kuota Maks. Cabang:
                        </label>
                        <input
                          id="hub-max-branches"
                          type="number"
                          min={1}
                          max={200}
                          value={maxBranchesInput}
                          onChange={(e) => setMaxBranchesInput(e.target.value)}
                          className="pond-input min-h-[44px] w-24 bg-white px-3 text-[13px] font-bold"
                        />
                        <button
                          type="button"
                          disabled={savingKey === 'addon:max_branches'}
                          onClick={() => void handleSaveMaxBranches()}
                          className="anim-bounce-btn min-h-[44px] rounded-[12px] bg-[#0A6EBD] px-3.5 text-[12px] font-extrabold text-white hover:bg-[#063A5E] disabled:opacity-60"
                        >
                          Simpan Kuota
                        </button>
                      </div>
                    )}

                    {/* Daftar Modul Katalog Siap Pakai (Tersedia) */}
                    {readyCatalogAddons.length > 0 && (
                      <div className="rounded-[12px] border border-[var(--border)] bg-[#EFF8FD]/60 p-2.5">
                        <p className="text-[11.5px] font-extrabold text-[#063A5E]">
                          Fitur Katalog Sudah Tersedia ({readyCatalogAddons.length})
                        </p>
                        <div className="mt-1.5 flex flex-wrap gap-1.5">
                          {readyCatalogAddons.map((cat) => (
                            <span
                              key={cat.addon_code}
                              className="rounded-full border border-[var(--border)] bg-white px-2.5 py-1 text-[11px] font-bold text-[#0B2A3F]"
                            >
                              {cat.name} &bull;{' '}
                              {Number(cat.monthly_price || 0) <= 0
                                ? 'Gratis'
                                : `${formatRupiah(cat.monthly_price)}/bln`}
                            </span>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Bagian B: Rencana Add-On Ke Depan (Dalam Pengembangan, Collapsible) */}
              <div className="pond-card flex flex-col gap-2.5 p-3 lg:p-4">
                <button
                  type="button"
                  data-testid="hub-toggle-planned-addons"
                  onClick={() => setShowPlannedAddons((prev) => !prev)}
                  className="anim-bounce-btn flex min-h-[44px] w-full items-center justify-between gap-2 text-left"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <h2 className="text-[14.5px] font-extrabold text-[#063A5E]">
                        3. Rencana Add-On Ke Depan
                      </h2>
                      <span className="rounded-full bg-[#FEF3C7] px-2.5 py-0.5 text-[10.5px] font-extrabold text-[#B45309]">
                        {plannedCatalogAddons.length} Dalam Pengembangan
                      </span>
                    </div>
                    <p className="pond-meta text-[var(--text-muted)]">
                      Fitur calon rilis mendatang (belum aktif di operasional harian).
                    </p>
                  </div>
                  <span className="shrink-0 rounded-full bg-[#D9F0FB] px-3 py-1 text-[11px] font-extrabold text-[#063A5E]">
                    {showPlannedAddons ? 'Tutup' : 'Lihat Daftar'}
                  </span>
                </button>

                {showPlannedAddons && (
                  <div className="anim-panel-enter space-y-2 border-t border-[var(--border)] pt-2.5">
                    {plannedCatalogAddons.length === 0 ? (
                      <p className="text-[12px] text-[var(--text-muted)]">
                        Semua item katalog saat ini sudah berstatus Tersedia.
                      </p>
                    ) : (
                      plannedCatalogAddons.map((cat) => {
                        const modeMatches = activeTenant
                          ? isModuleVisibleForBusinessMode(
                              activeTenant.business_mode,
                              cat.runtime_addon_code || cat.addon_code,
                            )
                          : true
                        return (
                          <div
                            key={cat.addon_code}
                            data-testid={`hub-planned-addon-${cat.addon_code}`}
                            className="flex flex-wrap items-start justify-between gap-2 rounded-[12px] border border-[#F59E0B]/35 bg-[#FEF3C7]/35 p-2.5"
                          >
                            <div className="min-w-0 flex-1">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <p className="text-[13px] font-extrabold text-[#0B2A3F]">
                                  {cat.name}
                                </p>
                                <span className="rounded-full bg-[#FEF3C7] px-2 py-0.5 text-[10px] font-extrabold text-[#B45309]">
                                  Rencana Pengembangan
                                </span>
                                {activeTenant && (
                                  <span
                                    className={`rounded-full px-2 py-0.5 text-[10px] font-extrabold ${
                                      modeMatches
                                        ? 'bg-[#D9F0FB] text-[#063A5E]'
                                        : 'bg-slate-200 text-slate-600'
                                    }`}
                                  >
                                    {modeMatches
                                      ? `Cocok Mode ${getBusinessModeConfig(activeTenant.business_mode).shortBadge}`
                                      : `Beda Mode ${getBusinessModeConfig(activeTenant.business_mode).shortBadge}`}
                                  </span>
                                )}
                              </div>
                              <p className="pond-meta mt-0.5 text-[var(--text-muted)]">
                                {cat.summary || cat.description}
                              </p>
                            </div>
                            <span className="shrink-0 rounded-[10px] bg-white px-2.5 py-1 text-[11.5px] font-extrabold text-[#063A5E]">
                              Est. {formatRupiah(cat.monthly_price)}/bln
                            </span>
                          </div>
                        )
                      })
                    )}

                    <Link
                      to="/superadmin/packages"
                      className="pond-btn-secondary anim-bounce-btn flex min-h-[44px] w-full items-center justify-center rounded-[12px] px-3 text-[12px] font-extrabold"
                    >
                      Ubah Status / Harga Rencana Add-On di Katalog Paket &rarr;
                    </Link>
                  </div>
                )}
              </div>
            </section>
          </div>
        )}

        {/* Panel 4: Paket Sewa Fleksibel, Durasi (1 Bln, 3 Bln, 1 Thn, Kustom) & Harga Bervariasi */}
        {!loading && activeTenant && (
          <section className="pond-card anim-panel-enter flex flex-col gap-3 p-3 lg:p-5">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <h2 className="text-[15.5px] font-extrabold text-[#063A5E]">
                  4. Paket Sewa, Durasi &amp; Harga Bervariasi — {activeTenant.name}
                </h2>
                <p className="pond-meta text-[var(--text-muted)]">
                  Atur masa sewa (1 Bulan, 3 Bulan, 6 Bulan, 1 Tahun, atau kustom), cakupan harga per mode/add-on/outlet/vendor, dan ketentuan paket.
                </p>
              </div>
              <span className="rounded-full bg-[#D9F0FB] px-3 py-1 text-[11.5px] font-extrabold text-[#063A5E]">
                Aktif s/d {formatTanggalId(activeTenant.subscription_expires_at)} ({activeTenant.days_remaining} hr)
              </span>
            </div>

            <form
              onSubmit={(e) => void handleAssignRentalContract(e)}
              className="grid grid-cols-1 gap-3 lg:grid-cols-12"
            >
              <div className="space-y-2.5 lg:col-span-7">
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <div>
                    <label
                      htmlFor="rental-plan-select"
                      className="mb-1 block text-[12px] font-bold text-[#063A5E]"
                    >
                      Pilih Paket Sewa
                    </label>
                    <select
                      id="rental-plan-select"
                      data-testid="rental-plan-select"
                      value={rentalPlanCode}
                      onChange={(e) => {
                        setRentalPlanCode(e.target.value)
                        setRentalQuote(null)
                      }}
                      className="pond-input min-h-[44px] w-full bg-white px-3 text-[13px] font-bold"
                    >
                      {(plans.length > 0
                        ? plans.filter((p) => p.is_active !== false)
                        : [
                            { plan_code: 'BASIC', name: 'Paket Basic', monthly_price: '50000.00' },
                            { plan_code: 'BISNIS', name: 'Paket Bisnis', monthly_price: '95000.00' },
                            {
                              plan_code: 'TANI_BUDIDAYA',
                              name: 'Paket Tani & Budidaya',
                              monthly_price: '125000.00',
                            },
                          ]
                      ).map((p) => (
                        <option key={p.plan_code} value={p.plan_code}>
                          {p.name} ({formatRupiah(p.monthly_price)}/bln)
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label
                      htmlFor="rental-duration-select"
                      className="mb-1 block text-[12px] font-bold text-[#063A5E]"
                    >
                      Durasi Sewa Fleksibel
                    </label>
                    <select
                      id="rental-duration-select"
                      data-testid="rental-duration-select"
                      value={rentalDurationCode}
                      onChange={(e) => {
                        setRentalDurationCode(e.target.value as RentalDurationCode)
                        setRentalQuote(null)
                      }}
                      className="pond-input min-h-[44px] w-full bg-white px-3 text-[13px] font-bold"
                    >
                      {(rentalDurations.length > 0
                        ? rentalDurations
                        : [
                            { duration_code: '1_month', label: '1 Bulan', days: 30, months: 1 },
                            { duration_code: '3_months', label: '3 Bulan', days: 90, months: 3 },
                            { duration_code: '6_months', label: '6 Bulan', days: 180, months: 6 },
                            { duration_code: '1_year', label: '1 Tahun', days: 365, months: 12 },
                            { duration_code: 'custom', label: 'Durasi Kustom', days: 30, months: 1 },
                          ]
                      ).map((d) => (
                        <option key={d.duration_code} value={d.duration_code}>
                          {d.label} {d.duration_code !== 'custom' ? `(${d.days} hari)` : ''}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                {rentalDurationCode === 'custom' && (
                  <div>
                    <label
                      htmlFor="rental-custom-days"
                      className="mb-1 block text-[12px] font-bold text-[#063A5E]"
                    >
                      Jumlah Hari Sewa Kustom
                    </label>
                    <input
                      id="rental-custom-days"
                      type="number"
                      min={1}
                      max={3650}
                      value={rentalCustomDays}
                      onChange={(e) => setRentalCustomDays(e.target.value)}
                      className="pond-input min-h-[44px] w-full px-3 text-[13px] font-bold"
                    />
                  </div>
                )}

                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <div>
                    <label
                      htmlFor="rental-branch-scope"
                      className="mb-1 block text-[12px] font-bold text-[#063A5E]"
                    >
                      Cakupan Outlet / Vendor
                    </label>
                    <select
                      id="rental-branch-scope"
                      value={rentalBranchId}
                      onChange={(e) => {
                        setRentalBranchId(e.target.value)
                        setRentalQuote(null)
                      }}
                      className="pond-input min-h-[44px] w-full bg-white px-3 text-[13px] font-bold"
                    >
                      <option value="">Seluruh Vendor ({activeTenant.name})</option>
                      {(activeTenant.branches || []).map((b) => (
                        <option key={b.public_id} value={b.public_id}>
                          Outlet: {b.name} ({getBusinessModeConfig(b.effective_business_mode).shortBadge})
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label
                      htmlFor="rental-custom-price"
                      className="mb-1 block text-[12px] font-bold text-[#063A5E]"
                    >
                      Harga Total Khusus (Opsional)
                    </label>
                    <RupiahInput
                      id="rental-custom-price"
                      value={rentalCustomPrice}
                      onChange={(val) => {
                        setRentalCustomPrice(val)
                        setRentalQuote(null)
                      }}
                      placeholder="Kosongkan untuk hitung otomatis"
                      className="pond-input min-h-[44px] w-full px-3 text-[13px] font-bold"
                    />
                  </div>
                </div>

                <div>
                  <p className="mb-1 text-[12px] font-bold text-[#063A5E]">
                    Add-On yang Diikutsertakan pada Paket Sewa:
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {(addonSummary?.addons || [])
                      .filter((a) => !a.is_core)
                      .map((a) => {
                        const relevant =
                          a.is_relevant_for_mode ??
                          isModuleVisibleForBusinessMode(activeTenant.business_mode, a.addon_code)
                        const checked = relevant && rentalAddons.includes(a.addon_code)
                        return (
                          <label
                            key={a.addon_code}
                            className={`inline-flex min-h-[44px] cursor-pointer items-center gap-2 rounded-[12px] border px-3 text-[12px] font-bold ${
                              !relevant
                                ? 'cursor-not-allowed border-slate-200 bg-slate-50 text-slate-400'
                                : checked
                                  ? 'border-[#0A6EBD] bg-[#D9F0FB] text-[#063A5E]'
                                  : 'border-[var(--border)] bg-white text-[#0B2A3F]'
                            }`}
                          >
                            <input
                              type="checkbox"
                              disabled={!relevant}
                              checked={checked}
                              onChange={(e) => {
                                setRentalQuote(null)
                                setRentalAddons((prev) =>
                                  e.target.checked
                                    ? [...prev, a.addon_code]
                                    : prev.filter((x) => x !== a.addon_code),
                                )
                              }}
                              className="h-4 w-4 accent-[#0A6EBD]"
                            />
                            <span>{a.name.replace(/^Add-On\s+/i, '')}</span>
                          </label>
                        )
                      })}
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="rental-terms-notes"
                    className="mb-1 block text-[12px] font-bold text-[#063A5E]"
                  >
                    Ketentuan &amp; Catatan Paket Khusus (Opsional)
                  </label>
                  <input
                    id="rental-terms-notes"
                    type="text"
                    value={rentalTermsNotes}
                    onChange={(e) => setRentalTermsNotes(e.target.value)}
                    placeholder="Contoh: Gratis pendampingan stok awal / diskon pelanggan setia..."
                    className="pond-input min-h-[44px] w-full px-3 text-[12.5px]"
                  />
                </div>
              </div>

              <div className="flex flex-col justify-between gap-2.5 rounded-[14px] border border-[var(--border)] bg-[#EFF8FD] p-3 lg:col-span-5">
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-[13px] font-extrabold text-[#063A5E]">
                      Ringkasan Tarif &amp; Durasi
                    </p>
                    <button
                      type="button"
                      disabled={quoteLoading}
                      data-testid="rental-preview-quote-btn"
                      onClick={() => void handlePreviewQuote()}
                      className="pond-btn-secondary anim-bounce-btn min-h-[44px] rounded-[10px] px-3 text-[12px] font-extrabold"
                    >
                      {quoteLoading ? 'Menghitung...' : 'Hitung Harga'}
                    </button>
                  </div>

                  {rentalQuote ? (
                    <div className="space-y-1 rounded-[12px] bg-white p-2.5 text-[12px] text-[#0B2A3F]">
                      <div className="flex justify-between">
                        <span>Paket Dasar ({rentalQuote.duration_days} hr)</span>
                        <span className="font-bold">{formatRupiah(rentalQuote.base_plan_price)}</span>
                      </div>
                      <div className="flex justify-between">
                        <span>Penyesuaian Mode ({getBusinessModeConfig(rentalQuote.business_mode).shortBadge})</span>
                        <span className="font-bold">{formatRupiah(rentalQuote.mode_adjustment_price)}</span>
                      </div>
                      <div className="flex justify-between">
                        <span>Add-On Tambahan ({rentalQuote.addon_codes.length})</span>
                        <span className="font-bold">{formatRupiah(rentalQuote.addons_total_price)}</span>
                      </div>
                      {(Number(rentalQuote.outlet_adjustment_price) !== 0 ||
                        Number(rentalQuote.vendor_adjustment_price) !== 0) && (
                        <div className="flex justify-between">
                          <span>Aturan Outlet / Vendor</span>
                          <span className="font-bold">
                            {formatRupiah(
                              Number(rentalQuote.outlet_adjustment_price) +
                                Number(rentalQuote.vendor_adjustment_price),
                            )}
                          </span>
                        </div>
                      )}
                      <div className="flex justify-between border-t border-[var(--border)] pt-1.5 text-[14px] font-extrabold text-[#0A6EBD]">
                        <span>Total Tagihan Sewa</span>
                        <span>{formatRupiah(rentalQuote.final_total_price)}</span>
                      </div>
                      <p className="pond-meta text-[var(--text-muted)]">
                        Periode: {formatTanggalId(rentalQuote.start_at)} &ndash;{' '}
                        {formatTanggalId(rentalQuote.end_at)}
                      </p>
                      {rentalQuote.terms_notes && (
                        <p className="pond-meta text-[#063A5E]">{rentalQuote.terms_notes}</p>
                      )}
                    </div>
                  ) : (
                    <p className="rounded-[12px] bg-white p-3 text-[12px] text-[var(--text-muted)]">
                      Tekan <strong>Hitung Harga</strong> untuk melihat simulasi rinci atau langsung tekan tombol di bawah untuk menetapkan paket sewa.
                    </p>
                  )}
                </div>

                <button
                  type="submit"
                  disabled={savingKey === 'rental:assign'}
                  data-testid="rental-assign-submit-btn"
                  className="pond-btn-primary anim-bounce-btn flex min-h-[48px] w-full items-center justify-center rounded-[14px] px-4 text-[13.5px] font-extrabold disabled:opacity-60"
                >
                  {savingKey === 'rental:assign'
                    ? 'Menyimpan Kontrak...'
                    : 'Tetapkan Paket & Perpanjang Sewa'}
                </button>
              </div>
            </form>

            {/* Collapsible: Aturan Harga Bervariasi (Mode / Add-On / Outlet / Vendor) */}
            <div className="border-t border-[var(--border)] pt-2">
              <button
                type="button"
                onClick={() => setShowPricingRules((prev) => !prev)}
                className="anim-bounce-btn flex min-h-[44px] w-full items-center justify-between gap-2 text-left"
              >
                <span className="text-[13px] font-extrabold text-[#063A5E]">
                  Aturan Harga Bervariasi ({rentalRules.length} aturan aktif — Mode / Add-On / Outlet / Vendor)
                </span>
                <span className="rounded-full bg-[#D9F0FB] px-3 py-1 text-[11px] font-extrabold text-[#063A5E]">
                  {showPricingRules ? 'Tutup' : 'Kelola Aturan'}
                </span>
              </button>

              {showPricingRules && (
                <div className="anim-panel-enter mt-2.5 space-y-2.5">
                  <form
                    onSubmit={(e) => void handleSavePricingRule(e)}
                    className="grid grid-cols-1 gap-2 rounded-[12px] border border-[var(--border)] bg-[#EFF8FD] p-3 sm:grid-cols-2 lg:grid-cols-6"
                  >
                    <select
                      aria-label="Cakupan aturan harga"
                      value={ruleScopeType}
                      onChange={(e) => {
                        const sc = e.target.value as RentalScopeType
                        setRuleScopeType(sc)
                        if (sc === 'mode') setRuleScopeTarget('koi_farm')
                        else if (sc === 'addon') setRuleScopeTarget('pond_management')
                        else if (sc === 'outlet')
                          setRuleScopeTarget(activeTenant.branches?.[0]?.public_id || '')
                        else setRuleScopeTarget(activeTenant.public_id)
                      }}
                      className="pond-input min-h-[44px] bg-white px-2.5 text-[12px] font-bold"
                    >
                      <option value="mode">Per Mode Usaha</option>
                      <option value="addon">Per Add-On</option>
                      <option value="outlet">Per Outlet</option>
                      <option value="vendor">Per Vendor</option>
                    </select>

                    {ruleScopeType === 'mode' ? (
                      <select
                        aria-label="Pilih mode usaha"
                        value={ruleScopeTarget}
                        onChange={(e) => setRuleScopeTarget(e.target.value)}
                        className="pond-input min-h-[44px] bg-white px-2.5 text-[12px] font-bold"
                      >
                        {BUSINESS_MODE_OPTIONS.map((m) => (
                          <option key={m.mode} value={m.mode}>
                            {m.label}
                          </option>
                        ))}
                      </select>
                    ) : ruleScopeType === 'addon' ? (
                      <select
                        aria-label="Pilih add-on"
                        value={ruleScopeTarget}
                        onChange={(e) => setRuleScopeTarget(e.target.value)}
                        className="pond-input min-h-[44px] bg-white px-2.5 text-[12px] font-bold"
                      >
                        {catalogAddons.map((c) => (
                          <option key={c.addon_code} value={c.addon_code}>
                            {c.name}
                          </option>
                        ))}
                      </select>
                    ) : ruleScopeType === 'outlet' ? (
                      <select
                        aria-label="Pilih outlet"
                        value={ruleScopeTarget}
                        onChange={(e) => setRuleScopeTarget(e.target.value)}
                        className="pond-input min-h-[44px] bg-white px-2.5 text-[12px] font-bold"
                      >
                        {(activeTenant.branches || []).map((b) => (
                          <option key={b.public_id} value={b.public_id}>
                            {b.name}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <input
                        type="text"
                        readOnly
                        value={activeTenant.name}
                        className="pond-input min-h-[44px] bg-white px-2.5 text-[12px] font-bold"
                      />
                    )}

                    <select
                      aria-label="Durasi aturan"
                      value={ruleDurationCode}
                      onChange={(e) => setRuleDurationCode(e.target.value as RentalDurationCode)}
                      className="pond-input min-h-[44px] bg-white px-2.5 text-[12px] font-bold"
                    >
                      <option value="1_month">1 Bulan</option>
                      <option value="3_months">3 Bulan</option>
                      <option value="6_months">6 Bulan</option>
                      <option value="1_year">1 Tahun</option>
                      <option value="custom">Kustom</option>
                    </select>

                    {ruleDurationCode === 'custom' ? (
                      <input
                        type="number"
                        min={1}
                        max={3650}
                        value={ruleDurationDays}
                        onChange={(e) => setRuleDurationDays(e.target.value)}
                        placeholder="Hari"
                        className="pond-input min-h-[44px] bg-white px-2.5 text-[12px] font-bold"
                      />
                    ) : (
                      <input
                        type="text"
                        value={ruleName}
                        onChange={(e) => setRuleName(e.target.value)}
                        placeholder="Nama aturan / promo"
                        className="pond-input min-h-[44px] bg-white px-2.5 text-[12px]"
                      />
                    )}

                    <RupiahInput
                      value={rulePriceAmount}
                      onChange={setRulePriceAmount}
                      placeholder="Nominal Rp"
                      className="pond-input min-h-[44px] bg-white px-2.5 text-[12px] font-bold"
                    />

                    <button
                      type="submit"
                      disabled={savingKey === 'rental:rule'}
                      className="pond-btn-primary anim-bounce-btn min-h-[44px] rounded-[12px] px-3 text-[12px] font-extrabold"
                    >
                      Simpan Aturan
                    </button>

                    <input
                      type="text"
                      value={ruleTermsNote}
                      onChange={(e) => setRuleTermsNote(e.target.value)}
                      placeholder="Ketentuan khusus aturan (opsional)..."
                      className="pond-input min-h-[44px] bg-white px-2.5 text-[12px] sm:col-span-2 lg:col-span-6"
                    />
                  </form>

                  <div className="space-y-1.5">
                    {rentalRules.map((rule, idx) => (
                      <div
                        key={rule.public_id}
                        style={getStaggerStyle(idx)}
                        className="anim-stagger-card flex flex-wrap items-center justify-between gap-2 rounded-[12px] border border-[var(--border)] bg-white p-2.5 text-[12px]"
                      >
                        <div className="min-w-0 flex-1">
                          <p className="font-extrabold text-[#0B2A3F]">
                            {rule.rule_name}{' '}
                            <span className="ml-1 rounded-full bg-[#D9F0FB] px-2 py-0.5 text-[10px] font-bold text-[#063A5E]">
                              {rule.scope_type.toUpperCase()} &bull; {rule.duration_days} hr
                            </span>
                          </p>
                          <p className="pond-meta text-[var(--text-muted)]">
                            Target: {rule.scope_target}
                            {rule.terms_note ? ` • ${rule.terms_note}` : ''}
                          </p>
                        </div>
                        <div className="flex items-center gap-2">
                          <span className="font-extrabold text-[#0A6EBD]">
                            {formatRupiah(rule.price_amount)}
                          </span>
                          <button
                            type="button"
                            disabled={savingKey === `delrule:${rule.public_id}`}
                            onClick={() => void handleDeletePricingRule(rule.public_id)}
                            className="min-h-[44px] rounded-[10px] border border-[#DC2626]/30 px-2.5 text-[11px] font-bold text-[#DC2626] hover:bg-[#FEE2E2]"
                          >
                            Hapus
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {/* Collapsible: Riwayat Penetapan Paket Sewa Vendor */}
            <div className="border-t border-[var(--border)] pt-2">
              <button
                type="button"
                onClick={() => setShowRentalHistory((prev) => !prev)}
                className="anim-bounce-btn flex min-h-[44px] w-full items-center justify-between gap-2 text-left"
              >
                <span className="text-[13px] font-extrabold text-[#063A5E]">
                  Riwayat Kontrak Sewa Vendor ({rentalContracts.length})
                </span>
                <span className="rounded-full bg-[#D9F0FB] px-3 py-1 text-[11px] font-extrabold text-[#063A5E]">
                  {showRentalHistory ? 'Tutup' : 'Lihat Riwayat'}
                </span>
              </button>

              {showRentalHistory && (
                <div className="anim-panel-enter mt-2 space-y-1.5">
                  {rentalContracts.length === 0 ? (
                    <p className="text-[12px] text-[var(--text-muted)]">
                      Belum ada riwayat kontrak paket sewa fleksibel untuk vendor ini.
                    </p>
                  ) : (
                    rentalContracts.map((c, idx) => (
                      <div
                        key={c.public_id}
                        style={getStaggerStyle(idx)}
                        className="anim-stagger-card flex flex-wrap items-center justify-between gap-2 rounded-[12px] border border-[var(--border)] bg-[#EFF8FD] p-2.5 text-[12px]"
                      >
                        <div className="min-w-0 flex-1">
                          <p className="font-extrabold text-[#0B2A3F]">
                            {c.plan_code} &bull; {c.duration_days} hari (
                            {getBusinessModeConfig(c.business_mode).shortBadge})
                          </p>
                          <p className="pond-meta text-[var(--text-muted)]">
                            {formatTanggalId(c.start_at)} &ndash; {formatTanggalId(c.end_at)}
                            {c.terms_notes ? ` • ${c.terms_notes}` : ''}
                          </p>
                        </div>
                        <span className="text-[13px] font-extrabold text-[#0A6EBD]">
                          {formatRupiah(c.final_total_price)}
                        </span>
                      </div>
                    ))
                  )}
                </div>
              )}
            </div>
          </section>
        )}
      </div>
    </AppShell>
  )
}
