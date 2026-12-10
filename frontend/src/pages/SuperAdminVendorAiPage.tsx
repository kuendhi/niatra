import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { AccessGuardNotice } from '../components/AccessGuardNotice'
import { AppShell } from '../components/AppShell'
import { CardLoadingSkeleton } from '../components/CardLoadingSkeleton'
import { SecretInput, TestMessageBox, TestStatusBadge } from '../components/settings/integrations/IntegrationShared'
import type { TenantAiConfigDto } from '../services/aiRecapService'
import { ApiError, apiRequest } from '../services/api'
import {
  fetchSuperAdminTenantAiConfig,
  testSuperAdminTenantAiConfig,
  updateSuperAdminTenantAiConfig,
} from '../services/superadminPackageService'
import { useAuth } from '../stores/authStore'
import type {
  AiProviderItem,
  SuperAdminAiProviderCode,
  SuperAdminTenant,
  SuperAdminTenantAiOverview,
} from '../types/niatra'
import { getBusinessModeConfig } from '../utils/businessModeConfig'

const PROVIDER_OPTIONS: Array<{
  code: SuperAdminAiProviderCode
  label: string
  defaultModel: string
  hint: string
}> = [
  {
    code: 'gemini',
    label: 'Google Gemini (Disarankan)',
    defaultModel: 'gemini-3.5-flash-lite',
    hint: 'Contoh: gemini-3.5-flash-lite / gemini-2.5-pro',
  },
  {
    code: 'openai',
    label: 'OpenAI (ChatGPT)',
    defaultModel: 'gpt-4o-mini',
    hint: 'Contoh: gpt-4o-mini',
  },
  {
    code: 'anthropic',
    label: 'Anthropic Claude',
    defaultModel: 'claude-3-5-haiku-latest',
    hint: 'Contoh: claude-3-5-haiku-latest',
  },
  {
    code: 'groq',
    label: 'Groq (Llama)',
    defaultModel: 'llama-3.3-70b-versatile',
    hint: 'Contoh: llama-3.3-70b-versatile',
  },
  {
    code: 'deepseek',
    label: 'DeepSeek',
    defaultModel: 'deepseek-chat',
    hint: 'Contoh: deepseek-chat',
  },
  {
    code: 'openrouter',
    label: 'OpenRouter',
    defaultModel: 'google/gemini-3.5-flash-lite',
    hint: 'Contoh: google/gemini-3.5-flash-lite',
  },
  {
    code: 'custom_compatible',
    label: 'Custom Compatible (OpenAI)',
    defaultModel: 'gpt-4o-mini',
    hint: 'Nama model sesuai endpoint kustom',
  },
]

const GEMINI_SUGGESTED_MODELS: Array<{ value: string; label: string }> = [
  { value: 'gemini-3.5-flash-lite', label: 'gemini-3.5-flash-lite (Disarankan)' },
  { value: 'gemini-2.5-pro', label: 'gemini-2.5-pro' },
]

function normalizeDisplayProviderCode(raw?: string | null): SuperAdminAiProviderCode {
  const cleaned = (raw || '').trim().toLowerCase()
  const found = PROVIDER_OPTIONS.find((p) => p.code === cleaned)
  return found ? found.code : 'gemini'
}

