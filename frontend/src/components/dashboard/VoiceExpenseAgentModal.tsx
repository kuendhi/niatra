import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { BottomSheetModal } from '../BottomSheetModal'
import { VoiceMicButton } from '../VoiceMicButton'
import {
  expenseCategoryShortLabel,
  extractSpokenExpenseRecipientPreview,
  getVoiceExpenseStatus,
  matchTenantCustomerByName,
  submitVoiceExpenseTurn,
  type VoiceExpenseAgentResponseDto,
  type VoiceExpenseDraftStateDto,
  type VoiceExpenseFieldKey,
} from '../../services/aiVoiceExpenseService'
import type {
  VoiceSaleConversationTurnDto,
  VoiceSaleStatusResponseDto,
} from '../../services/aiVoiceSaleService'
import {
  readCachedCustomerSuggestions,
  refreshCustomerSuggestionsCache,
  type CustomerSuggestionDto,
} from '../../services/customerService'
import type { OperationalExpenseDto } from '../../services/financeService'
import { useAuth } from '../../stores/authStore'
import { formatRupiah } from '../../utils/formatters'

interface VoiceExpenseAgentModalProps {
  open: boolean
  onClose: () => void
  onExpenseSaved?: (expense: OperationalExpenseDto) => void
  initialAiStatus?: VoiceSaleStatusResponseDto | null
}

const EMPTY_DRAFT: VoiceExpenseDraftStateDto = {
  title: null,
  amount: null,
  category_account_code: '6101',
  expense_date: null,
  recipient_name: null,
  recipient_public_id: null,
  recipient_matched: false,
  recipient_similarity_pct: null,
  notes: null,
}

const INITIAL_ASSISTANT_GREETING =
  'Halo! Sebutkan keperluan pengeluaran & nominal biayanya (bisa juga sebut toko/penerima bila ada).'

const FIELD_ORDER: Array<{ key: VoiceExpenseFieldKey; label: string }> = [
  { key: 'title', label: 'Keperluan Pengeluaran' },
  { key: 'amount', label: 'Nominal Uang' },
  { key: 'category_account_code', label: 'Kategori Biaya' },
  { key: 'recipient_name', label: 'Penerima / Vendor' },
]

