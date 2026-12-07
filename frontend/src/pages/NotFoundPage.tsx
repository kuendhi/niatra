import { useRef, useState, type MouseEvent, type TouchEvent } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { useAuth } from '../stores/authStore'

interface TapRipple {
  id: number
  x: number
  y: number
}

const FRIENDLY_POND_NOTES = [
  'Plung! Riak air muncul, tapi halaman tujuan tetap belum ketemu.',
  'Tenang, koi tetap berenang nyaman. Pilih salah satu tombol arah di bawah.',
  'Klik atau sentuh kolam lagi jika ingin membuat riak air baru.',
]

export function NotFoundPage() {
  const { user } = useAuth()
  const location = useLocation()
  const navigate = useNavigate()
  const pondRef = useRef<HTMLDivElement | null>(null)

  const [ripples, setRipples] = useState<TapRipple[]>([])
  const [tapCount, setTapCount] = useState(0)

  const dashboardPath = user?.role === 'superadmin' ? '/superadmin' : '/app/dashboard'
  const safePathLabel = `${location.pathname || '/'}${location.search || ''}`

  function triggerPondRipple(clientX: number, clientY: number) {
    const box = pondRef.current?.getBoundingClientRect()
    if (!box) return
    const x = Math.max(12, Math.min(box.width - 12, clientX - box.left))
    const y = Math.max(12, Math.min(box.height - 12, clientY - box.top))
    const id = Date.now() + Math.floor(Math.random() * 1000)

    setRipples((prev) => [...prev.slice(-3), { id, x, y }])
    setTapCount((prev) => prev + 1)

    window.setTimeout(() => {
      setRipples((prev) => prev.filter((item) => item.id !== id))
    }, 800)
  }

  function handlePondClick(event: MouseEvent<HTMLDivElement>) {
    triggerPondRipple(event.clientX, event.clientY)
  }

  function handlePondTouch(event: TouchEvent<HTMLDivElement>) {
    const touch = event.touches?.[0]
    if (touch) {
      triggerPondRipple(touch.clientX, touch.clientY)
    }
  }

  const noteText =
    tapCount > 0
      ? FRIENDLY_POND_NOTES[(tapCount - 1) % FRIENDLY_POND_NOTES.length]
      : 'Sentuh area kolam biru untuk mencoba riak air.'

  return (
    <main
      className="flex min-h-dvh items-center justify-center px-[8px] py-4 lg:px-6"
      style={{
        background: 'linear-gradient(160deg, #E6F4FB 0%, #FFFFFF 100%)',
      }}
    >
      <div className="w-full max-w-[540px] rounded-[20px] border border-[#D2E8F5] bg-white p-3.5 shadow-[var(--shadow-card-hover)] lg:p-7">
        {/* Area Kolam Interaktif + SVG Animasi 404 */}
        <div
          ref={pondRef}
          role="button"
          tabIndex={0}
          data-testid="notfound-pond-area"
          aria-label="Ilustrasi Kolam Koi 404 — klik atau sentuh untuk membuat riak air"
          onClick={handlePondClick}
          onTouchStart={handlePondTouch}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault()
              const box = pondRef.current?.getBoundingClientRect()
              if (box) {
                triggerPondRipple(box.left + box.width / 2, box.top + box.height / 2)
              }
            }
          }}
          className="relative cursor-pointer select-none overflow-hidden rounded-[16px] border border-[#D2E8F5] bg-gradient-to-br from-[#EFF8FD] via-[#E6F4FB] to-[#D9F0FB] p-3 text-center transition hover:border-[#2EC5E6] lg:p-5"
        >
          {/* Tap Ripples Interaktif */}
          {ripples.map((r) => (
            <span
              key={r.id}
              data-testid="notfound-tap-ripple"
              style={{ left: `${r.x}px`, top: `${r.y}px` }}
              className="niatra-tap-ripple pointer-events-none absolute h-12 w-12 rounded-full border-2 border-[#0A6EBD]/70 bg-[#2EC5E6]/20"
            />
          ))}

          <div className="relative mx-auto flex max-w-[320px] flex-col items-center">
            <svg
              aria-hidden="true"
              viewBox="0 0 320 156"
              className="h-auto w-full max-w-[290px]"
            >
              {/* Riak air konsentris */}
              <ellipse
                cx="160"
                cy="86"
                rx="116"
                ry="44"
                fill="none"
                stroke="#2EC5E6"
                strokeWidth="2"
                strokeOpacity="0.45"
                className="niatra-ripple-1"
              />
              <ellipse
                cx="160"
                cy="86"
                rx="92"
                ry="34"
                fill="none"
                stroke="#2EC5E6"
                strokeWidth="2"
                strokeOpacity="0.55"
                className="niatra-ripple-2"
              />
              <ellipse
                cx="160"
                cy="86"
                rx="66"
                ry="24"
                fill="none"
                stroke="#0A6EBD"
                strokeWidth="1.5"
                strokeOpacity="0.35"
                className="niatra-ripple-3"
              />

              {/* Angka 404 Biru Dalam */}
              <text
                x="160"
                y="74"
                textAnchor="middle"
                fill="#063A5E"
                fontSize="56"
                fontWeight="800"
                fontFamily="Barlow, sans-serif"
                letterSpacing="-2"
              >
                404
              </text>

              {/* Siluet Ikan Koi Berenang Halus */}
              <g className="niatra-koi-swim">
                <path
                  d="M112 108 C128 96, 152 96, 170 107 C179 112, 189 109, 198 102 C194 111, 194 117, 198 124 C188 117, 179 114, 170 118 C152 128, 128 126, 112 108 Z"
                  fill="#0A6EBD"
                />
                <path
                  d="M132 103 C141 100, 152 102, 158 107 C150 111, 139 110, 132 103 Z"
                  fill="#2EC5E6"
                />
                <path
                  d="M142 100 L149 91 L156 101 Z"
                  fill="#2EC5E6"
                  opacity="0.85"
                />
                <circle cx="123" cy="107" r="2.2" fill="#FFFFFF" />
              </g>
            </svg>

            <p
              data-testid="notfound-pond-note"
              className="mt-1 rounded-full bg-white/85 px-3 py-1 text-[11px] font-bold text-[#063A5E]"
            >
              {noteText}
            </p>
          </div>
        </div>

        {/* Konten Teks Ramah Petani */}
        <div className="mt-3.5 text-center lg:mt-5">
          <span className="inline-block rounded-full bg-[#D9F0FB] px-3 py-0.5 text-[11px] font-extrabold uppercase tracking-wider text-[#063A5E]">
            Niatra Navigasi
          </span>
          <h1 className="mt-2 text-[20px] font-extrabold leading-tight text-[#0B2A3F] lg:text-[24px]">
            Halaman Tidak Ditemukan
          </h1>
          <p className="mt-1.5 text-[12.5px] font-medium leading-relaxed text-[#5B7A8C] lg:text-[14px]">
            Alamat halaman yang Anda buka mungkin sudah dipindahkan atau salah ketik.
          </p>

          <div className="mt-2.5 flex justify-center">
            <span
              data-testid="notfound-path-pill"
              className="max-w-full truncate rounded-full border border-[#D2E8F5] bg-[#EFF8FD] px-3 py-1 font-mono text-[11px] font-semibold text-[#063A5E]"
            >
              {safePathLabel}
            </span>
          </div>
        </div>

        {/* 3 Tombol Aksi Jelas & Responsif */}
        <div className="mt-4 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-center lg:mt-5">
          <button
            type="button"
            data-testid="notfound-back-btn"
            onClick={() => navigate(-1)}
            className="anim-bounce-btn inline-flex min-h-[44px] w-full items-center justify-center rounded-[14px] border border-[#D2E8F5] bg-[#EFF8FD] px-4 text-[13px] font-bold text-[#063A5E] hover:border-[#0A6EBD] hover:bg-[#D9F0FB] sm:w-auto"
          >
            &larr; Kembali
          </button>

          {user && (
            <Link
              to={dashboardPath}
              data-testid="notfound-dashboard-btn"
              className="anim-bounce-btn inline-flex min-h-[44px] w-full items-center justify-center rounded-[14px] bg-[#0A6EBD] px-5 text-[13.5px] font-extrabold text-white shadow-[var(--shadow-card)] hover:bg-[#0E7CC7] sm:w-auto"
            >
              Ke Dashboard
            </Link>
          )}

          <Link
            to="/"
            data-testid="notfound-home-btn"
            className={`anim-bounce-btn inline-flex min-h-[44px] w-full items-center justify-center rounded-[14px] px-5 text-[13.5px] font-bold sm:w-auto ${
              user
                ? 'border border-[#D2E8F5] bg-white text-[#0A6EBD] hover:bg-[#EFF8FD]'
                : 'bg-[#0A6EBD] font-extrabold text-white shadow-[var(--shadow-card)] hover:bg-[#0E7CC7]'
            }`}
          >
            Ke Beranda
          </Link>
        </div>
      </div>
    </main>
  )
}