export function SuperAdminVendorAiPage() {
  const { user } = useAuth()
  const [searchParams, setSearchParams] = useSearchParams()
  const isSuperAdmin = user?.role === 'superadmin'

  const [tenants, setTenants] = useState<SuperAdminTenant[]>([])
  const [search, setSearch] = useState('')
  const [selectedTenantId, setSelectedTenantId] = useState<string>(
    () => searchParams.get('tenant_id') || '',
  )
  const [loadingTenants, setLoadingTenants] = useState(true)
  const [loadingOverview, setLoadingOverview] = useState(false)
  const [overview, setOverview] = useState<SuperAdminTenantAiOverview | null>(null)

  const [aiEnabled, setAiEnabled] = useState(true)
  const [providerCode, setProviderCode] = useState<SuperAdminAiProviderCode>('gemini')
  const [modelName, setModelName] = useState('gemini-3.5-flash-lite')
  const [apiKeyInput, setApiKeyInput] = useState('')
  const [baseUrlInput, setBaseUrlInput] = useState('')
  const [isPrimary, setIsPrimary] = useState(true)
  const [saving, setSaving] = useState(false)
  const [testing, setTesting] = useState(false)
  const [confirmClear, setConfirmClear] = useState(false)
  const [testLatencyMs, setTestLatencyMs] = useState<number | undefined>(undefined)
  const [showProvidersList, setShowProvidersList] = useState(false)
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null)
  const lastLoadedTenantRef = useRef<string>('')

  const applyOverviewToForm = useCallback((res: SuperAdminTenantAiOverview) => {
    setOverview(res)
    const cfg: TenantAiConfigDto = res.ai_config
    const effectiveCode = normalizeDisplayProviderCode(cfg.ai_provider)
    const matchedRow = res.providers.find((p) => p.provider_code === effectiveCode)
    setAiEnabled(res.raw_ai_api_enabled || (res.raw_has_api_key && cfg.is_connected))
    setProviderCode(effectiveCode)
    setModelName(
      cfg.ai_model ||
        matchedRow?.model_name ||
        PROVIDER_OPTIONS.find((p) => p.code === effectiveCode)?.defaultModel ||
        '',
    )
    setBaseUrlInput(matchedRow?.base_url || '')
    setIsPrimary(true)
    setApiKeyInput('')
    setConfirmClear(false)
    setTestLatencyMs(undefined)
  }, [])

  const loadTenants = useCallback(async () => {
    if (!isSuperAdmin) {
      setLoadingTenants(false)
      return
    }
    setLoadingTenants(true)
    try {
      const list = await apiRequest<SuperAdminTenant[]>('/superadmin/tenants')
      setTenants(list)
      if (list.length > 0) {
        const requested = searchParams.get('tenant_id') || ''
        const chosen =
          (requested && list.some((t) => t.public_id === requested) ? requested : '') ||
          (selectedTenantId && list.some((t) => t.public_id === selectedTenantId)
            ? selectedTenantId
            : list[0].public_id)
        setSelectedTenantId(chosen)
      }
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof ApiError ? err.message : 'Gagal memuat daftar vendor / outlet.',
      })
    } finally {
      setLoadingTenants(false)
    }
  }, [isSuperAdmin, searchParams, selectedTenantId])

  useEffect(() => {
    void loadTenants()
  }, [loadTenants])

  const loadTenantOverview = useCallback(
    async (tenantId: string) => {
      if (!tenantId || !isSuperAdmin) return
      setLoadingOverview(true)
      setFeedback(null)
      try {
        const res = await fetchSuperAdminTenantAiConfig(tenantId)
        lastLoadedTenantRef.current = tenantId
        applyOverviewToForm(res)
      } catch (err) {
        setOverview(null)
        setFeedback({
          type: 'err',
          text:
            err instanceof ApiError
              ? err.message
              : 'Gagal memuat pengaturan API AI vendor ini.',
        })
      } finally {
        setLoadingOverview(false)
      }
    },
    [applyOverviewToForm, isSuperAdmin],
  )

  useEffect(() => {
    if (selectedTenantId && selectedTenantId !== lastLoadedTenantRef.current) {
      void loadTenantOverview(selectedTenantId)
    }
  }, [selectedTenantId, loadTenantOverview])

  const filteredTenants = useMemo(() => {
    const kw = search.trim().toLowerCase()
    if (!kw) return tenants
    return tenants.filter((t) =>
      `${t.name} ${t.owner_name || ''} ${t.city || ''} ${t.subscription_plan}`
        .toLowerCase()
        .includes(kw),
    )
  }, [search, tenants])

  const selectedTenant = useMemo(
    () => tenants.find((t) => t.public_id === selectedTenantId) || null,
    [selectedTenantId, tenants],
  )

  const selectedProviderMeta = useMemo(
    () => PROVIDER_OPTIONS.find((p) => p.code === providerCode) || PROVIDER_OPTIONS[0],
    [providerCode],
  )

  const currentProviderRow = useMemo<AiProviderItem | null>(
    () => overview?.providers.find((p) => p.provider_code === providerCode) || null,
    [overview, providerCode],
  )

  const currentMaskedKey = useMemo(() => {
    if (currentProviderRow?.has_api_key && currentProviderRow.api_key_masked) {
      return currentProviderRow.api_key_masked
    }
    if (
      overview?.ai_config.ai_provider === providerCode &&
      overview.ai_config.has_api_key &&
      overview.ai_config.api_key_masked
    ) {
      return overview.ai_config.api_key_masked
    }
    if (overview?.raw_has_api_key && overview.ai_config.ai_provider === providerCode) {
      return overview.raw_api_key_masked
    }
    return ''
  }, [currentProviderRow, overview, providerCode])

  function handleSelectTenant(nextId: string) {
    setSelectedTenantId(nextId)
    if (nextId) {
      setSearchParams({ tenant_id: nextId }, { replace: true })
    }
  }

  function handleSwitchProvider(nextCode: SuperAdminAiProviderCode) {
    setProviderCode(nextCode)
    setApiKeyInput('')
    setConfirmClear(false)
    const row = overview?.providers.find((p) => p.provider_code === nextCode)
    const meta = PROVIDER_OPTIONS.find((p) => p.code === nextCode)
    setModelName(row?.model_name || meta?.defaultModel || '')
    setBaseUrlInput(row?.base_url || '')
  }

  async function handleSave(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (!selectedTenantId || saving) return
    setSaving(true)
    setFeedback(null)
    try {
      const updated = await updateSuperAdminTenantAiConfig(selectedTenantId, {
        provider_code: providerCode,
        model_name: modelName.trim() || selectedProviderMeta.defaultModel,
        api_key: apiKeyInput.trim() || undefined,
        base_url: baseUrlInput.trim() ? baseUrlInput.trim() : null,
        is_active: aiEnabled,
        is_primary: isPrimary,
        clear_api_key: false,
      })
      applyOverviewToForm(updated)
      setFeedback({
        type: 'ok',
        text: updated.ai_addon_active
          ? `API AI (${updated.ai_config.ai_provider || providerCode}) untuk "${updated.tenant_name}" tersimpan & langsung tersinkron ke Pengaturan Vendor.`
          : `API AI untuk "${updated.tenant_name}" tersimpan & disinkronkan. Usaha baru bisa memakai fitur AI setelah Add-On Asisten AI aktif.`,
      })
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof ApiError ? err.message : 'Gagal menyimpan API AI vendor.',
      })
    } finally {
      setSaving(false)
    }
  }

  async function handleClearKey() {
    if (!selectedTenantId || saving) return
    if (!confirmClear) {
      setConfirmClear(true)
      return
    }
    setSaving(true)
    setFeedback(null)
    try {
      const updated = await updateSuperAdminTenantAiConfig(selectedTenantId, {
        provider_code: providerCode,
        model_name: modelName.trim() || selectedProviderMeta.defaultModel,
        is_active: false,
        is_primary: isPrimary,
        clear_api_key: true,
      })
      applyOverviewToForm(updated)
      setFeedback({
        type: 'ok',
        text: `Kunci API ${selectedProviderMeta.label} pada "${updated.tenant_name}" sudah dihapus dan disinkronkan.`,
      })
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof ApiError ? err.message : 'Gagal menghapus kunci API vendor.',
      })
    } finally {
      setSaving(false)
      setConfirmClear(false)
    }
  }

  async function handleTestConnection() {
    if (!selectedTenantId || testing) return
    setTesting(true)
    setFeedback(null)
    try {
      const result = await testSuperAdminTenantAiConfig(
        selectedTenantId,
        providerCode === 'custom_compatible' ? undefined : providerCode,
      )
      setTestLatencyMs(result.latency_ms)
      await loadTenantOverview(selectedTenantId)
      setFeedback({
        type: result.status === 'success' ? 'ok' : 'err',
        text: result.message,
      })
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof ApiError ? err.message : 'Gagal mengetes koneksi API AI.',
      })
    } finally {
      setTesting(false)
    }
  }

  if (!isSuperAdmin) {
    return (
      <AppShell title="API AI Vendor" subtitle="Akses Terbatas">
        <AccessGuardNotice
          badgeText="Khusus Super Admin"
          title="Halaman API AI Vendor Khusus Super Admin"
          message="Pengelolaan kunci API AI lintas usaha hanya dapat diakses oleh akun Super Admin Niatra."
        />
      </AppShell>
    )
  }

  return (
    <AppShell
      title="API AI Vendor / Outlet"
      subtitle="Input & sinkronkan API AI tiap usaha dari Panel Super Admin"
    >
      <div className="flex flex-col gap-[8px] lg:gap-4">
        {/* Hero */}
        <section className="pond-hero anim-panel-enter rounded-[16px] p-3 shadow-[var(--shadow-card)] lg:flex lg:items-center lg:justify-between lg:gap-4 lg:rounded-[20px] lg:p-5">
          <div className="min-w-0">
            <p className="pond-meta font-bold uppercase tracking-wider text-[var(--aqua-soft)]">
              Kontrol Integrasi AI Terpusat
            </p>
            <h1 className="pond-h1 mt-0.5 text-white">Kelola API AI Per Vendor / Outlet</h1>
            <p className="pond-meta mt-0.5 text-[var(--aqua-soft)]">
              Data yang disimpan di sini langsung tersinkron ke Pengaturan Profil &amp; Integrasi AI milik usaha terpilih.
            </p>
          </div>
          <div className="mt-2.5 flex flex-wrap gap-2 lg:mt-0 lg:shrink-0">
            <Link
              to="/superadmin"
              className="anim-bounce-btn inline-flex min-h-[44px] items-center justify-center rounded-[12px] border border-white/40 bg-white/15 px-3.5 text-[12px] font-extrabold text-white hover:bg-white/25"
            >
              &larr; Daftar Vendor
            </Link>
            <Link
              to="/superadmin/mode-addons"
              className="anim-bounce-btn inline-flex min-h-[44px] items-center justify-center rounded-[12px] bg-white px-3.5 text-[12px] font-extrabold text-[#063A5E] hover:bg-[#D9F0FB]"
            >
              Mode &amp; Add-On
            </Link>
          </div>
        </section>

        {feedback && (
          <div
            role="status"
            aria-live="polite"
            className={`rounded-[14px] border p-3 text-[12.5px] font-semibold ${
              feedback.type === 'ok'
                ? 'border-[#0A6EBD]/30 bg-[#D9F0FB] text-[#063A5E]'
                : 'border-[#EF4444]/35 bg-[#FEE2E2] text-[#DC2626]'
            }`}
          >
            {feedback.text}
          </div>
        )}

        {loadingTenants ? (
          <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
            <CardLoadingSkeleton variant="detail" label="Memuat daftar vendor & outlet..." />
            <CardLoadingSkeleton variant="detail" label="Menyiapkan formulir API AI..." />
          </div>
        ) : tenants.length === 0 ? (
          <div className="pond-card p-4 text-[13px] font-semibold text-[#5B7A8C]">
            Belum ada vendor terdaftar di platform.
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-3 lg:grid-cols-12 lg:gap-4">
            {/* Panel Kiri: Pemilih Vendor & Status Add-On AI */}
            <section className="pond-card flex flex-col gap-3 p-3 lg:col-span-5 lg:p-4">
              <div>
                <h2 className="text-[14.5px] font-extrabold text-[#063A5E]">
                  1. Pilih Vendor / Outlet Target
                </h2>
                <p className="pond-meta text-[#5B7A8C]">
                  Cari usaha lalu pilih untuk melihat atau mengubah API AI khusus usaha tersebut.
                </p>
              </div>

              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Cari nama usaha, owner, atau paket..."
                data-testid="superadmin-ai-vendor-search"
                className="pond-input min-h-[44px] w-full px-3 text-[13px]"
              />

              <div>
                <label
                  htmlFor="superadmin-ai-tenant-select"
                  className="mb-1 block text-[12px] font-bold text-[#063A5E]"
                >
                  Vendor / Outlet Terpilih
                </label>
                <select
                  id="superadmin-ai-tenant-select"
                  data-testid="superadmin-ai-vendor-select"
                  value={selectedTenantId}
                  onChange={(e) => handleSelectTenant(e.target.value)}
                  className="pond-input min-h-[44px] w-full px-3 text-[13px] font-bold text-[#063A5E]"
                >
                  {filteredTenants.map((t) => (
                    <option key={t.public_id} value={t.public_id}>
                      {t.name} ({t.subscription_plan} • {t.owner_name || '-'})
                    </option>
                  ))}
                </select>
              </div>

              {selectedTenant && (
                <div className="rounded-[12px] border border-[#D6EBF7] bg-[#EFF8FD] p-3 text-[12px]">
                  <p className="font-extrabold text-[#063A5E]">{selectedTenant.name}</p>
                  <p className="mt-0.5 text-[#5B7A8C]">
                    Owner: {selectedTenant.owner_name || '-'} ({selectedTenant.owner_identifier || '-'})
                  </p>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    <span className="rounded-full bg-white px-2.5 py-0.5 text-[10.5px] font-extrabold text-[#0A6EBD] border border-[#D6EBF7]">
                      Paket: {overview?.subscription_plan || selectedTenant.subscription_plan}
                    </span>
                    <span className="rounded-full bg-white px-2.5 py-0.5 text-[10.5px] font-extrabold text-[#063A5E] border border-[#D6EBF7]">
                      {getBusinessModeConfig(selectedTenant.business_mode).label}
                    </span>
                  </div>
                </div>
              )}

              {overview && (
                <div
                  data-testid="superadmin-ai-addon-status-box"
                  className={`rounded-[12px] border p-3 text-[12px] ${
                    overview.ai_addon_active
                      ? 'border-[#0A6EBD]/30 bg-[#E6F4FB] text-[#063A5E]'
                      : overview.ai_order_pending
                        ? 'border-[#F59E0B]/45 bg-[#FEF3C7] text-[#92400E]'
                        : 'border-[#2EC5E6]/70 bg-[#EFF8FD] text-[#063A5E]'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-extrabold">Status Add-On Asisten AI</span>
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-[10.5px] font-extrabold ${
                        overview.ai_addon_active
                          ? 'bg-[#0A6EBD] text-white'
                          : overview.ai_order_pending
                            ? 'bg-[#F59E0B] text-white'
                            : 'bg-[#063A5E] text-white'
                      }`}
                    >
                      {overview.ai_addon_status_label}
                    </span>
                  </div>
                  <p className="mt-1 leading-snug">
                    {overview.ai_addon_active
                      ? 'Add-on aktif. API AI yang disimpan akan langsung aktif dan tampil terkoneksi di aplikasi vendor.'
                      : overview.ai_order_pending
                        ? 'Pesanan add-on menunggu ACC Super Admin. Kunci API tetap dapat diisi sekarang dan aktif otomatis setelah ACC.'
                        : 'Paket vendor ini belum menyalakan add-on Asisten AI. Kunci API tetap aman disiapkan di sini, namun vendor baru bisa memakainya setelah add-on aktif.'}
                  </p>
                  {!overview.ai_addon_active && (
                    <div className="mt-2 flex flex-wrap gap-2">
                      <Link
                        to={overview.ai_order_pending ? '/superadmin/addon-orders' : '/superadmin/mode-addons'}
                        className="inline-flex min-h-[44px] items-center rounded-[10px] border border-[#0A6EBD]/35 bg-white px-3 text-[11.5px] font-extrabold text-[#0A6EBD] hover:bg-[#D9F0FB]"
                      >
                        {overview.ai_order_pending ? 'Buka ACC Add-On' : 'Kelola Add-On Vendor'}
                      </Link>
                    </div>
                  )}
                </div>
              )}
            </section>

            {/* Panel Kanan: Form Input & Sinkron API AI Vendor */}
            <section className="pond-card flex flex-col gap-3 p-3 lg:col-span-7 lg:p-4">
              {loadingOverview ? (
                <CardLoadingSkeleton
                  variant="detail"
                  rows={4}
                  label="Mengambil konfigurasi API AI vendor..."
                />
              ) : overview ? (
                <>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h2 className="text-[14.5px] font-extrabold text-[#063A5E]">
                        2. Pengaturan API AI &mdash; {overview.tenant_name}
                      </h2>
                      <p className="pond-meta text-[#5B7A8C]">
                        Disinkronkan otomatis ke form AI Profil Usaha &amp; Integrasi Multi-LLM vendor.
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span
                        data-testid="superadmin-ai-connection-badge"
                        className={`rounded-full px-2.5 py-0.5 text-[10.5px] font-extrabold ${
                          overview.ai_config.is_connected
                            ? 'bg-[#0A6EBD] text-white'
                            : overview.raw_has_api_key
                              ? 'bg-[#D9F0FB] text-[#063A5E]'
                              : 'bg-[#FEF3C7] text-[#B45309]'
                        }`}
                      >
                        {overview.ai_config.is_connected
                          ? 'Terkoneksi di Vendor'
                          : overview.raw_has_api_key
                            ? 'Kunci Tersimpan'
                            : 'Belum Diisi'}
                      </span>
                      <TestStatusBadge
                        status={currentProviderRow?.last_test_status || null}
                        latencyMs={testLatencyMs}
                      />
                    </div>
                  </div>

                  <form onSubmit={(e) => void handleSave(e)} className="space-y-3">
                    <label className="flex min-h-[44px] cursor-pointer items-center justify-between gap-3 rounded-[12px] border border-[#D6EBF7] bg-[#EFF8FD] px-3 py-2">
                      <div className="min-w-0">
                        <p className="text-[12.5px] font-extrabold text-[#063A5E]">
                          Aktifkan API AI Untuk Vendor Ini
                        </p>
                        <p className="text-[11px] text-[#5B7A8C]">
                          Jika aktif dan add-on AI menyala, Rekap AI &amp; Catat Suara siap dipakai vendor.
                        </p>
                      </div>
                      <input
                        type="checkbox"
                        checked={aiEnabled}
                        onChange={(e) => setAiEnabled(e.target.checked)}
                        data-testid="superadmin-ai-enabled-toggle"
                        className="h-5 w-5 shrink-0 accent-[#0A6EBD]"
                      />
                    </label>

                    <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                      <div>
                        <label
                          htmlFor="sa-ai-provider"
                          className="mb-1 block text-[12px] font-bold text-[#063A5E]"
                        >
                          Provider AI
                        </label>
                        <select
                          id="sa-ai-provider"
                          value={providerCode}
                          onChange={(e) =>
                            handleSwitchProvider(e.target.value as SuperAdminAiProviderCode)
                          }
                          data-testid="superadmin-ai-provider-select"
                          className="pond-input min-h-[44px] w-full px-3 text-[13px] font-bold text-[#063A5E]"
                        >
                          {PROVIDER_OPTIONS.map((opt) => (
                            <option key={opt.code} value={opt.code}>
                              {opt.label}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div>
                        <label
                          htmlFor="sa-ai-model"
                          className="mb-1 block text-[12px] font-bold text-[#063A5E]"
                        >
                          Nama Model AI
                        </label>
                        <input
                          id="sa-ai-model"
                          type="text"
                          maxLength={120}
                          value={modelName}
                          onChange={(e) => setModelName(e.target.value)}
                          placeholder={selectedProviderMeta.hint}
                          data-testid="superadmin-ai-model-input"
                          className="pond-input min-h-[44px] w-full px-3 text-[13px]"
                        />
                        {providerCode === 'gemini' && (
                          <div className="mt-1.5 flex flex-wrap gap-1.5">
                            {GEMINI_SUGGESTED_MODELS.map((preset) => {
                              const selected =
                                modelName.trim().toLowerCase() === preset.value.toLowerCase()
                              return (
                                <button
                                  key={preset.value}
                                  type="button"
                                  onClick={() => setModelName(preset.value)}
                                  className={`min-h-[34px] rounded-[9px] border px-2.5 text-[11px] font-bold transition ${
                                    selected
                                      ? 'border-[#0A6EBD] bg-[#0A6EBD] text-white'
                                      : 'border-[#D6EBF7] bg-[#EFF8FD] text-[#063A5E] hover:bg-[#D9F0FB]'
                                  }`}
                                >
                                  {preset.label}
                                </button>
                              )
                            })}
                          </div>
                        )}
                      </div>
                    </div>

                    <SecretInput
                      label={`API Key (${selectedProviderMeta.code.toUpperCase()})`}
                      value={apiKeyInput}
                      onChange={setApiKeyInput}
                      hasStored={Boolean(currentMaskedKey)}
                      maskedValue={currentMaskedKey}
                      placeholder={`Masukkan API Key ${selectedProviderMeta.label}`}
                      showPasteButton
                      pasteTestId="superadmin-ai-paste-btn"
                      inputTestId="superadmin-ai-key-input"
                    />

                    {(providerCode === 'openrouter' || providerCode === 'custom_compatible') && (
                      <div>
                        <label
                          htmlFor="sa-ai-baseurl"
                          className="mb-1 block text-[12px] font-bold text-[#063A5E]"
                        >
                          Base URL (Opsional)
                        </label>
                        <input
                          id="sa-ai-baseurl"
                          type="url"
                          maxLength={255}
                          value={baseUrlInput}
                          onChange={(e) => setBaseUrlInput(e.target.value)}
                          placeholder="https://openrouter.ai/api/v1"
                          className="pond-input min-h-[44px] w-full px-3 text-[12.5px]"
                        />
                      </div>
                    )}

                    <label className="flex min-h-[44px] cursor-pointer items-center gap-2 rounded-[10px] border border-[#D6EBF7] bg-[#F7FBFE] px-3 py-1.5">
                      <input
                        type="checkbox"
                        checked={isPrimary}
                        onChange={(e) => setIsPrimary(e.target.checked)}
                        className="h-4 w-4 accent-[#0A6EBD]"
                      />
                      <span className="text-[12px] font-bold text-[#063A5E]">
                        Jadikan provider AI utama untuk {overview.tenant_name}
                      </span>
                    </label>

                    <TestMessageBox
                      status={currentProviderRow?.last_test_status || null}
                      message={currentProviderRow?.last_test_message || null}
                      latencyMs={testLatencyMs}
                    />

                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                      <button
                        type="submit"
                        disabled={saving}
                        data-testid="superadmin-ai-save-btn"
                        className="pond-btn-primary anim-bounce-btn min-h-[44px] px-4 text-[12.5px] font-extrabold disabled:opacity-60 sm:col-span-1"
                      >
                        {saving ? 'Menyimpan...' : 'Simpan & Sinkronkan'}
                      </button>
                      <button
                        type="button"
                        disabled={testing || !overview.raw_has_api_key || providerCode === 'custom_compatible'}
                        onClick={() => void handleTestConnection()}
                        data-testid="superadmin-ai-test-btn"
                        className="pond-btn-secondary anim-bounce-btn min-h-[44px] px-3 text-[12.5px] font-extrabold disabled:cursor-not-allowed disabled:opacity-55"
                      >
                        {testing ? 'Menguji...' : 'Tes Koneksi AI'}
                      </button>
                      <button
                        type="button"
                        disabled={saving || !currentMaskedKey}
                        onClick={() => void handleClearKey()}
                        data-testid="superadmin-ai-clear-btn"
                        className={`anim-bounce-btn min-h-[44px] rounded-[14px] border px-3 text-[12px] font-extrabold disabled:cursor-not-allowed disabled:opacity-45 ${
                          confirmClear
                            ? 'border-[#EF4444] bg-[#EF4444] text-white'
                            : 'border-[#EF4444]/35 bg-[#FEE2E2]/65 text-[#DC2626] hover:bg-[#FEE2E2]'
                        }`}
                      >
                        {confirmClear ? 'Klik Lagi: Yakin Hapus?' : 'Hapus Kunci'}
                      </button>
                    </div>
                  </form>

                  {/* Ringkasan 6 Provider Tersimpan Milik Vendor */}
                  <div className="border-t border-[#EAF4FA] pt-2.5">
                    <button
                      type="button"
                      onClick={() => setShowProvidersList((prev) => !prev)}
                      className="flex min-h-[44px] w-full items-center justify-between gap-2 rounded-[12px] bg-[#EFF8FD] px-3 text-left text-[12.5px] font-extrabold text-[#063A5E]"
                    >
                      <span>Daftar Penyedia AI Vendor ({overview.providers.filter((p) => p.has_api_key).length} Terisi)</span>
                      <span className="text-[#0A6EBD]">{showProvidersList ? 'Tutup ▲' : 'Lihat ▼'}</span>
                    </button>

                    {showProvidersList && (
                      <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
                        {overview.providers.map((row) => (
                          <div
                            key={row.provider_code}
                            className="flex items-center justify-between gap-2 rounded-[12px] border border-[#D6EBF7] bg-white p-2.5 text-[12px]"
                          >
                            <div className="min-w-0">
                              <p className="truncate font-extrabold text-[#063A5E]">
                                {row.display_name}
                                {row.is_primary ? ' (Utama)' : ''}
                              </p>
                              <p className="truncate text-[11px] text-[#5B7A8C]">
                                {row.model_name} &bull;{' '}
                                {row.has_api_key ? row.api_key_masked : 'Belum ada kunci'}
                              </p>
                            </div>
                            <button
                              type="button"
                              onClick={() =>
                                handleSwitchProvider(normalizeDisplayProviderCode(row.provider_code))
                              }
                              className="min-h-[44px] shrink-0 rounded-[10px] border border-[#0A6EBD]/30 bg-[#E6F4FB] px-2.5 text-[11px] font-extrabold text-[#0A6EBD] hover:bg-[#D9F0FB]"
                            >
                              Pilih
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </>
              ) : null}
            </section>
          </div>
        )}
      </div>
    </AppShell>
  )
}
