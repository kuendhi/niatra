import { useState } from 'react'
import { Link } from 'react-router-dom'
import { VoiceSaleAgentModal } from './VoiceSaleAgentModal'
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
  const { canAccess } = useAccess()
  const canSale = canAccess('pos', 'create_edit')
  const canFinance = canAccess('finance_sak', 'create_edit')
  const [voiceModalOpen, setVoiceModalOpen] = useState(false)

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
            <Link
              to="/app/wizard/sale"
              data-testid="wizard-btn-sale"
              className="flex min-h-[60px] items-center gap-3"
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
            <button
              type="button"
              onClick={() => setVoiceModalOpen(true)}
              data-testid="wizard-btn-voice-sale"
              className="anim-bounce-btn mt-2 flex min-h-[48px] w-full items-center justify-between gap-2 rounded-[12px] border border-[#063A5E]/20 bg-gradient-to-r from-[#063A5E] to-[#0A6EBD] px-3 py-2 text-left text-white shadow-sm hover:opacity-95"
            >
              <span className="flex items-center gap-2.5">
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#2EC5E6] text-[#063A5E]">
                  <svg
                    aria-hidden="true"
                    viewBox="0 0 24 24"
                    className="h-4 w-4"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2.3"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  >
                    <path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z" />
                    <path d="M19 10v2a7 7 0 0 1-14 0v-2" />
                    <line x1="12" x2="12" y1="19" y2="22" />
                  </svg>
                </span>
                <span className="min-w-0">
                  <span className="block text-[13px] font-extrabold leading-tight">
                    Catat Pakai Suara AI
                  </span>
                  <span className="block text-[10.5px] font-medium text-[#D6EBF7]">
                    Sebut 5 data wajib, langsung tersimpan
                  </span>
                </span>
              </span>
              <span className="shrink-0 rounded-full bg-white/15 px-2.5 py-0.5 text-[10.5px] font-extrabold text-[#E6F4FB]">
                Suara
              </span>
            </button>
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
            <Link
              to="/app/wizard/income"
              data-testid="wizard-btn-income"
              className="flex min-h-[60px] items-center gap-3"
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
            <Link
              to="/app/wizard/expense"
              data-testid="wizard-btn-expense"
              className="flex min-h-[60px] items-center gap-3"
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
        onSaleSaved={() => {
          onSaleRecorded?.()
        }}
      />
    </section>
  )
}
