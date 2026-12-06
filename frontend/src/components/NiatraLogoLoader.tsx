import niatraIconImg from '../assets/icon-kecil.png'
import niatraLogoImg from '../assets/logo-niatra.png'

export const NIATRA_ICON_LOGO = niatraIconImg
export const NIATRA_BRAND_LOGO = niatraLogoImg

export type NiatraLogoSize = 'xs' | 'sm' | 'md' | 'lg'

const SIZE_CLASSES: Record<
  NiatraLogoSize,
  { box: string; img: string; ring: string; text: string }
> = {
  xs: {
    box: 'h-5 w-5',
    img: 'h-4 w-4',
    ring: 'inset-0',
    text: 'text-[10.5px]',
  },
  sm: {
    box: 'h-7 w-7',
    img: 'h-5 w-5',
    ring: 'inset-0',
    text: 'text-[11.5px]',
  },
  md: {
    box: 'h-10 w-10',
    img: 'h-7 w-7',
    ring: '-inset-0.5',
    text: 'text-[12.5px]',
  },
  lg: {
    box: 'h-14 w-14',
    img: 'h-10 w-10',
    ring: '-inset-1',
    text: 'text-[13.5px]',
  },
}

interface NiatraBrandMarkProps {
  sizeClass?: string
  alt?: string
  className?: string
  framed?: boolean
  variant?: 'icon' | 'full'
}

/**
 * Ikon utama aplikasi Niatra (`icon_kecil.png` < 100 KB) atau logo lengkap (`logo_tr_kecil.png`)
 * statis terbundel penuh untuk mode offline, welcome display screen, header, sidebar, & halaman publik.
 */
export function NiatraBrandMark({
  sizeClass = 'h-8 w-8',
  alt = 'Ikon Niatra',
  className = '',
  framed = true,
  variant = 'icon',
}: NiatraBrandMarkProps) {
  const src = variant === 'full' ? NIATRA_BRAND_LOGO : NIATRA_ICON_LOGO
  return (
    <span
      className={`inline-flex shrink-0 items-center justify-center overflow-hidden ${
        framed
          ? 'rounded-[12px] border border-[#2EC5E6]/45 bg-white p-1 shadow-xs'
          : ''
      } ${sizeClass} ${className}`}
    >
      <img
        src={src}
        alt={alt}
        className="h-full w-full object-contain"
      />
    </span>
  )
}

interface NiatraLogoLoaderProps {
  size?: NiatraLogoSize
  label?: string
  showLabel?: boolean
  className?: string
}

/**
 * Indikator loading & proses aktif menggunakan logo resmi Niatra (`logo_tr_kecil.png`)
 * dengan animasi mengapung lembut & riak air Biru Kolam (GPU-friendly).
 */
export function NiatraLogoLoader({
  size = 'sm',
  label = 'Menyiapkan data...',
  showLabel = true,
  className = '',
}: NiatraLogoLoaderProps) {
  const dim = SIZE_CLASSES[size]

  return (
    <div
      role="status"
      aria-live="polite"
      className={`inline-flex items-center gap-2 ${className}`}
    >
      <span
        className={`relative inline-flex shrink-0 items-center justify-center rounded-full border border-[#0A6EBD]/25 bg-white ${dim.box}`}
        aria-hidden="true"
      >
        <span
          className={`pond-logo-ring pointer-events-none absolute rounded-full border-2 border-[#2EC5E6]/75 ${dim.ring}`}
        />
        <img
          src={NIATRA_ICON_LOGO}
          alt=""
          className={`pond-logo-float relative z-10 object-contain ${dim.img}`}
        />
      </span>
      {showLabel ? (
        <span className={`font-bold text-[#063A5E] ${dim.text}`}>{label}</span>
      ) : (
        <span className="sr-only">{label}</span>
      )}
    </div>
  )
}

export default NiatraLogoLoader
