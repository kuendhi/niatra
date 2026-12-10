import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { CircularRedMicButton } from '../CircularRedMicButton'
import { VoiceExpenseAgentModal } from './VoiceExpenseAgentModal'
import { VoiceIncomeAgentModal } from './VoiceIncomeAgentModal'
import { VoiceSaleAgentModal } from './VoiceSaleAgentModal'
import { getVoiceExpenseStatus } from '../../services/aiVoiceExpenseService'
import { getVoiceIncomeStatus } from '../../services/aiVoiceIncomeService'
import {
  getVoiceSaleStatus,
  type VoiceSaleStatusResponseDto,
} from '../../services/aiVoiceSaleService'
import { useAuth } from '../../stores/authStore'
import { useAccess } from '../../utils/access'
import { getBusinessModeConfig } from '../../utils/businessModeConfig'

const WIZARD_HIDDEN_KEY = 'niatra_wizard_card_hidden'

function getTimeGreeting(): string {
  const hour = new Date().getHours()
  if (hour < 11) return 'Selamat Pagi'
  if (hour < 15) return 'Selamat Siang'
  if (hour < 18) return 'Selamat Sore'
  return 'Selamat Malam'
}

function SaleWizardIcon() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      className="h-6 w-6"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.1"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <rect x="3" y="4" width="18" height="13" rx="2.5" />
      <path d="M7 9h5m-5 4h10M8 20h8m-4-3v3" />
    </svg>
  )
}

function IncomeWizardIcon() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      className="h-6 w-6"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <circle cx="12" cy="12" r="9" />
      <path d="M12 16V8m-3.5 3.5L12 8l3.5 3.5" />
    </svg>
  )
}

function ExpenseWizardIcon() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      className="h-6 w-6"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.1"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <rect x="3" y="6" width="18" height="13" rx="2.5" />
      <path d="M16 11h5v4h-5a1.5 1.5 0 0 1 0-3Z" />
      <path d="M7 10h5" />
    </svg>
  )
}

interface DailyWizardCardProps {
  onSaleRecorded?: () => void
}

