import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { AppShell } from '../AppShell'

interface WizardShellProps {
  title: string
  subtitle?: string
  currentStep: number
  totalSteps: number
  stepPrompt: string
  backTo?: string
  onBack?: () => void
  fullModeTo: string
  fullModeLabel?: string
  quickLinkTo?: string
  quickLinkLabel?: string
  isCompleted?: boolean
  children: ReactNode
}

export function WizardShell({
  title,
  subtitle,
  currentStep,
  totalSteps,
  stepPrompt,
  backTo = '/app/dashboard',
  onBack,
  fullModeTo,
  fullModeLabel = 'Buka Mode Lengkap',
  quickLinkTo,
  quickLinkLabel,
  isCompleted = false,
  children,
}: WizardShellProps) {
  const safeStep = Math.min(Math.max(currentStep, 1), totalSteps)
  const progressPercent = isCompleted ? 100 : Math.round((safeStep / totalSteps) * 100)

  return (
    <AppShell title={title} subtitle={subtitle}>
      <div className="mx-auto flex w-full max-w-xl flex-col gap-[8px] lg:gap-4">
        {/* Bar Atas Wizard + Progres Langkah */}
        <section className="pond-card anim-panel-enter flex flex-col gap-2 p-[8px] sm:p-3 lg:p-4">
          <div className="flex items-center justify-between gap-2">
            {onBack && !isCompleted && safeStep > 1 ? (
              <button
                type="button"
                onClick={onBack}
                className="anim-bounce-btn inline-flex min-h-[38px] items-center rounded-[10px] border border-[var(--border)] bg-[var(--blue-water-bg-2)] px-3 text-[12px] font-bold text-[var(--blue-deep)] hover:bg-[var(--aqua-soft)]"
              >
                &larr; Sebelumnya
              </button>
            ) : (
              <Link
                to={backTo}
                className="anim-bounce-btn inline-flex min-h-[38px] items-center rounded-[10px] border border-[var(--border)] bg-[var(--blue-water-bg-2)] px-3 text-[12px] font-bold text-[var(--blue-deep)] hover:bg-[var(--aqua-soft)]"
              >
                &larr; Kembali
              </Link>
            )}

            <div className="flex flex-wrap items-center justify-end gap-1.5">
              {quickLinkTo && quickLinkLabel && (
                <Link
                  to={quickLinkTo}
                  data-testid="wizard-log-struk-link"
                  className="anim-bounce-btn inline-flex min-h-[38px] items-center rounded-[10px] border border-[#0A6EBD]/35 bg-[#E6F4FB] px-2.5 text-[11.5px] font-extrabold text-[#063A5E] hover:bg-[#D9F0FB]"
                >
                  {quickLinkLabel}
                </Link>
              )}
              <Link
                to={fullModeTo}
                className="anim-bounce-btn inline-flex min-h-[36px] items-center rounded-[10px] px-2.5 text-[11.5px] font-bold text-[#0A6EBD] hover:bg-[#D9F0FB]"
              >
                {fullModeLabel}
              </Link>
            </div>
          </div>

          {!isCompleted && (
            <div className="pt-0.5">
              <div className="flex items-center justify-between text-[11.5px]">
                <span className="font-extrabold text-[#0A6EBD]">
                  Langkah {safeStep} dari {totalSteps}
                </span>
                <span className="font-semibold text-[#5B7A8C]">{progressPercent}%</span>
              </div>
              <div className="mt-1 h-2 w-full overflow-hidden rounded-full bg-[#D9F0FB]">
                <div
                  className="h-full rounded-full bg-[#0A6EBD] transition-all duration-200"
                  style={{ width: `${progressPercent}%` }}
                />
              </div>
              <h1 className="mt-2 text-[17px] font-extrabold leading-tight text-[#063A5E] lg:text-[20px]">
                {stepPrompt}
              </h1>
            </div>
          )}
        </section>

        {children}
      </div>
    </AppShell>
  )
}
