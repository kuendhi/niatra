import { useCallback, useEffect, useState } from 'react'
import { ApiError, apiRequest } from '../../../services/api'
import type { IntegrationTestResult, WhatsappGatewayItem } from '../../../types/niatra'
import { CardLoadingSkeleton } from '../../CardLoadingSkeleton'
import { SecretInput, TestMessageBox, TestStatusBadge } from './IntegrationShared'

interface WaDraft {
  api_token: string
  secret_key: string
  sender_number: string
  base_url: string
  is_active: boolean
  is_primary: boolean
}

interface WhatsappGatewaysPanelProps {
  onFeedback: (type: 'ok' | 'err', text: string) => void
}

export function WhatsappGatewaysPanel({ onFeedback }: WhatsappGatewaysPanelProps) {
  const [items, setItems] = useState<WhatsappGatewayItem[]>([])
  const [drafts, setDrafts] = useState<Record<string, WaDraft>>({})
  const [expandedCode, setExpandedCode] = useState<string>('fonnte')
  const [loading, setLoading] = useState(true)
  const [savingCode, setSavingCode] = useState<string | null>(null)
  const [testingCode, setTestingCode] = useState<string | null>(null)
  const [testPhoneMap, setTestPhoneMap] = useState<Record<string, string>>({})
  const [latencies, setLatencies] = useState<Record<string, number>>({})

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
    setLoading(true)
    try {
      const rows = await apiRequest<WhatsappGatewayItem[]>('/v1/settings/integrations/whatsapp')
      setItems(rows)
      syncDrafts(rows)
      const activeRow = rows.find((r) => r.is_primary || r.is_active)
      if (activeRow) setExpandedCode(activeRow.provider_code)
    } catch (err) {
      onFeedback(
        'err',
        err instanceof ApiError ? err.message : 'Gagal memuat WhatsApp Gateway.',
      )
    } finally {
      setLoading(false)
    }
  }, [onFeedback, syncDrafts])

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
    try {
      await apiRequest<WhatsappGatewayItem>(
        `/v1/settings/integrations/whatsapp/${item.provider_code}`,
        {
          method: 'PUT',
          body: JSON.stringify({
            api_token: draft.api_token.trim() || undefined,
            secret_key: draft.secret_key.trim() || undefined,
            sender_number: draft.sender_number.trim() || null,
            base_url:
              item.provider_code === 'wablas' ? draft.base_url.trim() || null : null,
            is_active: overridePrimary ? true : draft.is_active,
            is_primary: overridePrimary ?? draft.is_primary,
          }),
        },
      )
      onFeedback('ok', `Konfigurasi ${item.display_name} berhasil disimpan.`)
      await loadWa()
    } catch (err) {
      onFeedback(
        'err',
        err instanceof ApiError ? err.message : `Gagal menyimpan ${item.display_name}.`,
      )
    } finally {
      setSavingCode(null)
    }
  }

  async function handleTest(item: WhatsappGatewayItem) {
    const phone = (testPhoneMap[item.provider_code] || '').trim()
    if (testingCode || !phone) {
      if (!phone) onFeedback('err', 'Masukkan nomor WhatsApp tujuan tes terlebih dahulu.')
      return
    }
    setTestingCode(item.provider_code)
    try {
      const result = await apiRequest<IntegrationTestResult>(
        `/v1/settings/integrations/whatsapp/${item.provider_code}/test`,
        {
          method: 'POST',
          body: JSON.stringify({ test_phone: phone }),
        },
      )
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
      onFeedback(result.status === 'success' ? 'ok' : 'err', result.message)
    } catch (err) {
      onFeedback(
        'err',
        err instanceof ApiError ? err.message : `Gagal mengirim tes via ${item.display_name}.`,
      )
    } finally {
      setTestingCode(null)
    }
  }

  if (loading) {
    return (
      <div className="flex flex-col gap-[8px] lg:grid lg:grid-cols-2 lg:items-start lg:gap-4">
        <CardLoadingSkeleton variant="detail" label="Menyiapkan WhatsApp Gateway Indonesia..." />
        <CardLoadingSkeleton variant="detail" label="Menyiapkan status koneksi WhatsApp..." />
      </div>
    )
  }

  return (
    <div className="flex flex-col gap-[8px] lg:grid lg:grid-cols-2 lg:items-start lg:gap-4">
      {items.map((item) => {
        const draft = drafts[item.provider_code]
        if (!draft) return null
        const isOpen = expandedCode === item.provider_code
        const isSaving = savingCode === item.provider_code
        const isTesting = testingCode === item.provider_code
        const isWablas = item.provider_code === 'wablas'

        return (
          <article key={item.provider_code} className="pond-card overflow-hidden">
            <button
              type="button"
              onClick={() => setExpandedCode(isOpen ? '' : item.provider_code)}
              aria-expanded={isOpen}
              className="flex w-full items-center justify-between gap-2 p-3 text-left transition hover:bg-[var(--blue-water-bg-2)] lg:p-4"
            >
              <div className="min-w-0">
                <h3 className="pond-h2 text-[var(--blue-navy-text)]">{item.display_name}</h3>
                <p className="pond-meta text-[var(--text-muted)]">
                  {item.has_api_token
                    ? `Token: ${item.api_token_masked}`
                    : 'Token belum diatur'}
                </p>
              </div>
              <div className="flex shrink-0 flex-wrap items-center justify-end gap-1">
                {item.is_primary && (
                  <span className="pond-chip pond-meta bg-[var(--blue-deep)] px-2 py-0.5 font-bold text-white">
                    Utama
                  </span>
                )}
                <span
                  className={`pond-chip pond-meta px-2 py-0.5 font-bold ${
                    item.is_active
                      ? 'bg-[var(--aqua-soft)] text-[var(--blue-pond)]'
                      : 'bg-[var(--blue-water-bg)] text-[var(--text-muted)]'
                  }`}
                >
                  {item.is_active ? 'Aktif' : 'Nonaktif'}
                </span>
                <TestStatusBadge status={item.last_test_status} />
                <span className="ml-1 text-[12px] font-bold text-[var(--blue-pond)]">
                  {isOpen ? '▲' : '▼'}
                </span>
              </div>
            </button>

            {isOpen && (
              <div className="space-y-2.5 border-t border-[var(--border-soft)] p-3 lg:p-4">
                <SecretInput
                  label="API Token / Device Key"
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
                    Nomor WA Pengirim (Opsional)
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

                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="flex cursor-pointer items-center gap-2 rounded-[10px] border border-[var(--border)] bg-[var(--blue-water-bg-2)] px-2.5 py-1.5">
                    <input
                      type="checkbox"
                      checked={draft.is_active}
                      onChange={(e) =>
                        updateDraft(item.provider_code, { is_active: e.target.checked })
                      }
                      className="h-4 w-4 accent-[var(--blue-pond)]"
                    />
                    <span className="text-[12.5px] font-bold text-[var(--blue-navy-text)]">
                      Aktifkan WA
                    </span>
                  </label>

                  {!item.is_primary && (
                    <button
                      type="button"
                      disabled={isSaving}
                      onClick={() => void handleSave(item, true)}
                      className="h-[32px] rounded-[10px] border border-[var(--blue-pond)]/30 bg-[var(--aqua-soft)] px-2.5 text-[12px] font-bold text-[var(--blue-pond)]"
                    >
                      Jadikan Utama
                    </button>
                  )}
                </div>

                <button
                  type="button"
                  disabled={isSaving}
                  onClick={() => void handleSave(item)}
                  className="pond-btn-primary h-[40px] w-full text-[13px] disabled:opacity-60"
                >
                  {isSaving ? 'Menyimpan...' : `Simpan ${item.display_name}`}
                </button>

                {/* Panel Uji Kirim WA */}
                <div className="rounded-[12px] border border-[var(--border)] bg-[var(--blue-water-bg-2)] p-2.5">
                  <p className="text-[12px] font-bold text-[var(--blue-navy-text)]">
                    Uji Kirim WhatsApp
                  </p>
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
                      className="flex h-[40px] shrink-0 items-center gap-1.5 rounded-[12px] border border-[var(--blue-pond)] bg-[var(--aqua-soft)] px-3 text-[12.5px] font-bold text-[var(--blue-pond)] disabled:opacity-50"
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
              </div>
            )}
          </article>
        )
      })}
    </div>
  )
}
