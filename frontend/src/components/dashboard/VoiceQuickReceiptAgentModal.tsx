import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { BottomSheetModal } from '../BottomSheetModal'
import { VoiceMicButton } from '../VoiceMicButton'
import {
  extractSpokenQuickReceiptCustomerPreview,
  getVoiceQuickReceiptStatus,
  matchTenantCustomerByName,
  submitVoiceQuickReceiptTurn,
  type VoiceQuickReceiptAgentResponseDto,
  type VoiceQuickReceiptDraftStateDto,
  type VoiceQuickReceiptFieldKey,
} from '../../services/aiVoiceQuickReceiptService'
import type {
  VoiceSaleConversationTurnDto,
  VoiceSaleStatusResponseDto,
} from '../../services/aiVoiceSaleService'
import {
  readCachedCustomerSuggestions,
  refreshCustomerSuggestionsCache,
  type CustomerSuggestionDto,
} from '../../services/customerService'
import type { CustomerInvoiceDto } from '../../services/invoiceService'
import { useAuth } from '../../stores/authStore'
import { formatRupiah } from '../../utils/formatters'

interface VoiceQuickReceiptAgentModalProps {
  open: boolean
  onClose: () => void
  onInvoiceSaved?: (invoice: CustomerInvoiceDto) => void
  initialAiStatus?: VoiceSaleStatusResponseDto | null
}

const DEFAULT_WALKIN_CUSTOMER = 'Walk-in Customer'

const EMPTY_DRAFT: VoiceQuickReceiptDraftStateDto = {
  customer_name: DEFAULT_WALKIN_CUSTOMER,
  customer_public_id: null,
  customer_matched: false,
  customer_similarity_pct: null,
  customer_whatsapp: null,
  billing_mode: 'one_time',
  recurring_frequency: null,
  due_date: null,
  item_name: null,
  item_type: 'goods',
  qty: '1.00',
  unit: 'unit',
  unit_price: null,
  initial_paid_amount: '0.00',
  is_fully_paid: false,
  payment_method: 'cash',
  notes: null,
}

const INITIAL_ASSISTANT_GREETING =
  'Halo! Sebutkan kuitansi yang ingin dibuat: uraian/item, jumlah (opsional), & harga/nominalnya (nama pelanggan default Walk-in Customer jika tidak disebut).'

const FIELD_ORDER: Array<{ key: VoiceQuickReceiptFieldKey; label: string }> = [
  { key: 'customer_name', label: 'Nama Pelanggan' },
  { key: 'item_name', label: 'Item / Uraian Kuitansi' },
  { key: 'qty', label: 'Jumlah & Jenis' },
  { key: 'unit_price', label: 'Harga Satuan' },
]

