import { useCallback, useEffect, useState } from 'react'
import {
  IntegrationOwnerShell,
  SecretInput,
  TestMessageBox,
  TestStatusBadge,
} from '../../../components/settings/integrations/IntegrationShared'
import { ApiError } from '../../../services/api'
import {
  getPaymentGateways,
  savePaymentGateway,
  testPaymentGateway,
} from '../../../services/integrationService'
import { useAuth } from '../../../stores/authStore'
import type { PaymentGatewayItem } from '../../../types/niatra'

interface PgDraft {
  environment: 'sandbox' | 'production'
  merchant_code: string
  api_key: string
  client_key: string
  webhook_secret: string
  is_active: boolean
  is_primary: boolean
}

export function IntegrationPaymentPage() {
  const { user, refreshUser } = useAuth()
  const isOwner = user?.role === 'owner'

  const [items, setItems] = useState<PaymentGatewayItem[]>([])
  const [drafts, setDrafts] = useState<Record<string, PgDraft>>({})
  const [loading, setLoading] = useState(isOwner)
  const [savingCode, setSavingCode] = useState<string | null>(null)
  const [testingCode, setTestingCode] = useState<string | null>(null)
  const [copiedCode, setCopiedCode] = useState<string | null>(null)
  const [latencies, setLatencies] = useState<Record<string, number>>({})
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null)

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
    if (!isOwner) {
      setLoading(false)
      return
    }
    setLoading(true)
    try {
      const rows = await getPaymentGateways()
      setItems(rows)
      syncDrafts(rows)
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof ApiError ? err.message : 'Gagal memuat Payment Gateway.',
      })
    } finally {
      setLoading(false)
    }
  }, [isOwner, syncDrafts])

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
    setFeedback(null)
    try {
      await savePaymentGateway(item.provider_code, {
        environment: draft.environment,
        merchant_code: draft.merchant_code.trim() || null,
        api_key: draft.api_key.trim() || undefined,
        client_key: draft.client_key.trim() || undefined,
        webhook_secret: draft.webhook_secret.trim() || undefined,
        is_active: overridePrimary ? true : draft.is_active,
        is_primary: overridePrimary ?? draft.is_primary,
      })
      setFeedback({
        type: 'ok',
        text: `Konfigurasi ${item.display_name} berhasil disimpan.`,
      })
      await Promise.all([loadGateways(), refreshUser()])
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof ApiError ? err.message : `Gagal menyimpan ${item.display_name}.`,
      })
    } finally {
      setSavingCode(null)
    }
  }

  async function handleTest(item: PaymentGatewayItem) {
    if (testingCode) return
    setTestingCode(item.provider_code)
    setFeedback(null)
    try {
      const result = await testPaymentGateway(item.provider_code)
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
        text: err instanceof ApiError ? err.message : `Gagal menguji ${item.display_name}.`,
      })
    } finally {
      setTestingCode(null)
    }
  }

  async function handleCopyCallback(item: PaymentGatewayItem) {
    try {
      await navigator.clipboard.writeText(item.callback_url)
      setCopiedCode(item.provider_code)
      setFeedback({
        type: 'ok',
        text: `URL Callback ${item.display_name} disalin ke clipboard.`,
      })
      setTimeout(() => setCopiedCode(null), 2000)
    } catch {
      setFeedback({
        type: 'err',
        text: `Salin manual URL Callback: ${item.callback_url}`,
      })
    }
  }

  return (
    <IntegrationOwnerShell
      appTitle="Payment Gateway Indonesia"
      appSubtitle="Midtrans, Xendit, Duitku, Tripay"
      headerTitle="Payment Gateway Indonesia"
      headerSubtitle="Konfigurasi QRIS dinamis & Virtual Account otomatis beserta URL Callback."
      feedback={feedback}
      loading={loading}
      loadingText="Menyiapkan gateway pembayaran Indonesia..."
    >
      <div className="grid grid-cols-1 gap-[6px] lg:grid-cols-2 lg:gap-4">
        {items.map((item) => {
          const draft = drafts[item.provider_code]
          if (!draft) return null
          const isSaving = savingCode === item.provider_code
          const isTesting = testingCode === item.provider_code
          const needsMerchantCode =
            item.provider_code === 'duitku' ||
            item.provider_code === 'tripay' ||
            item.provider_code === 'midtrans'

          return (
            <article
              key={item.provider_code}
              className="pond-card flex flex-col justify-between p-2.5 lg:p-4"
            >
              <div className="space-y-2">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <h2 className="pond-h2 text-[var(--blue-navy-text)]">
                        {item.display_name}
                      </h2>
                      <span className="pond-chip pond-meta bg-[var(--blue-water-bg)] px-1.5 py-0.5 font-bold uppercase text-[var(--blue-deep)]">
                        {draft.environment}
                      </span>
                    </div>
                    <p className="pond-meta text-[var(--text-muted)]">
                      {item.has_api_key ? `Server Key: ${item.api_key_masked}` : 'Belum diatur'}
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
                          className={`min-h-[38px] rounded-[10px] border text-[12.5px] font-bold ${
                            active
                              ? 'border-[var(--blue-pond)] bg-[var(--blue-pond)] text-white'
                              : 'border-[var(--border)] bg-[var(--blue-water-bg-2)] text-[var(--blue-navy-text)]'
                          }`}
                        >
                          {env === 'sandbox' ? 'Sandbox' : 'Production'}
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
                  label="API / Server Key"
                  value={draft.api_key}
                  onChange={(val) => updateDraft(item.provider_code, { api_key: val })}
                  hasStored={item.has_api_key}
                  maskedValue={item.api_key_masked}
                />

                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <SecretInput
                    label="Client / Public Key"
                    value={draft.client_key}
                    onChange={(val) => updateDraft(item.provider_code, { client_key: val })}
                    hasStored={item.has_client_key}
                    maskedValue={item.client_key_masked}
                  />

                  <SecretInput
                    label="Webhook Secret"
                    value={draft.webhook_secret}
                    onChange={(val) => updateDraft(item.provider_code, { webhook_secret: val })}
                    hasStored={item.has_webhook_secret}
                    maskedValue={item.webhook_secret_masked}
                  />
                </div>

                <div>
                  <label className="mb-1 block text-[12px] font-bold text-[var(--blue-navy-text)]">
                    URL Callback (Read-Only)
                  </label>
                  <div className="flex items-center gap-[6px]">
                    <input
                      type="text"
                      readOnly
                      value={item.callback_url}
                      className="h-[40px] min-w-0 flex-1 rounded-[12px] border border-[var(--border)] bg-[var(--blue-water-bg-2)] px-2.5 text-[11.5px] font-semibold text-[var(--blue-deep)]"
                    />
                    <button
                      type="button"
                      onClick={() => void handleCopyCallback(item)}
                      className="min-h-[40px] shrink-0 rounded-[12px] border border-[var(--blue-pond)]/30 bg-[var(--aqua-soft)] px-3 text-[12px] font-bold text-[var(--blue-pond)] hover:bg-[var(--aqua-soft)]/80"
                    >
                      {copiedCode === item.provider_code ? 'Tersalin' : 'Salin'}
                    </button>
                  </div>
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

                <TestMessageBox
                  status={item.last_test_status}
                  message={item.last_test_message}
                  latencyMs={latencies[item.provider_code]}
                />
              </div>

              <div className="mt-2.5 grid grid-cols-2 gap-[6px]">
                <button
                  type="button"
                  disabled={isSaving}
                  onClick={() => void handleSave(item)}
                  className="pond-btn-primary min-h-[42px] w-full text-[13px] disabled:opacity-60"
                >
                  {isSaving ? 'Menyimpan...' : 'Simpan'}
                </button>
                <button
                  type="button"
                  disabled={isTesting || !item.has_api_key}
                  onClick={() => void handleTest(item)}
                  className="flex min-h-[42px] w-full items-center justify-center gap-1.5 rounded-[14px] border border-[var(--blue-pond)]/35 bg-white px-2 text-[12.5px] font-bold text-[var(--blue-pond)] hover:bg-[var(--blue-water-bg-2)] disabled:opacity-50"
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
            </article>
          )
        })}
      </div>
    </IntegrationOwnerShell>
  )
}
