import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  IntegrationOwnerShell,
  SecretInput,
  TestMessageBox,
  TestStatusBadge,
} from '../../../components/settings/integrations/IntegrationShared'
import { getOutletAddonStore } from '../../../services/addonStoreService'
import { ApiError } from '../../../services/api'
import {
  getAiProviders,
  saveAiProvider,
  testAiProvider,
} from '../../../services/integrationService'
import { useAuth } from '../../../stores/authStore'
import type { AiProviderItem } from '../../../types/niatra'
import { useAccess } from '../../../utils/access'

interface AiDraft {
  model_name: string
  api_key: string
  is_active: boolean
  is_primary: boolean
  priority_order: number
}

const DEFAULT_GEMINI_MODEL = 'gemini-3.5-flash-lite'
const GEMINI_SUGGESTED_MODELS: Array<{ value: string; label: string }> = [
  { value: 'gemini-3.5-flash-lite', label: 'gemini-3.5-flash-lite (Disarankan)' },
  { value: 'gemini-2.5-pro', label: 'gemini-2.5-pro' },
]

function normalizeDisplayModel(providerCode: string, rawModel: string): string {
  const cleaned = (rawModel || '').trim()
  if (providerCode === 'gemini') {
    const stripped = cleaned.toLowerCase().startsWith('models/') ? cleaned.slice(7).trim() : cleaned
    if (!stripped || stripped.toLowerCase() === 'gemini-2.5-flash') {
      return DEFAULT_GEMINI_MODEL
    }
    return stripped
  }
  if (providerCode === 'openrouter') {
    if (!cleaned || cleaned.toLowerCase() === 'google/gemini-2.5-flash') {
      return 'google/gemini-3.5-flash-lite'
    }
  }
  return cleaned
}

