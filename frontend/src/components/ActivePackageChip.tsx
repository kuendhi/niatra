import { Link } from 'react-router-dom'
import { useAuth } from '../stores/authStore'
import { useAccess } from '../utils/access'

const DEFAULT_PLAN_NAMES: Record<string, string> = {
  BASIC: 'Basic',
  STARTER: 'Basic',
  PAKET_BASIC: 'Basic',
  CORE: 'Basic',
  BISNIS: 'Bisnis',
  BUSINESS: 'Bisnis',
  PAKET_BISNIS: 'Bisnis',
  GROWTH: 'Bisnis',
  TANI_BUDIDAYA: 'Tani & Budidaya',
  PRO: 'Tani & Budidaya',
  PRO_FARM: 'Tani & Budidaya',
  FARM: 'Tani & Budidaya',
  FARM_BUDIDAYA: 'Tani & Budidaya',
  PAKET_TANI_BUDIDAYA: 'Tani & Budidaya',
  ENTERPRISE: 'Tani & Budidaya',
}

export function resolvePackageShortLabel(
  rawCode?: string | null,
  rawName?: string | null,
): string {
  const cleanName = (rawName || '').trim()
  if (cleanName) {
    return cleanName
      .replace(/\s*\([^)]*\)\s*/g, ' ')
      .replace(/^paket\s+/i, '')
      .replace(/\s+/g, ' ')
      .trim()
  }
  const normalized = (rawCode || 'BASIC')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9_]+/g, '_')
    .replace(/^_+|_+$/g, '')
  if (DEFAULT_PLAN_NAMES[normalized]) {
    return DEFAULT_PLAN_NAMES[normalized]
  }
  return normalized
    .split('_')
    .filter(Boolean)
    .map((part) => part.charAt(0) + part.slice(1).toLowerCase())
    .join(' ') || 'Basic'
}

interface ActivePackageChipProps {
  variant?: 'mobile-header' | 'sidebar' | 'hero' | 'drawer'
  showAddonCount?: boolean
  onNavigate?: () => void
  dataTestId?: string
}

export function ActivePackageChip({
  variant = 'hero',
  showAddonCount = false,
  onNavigate,
  dataTestId,
}: ActivePackageChipProps) {
  const { user } = useAuth()
  const { activeAddons } = useAccess()

  if (!user || user.role === 'superadmin' || !user.tenant) {
    return null
  }

  const shortName = resolvePackageShortLabel(
    user.tenant.subscription_plan,
    user.tenant.subscription_plan_name,
  )
  const extraAddonsCount = activeAddons.filter((code) => code !== 'core_erp').length
  const isOwner = user.role === 'owner'
  const addonCaption =
    showAddonCount && extraAddonsCount > 0 ? `Paket • +${extraAddonsCount} Add-On` : 'Paket Aktif'

  const baseClass =
    variant === 'sidebar' || variant === 'hero'
      ? 'inline-flex min-h-[44px] items-center justify-between gap-2 rounded-[12px] border border-[#2EC5E6]/65 bg-white/15 px-3 py-1.5 text-left text-white backdrop-blur-xs transition'
      : variant === 'drawer'
        ? 'inline-flex h-[44px] min-h-[44px] min-w-0 max-w-[205px] items-center justify-between gap-2 rounded-[12px] border border-[#2EC5E6]/75 bg-[#E6F4FB] px-2.5 text-left text-[#063A5E] transition'
        : 'inline-flex h-[44px] min-h-[44px] max-w-[106px] shrink-0 items-center gap-1.5 rounded-[12px] border border-[#2EC5E6]/75 bg-[#E6F4FB] px-2 text-left text-[#063A5E] transition sm:max-w-[168px] sm:px-2.5'

  const interactiveClass =
    variant === 'sidebar' || variant === 'hero'
      ? 'anim-bounce-btn hover:bg-white/25'
      : 'anim-bounce-btn hover:bg-[#D9F0FB]'

  const isLightSurface = variant === 'mobile-header' || variant === 'drawer'
  const captionText = variant === 'mobile-header' ? 'Paket' : addonCaption
  const showManageBadge = isOwner && variant !== 'mobile-header'

  const icon = (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      className={`shrink-0 ${
        variant === 'mobile-header'
          ? 'h-3.5 w-3.5 text-[#0A6EBD]'
          : isLightSurface
            ? 'h-4 w-4 text-[#0A6EBD]'
            : 'h-4 w-4 text-[#2EC5E6]'
      }`}
      fill="none"
      stroke="currentColor"
      strokeWidth="2.1"
    >
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        d="M12 3 4 7.5v9L12 21l8-4.5v-9L12 3Zm0 9 8-4.5M12 12v9m0-9L4 7.5"
      />
    </svg>
  )

  const content = (
    <>
      <span className="flex min-w-0 items-center gap-1.5">
        {icon}
        <span className="flex min-w-0 flex-col leading-none">
          <span
            className={`truncate font-bold uppercase tracking-wider leading-none ${
              variant === 'mobile-header'
                ? 'text-[8.5px] text-[#0A6EBD]'
                : isLightSurface
                  ? 'text-[9px] text-[#0A6EBD]'
                  : 'text-[9.5px] text-[#D9F0FB]'
            }`}
          >
            {captionText}
          </span>
          <span
            className={`mt-0.5 truncate font-extrabold leading-tight ${
              variant === 'mobile-header'
                ? 'text-[11px] text-[#063A5E]'
                : isLightSurface
                  ? 'text-[11.5px] text-[#063A5E]'
                  : 'text-[12.5px] text-white'
            }`}
          >
            {shortName}
          </span>
        </span>
      </span>
      {showManageBadge && (
        <span
          aria-hidden="true"
          className={`shrink-0 rounded-[8px] px-2 py-0.5 text-[10px] font-extrabold ${
            isLightSurface ? 'bg-[#0A6EBD] text-white' : 'bg-[#2EC5E6] text-[#063A5E]'
          }`}
        >
          Kelola
        </span>
      )}
    </>
  )

  const ariaLabel = `Paket aktif usaha: ${shortName}${
    showAddonCount && extraAddonsCount > 0 ? `, ${extraAddonsCount} add-on aktif` : ''
  }`

  if (isOwner) {
    return (
      <Link
        to="/app/settings/addons"
        onClick={onNavigate}
        data-testid={dataTestId}
        aria-label={ariaLabel}
        title={`Paket aktif usaha: ${shortName}. Ketuk untuk lihat paket & add-on.`}
        className={`${baseClass} ${interactiveClass} ${
          variant === 'sidebar' ? 'w-full' : ''
        }`}
      >
        {content}
      </Link>
    )
  }

  return (
    <span
      data-testid={dataTestId}
      aria-label={ariaLabel}
      className={`${baseClass} ${variant === 'sidebar' ? 'w-full' : ''}`}
      title={`Paket aktif usaha: ${shortName}`}
    >
      {content}
    </span>
  )
}
