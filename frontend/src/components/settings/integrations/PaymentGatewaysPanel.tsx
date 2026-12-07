import { useCallback, useEffect, useState } from 'react'
import { ApiError, apiRequest } from '../../../services/api'
import type { IntegrationTestResult, PaymentGatewayItem } from '../../../types/niatra'
import { CardLoadingSkeleton } from '../../CardLoadingSkeleton'
import { SecretInput, TestMessageBox, TestStatusBadge } from './IntegrationShared'

interface PgDraft {
  environment: 'sandbox' | 'production'
  merchant_code: string
  api_key: string
  client_key: string
  webhook_secret: string
  is_active: boolean
  is_primary: boolean
}

interface PaymentGatewaysPanelProps {
  onFeedback: (type: 'ok' | 'err', text: string) => void
}

export function PaymentGatewaysPanel({ onFeedback }: PaymentGatewaysPanelProps) {
  const [items, setItems] = useState<PaymentGatewayItem[]>([])
  const [drafts, setDrafts] = useState<Record<string, PgDraft>>({})
  const [expandedCode, setExpandedCode] = useState<string>('midtrans')
  const [loading, setLoading] = useState(true)
  const [savingCode, setSavingCode] = useState<string | null>(null)
  const [testingCode, setTestingCode] = useState<string | null>(null)
  const [copiedCode, setCopiedCode] = useState<string | null>(null)
  const [latencies, setLatencies] = useState<Record<string, number>>({})

  const syncDrafts = useCallback((rows: PaymentGatewayItem[]) => {
    const next: Record<string, PgDraft> = {}
    rows.forEach((row) => {
      next[row.provider_code] = {
        environment: row.environment || 'sandbox',
        merchant_code: row.merchant_code || '',
        api_key: '',
        client_key: '',
        webhook_secret: '',
        is_active: row.is_active,
        is_primary: row.is_primary,
      }
    })
    setDrafts(next)
  }, [])

  const loadGateways = useCallback(async () => {
    setLoading(true)
    try {
      const rows = await apiRequest<PaymentGatewayItem[]>('/v1/settings/integrations/payment')
      setItems(rows)
      syncDrafts(rows)
      const activeRow = rows.find((r) => r.is_primary || r.is_active)
      if (activeRow) setExpandedCode(activeRow.provider_code)
    } catch (err) {
      onFeedback(
        'err',
        err instanceof ApiError ? err.message : 'Gagal memuat Payment Gateway.',
      )
    } finally {
      setLoading(false)
    }
  }, [onFeedback, syncDrafts])

  useEffect(() => {
    void loadGateways()
  }, [loadGateways])

  function updateDraft(code: string, patch: Partial<PgDraft>) {
    setDrafts((prev) => ({
      ...prev,
      [code]: {
        ...(prev[code] || {
          environment: 'sandbox',
          merchant_code: '',
          api_key: '',
          client_key: '',
          webhook_secret: '',
          is_active: false,
          is_primary: false,
        }),
        ...patch,
      },
    }))
  }

  async function handleSave(item: PaymentGatewayItem, overridePrimary?: boolean) {
    const draft = drafts[item.provider_code]
    if (!draft || savingCode) return
    setSavingCode(item.provider_code)
    try {
      await apiRequest<PaymentGatewayItem>(
        `/v1/settings/integrations/payment/${item.provider_code}`,
        {
          method: 'PUT',
          body: JSON.stringify({
            environment: draft.environment,
            merchant_code: draft.merchant_code.trim() || null,
            api_key: draft.api_key.trim() || undefined,
            client_key: draft.client_key.trim() || undefined,
            webhook_secret: draft.webhook_secret.trim() || undefined,
            is_active: overridePrimary ? true : draft.is_active,
            is_primary: overridePrimary ?? draft.is_primary,
          }),
        },
      )
      onFeedback('ok', `Konfigurasi ${item.display_name} berhasil disimpan.`)
      await loadGateways()
    } catch (err) {
      onFeedback(
        'err',
        err instanceof ApiError ? err.message : `Gagal menyimpan ${item.display_name}.`,
      )
    } finally {
      setSavingCode(null)
    }
  }

  async function handleTest(item: PaymentGatewayItem) {
    if (testingCode) return
    setTestingCode(item.provider_code)
    try {
      const result = await apiRequest<IntegrationTestResult>(
        `/v1/settings/integrations/payment/${item.provider_code}/test`,
        { method: 'POST' },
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
        err instanceof ApiError ? err.message : `Gagal menguji ${item.display_name}.`,
      )
    } finally {
      setTestingCode(null)
    }
  }

  async function handleCopyCallback(code: string, url: string) {
    try {
      await navigator.clipboard.writeText(url)
      setCopiedCode(code)
      setTimeout(() => setCopiedCode(null), 2000)
    } catch {
      onFeedback('err', `Salin manual URL Callback: ${url}`)
    }
  }

  if (loading) {
    return (
      <div className="flex flex-col gap-[8px] lg:grid lg:grid-cols-2 lg:items-start lg:gap-4">
        <CardLoadingSkeleton variant="detail" label="Menyiapkan Payment Gateway Indonesia..." />
        <CardLoadingSkeleton variant="detail" label="Menyiapkan kunci webhook..." />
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
        const needsMerchantCode =
          item.provider_code === 'duitku' ||
          item.provider_code === 'tripay' ||
          item.provider_code === 'midtrans'

        return (
          <article key={item.provider_code} className="pond-card overflow-hidden">
            <button
              type="button"
              onClick={() => setExpandedCode(isOpen ? '' : item.provider_code)}
              aria-expanded={isOpen}
              className="anim-bounce-btn flex w-full items-center justify-between gap-2 p-3 text-left hover:bg-[var(--blue-water-bg-2)] lg:p-4"
            >
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-1.5">
                  <h3 className="pond-h2 text-[var(--blue-navy-text)]">{item.display_name}</h3>
                  <span className="pond-chip pond-meta bg-[var(--blue-water-bg)] px-1.5 py-0.5 font-bold uppercase text-[var(--blue-deep)]">
                    {draft.environment}
                  </span>
                </div>
                <p className="pond-meta mt-0.5 text-[var(--text-muted)]">
                  {item.has_api_key ? `Key: ${item.api_key_masked}` : 'Belum diatur'}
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
              <div className="anim-panel-enter space-y-2.5 border-t border-[var(--border-soft)] p-3 lg:p-4">
                {/* Mode Sandbox / Production */}
                <div>
                  <span className="mb-1 block text-[12px] font-bold text-[var(--blue-navy-text)]">
                    Mode Lingkungan
                  </span>
                  <div className="grid grid-cols-2 gap-[6px]">
                    {(['sandbox', 'production'] as const).map((env) => {
                      const active = draft.environment === env
                      return (
                        <button
                          key={env}
                          type="button"
                          onClick={() => updateDraft(item.provider_code, { environment: env })}
                          className={`anim-bounce-btn h-[36px] rounded-[10px] border text-[12.5px] font-bold capitalize ${
                            active
                              ? 'border-[var(--blue-pond)] bg-[var(--blue-pond)] text-white'
                              : 'border-[var(--border)] bg-[var(--blue-water-bg-2)] text-[var(--blue-navy-text)]'
                          }`}
                        >
                          {env === 'sandbox' ? 'Sandbox (Uji)' : 'Production (Live)'}
                        </button>
                      )
                    })}
                  </div>
                </div>

                {needsMerchantCode && (
                  <div>
                    <label className="mb-1 block text-[12px] font-bold text-[var(--blue-navy-text)]">
                      Kode Merchant {item.provider_code === 'midtrans' ? '(Opsional)' : ''}
                    </label>
                    <input
                      type="text"
                      value={draft.merchant_code}
                      onChange={(e) =>
                        updateDraft(item.provider_code, { merchant_code: e.target.value })
                      }
                      placeholder="Contoh: DS12345 / T1234"
                      className="pond-input w-full px-3 text-[13px]"
                    />
                  </div>
                )}

                <SecretInput
                  label="Server Key / Secret API Key"
                  value={draft.api_key}
                  onChange={(val) => updateDraft(item.provider_code, { api_key: val })}
                  hasStored={item.has_api_key}
                  maskedValue={item.api_key_masked}
                />

                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <SecretInput
                    label="Client / Public Key (Opsional)"
                    value={draft.client_key}
                    onChange={(val) => updateDraft(item.provider_code, { client_key: val })}
                    hasStored={item.has_client_key}
                    maskedValue={item.client_key_masked}
                  />

                  <SecretInput
                    label="Webhook Secret / Private Key"
                    value={draft.webhook_secret}
                    onChange={(val) => updateDraft(item.provider_code, { webhook_secret: val })}
                    hasStored={item.has_webhook_secret}
                    maskedValue={item.webhook_secret_masked}
                  />
                </div>

                {/* URL Callback Read-Only */}
                <div>
                  <label className="mb-1 block text-[12px] font-bold text-[var(--blue-navy-text)]">
                    URL Callback / Webhook Siap Salin
                  </label>
                  <div className="flex items-center gap-[6px]">
                    <input
                      type="text"
                      readOnly
                      value={item.callback_url}
                      className="h-[38px] min-w-0 flex-1 rounded-[10px] border border-[var(--border)] bg-[var(--blue-water-bg-2)] px-2.5 text-[11.5px] font-semibold text-[var(--blue-deep)]"
                    />
                    <button
                      type="button"
                      onClick={() =>
                        void handleCopyCallback(item.provider_code, item.callback_url)
                      }
                      className="anim-bounce-btn h-[38px] shrink-0 rounded-[10px] border border-[var(--blue-pond)]/30 bg-[var(--aqua-soft)] px-3 text-[12px] font-bold text-[var(--blue-pond)]"
                    >
                      {copiedCode === item.provider_code ? 'Tersalin' : 'Salin'}
                    </button>
                  </div>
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
                      Aktifkan Gateway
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

                <TestMessageBox
                  status={item.last_test_status}
                  message={item.last_test_message}
                  latencyMs={latencies[item.provider_code]}
                />

                <div className="grid grid-cols-2 gap-[6px]">
                  <button
                    type="button"
                    disabled={isSaving}
                    onClick={() => void handleSave(item)}
                    className="pond-btn-primary anim-bounce-btn h-[40px] w-full text-[13px] disabled:opacity-60"
                  >
                    {isSaving ? 'Menyimpan...' : 'Simpan'}
                  </button>
                  <button
                    type="button"
                    disabled={isTesting || !item.has_api_key}
                    onClick={() => void handleTest(item)}
                    className="anim-bounce-btn flex h-[40px] w-full items-center justify-center gap-1.5 rounded-[12px] border border-[var(--blue-pond)]/35 bg-white px-2 text-[12.5px] font-bold text-[var(--blue-pond)] hover:bg-[var(--blue-water-bg-2)] disabled:opacity-50"
                  >
                    {isTesting ? (
                      <>
                        <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-[var(--blue-pond)] border-t-transparent" />
                        <span>Menguji...</span>
                      </>
                    ) : (
                      'Tes Koneksi'
                    )}
                  </button>
                </div>
              </div>
            )}
          </article>
        )
      })}
    </div>
  )
}
