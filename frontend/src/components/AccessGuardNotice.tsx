import { Link } from 'react-router-dom'

interface AccessGuardNoticeProps {
  title?: string
  message: string
  badgeText?: string
}

export function AccessGuardNotice({
  title = 'Fitur Belum Aktif / Terbatas',
  message,
  badgeText = 'Info Akses',
}: AccessGuardNoticeProps) {
  return (
    <section className="pond-card anim-panel-enter border-[var(--blue-pond)]/25 bg-[var(--aqua-soft)]/45 p-4 lg:p-5">
      <span className="pond-chip pond-meta bg-[var(--blue-pond)] px-2.5 py-0.5 font-bold text-white">
        {badgeText}
      </span>
      <h2 className="pond-h2 mt-2 text-[var(--blue-navy-text)]">{title}</h2>
      <p className="pond-body mt-1 text-[var(--blue-deep)]">{message}</p>
      <Link
        to="/app"
        className="pond-btn-primary anim-bounce-btn mt-3 inline-flex w-full items-center justify-center px-4 text-[13px] sm:w-auto"
      >
        Kembali ke Beranda
      </Link>
    </section>
  )
}
