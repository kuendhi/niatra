import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../../stores/authStore'
import { useAccess } from '../../utils/access'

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

function InvoiceWizardIcon() {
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
      <path d="M6 3h12v18l-3-2-3 2-3-2-3 2V3Z" />
      <path d="M9 8h6M9 12h6M9 16h4" />
    </svg>
  )
}

export function DailyWizardCard() {
  const { user } = useAuth()
  const { canAccess } = useAccess()
  const canSale = canAccess('pos', 'create_edit')
  const canFinance = canAccess('finance_sak', 'create_edit')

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

  const firstName = user?.full_name?.trim().split(/\s+/)[0] || 'Petani'

  if (hidden) {
    return (
      <section
        data-testid="daily-wizard-collapsed"
        className="pond-card flex items-center justify-between gap-2 px-3 py-2"
      >
        <p className="text-[12.5px] font-bold text-[#063A5E]">
          Panduan Catat Harian disembunyikan
        </p>
        <button
          type="button"
          onClick={() => toggleHidden(false)}
          className="inline-flex min-h-[34px] items-center rounded-[10px] bg-[#D9F0FB] px-3 text-[12px] font-extrabold text-[#0A6EBD] hover:bg-[#2EC5E6]/30"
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
      className="rounded-[16px] border border-[#2EC5E6] bg-gradient-to-br from-[#EFF8FD] to-white p-[8px] shadow-[var(--shadow-card)] sm:p-3 lg:rounded-[20px] lg:p-4"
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
          className="shrink-0 rounded-[8px] px-2 py-1 text-[11px] font-bold text-[#5B7A8C] hover:bg-[#D9F0FB] hover:text-[#063A5E]"
        >
          Sembunyikan
        </button>
      </div>

      <div className="mt-2.5 grid grid-cols-1 gap-[6px] sm:grid-cols-2 lg:gap-3 xl:grid-cols-4">
        {canSale && (
          <div className="flex flex-col justify-between rounded-[14px] border border-[#D6EBF7] bg-white p-2.5 shadow-sm transition hover:border-[#0A6EBD]">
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
                  Catat barang / ikan terjual, ongkir &amp; cetak struk
                </p>
              </div>
            </Link>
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
          <div className="flex flex-col justify-between rounded-[14px] border border-[#D6EBF7] bg-white p-2.5 shadow-sm transition hover:border-[#0284C7]">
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
                  Jasa kolam, komisi, lelang, atau tambah modal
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
          <div className="flex flex-col justify-between rounded-[14px] border border-[#D6EBF7] bg-white p-2.5 shadow-sm transition hover:border-[#063A5E]">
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
                  Pakan, packing, ongkir, listrik, gaji, dll.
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

        {(canSale || canFinance) && (
          <div className="flex flex-col justify-between rounded-[14px] border border-[#D6EBF7] bg-white p-2.5 shadow-sm transition hover:border-[#0A6EBD]">
            <Link
              to="/app/invoices?new=1"
              data-testid="wizard-btn-invoice"
              className="flex min-h-[60px] items-center gap-3"
            >
              <span className="flex h-[48px] w-[48px] shrink-0 items-center justify-center rounded-[14px] bg-[#0E7CC7] text-white">
                <InvoiceWizardIcon />
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-[14.5px] font-extrabold leading-tight text-[#0B2A3F]">
                  Buat Tagihan Pelanggan
                </p>
                <p className="mt-0.5 text-[11.5px] leading-snug text-[#5B7A8C]">
                  Tagihan 1x / rutin, A4, thermal, &amp; kirim WA
                </p>
              </div>
            </Link>
            <div className="mt-1.5 flex items-center justify-between border-t border-[#EAF4FA] pt-1.5">
              <Link
                to="/app/invoices?new=1"
                className="text-[11.5px] font-extrabold text-[#0A6EBD]"
              >
                Buat Baru &rarr;
              </Link>
              <Link
                to="/app/invoices"
                className="text-[11px] font-bold text-[#5B7A8C] hover:text-[#063A5E]"
              >
                Semua Tagihan
              </Link>
            </div>
          </div>
        )}
      </div>
    </section>
  )
}