export function VoiceExpenseAgentModal({
  open,
  onClose,
  onExpenseSaved,
  initialAiStatus = null,
}: VoiceExpenseAgentModalProps) {
  const { user } = useAuth()
  const navigate = useNavigate()
  const location = useLocation()

  const [statusLoading, setStatusLoading] = useState(!initialAiStatus)
  const [aiStatus, setAiStatus] = useState<VoiceSaleStatusResponseDto | null>(initialAiStatus)
  const [statusError, setStatusError] = useState<string | null>(null)
  const [micAutoStartSignal, setMicAutoStartSignal] = useState(0)
  const [micStopSignal, setMicStopSignal] = useState(0)
  const [micRestartSignal, setMicRestartSignal] = useState(0)

  const [draft, setDraft] = useState<VoiceExpenseDraftStateDto>(EMPTY_DRAFT)
  const [messages, setMessages] = useState<VoiceSaleConversationTurnDto[]>([
    { role: 'assistant', text: INITIAL_ASSISTANT_GREETING },
  ])
  const [utterance, setUtterance] = useState('')
  const [knownContacts, setKnownContacts] = useState<CustomerSuggestionDto[]>(() =>
    readCachedCustomerSuggestions(),
  )
  const [submitting, setSubmitting] = useState(false)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)
  const [savedResult, setSavedResult] = useState<VoiceExpenseAgentResponseDto | null>(null)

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
    void getVoiceExpenseStatus(user?.branch_id)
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
        if (active && items.length > 0) setKnownContacts(items)
      })
      .catch(() => {
        // Fallback ke cache lokal yang tersedia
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

  const previewRecipientResolution = useMemo(() => {
    const spoken = extractSpokenExpenseRecipientPreview(utterance)
    if (spoken) {
      return matchTenantCustomerByName(spoken, knownContacts)
    }
    if (draft.recipient_name?.trim()) {
      if (!draft.recipient_matched && knownContacts.length > 0) {
        return matchTenantCustomerByName(draft.recipient_name, knownContacts)
      }
      return {
        customerName: draft.recipient_name.trim(),
        customerPublicId: draft.recipient_public_id ?? null,
        matched: Boolean(draft.recipient_matched),
        similarityPct: draft.recipient_similarity_pct ?? null,
      }
    }
    return {
      customerName: '',
      customerPublicId: null,
      matched: false,
      similarityPct: null,
    }
  }, [
    draft.recipient_matched,
    draft.recipient_name,
    draft.recipient_public_id,
    draft.recipient_similarity_pct,
    knownContacts,
    utterance,
  ])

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

      const outgoingDraft: VoiceExpenseDraftStateDto = {
        ...draft,
        recipient_name: previewRecipientResolution.customerName || null,
        recipient_public_id: previewRecipientResolution.customerPublicId,
        recipient_matched: previewRecipientResolution.matched,
        recipient_similarity_pct: previewRecipientResolution.similarityPct,
      }

      try {
        const res = await submitVoiceExpenseTurn({
          utterance: cleanText,
          branch_public_id: user?.branch_id || null,
          draft: outgoingDraft,
          history: messages,
          payment_method: 'cash',
        })
        if (sessionTokenRef.current !== activeToken) return
        setDraft({
          ...res.draft,
          recipient_name: res.draft.recipient_name ?? null,
          recipient_public_id: res.draft.recipient_public_id ?? null,
          recipient_matched: Boolean(res.draft.recipient_matched),
          recipient_similarity_pct: res.draft.recipient_similarity_pct ?? null,
        })
        setMessages((prev) => [
          ...prev,
          { role: 'assistant', text: res.assistant_message },
        ])
        if (res.status === 'saved' && res.expense) {
          suppressNextAutoSendRef.current = true
          setMicStopSignal((prev) => prev + 1)
          setSavedResult(res)
          onExpenseSaved?.(res.expense)
        }
      } catch (err) {
        if (sessionTokenRef.current !== activeToken) return
        setErrorMsg(
          err instanceof Error
            ? err.message
            : 'Perintah suara pengeluaran belum berhasil diproses AI. Coba ucapkan ulang.',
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
      onExpenseSaved,
      previewRecipientResolution,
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
      title="Catat Pengeluaran Pakai Suara AI"
    >
      <div className="flex flex-col gap-3" data-testid="voice-expense-agent-modal">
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
            data-testid="voice-expense-ai-disconnected"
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
                to="/app/wizard/expense"
                onClick={onClose}
                className="pond-btn-secondary inline-flex min-h-[46px] items-center justify-center px-4 text-[13px] font-bold text-[#0A6EBD]"
              >
                Isi Manual Biasa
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
                Sebutkan keperluan &amp; nominal uang (nama penerima/vendor opsional).
              </p>
            </div>
            <span className="rounded-full bg-[#0A6EBD] px-2.5 py-0.5 text-[10.5px] font-extrabold text-white">
              Auto-Simpan
            </span>
          </div>
        ) : null}

        <section
          aria-label="Ringkasan Catatan Pengeluaran"
          className="rounded-[14px] border border-[#C6DDF0] bg-[#FAFDFE] p-2.5"
        >
          <p className="mb-2 text-[11.5px] font-extrabold uppercase tracking-wide text-[#063A5E]">
            Ringkasan Pengeluaran
          </p>
          <div className="grid grid-cols-2 gap-1.5">
            {FIELD_ORDER.map((f) => {
              let displayVal: string | null = null
              if (f.key === 'title') {
                displayVal = draft.title || null
              } else if (f.key === 'amount') {
                displayVal = draft.amount ? formatRupiah(draft.amount) : null
              } else if (f.key === 'category_account_code') {
                displayVal = `${draft.category_account_code} · ${expenseCategoryShortLabel(draft.category_account_code)}`
              } else {
                displayVal = previewRecipientResolution.customerName || null
              }
              const isRecipientMatched =
                f.key === 'recipient_name' && previewRecipientResolution.matched
              const isFilled = Boolean(displayVal)
              return (
                <div
                  key={f.key}
                  data-testid={`voice-expense-field-${f.key}`}
                  className={`rounded-[10px] border px-2.5 py-1.5 ${
                    isFilled
                      ? 'border-[#0A6EBD]/35 bg-[#E6F4FB]/70'
                      : 'border-dashed border-[#94B4C7] bg-white'
                  }`}
                >
                  <div className="flex items-center justify-between gap-1">
                    <p className="text-[10px] font-bold text-[#4A6A7C]">{f.label}</p>
                    {isRecipientMatched && (
                      <span
                        data-testid="voice-expense-recipient-matched-badge"
                        className="rounded-full bg-[#0A6EBD] px-1.5 py-0.5 text-[9px] font-extrabold text-white"
                      >
                        DB {previewRecipientResolution.similarityPct || 80}%
                      </span>
                    )}
                  </div>
                  <p
                    className={`mt-0.5 truncate text-[12.5px] font-extrabold ${
                      isFilled ? 'text-[#063A5E]' : 'text-[#94A3B8]'
                    }`}
                  >
                    {displayVal || (f.key === 'recipient_name' ? 'Opsional' : 'Belum ada')}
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
              AI sedang memeriksa catatan pengeluaran...
            </div>
          )}
        </div>

        {errorMsg && (
          <div className="rounded-[10px] border border-[#DC2626]/35 bg-[#FEE2E2] px-3 py-2 text-[12px] font-semibold text-[#DC2626]">
            {errorMsg}
          </div>
        )}

        {savedResult?.status === 'saved' && savedResult.expense ? (
          <section
            data-testid="voice-expense-saved-card"
            className="flex flex-col gap-2.5 rounded-[14px] border-2 border-[#0A6EBD] bg-[#EFF8FD] p-3.5"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="rounded-full bg-[#0A6EBD] px-3 py-0.5 text-[10.5px] font-extrabold text-white">
                PENGELUARAN TERSIMPAN OTOMATIS
              </span>
              <span className="font-mono text-[12px] font-extrabold text-[#063A5E]">
                {savedResult.expense.category_account_code}
              </span>
            </div>
            <p className="text-[13px] font-bold text-[#063A5E]">
              {savedResult.expense.title} ·{' '}
              <span className="font-mono text-[#0A6EBD]">
                {formatRupiah(savedResult.expense.amount)}
              </span>
            </p>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
              <button
                type="button"
                onClick={resetConversation}
                className="pond-btn-primary min-h-[46px] px-3 text-[12.5px] font-extrabold text-white"
              >
                Catat Suara Lagi
              </button>
              <Link
                to="/app/finance/expenses"
                onClick={onClose}
                className="pond-btn-secondary inline-flex min-h-[46px] items-center justify-center px-3 text-[12.5px] font-bold text-[#0A6EBD]"
              >
                Lihat Pengeluaran
              </Link>
              <button
                type="button"
                onClick={handleCancelBackToDashboard}
                data-testid="voice-expense-done-close-btn"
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
              dataTestId="voice-expense-hero-mic-btn"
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
              data-testid="voice-expense-text-input"
              placeholder="Atau ketik / koreksi: mis. Beli pakan koi 2 sak 350 ribu"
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
                data-testid="voice-expense-submit-btn"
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
                data-testid="voice-expense-rerecord-btn"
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
                data-testid="voice-expense-cancel-dashboard-btn"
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