export function VoiceQuickReceiptAgentModal({
  open,
  onClose,
  onInvoiceSaved,
  initialAiStatus = null,
}: VoiceQuickReceiptAgentModalProps) {
  const { user } = useAuth()
  const navigate = useNavigate()
  const location = useLocation()

  const [statusLoading, setStatusLoading] = useState(!initialAiStatus)
  const [aiStatus, setAiStatus] = useState<VoiceSaleStatusResponseDto | null>(initialAiStatus)
  const [statusError, setStatusError] = useState<string | null>(null)
  const [micAutoStartSignal, setMicAutoStartSignal] = useState(0)
  const [micStopSignal, setMicStopSignal] = useState(0)
  const [micRestartSignal, setMicRestartSignal] = useState(0)

  const [draft, setDraft] = useState<VoiceQuickReceiptDraftStateDto>(EMPTY_DRAFT)
  const [messages, setMessages] = useState<VoiceSaleConversationTurnDto[]>([
    { role: 'assistant', text: INITIAL_ASSISTANT_GREETING },
  ])
  const [utterance, setUtterance] = useState('')
  const [knownCustomers, setKnownCustomers] = useState<CustomerSuggestionDto[]>(() =>
    readCachedCustomerSuggestions(),
  )
  const [submitting, setSubmitting] = useState(false)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)
  const [savedResult, setSavedResult] = useState<VoiceQuickReceiptAgentResponseDto | null>(null)

  const wasListeningRef = useRef(false)
  const hasAutoStartedForOpenRef = useRef(false)
  const suppressNextAutoSendRef = useRef(false)
  const sessionTokenRef = useRef(0)
  const autoSendTimerRef = useRef<number | null>(null)
  const utteranceRef = useRef(utterance)
  utteranceRef.current = utterance

  const resetConversation = useCallback(() => {
    if (autoSendTimerRef.current !== null) {
      window.clearTimeout(autoSendTimerRef.current)
      autoSendTimerRef.current = null
    }
    wasListeningRef.current = false
    utteranceRef.current = ''
    setDraft({ ...EMPTY_DRAFT })
    setMessages([{ role: 'assistant', text: INITIAL_ASSISTANT_GREETING }])
    setUtterance('')
    setErrorMsg(null)
    setSavedResult(null)
    setSubmitting(false)
  }, [])

  useEffect(() => {
    if (!open) {
      sessionTokenRef.current += 1
      if (autoSendTimerRef.current !== null) {
        window.clearTimeout(autoSendTimerRef.current)
        autoSendTimerRef.current = null
      }
      wasListeningRef.current = false
      suppressNextAutoSendRef.current = true
      hasAutoStartedForOpenRef.current = false
      setMicStopSignal((prev) => prev + 1)
      setMicAutoStartSignal(0)
      return
    }
    sessionTokenRef.current += 1
    suppressNextAutoSendRef.current = false
    resetConversation()
    hasAutoStartedForOpenRef.current = false
    setMicAutoStartSignal(0)
    let active = true
    if (initialAiStatus) {
      setAiStatus(initialAiStatus)
      setStatusLoading(false)
    } else {
      setStatusLoading(true)
    }
    setStatusError(null)
    void getVoiceQuickReceiptStatus(user?.branch_id)
      .then((res) => {
        if (active) setAiStatus(res)
      })
      .catch((err) => {
        if (active && !initialAiStatus) {
          setAiStatus(null)
          setStatusError(
            err instanceof Error
              ? err.message
              : 'Gagal memeriksa pengaturan API AI usaha.',
          )
        }
      })
      .finally(() => {
        if (active) setStatusLoading(false)
      })

    void refreshCustomerSuggestionsCache()
      .then((items) => {
        if (active && items.length > 0) setKnownCustomers(items)
      })
      .catch(() => {
        // Fallback ke cache lokal
      })

    return () => {
      active = false
    }
  }, [initialAiStatus, open, resetConversation, user?.branch_id])

  useEffect(() => {
    if (!open || statusLoading || hasAutoStartedForOpenRef.current) return
    if (aiStatus?.is_connected && !savedResult) {
      hasAutoStartedForOpenRef.current = true
      setMicAutoStartSignal((prev) => prev + 1)
    }
  }, [aiStatus?.is_connected, open, savedResult, statusLoading])

  const previewCustomerResolution = useMemo(() => {
    const spoken = extractSpokenQuickReceiptCustomerPreview(utterance)
    if (spoken) {
      return matchTenantCustomerByName(spoken, knownCustomers)
    }
    const draftName = draft.customer_name?.trim() || DEFAULT_WALKIN_CUSTOMER
    if (
      draftName.toLowerCase() !== DEFAULT_WALKIN_CUSTOMER.toLowerCase() &&
      !draft.customer_matched &&
      knownCustomers.length > 0
    ) {
      return matchTenantCustomerByName(draftName, knownCustomers)
    }
    return {
      customerName: draftName,
      customerPublicId: draft.customer_public_id ?? null,
      matched: Boolean(draft.customer_matched),
      similarityPct: draft.customer_similarity_pct ?? null,
    }
  }, [
    draft.customer_matched,
    draft.customer_name,
    draft.customer_public_id,
    draft.customer_similarity_pct,
    knownCustomers,
    utterance,
  ])

  const estimatedTotal = useMemo(() => {
    const q = Number(draft.qty || 1)
    const p = Number(draft.unit_price || 0)
    if (!Number.isFinite(q) || !Number.isFinite(p) || q <= 0 || p <= 0) return null
    return q * p
  }, [draft.qty, draft.unit_price])

  const sendUtteranceToAgent = useCallback(
    async (rawText: string) => {
      const cleanText = rawText.trim()
      if (!cleanText || submitting || savedResult) return
      if (aiStatus && !aiStatus.is_connected) {
        setErrorMsg(aiStatus.connection_message)
        return
      }

      const activeToken = sessionTokenRef.current
      setSubmitting(true)
      setErrorMsg(null)
      const nextHistory: VoiceSaleConversationTurnDto[] = [
        ...messages,
        { role: 'user', text: cleanText },
      ]
      setMessages(nextHistory)
      setUtterance('')
      utteranceRef.current = ''

      const outgoingDraft: VoiceQuickReceiptDraftStateDto = {
        ...draft,
        customer_name:
          previewCustomerResolution.customerName || DEFAULT_WALKIN_CUSTOMER,
        customer_public_id: previewCustomerResolution.customerPublicId,
        customer_matched: previewCustomerResolution.matched,
        customer_similarity_pct: previewCustomerResolution.similarityPct,
      }

      try {
        const res = await submitVoiceQuickReceiptTurn({
          utterance: cleanText,
          branch_public_id: user?.branch_id || null,
          draft: outgoingDraft,
          history: messages,
        })
        if (sessionTokenRef.current !== activeToken) return
        setDraft({
          ...res.draft,
          customer_name: res.draft.customer_name?.trim() || DEFAULT_WALKIN_CUSTOMER,
          customer_public_id: res.draft.customer_public_id ?? null,
          customer_matched: Boolean(res.draft.customer_matched),
          customer_similarity_pct: res.draft.customer_similarity_pct ?? null,
        })
        setMessages((prev) => [
          ...prev,
          { role: 'assistant', text: res.assistant_message },
        ])
        if (res.status === 'saved' && res.invoice) {
          suppressNextAutoSendRef.current = true
          setMicStopSignal((prev) => prev + 1)
          setSavedResult(res)
          void refreshCustomerSuggestionsCache()
          onInvoiceSaved?.(res.invoice)
        }
      } catch (err) {
        if (sessionTokenRef.current !== activeToken) return
        setErrorMsg(
          err instanceof Error
            ? err.message
            : 'Perintah suara kuitansi belum berhasil diproses AI. Coba ucapkan ulang.',
        )
      } finally {
        if (sessionTokenRef.current === activeToken) {
          setSubmitting(false)
        }
      }
    },
    [
      aiStatus,
      draft,
      messages,
      onInvoiceSaved,
      previewCustomerResolution,
      savedResult,
      submitting,
      user?.branch_id,
    ],
  )

  const handleListeningChange = useCallback(
    (listening: boolean) => {
      if (listening) {
        suppressNextAutoSendRef.current = false
        wasListeningRef.current = true
        if (autoSendTimerRef.current !== null) {
          window.clearTimeout(autoSendTimerRef.current)
          autoSendTimerRef.current = null
        }
        return
      }
      if (suppressNextAutoSendRef.current) {
        suppressNextAutoSendRef.current = false
        wasListeningRef.current = false
        if (autoSendTimerRef.current !== null) {
          window.clearTimeout(autoSendTimerRef.current)
          autoSendTimerRef.current = null
        }
        return
      }
      if (wasListeningRef.current) {
        wasListeningRef.current = false
        if (autoSendTimerRef.current !== null) {
          window.clearTimeout(autoSendTimerRef.current)
        }
        autoSendTimerRef.current = window.setTimeout(() => {
          autoSendTimerRef.current = null
          const latest = utteranceRef.current.trim()
          if (latest && !savedResult) {
            void sendUtteranceToAgent(latest)
          }
        }, 280)
      }
    },
    [savedResult, sendUtteranceToAgent],
  )

  const handleRepeatRecording = useCallback(() => {
    sessionTokenRef.current += 1
    suppressNextAutoSendRef.current = true
    resetConversation()
    setMicRestartSignal((prev) => prev + 1)
  }, [resetConversation])

  const handleCancelBackToDashboard = useCallback(() => {
    sessionTokenRef.current += 1
    suppressNextAutoSendRef.current = true
    resetConversation()
    setMicStopSignal((prev) => prev + 1)
    onClose()
    if (location.pathname !== '/app') {
      navigate('/app')
    }
  }, [location.pathname, navigate, onClose, resetConversation])

  function handleFormSubmit(e: FormEvent) {
    e.preventDefault()
    void sendUtteranceToAgent(utterance)
  }

  return (
    <BottomSheetModal
      open={open}
      onClose={handleCancelBackToDashboard}
      title="Buat Kuitansi Cepat Pakai Suara AI"
    >
      <div className="flex flex-col gap-3" data-testid="voice-quick-receipt-agent-modal">
        {statusLoading ? (
          <div className="rounded-[12px] border border-[var(--border)] bg-[#EFF8FD] px-3 py-2.5 text-[12px] font-semibold text-[#063A5E]">
            Memeriksa sambungan AI Pengaturan usaha...
          </div>
        ) : statusError ? (
          <div className="rounded-[12px] border border-[#DC2626]/35 bg-[#FEE2E2] px-3 py-2.5 text-[12px] font-semibold text-[#DC2626]">
            {statusError}
          </div>
        ) : aiStatus && !aiStatus.is_connected ? (
          <div
            data-testid="voice-quick-receipt-ai-disconnected"
            className="flex flex-col gap-2 rounded-[14px] border border-[#DC2626]/40 bg-[#FEF2F2] p-3"
          >
            <p className="text-[13px] font-extrabold text-[#B91C1C]">
              API AI Pengaturan Belum Terhubung
            </p>
            <p className="text-[12px] leading-snug text-[#7F1D1D]">
              {aiStatus.connection_message}
            </p>
            <div className="flex flex-wrap gap-2 pt-1">
              <Link
                to="/app/settings/integrations/ai"
                onClick={onClose}
                className="pond-btn-primary inline-flex min-h-[46px] items-center justify-center px-4 text-[13px] font-extrabold text-white"
              >
                Hubungkan API AI di Pengaturan
              </Link>
              <Link
                to="/app/invoices"
                onClick={onClose}
                className="pond-btn-secondary inline-flex min-h-[46px] items-center justify-center px-4 text-[13px] font-bold text-[#0A6EBD]"
              >
                Buat Kuitansi Manual
              </Link>
            </div>
          </div>
        ) : aiStatus ? (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-[12px] border border-[#2EC5E6]/50 bg-[#E6F4FB] px-3 py-2">
            <div className="min-w-0">
              <p className="text-[12px] font-extrabold text-[#063A5E]">
                Asisten AI Aktif ({(aiStatus.ai_provider || 'AI').toUpperCase()})
                {aiStatus.branch_name ? ` · ${aiStatus.branch_name}` : ''}
              </p>
              <p className="text-[11px] text-[#355E78]">
                Sebutkan item/uraian, jumlah, harga (pelanggan &amp; lunas/DP bila ada).
              </p>
            </div>
            <span className="rounded-full bg-[#0A6EBD] px-2.5 py-0.5 text-[10.5px] font-extrabold text-white">
              Auto-Simpan
            </span>
          </div>
        ) : null}

        <section
          aria-label="Ringkasan Form Kuitansi Cepat"
          className="rounded-[14px] border border-[#C6DDF0] bg-[#FAFDFE] p-2.5"
        >
          <div className="mb-2 flex items-center justify-between gap-2">
            <p className="text-[11.5px] font-extrabold uppercase tracking-wide text-[#063A5E]">
              Ringkasan Kuitansi Cepat
            </p>
            {estimatedTotal !== null && (
              <span className="rounded-full bg-[#E6F4FB] px-2.5 py-0.5 font-mono text-[11.5px] font-extrabold text-[#0A6EBD]">
                Total: {formatRupiah(estimatedTotal)}
              </span>
            )}
          </div>
          <div className="grid grid-cols-2 gap-1.5">
            {FIELD_ORDER.map((f) => {
              let displayVal: string | null = null
              if (f.key === 'customer_name') {
                displayVal = previewCustomerResolution.customerName
              } else if (f.key === 'item_name') {
                displayVal = draft.item_name || null
              } else if (f.key === 'qty') {
                const qNum = Number(draft.qty || 1)
                const billingTxt = draft.billing_mode === 'recurring' ? 'Rutin' : 'Satu Kali'
                displayVal = `${Number.isFinite(qNum) ? qNum : 1} ${draft.unit} · ${billingTxt}`
              } else if (draft.unit_price) {
                displayVal = formatRupiah(draft.unit_price)
              }
              const isCustomerMatched =
                f.key === 'customer_name' && previewCustomerResolution.matched
              const isFilled = Boolean(displayVal)
              return (
                <div
                  key={f.key}
                  data-testid={`voice-quick-receipt-field-${f.key}`}
                  className={`rounded-[10px] border px-2.5 py-1.5 ${
                    isFilled
                      ? 'border-[#0A6EBD]/35 bg-[#E6F4FB]/70'
                      : 'border-dashed border-[#94B4C7] bg-white'
                  }`}
                >
                  <div className="flex items-center justify-between gap-1">
                    <p className="text-[10px] font-bold text-[#4A6A7C]">{f.label}</p>
                    {isCustomerMatched && (
                      <span
                        data-testid="voice-quick-receipt-customer-matched-badge"
                        className="rounded-full bg-[#0A6EBD] px-1.5 py-0.5 text-[9px] font-extrabold text-white"
                      >
                        DB {previewCustomerResolution.similarityPct || 80}%
                      </span>
                    )}
                  </div>
                  <p
                    className={`mt-0.5 truncate text-[12.5px] font-extrabold ${
                      isFilled ? 'text-[#063A5E]' : 'text-[#94A3B8]'
                    }`}
                  >
                    {displayVal || 'Belum ada'}
                  </p>
                </div>
              )
            })}
          </div>
        </section>

        <div className="flex max-h-[180px] flex-col gap-2 overflow-y-auto rounded-[14px] border border-[var(--border)] bg-white p-2.5">
          {messages.map((m, idx) => (
            <div
              key={`${m.role}-${idx}`}
              className={`max-w-[92%] rounded-[12px] px-3 py-2 text-[12.5px] leading-snug ${
                m.role === 'user'
                  ? 'self-end bg-[#0A6EBD] font-semibold text-white'
                  : 'self-start border border-[#C6DDF0] bg-[#E6F4FB] font-semibold text-[#063A5E]'
              }`}
            >
              {m.text}
            </div>
          ))}
          {submitting && (
            <div className="self-start rounded-[12px] border border-[#C6DDF0] bg-[#EFF8FD] px-3 py-2 text-[12px] font-bold text-[#0A6EBD]">
              AI sedang menyusun kuitansi cepat...
            </div>
          )}
        </div>

        {errorMsg && (
          <div className="rounded-[10px] border border-[#DC2626]/35 bg-[#FEE2E2] px-3 py-2 text-[12px] font-semibold text-[#DC2626]">
            {errorMsg}
          </div>
        )}

        {savedResult?.status === 'saved' && savedResult.invoice ? (
          <section
            data-testid="voice-quick-receipt-saved-card"
            className="flex flex-col gap-2.5 rounded-[14px] border-2 border-[#0A6EBD] bg-[#EFF8FD] p-3.5"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="rounded-full bg-[#0A6EBD] px-3 py-0.5 text-[10.5px] font-extrabold text-white">
                KUITANSI CEPAT DIBUAT OTOMATIS
              </span>
              <span className="font-mono text-[12px] font-extrabold text-[#063A5E]">
                {savedResult.invoice.invoice_no}
              </span>
            </div>
            <p className="text-[13px] font-bold text-[#063A5E]">
              {savedResult.invoice.customer_name} ·{' '}
              {savedResult.invoice.items[0]?.item_name} ·{' '}
              <span className="font-mono text-[#0A6EBD]">
                {formatRupiah(savedResult.invoice.total_amount)}
              </span>
            </p>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
              <button
                type="button"
                onClick={resetConversation}
                className="pond-btn-primary min-h-[46px] px-3 text-[12.5px] font-extrabold text-white"
              >
                Buat Kuitansi Lagi
              </button>
              <Link
                to="/app/invoices"
                onClick={onClose}
                className="pond-btn-secondary inline-flex min-h-[46px] items-center justify-center px-3 text-[12.5px] font-bold text-[#0A6EBD]"
              >
                Lihat / Cetak A4
              </Link>
              <button
                type="button"
                onClick={handleCancelBackToDashboard}
                data-testid="voice-quick-receipt-done-close-btn"
                className="min-h-[46px] rounded-[12px] border border-[var(--border)] bg-white px-3 text-[12.5px] font-bold text-[#063A5E] hover:bg-[#E6F4FB]"
              >
                Selesai &amp; Tutup
              </button>
            </div>
          </section>
        ) : (
          <form onSubmit={handleFormSubmit} className="flex flex-col gap-2.5">
            <VoiceMicButton
              hero
              dataTestId="voice-quick-receipt-hero-mic-btn"
              value={utterance}
              onChange={setUtterance}
              onListeningChange={handleListeningChange}
              autoStartSignal={micAutoStartSignal}
              stopSignal={micStopSignal}
              restartSignal={micRestartSignal}
              disabled={submitting || Boolean(aiStatus && !aiStatus.is_connected)}
              label="Tekan & Bicara Sekarang"
              activeLabel="Berhenti & Simpan"
              className="w-full"
            />

            <input
              type="text"
              value={utterance}
              onChange={(e) => setUtterance(e.target.value)}
              disabled={submitting || Boolean(aiStatus && !aiStatus.is_connected)}
              data-testid="voice-quick-receipt-text-input"
              placeholder="Atau ketik: mis. Untuk Pak Budi Santosa jasa kolam 2 paket 300 ribu lunas"
              className="pond-input min-h-[46px] w-full bg-[#FAFDFE] px-3 text-[13px]"
            />

            <div className="grid grid-cols-3 gap-2">
              <button
                type="submit"
                disabled={
                  submitting ||
                  !utterance.trim() ||
                  Boolean(aiStatus && !aiStatus.is_connected)
                }
                data-testid="voice-quick-receipt-submit-btn"
                className="pond-btn-primary inline-flex min-h-[46px] w-full items-center justify-center gap-1.5 px-2 text-[13px] font-extrabold text-white disabled:opacity-55"
              >
                <svg
                  aria-hidden="true"
                  viewBox="0 0 24 24"
                  className="h-4 w-4 shrink-0"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.3"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <path d="M20 6 9 17l-5-5" />
                </svg>
                <span>{submitting ? 'Menyimpan...' : 'Simpan'}</span>
              </button>
              <button
                type="button"
                onClick={handleRepeatRecording}
                disabled={Boolean(aiStatus && !aiStatus.is_connected)}
                data-testid="voice-quick-receipt-rerecord-btn"
                className="pond-btn-secondary inline-flex min-h-[46px] w-full items-center justify-center gap-1.5 px-2 text-[13px] font-extrabold text-[#0A6EBD] disabled:opacity-55"
              >
                <svg
                  aria-hidden="true"
                  viewBox="0 0 24 24"
                  className="h-4 w-4 shrink-0"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <path d="M3 12a9 9 0 1 0 3-6.7L3 8" />
                  <path d="M3 3v5h5" />
                </svg>
                <span>Ulangi</span>
              </button>
              <button
                type="button"
                onClick={handleCancelBackToDashboard}
                data-testid="voice-quick-receipt-cancel-dashboard-btn"
                className="inline-flex min-h-[46px] w-full items-center justify-center gap-1.5 rounded-[12px] border border-[#FECACA] bg-[#FEF2F2] px-2 text-[13px] font-extrabold text-[#B91C1C] hover:bg-[#FEE2E2]"
              >
                <svg
                  aria-hidden="true"
                  viewBox="0 0 24 24"
                  className="h-4 w-4 shrink-0"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <path d="M18 6 6 18" />
                  <path d="m6 6 12 12" />
                </svg>
                <span>Batal</span>
              </button>
            </div>
          </form>
        )}
      </div>
    </BottomSheetModal>
  )
}
