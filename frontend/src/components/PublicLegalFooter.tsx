import { Link } from 'react-router-dom'

interface PublicLegalFooterProps {
  variant?: 'card' | 'inline'
  className?: string
  ariaLabel?: string
  tcTestId?: string
  tosTestId?: string
}

/**
 * Footer informasi resmi dan tautan legal publik Niatra yang rata tengah,
 * ringkas, dan nyaman disentuh di layar HP maupun desktop.
 */
export function PublicLegalFooter({
  variant = 'card',
  className = '',
  ariaLabel = 'Informasi Legal Publik Niatra',
  tcTestId,
  tosTestId,
}: PublicLegalFooterProps) {
  const containerClass =
    variant === 'inline'
      ? `no-print mt-4 flex flex-col items-center justify-center gap-1 border-t border-[var(--border)] px-3 pt-3 pb-1 text-center ${className}`
      : `pond-card flex flex-col items-center justify-center gap-1.5 px-4 py-3 text-center lg:px-5 lg:py-3.5 ${className}`

  return (
    <footer aria-label={ariaLabel} className={containerClass.trim()}>
      <div className="space-y-0.5 text-center">
        {variant === 'card' && (
          <p className="text-[12.5px] font-extrabold text-[#063A5E] lg:text-[13.5px]">
            Ketentuan Resmi &amp; Dukungan Niatra
          </p>
        )}
        <p className="text-[11.5px] font-semibold leading-relaxed text-[#063A5E]/90 lg:text-[12px]">
          Niatra by AI Lab Blitar
        </p>
        <p className="text-[11px] font-medium leading-relaxed text-[var(--text-muted)] lg:text-[12px]">
          Website:{' '}
          <a
            href="https://www.aplikasi.cv"
            target="_blank"
            rel="noopener noreferrer"
            className="font-bold text-[#0A6EBD] underline underline-offset-4 hover:text-[#063A5E]"
          >
            www.aplikasi.cv
          </a>
        </p>
      </div>

      <nav
        aria-label="Tautan Ketentuan Hukum Niatra"
        className="flex flex-wrap items-center justify-center gap-x-4 gap-y-0.5"
      >
        <Link
          to="/terms-and-conditions"
          data-testid={tcTestId}
          className="inline-flex min-h-[44px] items-center justify-center px-1 text-[12px] font-bold text-[#0A6EBD] underline underline-offset-4 transition hover:text-[#063A5E]"
        >
          Terms &amp; Conditions
        </Link>
        <span aria-hidden="true" className="text-[#5B7A8C]/60">
          &bull;
        </span>
        <Link
          to="/terms-of-service"
          data-testid={tosTestId}
          className="inline-flex min-h-[44px] items-center justify-center px-1 text-[12px] font-bold text-[#0A6EBD] underline underline-offset-4 transition hover:text-[#063A5E]"
        >
          Terms of Service
        </Link>
      </nav>
    </footer>
  )
}
