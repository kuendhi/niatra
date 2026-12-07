import { Link } from 'react-router-dom'

interface PublicLegalFooterProps {
  variant?: 'card' | 'inline'
  showLegalLinks?: boolean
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
  showLegalLinks,
  className = '',
  ariaLabel = 'Informasi Legal Publik Niatra',
  tcTestId,
  tosTestId,
}: PublicLegalFooterProps) {
  // Dashboard (inline) = 1 baris saja. Halaman publik (card) menambah tautan legal di bawahnya.
  const withLegalLinks = showLegalLinks ?? variant === 'card'
  const containerClass =
    variant === 'inline'
      ? `no-print mt-4 flex flex-col items-center justify-center gap-0.5 border-t border-[var(--border)] px-2 pt-2 pb-1 text-center ${className}`
      : `pond-card flex flex-col items-center justify-center gap-0.5 px-2 py-2 text-center lg:px-4 ${className}`

  return (
    <footer aria-label={ariaLabel} data-testid="niatra-footer" className={containerClass.trim()}>
      <p
        data-testid="niatra-footer-line"
        className="whitespace-nowrap text-center text-[11px] font-semibold leading-snug text-[#063A5E]/90 lg:text-[12.5px]"
      >
        Niatra by AI Lab Blitar <span aria-hidden="true">&bull;</span> Website:{' '}
        <a
          href="https://www.aplikasi.cv"
          target="_blank"
          rel="noopener noreferrer"
          className="font-bold text-[#0A6EBD] underline underline-offset-4 hover:text-[#063A5E]"
        >
          www.aplikasi.cv
        </a>
      </p>

      {withLegalLinks && (
        <nav
          aria-label="Tautan Ketentuan Hukum Niatra"
          className="flex flex-wrap items-center justify-center gap-x-4 gap-y-0.5"
        >
          <Link
            to="/terms-and-conditions"
            data-testid={tcTestId}
            className="anim-bounce-btn inline-flex min-h-[44px] items-center justify-center px-1 text-[12px] font-bold text-[#0A6EBD] underline underline-offset-4 hover:text-[#063A5E]"
          >
            Terms &amp; Conditions
          </Link>
          <span aria-hidden="true" className="text-[#5B7A8C]/60">
            &bull;
          </span>
          <Link
            to="/terms-of-service"
            data-testid={tosTestId}
            className="anim-bounce-btn inline-flex min-h-[44px] items-center justify-center px-1 text-[12px] font-bold text-[#0A6EBD] underline underline-offset-4 hover:text-[#063A5E]"
          >
            Terms of Service
          </Link>
        </nav>
      )}
    </footer>
  )
}
