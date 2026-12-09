import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { BottomSheetModal } from '../BottomSheetModal'
import { VoiceMicButton } from '../VoiceMicButton'
import {
  extractSpokenCustomerPreview,
  getVoiceSaleStatus,
  matchTenantCustomerByName,
  submitVoiceSaleTurn,
  type VoiceSaleAgentResponseDto,
  type VoiceSaleConversationTurnDto,
  type VoiceSaleDraftStateDto,
  type VoiceSaleFieldKey,
  type VoiceSaleStatusResponseDto,
} from '../../services/aiVoiceSaleService'
import {
  readCachedCustomerSuggestions,
  refreshCustomerSuggestionsCache,
  type CustomerSuggestionDto,
} from '../../services/customerService'
import type { PosSaleDto } from '../../services/posService'
import { useAuth } from '../../stores/authStore'
import { useAccess } from '../../utils/access'
import { formatRupiah } from '../../utils/formatters'

interface VoiceSaleAgentModalProps {
  open: boolean
  onClose: () => void
  onSaleSaved?: (sale: PosSaleDto) => void
  initialAiStatus?: VoiceSaleStatusResponseDto | null
}

const DEFAULT_WALKIN_CUSTOMER = 'Walk-in Customer'

const EMPTY_DRAFT: VoiceSaleDraftStateDto = {
  customer_name: DEFAULT_WALKIN_CUSTOMER,
  customer_public_id: null,
  customer_matched: false,
  customer_similarity_pct: null,
  item_name: null,
  qty: null,
  unit_hpp: null,
  unit_price: null,
}

const INITIAL_ASSISTANT_GREETING =
  'Halo! Sebutkan penjualan hari ini: nama item, jumlah, HPP, harga jual (dan nama pembeli jika ada, default Walk-in Customer).'

const FIELD_ORDER: Array<{ key: VoiceSaleFieldKey; label: string }> = [
  { key: 'customer_name', label: 'Nama Pembeli' },
  { key: 'item_name', label: 'Nama Item' },
  { key: 'qty', label: 'Jumlah Item' },
  { key: 'unit_hpp', label: 'HPP (Modal/Item)' },
  { key: 'unit_price', label: 'Harga Jual/Item' },
]

function formatQtyText(raw?: string | null): string | null {
  if (!raw) return null
  const num = Number(raw)
  if (!Number.isFinite(num) || num <= 0) return raw
  return Number.isInteger(num) ? `${num} pcs` : `${num} pcs`
}