export function DailyWizardCard({ onSaleRecorded }: DailyWizardCardProps = {}) {
  const { user } = useAuth()
  const { canAccess, hasAddon } = useAccess()
  const aiAddonActive = hasAddon('ai_assistant')
  const canSale = canAccess('pos', 'create_edit')
  const canFinance = canAccess('finance_sak', 'create_edit')
  const [voiceModalOpen, setVoiceModalOpen] = useState(false)
  const [voiceIncomeModalOpen, setVoiceIncomeModalOpen] = useState(false)
  const [voiceExpenseModalOpen, setVoiceExpenseModalOpen] = useState(false)
  const [precheckedAiStatus, setPrecheckedAiStatus] = useState<VoiceSaleStatusResponseDto | null>(
    null,
  )
  const [precheckedIncomeAiStatus, setPrecheckedIncomeAiStatus] =
    useState<VoiceSaleStatusResponseDto | null>(null)
  const [precheckedExpenseAiStatus, setPrecheckedExpenseAiStatus] =
    useState<VoiceSaleStatusResponseDto | null>(null)
  const [saleStatusChecked, setSaleStatusChecked] = useState(false)
  const [incomeStatusChecked, setIncomeStatusChecked] = useState(false)
  const [expenseStatusChecked, setExpenseStatusChecked] = useState(false)

  useEffect(() => {
    if (!aiAddonActive) {
      setPrecheckedAiStatus(null)
      setPrecheckedIncomeAiStatus(null)
      setPrecheckedExpenseAiStatus(null)
      setSaleStatusChecked(true)
      setIncomeStatusChecked(true)
      setExpenseStatusChecked(true)
      return
    }
    let active = true
    if (canSale) {
      setSaleStatusChecked(false)
      void getVoiceSaleStatus(user?.branch_id)
        .then((res) => {
          if (active) setPrecheckedAiStatus(res)
        })
        .catch(() => {
          if (active) setPrecheckedAiStatus(null)
        })
        .finally(() => {
          if (active) setSaleStatusChecked(true)
        })
    }
    if (canFinance) {
      setIncomeStatusChecked(false)
      setExpenseStatusChecked(false)
      void getVoiceIncomeStatus(user?.branch_id)
        .then((res) => {
          if (active) setPrecheckedIncomeAiStatus(res)
        })
        .catch(() => {
          if (active) setPrecheckedIncomeAiStatus(null)
        })
        .finally(() => {
          if (active) setIncomeStatusChecked(true)
        })
      void getVoiceExpenseStatus(user?.branch_id)
        .then((res) => {
          if (active) setPrecheckedExpenseAiStatus(res)
        })
        .catch(() => {
          if (active) setPrecheckedExpenseAiStatus(null)
        })
        .finally(() => {
          if (active) setExpenseStatusChecked(true)
        })
    }
    return () => {
      active = false
    }
  }, [aiAddonActive, canFinance, canSale, user?.branch_id])

  const canOpenAiSettings = user?.role === 'owner' || canAccess('settings', 'view')
  const isSaleMicReady = aiAddonActive && Boolean(precheckedAiStatus?.is_connected)
  const isIncomeMicReady = aiAddonActive && Boolean(precheckedIncomeAiStatus?.is_connected)
  const isExpenseMicReady = aiAddonActive && Boolean(precheckedExpenseAiStatus?.is_connected)
  const showSaleMicHint = saleStatusChecked && !isSaleMicReady
  const showIncomeMicHint = incomeStatusChecked && !isIncomeMicReady
  const showExpenseMicHint = expenseStatusChecked && !isExpenseMicReady

  const [hidden, setHidden] = useState<boolean>(() => {
    try {
      return typeof window !== 'undefined' && window.localStorage.getItem(WIZARD_HIDDEN_KEY) === '1'
    } catch {
      return false
    }
  })

  if (!canSale && !canFinance) {
    return null
  }

  function toggleHidden(next: boolean) {
    setHidden(next)
    try {
      if (next) {
        window.localStorage.setItem(WIZARD_HIDDEN_KEY, '1')
      } else {
        window.localStorage.removeItem(WIZARD_HIDDEN_KEY)
      }
    } catch {
      // Abaikan jika storage penuh/diblokir
    }
  }

  const modeLabels = getBusinessModeConfig(user?.tenant?.business_mode).menuLabels
  const firstName = user?.full_name?.trim().split(/\s+/)[0] || modeLabels.dashboardGreetingDefault

  if (hidden) {
    return (
      <section
        data-testid="daily-wizard-collapsed"
        className="pond-card anim-panel-enter flex items-center justify-between gap-2 px-3 py-2"
      >
        <p className="text-[12.5px] font-bold text-[#063A5E]">
          Panduan Catat Harian disembunyikan
        </p>
        <button
          type="button"
          onClick={() => toggleHidden(false)}
          className="anim-bounce-btn inline-flex min-h-[34px] items-center rounded-[10px] bg-[#D9F0FB] px-3 text-[12px] font-extrabold text-[#0A6EBD] hover:bg-[#2EC5E6]/30"
        >
          Tampilkan Wizard
        </button>
      </section>
    )
  }

  return (
    <section
      data-testid="daily-wizard-card"
      aria-label="Panduan Catat Harian"
      className="anim-panel-enter rounded-[16px] border border-[#2EC5E6] bg-gradient-to-br from-[#EFF8FD] to-white p-[8px] shadow-[var(--shadow-card)] sm:p-3 lg:rounded-[20px] lg:p-4"
    >
      <div className="flex items-start justify-between gap-2 px-0.5">
        <div className="min-w-0">
          <h2 className="text-[16px] font-extrabold leading-tight text-[#063A5E] lg:text-[19px]">
            {getTimeGreeting()}, {firstName}! Mau catat apa hari ini?
          </h2>
          <p className="mt-0.5 text-[12px] text-[#5B7A8C] lg:text-[13px]">
            Pilih salah satu tombol di bawah, tinggal ikuti langkahnya.
          </p>
        </div>
        <button
          type="button"
          onClick={() => toggleHidden(true)}
          className="anim-bounce-btn shrink-0 rounded-[8px] px-2 py-1 text-[11px] font-bold text-[#5B7A8C] hover:bg-[#D9F0FB] hover:text-[#063A5E]"
        >
          Sembunyikan
        </button>
      </div>

      <div className="mt-2.5 grid grid-cols-1 gap-[6px] sm:grid-cols-2 lg:grid-cols-3 lg:gap-3">
        {canSale && (
          <div className="anim-bounce-card flex flex-col justify-between rounded-[14px] border border-[#D6EBF7] bg-white p-2.5 shadow-sm hover:border-[#0A6EBD]">
            <div className="flex items-center justify-between gap-2.5">
              <Link
                to="/app/wizard/sale"
                data-testid="wizard-btn-sale"
                className="flex min-h-[60px] min-w-0 flex-1 items-center gap-3"
              >
                <span className="flex h-[48px] w-[48px] shrink-0 items-center justify-center rounded-[14px] bg-[#0A6EBD] text-white">
                  <SaleWizardIcon />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-[14.5px] font-extrabold leading-tight text-[#0B2A3F]">
                    Ada Penjualan Hari Ini?
                  </p>
                  <p className="mt-0.5 text-[11.5px] leading-snug text-[#5B7A8C]">
                    {modeLabels.saleWizardDesc}
                  </p>
                </div>
              </Link>
              <CircularRedMicButton
                disabled={!isSaleMicReady}
                onClick={() => {
                  if (aiAddonActive && isSaleMicReady) setVoiceModalOpen(true)
                }}
                testId="wizard-btn-voice-sale"
                ariaLabel={
                  isSaleMicReady
                    ? 'Catat Penjualan Pakai Suara AI (MIC)'
                    : !aiAddonActive
                      ? 'Catat Suara nonaktif di Paket Basic — perlu Add-On AI & Suara'
                      : 'Mic suara nonaktif — isi kunci API dulu di pengaturan'
                }
                title={
                  isSaleMicReady
                    ? 'Catat penjualan pakai suara AI'
                    : !aiAddonActive
                      ? 'Fitur Catat Suara butuh Add-On AI & Suara (tidak termasuk Paket Basic).'
                      : 'Isi kunci API dulu di pengaturan agar mic ini bisa dipakai.'
                }
              />
            </div>
            {showSaleMicHint && (
              <p
                data-testid="wizard-sale-mic-api-hint"
                className="mt-1.5 text-right text-[11px] font-semibold leading-snug text-[#5B7A8C]"
              >
                {!aiAddonActive ? (
                  <>
                    Catat Suara butuh Add-On AI &amp; Suara{' '}
                    {user?.role === 'owner' ? (
                      <Link to="/app/settings/addons" className="font-bold text-[#0A6EBD] underline">
                        (Aktifkan)
                      </Link>
                    ) : (
                      <span>(hubungi pemilik)</span>
                    )}
                    .
                  </>
                ) : (
                  <>
                    Isi kunci API dulu{' '}
                    {canOpenAiSettings ? (
                      <Link
                        to="/app/settings/integrations/ai"
                        className="font-bold text-[#0A6EBD] underline"
                      >
                        di pengaturan
                      </Link>
                    ) : (
                      <span>di pengaturan</span>
                    )}{' '}
                    agar mic ini bisa dipakai.
                  </>
                )}
              </p>
            )}
            <div className="mt-1.5 flex items-center justify-between border-t border-[#EAF4FA] pt-1.5">
              <Link
                to="/app/wizard/sale"
                className="text-[11.5px] font-extrabold text-[#0A6EBD]"
              >
                Mulai Catat &rarr;
              </Link>
              <Link
                to="/app/pos"
                className="text-[11px] font-bold text-[#5B7A8C] hover:text-[#063A5E]"
              >
                Buka Kasir Lengkap
              </Link>
            </div>
          </div>
        )}

        {canFinance && (
          <div className="anim-bounce-card flex flex-col justify-between rounded-[14px] border border-[#D6EBF7] bg-white p-2.5 shadow-sm hover:border-[#0284C7]">
            <div className="flex items-center justify-between gap-2.5">
              <Link
                to="/app/wizard/income"
                data-testid="wizard-btn-income"
                className="flex min-h-[60px] min-w-0 flex-1 items-center gap-3"
              >
                <span className="flex h-[48px] w-[48px] shrink-0 items-center justify-center rounded-[14px] bg-[#0284C7] text-white">
                  <IncomeWizardIcon />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-[14.5px] font-extrabold leading-tight text-[#0B2A3F]">
                    Ada Pemasukan Hari Ini?
                  </p>
                  <p className="mt-0.5 text-[11.5px] leading-snug text-[#5B7A8C]">
                    {modeLabels.incomeWizardDesc}
                  </p>
                </div>
              </Link>
              <CircularRedMicButton
                disabled={!isIncomeMicReady}
                onClick={() => {
                  if (aiAddonActive && isIncomeMicReady) setVoiceIncomeModalOpen(true)
                }}
                testId="wizard-btn-voice-income"
                ariaLabel={
                  isIncomeMicReady
                    ? 'Catat Pemasukan Pakai Suara AI (MIC)'
                    : !aiAddonActive
                      ? 'Catat Suara nonaktif di Paket Basic — perlu Add-On AI & Suara'
                      : 'Mic suara nonaktif — isi kunci API dulu di pengaturan'
                }
                title={
                  isIncomeMicReady
                    ? 'Catat pemasukan pakai suara AI'
                    : !aiAddonActive
                      ? 'Fitur Catat Suara butuh Add-On AI & Suara (tidak termasuk Paket Basic).'
                      : 'Isi kunci API dulu di pengaturan agar mic ini bisa dipakai.'
                }
              />
            </div>
            {showIncomeMicHint && (
              <p
                data-testid="wizard-income-mic-api-hint"
                className="mt-1.5 text-right text-[11px] font-semibold leading-snug text-[#5B7A8C]"
              >
                {!aiAddonActive ? (
                  <>
                    Catat Suara butuh Add-On AI &amp; Suara{' '}
                    {user?.role === 'owner' ? (
                      <Link to="/app/settings/addons" className="font-bold text-[#0A6EBD] underline">
                        (Aktifkan)
                      </Link>
                    ) : (
                      <span>(hubungi pemilik)</span>
                    )}
                    .
                  </>
                ) : (
                  <>
                    Isi kunci API dulu{' '}
                    {canOpenAiSettings ? (
                      <Link
                        to="/app/settings/integrations/ai"
                        className="font-bold text-[#0A6EBD] underline"
                      >
                        di pengaturan
                      </Link>
                    ) : (
                      <span>di pengaturan</span>
                    )}{' '}
                    agar mic ini bisa dipakai.
                  </>
                )}
              </p>
            )}
            <div className="mt-1.5 flex items-center justify-between border-t border-[#EAF4FA] pt-1.5">
              <Link
                to="/app/wizard/income"
                className="text-[11.5px] font-extrabold text-[#0284C7]"
              >
                Mulai Catat &rarr;
              </Link>
              <Link
                to="/app/finance/incomes/new"
                className="text-[11px] font-bold text-[#5B7A8C] hover:text-[#063A5E]"
              >
                Form Lengkap
              </Link>
            </div>
          </div>
        )}

        {canFinance && (
          <div className="anim-bounce-card flex flex-col justify-between rounded-[14px] border border-[#D6EBF7] bg-white p-2.5 shadow-sm hover:border-[#063A5E]">
            <div className="flex items-center justify-between gap-2.5">
              <Link
                to="/app/wizard/expense"
                data-testid="wizard-btn-expense"
                className="flex min-h-[60px] min-w-0 flex-1 items-center gap-3"
              >
                <span className="flex h-[48px] w-[48px] shrink-0 items-center justify-center rounded-[14px] bg-[#063A5E] text-white">
                  <ExpenseWizardIcon />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-[14.5px] font-extrabold leading-tight text-[#0B2A3F]">
                    Mau Catat Pengeluaran?
                  </p>
                  <p className="mt-0.5 text-[11.5px] leading-snug text-[#5B7A8C]">
                    {modeLabels.expenseWizardDesc}
                  </p>
                </div>
              </Link>
              <CircularRedMicButton
                disabled={!isExpenseMicReady}
                onClick={() => {
                  if (aiAddonActive && isExpenseMicReady) setVoiceExpenseModalOpen(true)
                }}
                testId="wizard-btn-voice-expense"
                ariaLabel={
                  isExpenseMicReady
                    ? 'Catat Pengeluaran Pakai Suara AI (MIC)'
                    : !aiAddonActive
                      ? 'Catat Suara nonaktif di Paket Basic — perlu Add-On AI & Suara'
                      : 'Mic suara nonaktif — isi kunci API dulu di pengaturan'
                }
                title={
                  isExpenseMicReady
                    ? 'Catat pengeluaran pakai suara AI'
                    : !aiAddonActive
                      ? 'Fitur Catat Suara butuh Add-On AI & Suara (tidak termasuk Paket Basic).'
                      : 'Isi kunci API dulu di pengaturan agar mic ini bisa dipakai.'
                }
              />
            </div>
            {showExpenseMicHint && (
              <p
                data-testid="wizard-expense-mic-api-hint"
                className="mt-1.5 text-right text-[11px] font-semibold leading-snug text-[#5B7A8C]"
              >
                {!aiAddonActive ? (
                  <>
                    Catat Suara butuh Add-On AI &amp; Suara{' '}
                    {user?.role === 'owner' ? (
                      <Link to="/app/settings/addons" className="font-bold text-[#0A6EBD] underline">
                        (Aktifkan)
                      </Link>
                    ) : (
                      <span>(hubungi pemilik)</span>
                    )}
                    .
                  </>
                ) : (
                  <>
                    Isi kunci API dulu{' '}
                    {canOpenAiSettings ? (
                      <Link
                        to="/app/settings/integrations/ai"
                        className="font-bold text-[#0A6EBD] underline"
                      >
                        di pengaturan
                      </Link>
                    ) : (
                      <span>di pengaturan</span>
                    )}{' '}
                    agar mic ini bisa dipakai.
                  </>
                )}
              </p>
            )}
            <div className="mt-1.5 flex items-center justify-between border-t border-[#EAF4FA] pt-1.5">
              <Link
                to="/app/wizard/expense"
                className="text-[11.5px] font-extrabold text-[#063A5E]"
              >
                Mulai Catat &rarr;
              </Link>
              <Link
                to="/app/finance/expenses/new"
                className="text-[11px] font-bold text-[#5B7A8C] hover:text-[#063A5E]"
              >
                Form Lengkap
              </Link>
            </div>
          </div>
        )}
      </div>

      <VoiceSaleAgentModal
        open={voiceModalOpen}
        onClose={() => setVoiceModalOpen(false)}
        initialAiStatus={precheckedAiStatus}
        onSaleSaved={() => {
          onSaleRecorded?.()
        }}
      />
      <VoiceIncomeAgentModal
        open={voiceIncomeModalOpen}
        onClose={() => setVoiceIncomeModalOpen(false)}
        initialAiStatus={precheckedIncomeAiStatus}
        onIncomeSaved={() => {
          onSaleRecorded?.()
        }}
      />
      <VoiceExpenseAgentModal
        open={voiceExpenseModalOpen}
        onClose={() => setVoiceExpenseModalOpen(false)}
        initialAiStatus={precheckedExpenseAiStatus}
        onExpenseSaved={() => {
          onSaleRecorded?.()
        }}
      />
    </section>
  )
}