export function IntegrationAiPage() {
  const { user } = useAuth()
  const { hasAddon } = useAccess()
  const isOwner = user?.role === 'owner'
  const aiAddonActive = hasAddon('ai_assistant')

  const [items, setItems] = useState<AiProviderItem[]>([])
  const [drafts, setDrafts] = useState<Record<string, AiDraft>>({})
  const [loading, setLoading] = useState(isOwner)
  const [aiOrderPending, setAiOrderPending] = useState(false)
  const [savingCode, setSavingCode] = useState<string | null>(null)
  const [testingCode, setTestingCode] = useState<string | null>(null)
  const [latencies, setLatencies] = useState<Record<string, number>>({})
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null)

  const syncDrafts = useCallback((rows: AiProviderItem[]) => {
    const next: Record<string, AiDraft> = {}
    rows.forEach((row) => {
      next[row.provider_code] = {
        model_name: normalizeDisplayModel(row.provider_code, row.model_name),
        api_key: '',
        is_active: row.is_active,
        is_primary: row.is_primary,
        priority_order: row.priority_order,
      }
    })
    setDrafts(next)
  }, [])

  const loadAi = useCallback(async () => {
    if (!isOwner) {
      setLoading(false)
      return
    }
    setLoading(true)
    try {
      const [rows, storeRes] = await Promise.all([
        getAiProviders(),
        getOutletAddonStore().catch(() => null),
      ])
      setItems(rows)
      syncDrafts(rows)
      const pending = Boolean(
        storeRes?.recent_orders?.some(
          (ord) =>
            (ord.runtime_addon_code === 'ai_assistant' || ord.addon_code === 'ai_assistant') &&
            ['pending', 'waiting_verification', 'paid'].includes(ord.payment_status),
        ),
      )
      setAiOrderPending(pending)
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof ApiError ? err.message : 'Gagal memuat penyedia AI LLM.',
      })
    } finally {
      setLoading(false)
    }
  }, [isOwner, syncDrafts])

  useEffect(() => {
    void loadAi()
  }, [loadAi])

  function updateDraft(code: string, patch: Partial<AiDraft>) {
    setDrafts((prev) => ({
      ...prev,
      [code]: {
        ...(prev[code] || {
          model_name: '',
          api_key: '',
          is_active: false,
          is_primary: false,
          priority_order: 1,
        }),
        ...patch,
      },
    }))
  }

  async function handleSave(item: AiProviderItem, overridePrimary?: boolean) {
    if (!aiAddonActive) {
      setFeedback({
        type: 'err',
        text: aiOrderPending
          ? 'Pesanan add-on Asisten AI Anda masih menunggu persetujuan Super Admin.'
          : 'Input API belum bisa dilakukan karena add-on Asisten AI belum dipesan atau aktif. Silakan pesan dan aktifkan add-on terlebih dahulu di menu Add-On.',
      })
      return
    }
    const draft = drafts[item.provider_code]
    if (!draft || savingCode) return
    setSavingCode(item.provider_code)
    setFeedback(null)
    try {
      await saveAiProvider(item.provider_code, {
        display_name: item.display_name,
        model_name: draft.model_name.trim(),
        api_key: draft.api_key.trim() || undefined,
        is_active: overridePrimary ? true : draft.is_active,
        is_primary: overridePrimary ?? draft.is_primary,
        priority_order: draft.priority_order,
      })
      setFeedback({
        type: 'ok',
        text: `Konfigurasi ${item.display_name} berhasil disimpan.`,
      })
      await loadAi()
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof ApiError ? err.message : `Gagal menyimpan ${item.display_name}.`,
      })
    } finally {
      setSavingCode(null)
    }
  }

  async function handleTest(item: AiProviderItem) {
    if (!aiAddonActive) {
      setFeedback({
        type: 'err',
        text: 'Tes koneksi AI hanya tersedia setelah add-on Asisten AI aktif.',
      })
      return
    }
    if (testingCode) return
    setTestingCode(item.provider_code)
    setFeedback(null)
    try {
      const result = await testAiProvider(item.provider_code)
      setLatencies((prev) => ({ ...prev, [item.provider_code]: result.latency_ms }))
      setItems((prev) =>
        prev.map((row) =>
          row.provider_code === item.provider_code
            ? {
                ...row,
                last_test_status: result.status,
                last_test_message: result.message,
                last_tested_at: result.tested_at,
              }
            : row,
        ),
      )
      setFeedback({
        type: result.status === 'success' ? 'ok' : 'err',
        text: result.message,
      })
    } catch (err) {
      setFeedback({
        type: 'err',
        text:
          err instanceof ApiError
            ? err.message
            : `Gagal mengetes koneksi ${item.display_name}.`,
      })
    } finally {
      setTestingCode(null)
    }
  }

  return (
    <IntegrationOwnerShell
      appTitle="Integrasi AI (Multi-LLM)"
      appSubtitle="Gemini, OpenAI, Claude, Groq, DeepSeek, OpenRouter"
      headerTitle="Integrasi AI (Multi-LLM)"
      headerSubtitle="Atur kunci API, model default, penyedia utama, dan uji koneksi AI Asisten."
      feedback={feedback}
      loading={loading}
      loadingText="Menyiapkan 6 penyedia AI LLM..."
    >
      {!aiAddonActive && (
        <div
          data-testid="ai-page-addon-locked-banner"
          className="flex flex-col gap-2.5 rounded-[16px] border border-[#2EC5E6]/70 bg-[#EFF8FD] p-3.5 text-[#063A5E] sm:flex-row sm:items-center sm:justify-between"
        >
          <div className="min-w-0">
            <p className="text-[13.5px] font-extrabold">
              {aiOrderPending
                ? 'Pesanan Add-On Asisten AI Menunggu ACC Super Admin'
                : 'Add-On Asisten AI Belum Dipesan atau Belum Aktif'}
            </p>
            <p className="mt-0.5 text-[12px] font-medium leading-relaxed text-[#355E78]">
              {aiOrderPending
                ? 'Input & simpan kunci API akan terbuka otomatis setelah pesanan add-on Asisten AI diverifikasi dan diaktifkan Super Admin.'
                : 'Input API belum bisa dilakukan karena add-on ini belum dipesan atau aktif untuk usaha Anda. Silakan pesan dan aktifkan add-on terlebih dahulu di menu Add-On.'}
            </p>
          </div>
          <Link
            to="/app/settings/addons"
            data-testid="ai-page-goto-addons-btn"
            className="pond-btn-primary anim-bounce-btn inline-flex min-h-[44px] shrink-0 items-center justify-center px-4 text-[12.5px] font-extrabold"
          >
            {aiOrderPending ? 'Cek Status Pesanan Add-On' : 'Pesan & Aktifkan Add-On'}
          </Link>
        </div>
      )}
      <div className="grid grid-cols-1 gap-[6px] lg:grid-cols-2 lg:gap-4">
        {items.map((item) => {
          const draft = drafts[item.provider_code]
          if (!draft) return null
          const isSaving = savingCode === item.provider_code
          const isTesting = testingCode === item.provider_code
          const isConfigured = item.has_api_key

          return (
            <article
              key={item.provider_code}
              className="pond-card flex flex-col justify-between p-2.5 lg:p-4"
            >
              <div>
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <h2 className="pond-h2 text-[var(--blue-navy-text)]">{item.display_name}</h2>
                    <p className="pond-meta text-[var(--text-muted)]">
                      Kode: {item.provider_code.toUpperCase()}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-1">
                    {item.is_primary && (
                      <span className="pond-chip pond-meta bg-[var(--blue-deep)] px-2 py-0.5 font-bold text-white">
                        Utama
                      </span>
                    )}
                    <span
                      className={`pond-chip pond-meta px-2 py-0.5 font-bold ${
                        item.is_active
                          ? 'bg-[var(--blue-pond)] text-white'
                          : isConfigured
                            ? 'bg-[var(--aqua-soft)] text-[var(--blue-deep)]'
                            : 'bg-[var(--blue-water-bg)] text-[var(--text-muted)]'
                      }`}
                    >
                      {item.is_active ? 'Aktif' : isConfigured ? 'Tersimpan' : 'Belum Diatur'}
                    </span>
                    <TestStatusBadge
                      status={item.last_test_status}
                      latencyMs={latencies[item.provider_code]}
                    />
                  </div>
                </div>

                <div className="mt-2.5 space-y-2">
                  <div>
                    <label className="mb-1 block text-[12px] font-bold text-[var(--blue-navy-text)]">
                      Nama Model
                    </label>
                    <input
                      type="text"
                      required
                      disabled={!aiAddonActive}
                      placeholder={
                        item.provider_code === 'gemini'
                          ? 'Contoh: gemini-3.5-flash-lite'
                          : item.provider_code === 'openrouter'
                            ? 'Contoh: google/gemini-3.5-flash-lite'
                            : 'Masukkan nama model AI'
                      }
                      value={draft.model_name}
                      onChange={(e) =>
                        updateDraft(item.provider_code, { model_name: e.target.value })
                      }
                      className="pond-input min-h-[44px] w-full px-3 text-[13px] font-medium disabled:cursor-not-allowed disabled:bg-[#F1F6FA] disabled:text-[#64748B]"
                    />
                    {item.provider_code === 'gemini' && (
                      <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                        {GEMINI_SUGGESTED_MODELS.map((preset) => {
                          const selected =
                            draft.model_name.trim().toLowerCase() === preset.value.toLowerCase()
                          return (
                            <button
                              key={preset.value}
                              type="button"
                              disabled={!aiAddonActive}
                              onClick={() =>
                                updateDraft(item.provider_code, { model_name: preset.value })
                              }
                              className={`min-h-[34px] rounded-[9px] border px-2.5 text-[11px] font-bold transition disabled:cursor-not-allowed disabled:opacity-50 ${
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

                  <SecretInput
                    label="API Key"
                    value={draft.api_key}
                    onChange={(val) => updateDraft(item.provider_code, { api_key: val })}
                    hasStored={item.has_api_key}
                    maskedValue={item.api_key_masked}
                    placeholder={`Masukkan API Key ${item.display_name}`}
                    disabled={!aiAddonActive}
                    showPasteButton
                    pasteTestId={`ai-paste-key-${item.provider_code}`}
                    inputTestId={`ai-key-input-${item.provider_code}`}
                  />

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                    <label
                      className={`flex min-h-[44px] items-center gap-2 rounded-[10px] border border-[var(--border)] bg-[var(--blue-water-bg-2)] px-2.5 py-1 ${
                        aiAddonActive ? 'cursor-pointer' : 'cursor-not-allowed opacity-60'
                      }`}
                    >
                      <input
                        type="checkbox"
                        disabled={!aiAddonActive}
                        checked={draft.is_active}
                        onChange={(e) =>
                          updateDraft(item.provider_code, { is_active: e.target.checked })
                        }
                        className="h-4 w-4 accent-[var(--blue-pond)]"
                      />
                      <span className="text-[12.5px] font-bold text-[var(--blue-navy-text)]">
                        Aktifkan
                      </span>
                    </label>

                    {!item.is_primary && (
                      <button
                        type="button"
                        disabled={isSaving || !aiAddonActive}
                        onClick={() => void handleSave(item, true)}
                        className="min-h-[44px] rounded-[10px] border border-[var(--blue-pond)]/30 bg-[var(--aqua-soft)] px-2.5 text-[12px] font-bold text-[var(--blue-pond)] hover:bg-[var(--aqua-soft)]/80 disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        Jadikan Utama
                      </button>
                    )}
                  </div>

                  <TestMessageBox
                    status={item.last_test_status}
                    message={item.last_test_message}
                    latencyMs={latencies[item.provider_code]}
                  />
                </div>
              </div>

              <div className="mt-2.5 grid grid-cols-2 gap-[6px]">
                <button
                  type="button"
                  disabled={isSaving || !draft.model_name.trim() || !aiAddonActive}
                  onClick={() => void handleSave(item)}
                  className="pond-btn-primary min-h-[44px] w-full text-[13px] disabled:cursor-not-allowed disabled:opacity-55"
                >
                  {isSaving ? 'Menyimpan...' : aiAddonActive ? 'Simpan' : 'Terkunci (Add-On)'}
                </button>
                <button
                  type="button"
                  disabled={isTesting || !item.has_api_key || !aiAddonActive}
                  onClick={() => void handleTest(item)}
                  className="flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-[14px] border border-[var(--blue-pond)]/35 bg-white px-2 text-[12.5px] font-bold text-[var(--blue-pond)] hover:bg-[var(--blue-water-bg-2)] disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {isTesting ? (
                    <>
                      <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-[var(--blue-pond)] border-t-transparent" />
                      <span>Menguji...</span>
                    </>
                  ) : (
                    'Tes Koneksi AI'
                  )}
                </button>
              </div>
            </article>
          )
        })}
      </div>
    </IntegrationOwnerShell>
  )
}