export function VoiceSaleAgentModal({
  open,
  onClose,
  onSaleSaved,
  initialAiStatus = null,
}: VoiceSaleAgentModalProps) {
  const { user } = useAuth()
  const { canAccess } = useAccess()
  const navigate = useNavigate()
  const location = useLocation()
  const canViewCost = user?.role === 'owner' || canAccess('pos', 'view_cost')

  const [statusLoading, setStatusLoading] = useState(!initialAiStatus)
  const [aiStatus, setAiStatus] = useState<VoiceSaleStatusResponseDto | null>(initialAiStatus)
  const [statusError, setStatusError] = useState<string | null>(null)
  const [micAutoStartSignal, setMicAutoStartSignal] = useState(0)
  const [micStopSignal, setMicStopSignal] = useState(0)
  const [micRestartSignal, setMicRestartSignal] = useState(0)

  const [draft, setDraft] = useState<VoiceSaleDraftStateDto>(EMPTY_DRAFT)
  const [messages, setMessages] = useState<VoiceSaleConversationTurnDto[]>([
    { role: 'assistant', text: INITIAL_ASSISTANT_GREETING },
  ])
  const [utterance, setUtterance] = useState('')
  const [knownCustomers, setKnownCustomers] = useState<CustomerSuggestionDto[]>(() =>
    readCachedCustomerSuggestions(),
  )
  const [submitting, setSubmitting] = useState(false)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)
  const [savedResult, setSavedResult] = useState<VoiceSaleAgentResponseDto | null>(null)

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
    void getVoiceSaleStatus(user?.branch_id)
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
        // Cache pelanggan lokal tetap tersedia jika ada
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
    const spoken = extractSpokenCustomerPreview(utterance)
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

      const outgoingDraft: VoiceSaleDraftStateDto = {
        ...draft,
        customer_name:
          previewCustomerResolution.customerName || DEFAULT_WALKIN_CUSTOMER,
        customer_public_id: previewCustomerResolution.customerPublicId,
        customer_matched: previewCustomerResolution.matched,
        customer_similarity_pct: previewCustomerResolution.similarityPct,
      }

      try {
        const res = await submitVoiceSaleTurn({
          utterance: cleanText,
          branch_public_id: user?.branch_id || null,
          draft: outgoingDraft,
          history: messages,
          payment_method: 'cash',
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
        if (res.status === 'saved' && res.sale) {
          suppressNextAutoSendRef.current = true
          setMicStopSignal((prev) => prev + 1)
          setSavedResult(res)
          void refreshCustomerSuggestionsCache()
          onSaleSaved?.(res.sale)
        }
      } catch (err) {
        if (sessionTokenRef.current !== activeToken) return
        setErrorMsg(
          err instanceof Error
            ? err.message
            : 'Perintah suara belum berhasil diproses AI. Coba ucapkan ulang.',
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
      onSaleSaved,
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

  const estimatedTotal = (() => {
    const q = Number(draft.qty || 0)
    const p = Number(draft.unit_price || 0)
    if (!Number.isFinite(q) || !Number.isFinite(p) || q <= 0 || p <= 0) return null
    return q * p
  })()

  return (
    <BottomSheetModal
      open={open}
      onClose={handleCancelBackToDashboard}
      title="Catat Penjualan Hari Ini Pakai Suara AI"
    >
      <div className="flex flex-col gap-3" data-testid="voice-sale-agent-modal">
        {/* Status Pengaturan API AI Outlet/Vendor */}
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
            data-testid="voice-sale-ai-disconnected"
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
                data-testid="voice-sale-goto-ai-settings"
                className="pond-btn-primary inline-flex min-h-[46px] items-center justify-center px-4 text-[13px] font-extrabold text-white"
              >
                Hubungkan API AI di Pengaturan
              </Link>
              <Link
                to="/app/wizard/sale"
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
                Cukup sebutkan 5 data: nama pembeli, item, jumlah, HPP, &amp; harga jual.
              </p>
            </div>
            <span className="rounded-full bg-[#0A6EBD] px-2.5 py-0.5 text-[10.5px] font-extrabold text-white">
              Auto-Simpan
            </span>
          </div>
        ) : null}

        {/* 5 Data Wajib Live Cards */}
        <section
          aria-label="Ringkasan 5 Data Wajib Penjualan"
          className="rounded-[14px] border border-[#C6DDF0] bg-[#FAFDFE] p-2.5"
        >
          <div className="mb-2 flex items-center justify-between gap-2">
            <p className="text-[11.5px] font-extrabold uppercase tracking-wide text-[#063A5E]">
              5 Data Wajib Penjualan Hari Ini
            </p>
            {estimatedTotal !== null && (
              <span className="rounded-full bg-[#E6F4FB] px-2.5 py-0.5 font-mono text-[11.5px] font-extrabold text-[#0A6EBD]">
                Total: {formatRupiah(estimatedTotal)}
              </span>
            )}
          </div>
          <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3">
            {FIELD_ORDER.map((f) => {
              const rawVal =
                f.key === 'customer_name'
                  ? previewCustomerResolution.customerName
                  : draft[f.key]
              let displayVal: string | null = null
              if (rawVal) {
                if (f.key === 'qty') {
                  displayVal = formatQtyText(rawVal)
                } else if (f.key === 'unit_hpp') {
                  displayVal = canViewCost ? formatRupiah(rawVal) : 'Tercatat'
                } else if (f.key === 'unit_price') {
                  displayVal = formatRupiah(rawVal)
                } else {
                  displayVal = rawVal
                }
              }
              const isCustomerMatched =
                f.key === 'customer_name' && previewCustomerResolution.matched
              const isFilled = Boolean(displayVal)
              return (
                <div
                  key={f.key}
                  data-testid={`voice-sale-field-${f.key}`}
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
                        data-testid="voice-sale-customer-matched-badge"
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

        {/* Riwayat Percakapan Suara */}
        <div className="flex max-h-[190px] flex-col gap-2 overflow-y-auto rounded-[14px] border border-[var(--border)] bg-white p-2.5">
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
              AI sedang memeriksa 5 data penjualan...
            </div>
          )}
        </div>

        {errorMsg && (
          <div className="rounded-[10px] border border-[#DC2626]/35 bg-[#FEE2E2] px-3 py-2 text-[12px] font-semibold text-[#DC2626]">
            {errorMsg}
          </div>
        )}

        {/* Hasil Sukses Tersimpan Otomatis */}
        {savedResult?.status === 'saved' && savedResult.sale ? (
          <section
            data-testid="voice-sale-saved-card"
            className="flex flex-col gap-2.5 rounded-[14px] border-2 border-[#0A6EBD] bg-[#EFF8FD] p-3.5"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="rounded-full bg-[#0A6EBD] px-3 py-0.5 text-[10.5px] font-extrabold text-white">
                PENJUALAN TERSIMPAN OTOMATIS
              </span>
              <span className="font-mono text-[12px] font-extrabold text-[#063A5E]">
                {savedResult.sale.invoice_number}
              </span>
            </div>
            <p className="text-[13px] font-bold text-[#063A5E]">
              {savedResult.sale.customer_name} · {savedResult.sale.items[0]?.item_name} (
              {savedResult.sale.items[0]?.qty} pcs) · Total{' '}
              <span className="font-mono text-[#0A6EBD]">
                {formatRupiah(savedResult.sale.grand_total)}
              </span>
            </p>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
              <button
                type="button"
                onClick={resetConversation}
                data-testid="voice-sale-new-btn"
                className="pond-btn-primary min-h-[46px] px-3 text-[12.5px] font-extrabold text-white"
              >
                Catat Suara Lagi
              </button>
              <Link
                to="/app/pos"
                onClick={onClose}
                className="pond-btn-secondary inline-flex min-h-[46px] items-center justify-center px-3 text-[12.5px] font-bold text-[#0A6EBD]"
              >
                Lihat Daftar Nota
              </Link>
              <button
                type="button"
                onClick={handleCancelBackToDashboard}
                data-testid="voice-sale-done-close-btn"
                className="min-h-[46px] rounded-[12px] border border-[var(--border)] bg-white px-3 text-[12.5px] font-bold text-[#063A5E] hover:bg-[#E6F4FB]"
              >
                Selesai &amp; Tutup
              </button>
            </div>
          </section>
        ) : (
          /* Area Input Suara Besar + Koreksi Cepat Teks */
          <form onSubmit={handleFormSubmit} className="flex flex-col gap-2.5">
            <VoiceMicButton
              hero
              dataTestId="voice-sale-hero-mic-btn"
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
              data-testid="voice-sale-text-input"
              placeholder="Atau ketik / koreksi: mis. Pelet 3 pcs, HPP 80rb, jual 120rb"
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
                data-testid="voice-sale-submit-btn"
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
                data-testid="voice-sale-rerecord-btn"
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
                data-testid="voice-sale-cancel-dashboard-btn"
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
