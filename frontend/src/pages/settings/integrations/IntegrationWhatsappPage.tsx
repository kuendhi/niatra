import { useCallback, useEffect, useState } from 'react'
import {
  IntegrationOwnerShell,
  SecretInput,
  TestMessageBox,
  TestStatusBadge,
} from '../../../components/settings/integrations/IntegrationShared'
import { ApiError } from '../../../services/api'
import {
  getWhatsappGateways,
  saveWhatsappGateway,
  testWhatsappGateway,
} from '../../../services/integrationService'
import { useAuth } from '../../../stores/authStore'
import type { WhatsappGatewayItem } from '../../../types/niatra'

interface WaDraft {
  api_token: string
  secret_key: string
  sender_number: string
  base_url: string
  is_active: boolean
  is_primary: boolean
}

export function IntegrationWhatsappPage() {
  const { user } = useAuth()
  const isOwner = user?.role === 'owner'

  const [items, setItems] = useState<WhatsappGatewayItem[]>([])
  const [drafts, setDrafts] = useState<Record<string, WaDraft>>({})
  const [loading, setLoading] = useState(isOwner)
  const [savingCode, setSavingCode] = useState<string | null>(null)
  const [testingCode, setTestingCode] = useState<string | null>(null)
  const [testPhoneMap, setTestPhoneMap] = useState<Record<string, string>>({})
  const [latencies, setLatencies] = useState<Record<string, number>>({})
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null)

  const syncDrafts = useCallback((rows: WhatsappGatewayItem[]) => {
    const next: Record<string, WaDraft> = {}
    rows.forEach((row) => {
      next[row.provider_code] = {
        api_token: '',
        secret_key: '',
        sender_number: row.sender_number || '',
        base_url: row.base_url || '',
        is_active: row.is_active,
        is_primary: row.is_primary,
      }
    })
    setDrafts(next)
  }, [])

  const loadWa = useCallback(async () => {
    if (!isOwner) {
      setLoading(false)
      return
    }
    setLoading(true)
    try {
      const rows = await getWhatsappGateways()
      setItems(rows)
      syncDrafts(rows)
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof ApiError ? err.message : 'Gagal memuat WhatsApp Gateway.',
      })
    } finally {
      setLoading(false)
    }
  }, [isOwner, syncDrafts])

  useEffect(() => {
    void loadWa()
  }, [loadWa])

  function updateDraft(code: string, patch: Partial<WaDraft>) {
    setDrafts((prev) => ({
      ...prev,
      [code]: {
        ...(prev[code] || {
          api_token: '',
          secret_key: '',
          sender_number: '',
          base_url: '',
          is_active: false,
          is_primary: false,
        }),
        ...patch,
      },
    }))
  }

  async function handleSave(item: WhatsappGatewayItem, overridePrimary?: boolean) {
    const draft = drafts[item.provider_code]
    if (!draft || savingCode) return
    setSavingCode(item.provider_code)
    setFeedback(null)
    try {
      await saveWhatsappGateway(item.provider_code, {
        api_token: draft.api_token.trim() || undefined,
        secret_key: draft.secret_key.trim() || undefined,
        sender_number: draft.sender_number.trim() || null,
        base_url: item.provider_code === 'wablas' ? draft.base_url.trim() || null : null,
        is_active: overridePrimary ? true : draft.is_active,
        is_primary: overridePrimary ?? draft.is_primary,
      })
      setFeedback({
        type: 'ok',
        text: `Konfigurasi ${item.display_name} berhasil disimpan.`,
      })
      await loadWa()
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof ApiError ? err.message : `Gagal menyimpan ${item.display_name}.`,
      })
    } finally {
      setSavingCode(null)
    }
  }

  async function handleTest(item: WhatsappGatewayItem) {
    const phone = (testPhoneMap[item.provider_code] || '').trim()
    if (testingCode || !phone) {
      if (!phone) {
        setFeedback({
          type: 'err',
          text: 'Masukkan nomor WhatsApp tujuan tes terlebih dahulu.',
        })
      }
      return
    }
    setTestingCode(item.provider_code)
    setFeedback(null)
    try {
      const result = await testWhatsappGateway(item.provider_code, phone)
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
          err instanceof ApiError ? err.message : `Gagal mengirim tes via ${item.display_name}.`,
      })
    } finally {
      setTestingCode(null)
    }
  }

  return (
    <IntegrationOwnerShell
      appTitle="WhatsApp Gateway Indonesia"
      appSubtitle="Fonnte, Wablas, Starsender"
      headerTitle="WhatsApp Gateway Indonesia"
      headerSubtitle="Kirim nota lunas & pengingat jatuh tempo otomatis lewat WA Farm."
      feedback={feedback}
      loading={loading}
      loadingText="Menyiapkan WhatsApp Gateway Indonesia..."
    >
      <div className="grid grid-cols-1 gap-[6px] lg:grid-cols-2 lg:gap-4">
        {items.map((item) => {
          const draft = drafts[item.provider_code]
          if (!draft) return null
          const isSaving = savingCode === item.provider_code
          const isTesting = testingCode === item.provider_code
          const isWablas = item.provider_code === 'wablas'

          return (
            <article
              key={item.provider_code}
              className="pond-card flex flex-col justify-between p-2.5 lg:p-4"
            >
              <div className="space-y-2">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <h2 className="pond-h2 text-[var(--blue-navy-text)]">{item.display_name}</h2>
                    <p className="pond-meta text-[var(--text-muted)]">
                      {item.has_api_token
                        ? `Token: ${item.api_token_masked}`
                        : 'Token belum diatur'}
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
                          : 'bg-[var(--blue-water-bg)] text-[var(--text-muted)]'
                      }`}
                    >
                      {item.is_active ? 'Aktif' : 'Nonaktif'}
                    </span>
                    <TestStatusBadge
                      status={item.last_test_status}
                      latencyMs={latencies[item.provider_code]}
                    />
                  </div>
                </div>

                <SecretInput
                  label="API Token"
                  value={draft.api_token}
                  onChange={(val) => updateDraft(item.provider_code, { api_token: val })}
                  hasStored={item.has_api_token}
                  maskedValue={item.api_token_masked}
                />

                {isWablas && (
                  <>
                    <SecretInput
                      label="Secret Key (Wablas)"
                      value={draft.secret_key}
                      onChange={(val) => updateDraft(item.provider_code, { secret_key: val })}
                      hasStored={item.has_secret_key}
                      maskedValue={item.secret_key_masked}
                    />
                    <div>
                      <label className="mb-1 block text-[12px] font-bold text-[var(--blue-navy-text)]">
                        Base URL Server Wablas
                      </label>
                      <input
                        type="url"
                        value={draft.base_url}
                        onChange={(e) =>
                          updateDraft(item.provider_code, { base_url: e.target.value })
                        }
                        placeholder="https://pati.wablas.com"
                        className="pond-input w-full px-3 text-[13px]"
                      />
                    </div>
                  </>
                )}

                <div>
                  <label className="mb-1 block text-[12px] font-bold text-[var(--blue-navy-text)]">
                    Nomor Pengirim (Opsional)
                  </label>
                  <input
                    type="text"
                    value={draft.sender_number}
                    onChange={(e) =>
                      updateDraft(item.provider_code, { sender_number: e.target.value })
                    }
                    placeholder="081234567890"
                    className="pond-input w-full px-3 text-[13px] tabular-nums"
                  />
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                  <label className="flex min-h-[36px] cursor-pointer items-center gap-2 rounded-[10px] border border-[var(--border)] bg-[var(--blue-water-bg-2)] px-2.5 py-1">
                    <input
                      type="checkbox"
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
                      disabled={isSaving}
                      onClick={() => void handleSave(item, true)}
                      className="min-h-[36px] rounded-[10px] border border-[var(--blue-pond)]/30 bg-[var(--aqua-soft)] px-2.5 text-[12px] font-bold text-[var(--blue-pond)] hover:bg-[var(--aqua-soft)]/80 disabled:opacity-50"
                    >
                      Jadikan Utama
                    </button>
                  )}
                </div>

                <button
                  type="button"
                  disabled={isSaving}
                  onClick={() => void handleSave(item)}
                  className="pond-btn-primary min-h-[42px] w-full text-[13px] disabled:opacity-60"
                >
                  {isSaving ? 'Menyimpan...' : `Simpan ${item.display_name}`}
                </button>
              </div>

              <div className="mt-2.5 rounded-[12px] border border-[var(--border)] bg-[var(--blue-water-bg-2)] p-2.5">
                <p className="text-[12px] font-bold text-[var(--blue-navy-text)]">Uji Kirim WA</p>
                <div className="mt-1.5 flex items-center gap-[6px]">
                  <input
                    type="text"
                    value={testPhoneMap[item.provider_code] || ''}
                    onChange={(e) =>
                      setTestPhoneMap((prev) => ({
                        ...prev,
                        [item.provider_code]: e.target.value,
                      }))
                    }
                    placeholder="0812xxxx"
                    className="pond-input min-w-0 flex-1 bg-white px-2.5 text-[13px] tabular-nums"
                  />
                  <button
                    type="button"
                    disabled={
                      isTesting ||
                      !item.has_api_token ||
                      !(testPhoneMap[item.provider_code] || '').trim()
                    }
                    onClick={() => void handleTest(item)}
                    className="flex min-h-[42px] shrink-0 items-center gap-1.5 rounded-[12px] border border-[var(--blue-pond)] bg-[var(--aqua-soft)] px-3 text-[12.5px] font-bold text-[var(--blue-pond)] disabled:opacity-50"
                  >
                    {isTesting ? (
                      <>
                        <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-[var(--blue-pond)] border-t-transparent" />
                        <span>Kirim...</span>
                      </>
                    ) : (
                      'Kirim WA Tes'
                    )}
                  </button>
                </div>
                <div className="mt-2">
                  <TestMessageBox
                    status={item.last_test_status}
                    message={item.last_test_message}
                    latencyMs={latencies[item.provider_code]}
                  />
                </div>
              </div>
            </article>
          )
        })}
      </div>
    </IntegrationOwnerShell>
  )
}
