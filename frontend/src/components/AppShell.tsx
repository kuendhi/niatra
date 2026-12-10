import { useEffect, useState, type ReactNode } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { useAuth } from '../stores/authStore'
import { useSyncStatus } from '../stores/syncStore'
import { checkCanAccess, checkHasAddon } from '../utils/access'
import {
  getBusinessModeConfig,
  isModuleVisibleForBusinessMode,
  type BusinessModeModuleKey,
} from '../utils/businessModeConfig'
import { resolveMediaUrl, resolveOutletOrVendorLogoUrl } from '../utils/media'
import { ActivePackageChip } from './ActivePackageChip'
import { MobileBottomNavModal } from './MobileBottomNavModal'
import { NIATRA_ICON_LOGO, NiatraBrandMark, NiatraLogoLoader } from './NiatraLogoLoader'
import { PublicLegalFooter } from './PublicLegalFooter'

interface NavItem {
  to: string
  label: string
  icon: ReactNode
  moduleCode?: string
    addonCode?: string
  businessModuleKey?: BusinessModeModuleKey
  highlighted?: boolean
  badgeText?: string
}

interface AppShellProps {
  title: string
  subtitle?: string
  children: ReactNode
}

function HomeIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2">
      <path strokeLinecap="round" strokeLinejoin="round" d="M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1v-9.5Z" />
    </svg>
  )
}

function BranchIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2">
      <path strokeLinecap="round" strokeLinejoin="round" d="M4 20h16M5 20V8l7-4 7 4v12M9 20v-4h6v4M9 11h.01M15 11h.01" />
    </svg>
  )
}

function PondIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2">
      <path strokeLinecap="round" strokeLinejoin="round" d="M3 12c2.5-2 5-2 7.5 0s5 2 7.5 0 2-.5 3 0M3 17c2.5-2 5-2 7.5 0s5 2 7.5 0 2-.5 3 0M7 7a5 5 0 0 1 10 0" />
    </svg>
  )
}

function SettingsIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2">
      <path strokeLinecap="round" strokeLinejoin="round" d="M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z" />
      <path strokeLinecap="round" strokeLinejoin="round" d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9c.26.604.852.997 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1Z" />
    </svg>
  )
}

function KoiIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2">
      <path strokeLinecap="round" strokeLinejoin="round" d="M2 12s3.5-5 9-5c3.2 0 5.5 1.5 7 3l4-2.5v9L18 14c-1.5 1.5-3.8 3-7 3-5.5 0-9-5-9-5Z" />
      <circle cx="7.5" cy="11.5" r="1" fill="currentColor" />
    </svg>
  )
}

function PosIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2">
      <rect x="3" y="4" width="18" height="14" rx="2" />
      <path strokeLinecap="round" strokeLinejoin="round" d="M7 9h4m-4 4h10M8 21h8m-4-3v3" />
    </svg>
  )
}

function WarehouseIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2">
      <path strokeLinecap="round" strokeLinejoin="round" d="M3 10.5 12 4l9 6.5V20H3v-9.5Z" />
      <path strokeLinecap="round" strokeLinejoin="round" d="M8 20v-6h8v6M10 14v-3h4v3" />
    </svg>
  )
}

function FinanceIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2">
      <path strokeLinecap="round" strokeLinejoin="round" d="M4 19h16M7 15v-4m5 4V7m5 8v-6" />
    </svg>
  )
}

function PracticalReportIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2">
      <rect x="4" y="3" width="16" height="18" rx="2.5" />
      <path strokeLinecap="round" strokeLinejoin="round" d="M8 8h8M8 12h4m-4 4h8" />
      <circle cx="15.5" cy="12" r="1" fill="currentColor" />
    </svg>
  )
}

function ShieldIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2">
      <path strokeLinecap="round" strokeLinejoin="round" d="M12 3 4 7v5c0 5 3.4 9.4 8 10.5 4.6-1.1 8-5.5 8-10.5V7l-8-4Z" />
    </svg>
  )
}

function PackageLayersIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2">
      <path strokeLinecap="round" strokeLinejoin="round" d="M12 3 3 7.5 12 12l9-4.5L12 3Z" />
      <path strokeLinecap="round" strokeLinejoin="round" d="m3 12 9 4.5 9-4.5M3 16.5 12 21l9-4.5" />
    </svg>
  )
}

function UsersIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2">
      <circle cx="9" cy="8" r="3" />
      <path strokeLinecap="round" strokeLinejoin="round" d="M3 19a6 6 0 0 1 12 0" />
      <circle cx="17" cy="9" r="2.2" />
      <path strokeLinecap="round" strokeLinejoin="round" d="M17.5 14a4.5 4.5 0 0 1 3.5 4.4" />
    </svg>
  )
}

function AccountIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2">
      <circle cx="12" cy="8.5" r="3.5" />
      <path strokeLinecap="round" strokeLinejoin="round" d="M5 20a7 7 0 0 1 14 0" />
    </svg>
  )
}

function AiSparkIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2">
      <path strokeLinecap="round" strokeLinejoin="round" d="m12 3 1.8 4.6L18.5 9l-4.7 1.4L12 15l-1.8-4.6L5.5 9l4.7-1.4L12 3Z" />
      <path strokeLinecap="round" strokeLinejoin="round" d="m19 15 .9 2.1L22 18l-2.1.9L19 21l-.9-2.1L16 18l2.1-.9L19 15Z" />
    </svg>
  )
}

function AnalyticsPieIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2">
      <path strokeLinecap="round" strokeLinejoin="round" d="M21.21 15.89A10 10 0 1 1 8 2.83" />
      <path strokeLinecap="round" strokeLinejoin="round" d="M22 12A10 10 0 0 0 12 2v10z" />
    </svg>
  )
}

function InvoiceReceiptIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2">
      <path strokeLinecap="round" strokeLinejoin="round" d="M6 3h12v18l-3-2-3 2-3-2-3 2V3Z" />
      <path strokeLinecap="round" strokeLinejoin="round" d="M9 8h6M9 12h6M9 16h4" />
    </svg>
  )
}

function StockOpnameIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2">
      <rect x="4" y="4" width="16" height="17" rx="2" />
      <path strokeLinecap="round" strokeLinejoin="round" d="M9 3h6v3H9zM8 12l2 2 5-5M8 17h8" />
    </svg>
  )
}

function ReceivableIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2">
      <circle cx="12" cy="12" r="9" />
      <path strokeLinecap="round" strokeLinejoin="round" d="M12 7v5l3 2" />
    </svg>
  )
}

function getAccountInitials(name?: string): string {
  const clean = (name || 'NP').trim()
  if (!clean) return 'NP'
  const parts = clean.split(/\s+/).filter(Boolean)
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase()
  return `${parts[0][0] || ''}${parts[1][0] || ''}`.toUpperCase()
}

export function AppShell({ title, subtitle, children }: AppShellProps) {
  const { user, logout, isOfflineSession, sessionNeedsReauth } = useAuth()
  const { isHybrid, isOnline, pendingCount, authRequiredCount, conflictCount, syncing } = useSyncStatus()
  const location = useLocation()
  const navigate = useNavigate()

  const showSyncBadge = isHybrid || pendingCount > 0 || !isOnline || isOfflineSession || sessionNeedsReauth || syncing
  const syncBadgeClass =
    sessionNeedsReauth || authRequiredCount > 0 || conflictCount > 0
      ? 'border border-[#F59E0B] bg-[#F59E0B] text-[#0B2A3F]'
      : !isOnline || isOfflineSession
        ? 'border border-[#063A5E] bg-[#063A5E] text-white'
        : pendingCount > 0
          ? 'border border-[#0A6EBD] bg-[#0A6EBD] text-white'
          : 'border border-[#2EC5E6]/65 bg-[#E6F4FB] text-[#063A5E]'

  const isSuperAdmin = user?.role === 'superadmin'
  const businessMode = user?.tenant?.business_mode
  const modeLabels = getBusinessModeConfig(businessMode).menuLabels
  const logoSrc = resolveOutletOrVendorLogoUrl({
    userBranchLogoUrl: user?.branch_logo_url,
    tenantLogoUrl: user?.tenant?.logo_url,
  })
  const effectiveLogoSrc = logoSrc || NIATRA_ICON_LOGO
  const avatarSrc = resolveMediaUrl(user?.avatar_url)
  const [avatarBroken, setAvatarBroken] = useState(false)

  useEffect(() => {
    setAvatarBroken(false)
  }, [user?.avatar_url])

  const canViewFinance = checkCanAccess(user, 'finance_sak', 'view')
  const canViewTax = checkCanAccess(user, 'tax_report', 'view')
  const canViewSettings = checkCanAccess(user, 'settings', 'view')
  const isOwner = user?.role === 'owner'
  const isSettingsRoute = location.pathname.startsWith('/app/settings')
  const [settingsMenuOpen, setSettingsMenuOpen] = useState(isSettingsRoute)

  useEffect(() => {
    if (isSettingsRoute) {
      setSettingsMenuOpen(true)
    }
  }, [isSettingsRoute])

  const tenantNavItems: NavItem[] = [
    { to: '/app', label: 'Beranda', icon: <HomeIcon />, moduleCode: 'dashboard' },
    { to: '/app/pos', label: modeLabels.posMenu, icon: <PosIcon />, moduleCode: 'pos' },
    ...(checkCanAccess(user, 'pos', 'view') || canViewFinance
      ? [
          { to: '/app/invoices', label: 'Buat Kuitansi', icon: <InvoiceReceiptIcon /> },
          {
            to: '/app/proposals',
            label: 'Proposal / Penawaran',
            icon: <AnalyticsPieIcon />,
            addonCode: 'proposal',
          },
          { to: '/app/customers', label: modeLabels.customerMenu, icon: <UsersIcon /> },
          { to: '/app/customers/receivables', label: 'Detail Piutang', icon: <ReceivableIcon /> },
        ]
      : []),
    ...(canViewFinance || canViewTax
      ? [{ to: '/app/finance', label: 'Laporan Keuangan', icon: <FinanceIcon /> }]
      : []),
    ...(canViewFinance
      ? [
          { to: '/app/finance/practical', label: 'Laporan Praktis', icon: <PracticalReportIcon /> },
          {
            to: '/app/ai-recaps',
            label: 'Rekap AI',
            icon: <AiSparkIcon />,
            addonCode: 'ai_assistant',
          },
          {
            to: '/app/finance/analytics-report',
            label: 'Analitik Item & Pelanggan',
            icon: <AnalyticsPieIcon />,
          },
        ]
      : []),
    { to: '/app/inventory', label: modeLabels.warehouseMenu, icon: <WarehouseIcon />, moduleCode: 'inventory' },
    { to: '/app/master-items', label: modeLabels.masterItemsMenu, icon: <WarehouseIcon />, moduleCode: 'inventory' },
    { to: '/app/stock-opname', label: 'Stock Opname', icon: <StockOpnameIcon />, moduleCode: 'inventory' },
    {
      to: '/app/koi',
      label: modeLabels.catalogMenu,
      icon: <KoiIcon />,
      moduleCode: 'inventory',
      addonCode: 'pond_management',
      businessModuleKey: 'koi_catalog',
    },
    {
      to: '/app/branches',
      label: 'Cabang',
      icon: <BranchIcon />,
      moduleCode: 'branches',
      addonCode: 'multi_branch',
    },
    {
      to: '/app/ponds',
      label: modeLabels.pondMenu,
      icon: <PondIcon />,
      moduleCode: 'ponds',
      addonCode: 'pond_management',
      businessModuleKey: 'ponds',
    },
    { to: '/app/settings', label: 'Pengaturan', icon: <SettingsIcon />, moduleCode: 'settings' },
    ...(isOwner
      ? [
          {
            to: '/app/settings/addons',
            label: 'Belanja Add-On',
            icon: <PackageLayersIcon />,
            highlighted: true,
            badgeText: 'Hemat',
          },
        ]
      : []),
    { to: '/app/account', label: 'Akun Saya', icon: <AccountIcon /> },
  ]

  const mainNavItems: NavItem[] = isSuperAdmin
    ? [
        { to: '/superadmin', label: 'Vendor', icon: <ShieldIcon /> },
        { to: '/superadmin/addon-orders', label: 'ACC Add-On', icon: <InvoiceReceiptIcon /> },
        { to: '/superadmin/due-monitoring', label: 'Jatuh Tempo', icon: <ReceivableIcon /> },
        { to: '/superadmin/mode-addons', label: 'Mode & Add-On', icon: <BranchIcon /> },
        { to: '/superadmin/vendor-ai', label: 'API AI Vendor', icon: <AiSparkIcon /> },
        { to: '/superadmin/packages', label: 'Paket & Katalog', icon: <PackageLayersIcon /> },
        { to: '/app/account', label: 'Akun Saya', icon: <AccountIcon /> },
        { to: '/', label: 'Status', icon: <HomeIcon /> },
      ]
    : tenantNavItems.filter(
        (item) =>
          (!item.moduleCode || checkCanAccess(user, item.moduleCode, 'view')) &&
          (!item.addonCode || checkHasAddon(user, item.addonCode)) &&
          (!item.businessModuleKey ||
            isModuleVisibleForBusinessMode(businessMode, item.businessModuleKey)),
      )

  const desktopFinanceItems: Array<{ to: string; label: string }> = isSuperAdmin
    ? []
    : [
        ...(canViewFinance
          ? [
              { to: '/app/finance/cash-flow', label: 'Arus Kas' },
              { to: '/app/finance/profit-loss', label: 'Laba Rugi' },
              { to: '/app/finance/balance-sheet', label: 'Neraca' },
              { to: '/app/finance/general-ledger', label: 'Buku Besar' },
              { to: '/app/finance/receivables', label: 'Terima Cicilan' },
              { to: '/app/finance/incomes', label: 'Pemasukan' },
              { to: '/app/finance/expenses', label: 'Biaya Harian' },
              { to: '/app/finance/recurring-incomes', label: 'Pemasukan Tetap' },
              { to: '/app/finance/recurring-expenses', label: 'Pengeluaran Tetap' },
            ]
          : []),
        ...(canViewTax ? [{ to: '/app/finance/tax', label: 'Laporan Pajak' }] : []),
      ]

  const desktopSettingsItems: Array<{ to: string; label: string }> =
    isSuperAdmin || !canViewSettings
      ? []
      : [
          { to: '/app/settings/profile', label: modeLabels.profileMenu },
          { to: '/app/settings/branches', label: modeLabels.branchesAndPondsMenu },
          { to: '/app/settings/pos-tax', label: 'Kasir, Struk & Pajak' },
          { to: '/app/settings/payment-methods', label: 'Pembayaran & Kas' },
          ...(isOwner
            ? [
                { to: '/app/settings/team', label: 'Tim & Karyawan' },
                { to: '/app/settings/rbac', label: 'Hak Akses RBAC' },
                { to: '/app/settings/addons', label: 'Paket & Add-On' },
              ]
            : []),
          { to: '/app/settings/templates', label: 'Template Pesan' },
          { to: '/app/settings/shipping-packing', label: 'Ekspedisi & Packing' },
          ...(isOwner
            ? [
                { to: '/app/settings/backup', label: 'Backup & Ekspor CSV' },
                { to: '/app/settings/integrations/ai', label: 'Integrasi AI (LLM)' },
                { to: '/app/settings/integrations/email', label: 'Integrasi Email (SMTP)' },
                { to: '/app/settings/integrations/payment', label: 'Payment Gateway' },
                { to: '/app/settings/integrations/whatsapp', label: 'WhatsApp Gateway' },
              ]
            : []),
        ]

  async function handleLogout() {
    await logout()
    navigate('/login', { replace: true })
  }

  return (
    <div className="min-h-dvh bg-[var(--blue-water-bg)] text-[var(--blue-navy-text)]">
      {/* Header Sticky HP (< 1024px) */}
      <header className="no-print sticky top-0 z-30 flex min-h-[54px] items-center justify-between gap-2 border-b border-[var(--border)] bg-[var(--white)] px-[8px] py-1 lg:hidden">
        <div className="flex min-w-0 flex-1 items-center gap-1.5">
          <img
            src={effectiveLogoSrc}
            alt={logoSrc ? `Logo ${modeLabels.entitySingular}` : 'Logo Niatra'}
            className="h-[34px] w-[34px] shrink-0 rounded-[10px] border border-[var(--border)] bg-white object-contain p-0.5"
          />
          <div className="min-w-0 flex-1">
            <p className="truncate text-[13.5px] font-extrabold leading-tight text-[var(--blue-navy-text)] sm:text-[14.5px]">
              {title}
            </p>
            {subtitle && (
              <p className="hidden truncate text-[10.5px] font-medium leading-tight text-[var(--text-muted)] sm:block">
                {subtitle}
              </p>
            )}
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-1 sm:gap-1.5">
          {showSyncBadge && (
            <Link
              to="/app/sync-queue"
              aria-label={`Antrean Sinkronisasi (${pendingCount})`}
              className={`anim-bounce-btn inline-flex h-[44px] min-h-[44px] shrink-0 items-center justify-center gap-1 rounded-[12px] px-2 text-[10.5px] font-extrabold leading-none sm:px-2.5 sm:text-[11px] ${syncBadgeClass}`}
            >
              {syncing ? (
                <NiatraLogoLoader size="xs" showLabel={false} label="Menyinkronkan data..." />
              ) : (
                <svg aria-hidden="true" viewBox="0 0 24 24" className="h-3.5 w-3.5 shrink-0" fill="none" stroke="currentColor" strokeWidth="2.2">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M7 16a4 4 0 0 1-.88-7.9A5.5 5.5 0 0 1 17 9h.5a3.5 3.5 0 0 1 0 7H7Z" />
                </svg>
              )}
              <span className="tabular-nums leading-none">
                {pendingCount > 0
                  ? pendingCount
                  : sessionNeedsReauth
                    ? 'Login'
                    : isOnline && !isOfflineSession
                      ? 'Online'
                      : 'Offline'}
              </span>
            </Link>
          )}
          <ActivePackageChip
            variant="mobile-header"
            dataTestId="active-package-chip-mobile-header"
          />
          <Link
            to="/app/account"
            data-testid="header-account-avatar-mobile"
            aria-label="Profil Akun Saya"
            className="anim-bounce-btn inline-flex h-[44px] w-[44px] min-h-[44px] shrink-0 items-center justify-center gap-1.5 rounded-[12px] border border-[var(--border)] bg-[var(--blue-water-bg-2)] hover:bg-[var(--aqua-soft)] sm:w-auto sm:px-2"
          >
            {avatarSrc && !avatarBroken ? (
              <img
                src={avatarSrc}
                alt={user?.full_name || 'Akun'}
                onError={() => setAvatarBroken(true)}
                className="h-[28px] w-[28px] shrink-0 rounded-full object-cover"
              />
            ) : (
              <span className="flex h-[28px] w-[28px] shrink-0 items-center justify-center rounded-full bg-[#0A6EBD] text-[10.5px] font-extrabold text-white">
                {getAccountInitials(user?.full_name)}
              </span>
            )}
            <span className="hidden max-w-[68px] truncate text-[11px] font-extrabold text-[var(--blue-deep)] sm:inline">
              Akun
            </span>
          </Link>
          <button
            type="button"
            onClick={() => void handleLogout()}
            className="anim-bounce-btn inline-flex h-[44px] min-h-[44px] shrink-0 items-center justify-center rounded-[12px] border border-[var(--border)] bg-[var(--blue-water-bg-2)] px-2.5 text-[11px] font-extrabold leading-none text-[var(--blue-deep)] hover:bg-[var(--aqua-soft)]"
          >
            Keluar
          </button>
        </div>
      </header>

      {/* Navigasi Mobile (< 1024px): Icon-Only Bottom Nav + Tombol Menyolok + Modal Grid 5 Kolom */}
      <MobileBottomNavModal />

      {/* Sidebar PC Fixed (1024px+): Zero-Regression */}
      <nav
        aria-label="Navigasi Utama"
        className="no-print hidden lg:fixed lg:inset-y-0 lg:left-0 lg:z-40 lg:flex lg:h-dvh lg:w-[248px] lg:flex-col lg:justify-between lg:border-r lg:border-[var(--border)] lg:bg-[var(--white)]"
      >
        <div className="flex min-h-0 flex-1 flex-col justify-start gap-1 overflow-y-auto overscroll-contain p-3.5">
          {/* Identitas Brand & Akun Sidebar PC */}
          <div className="pond-hero anim-panel-enter mb-3 hidden rounded-[14px] p-3.5 text-white lg:flex lg:flex-col lg:gap-2.5">
            <div className="flex items-center gap-2.5">
              <img
                src={effectiveLogoSrc}
                alt={logoSrc ? `Logo ${modeLabels.entitySingular}` : 'Logo Niatra'}
                className="h-[40px] w-[40px] shrink-0 rounded-[10px] border border-white/25 bg-white object-contain p-1"
              />
              <div className="min-w-0 flex-1">
                <p className="flex items-center gap-1.5 text-[10.5px] font-bold uppercase tracking-wider text-[var(--aqua-soft)]">
                  {logoSrc && <NiatraBrandMark sizeClass="h-4 w-4" framed={false} alt="" />}
                  <span>{isSuperAdmin ? 'Niatra Cloud Platform' : modeLabels.appBrandSubtitle}</span>
                </p>
                <p className="mt-0.5 truncate text-[16px] font-extrabold">
                  {isSuperAdmin ? 'Panel Super Admin' : user?.tenant?.name || modeLabels.entitySingular}
                </p>
              </div>
            </div>

            <Link
              to="/app/account"
              data-testid="header-account-avatar-desktop"
              className="anim-bounce-btn flex min-h-[44px] items-center gap-2 rounded-[12px] bg-white/12 px-2.5 py-1.5 hover:bg-white/20"
            >
              {avatarSrc && !avatarBroken ? (
                <img
                  src={avatarSrc}
                  alt={user?.full_name || 'Akun'}
                  onError={() => setAvatarBroken(true)}
                  className="h-[30px] w-[30px] shrink-0 rounded-full border border-white/40 object-cover"
                />
              ) : (
                <span className="flex h-[30px] w-[30px] shrink-0 items-center justify-center rounded-full bg-[#2EC5E6] text-[11px] font-extrabold text-[#063A5E]">
                  {getAccountInitials(user?.full_name)}
                </span>
              )}
              <div className="min-w-0 flex-1">
                <p className="truncate text-[12px] font-bold leading-tight text-white">
                  {user?.full_name}
                </p>
                <p className="truncate text-[10px] font-semibold text-[var(--aqua-soft)]">
                  {user?.custom_role_name || user?.role} &bull; Profil Akun &rarr;
                </p>
              </div>
            </Link>

            <ActivePackageChip
              variant="sidebar"
              showAddonCount
              dataTestId="active-package-chip-sidebar"
            />
          </div>

          {showSyncBadge && (
            <Link
              to="/app/sync-queue"
              className={`anim-bounce-btn mb-2 hidden h-[28px] items-center justify-between rounded-full px-3 text-[11.5px] font-bold lg:flex ${syncBadgeClass}`}
            >
              <span className="flex items-center gap-1.5">
                {syncing ? (
                  <NiatraLogoLoader size="xs" showLabel={false} label="Menyinkronkan data..." />
                ) : (
                  <svg aria-hidden="true" viewBox="0 0 24 24" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="2.2">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M7 16a4 4 0 0 1-.88-7.9A5.5 5.5 0 0 1 17 9h.5a3.5 3.5 0 0 1 0 7H7Z" />
                  </svg>
                )}
                <span>
                  {sessionNeedsReauth
                    ? 'Perlu Login Ulang'
                    : !isOnline || isOfflineSession
                      ? 'Mode Offline'
                      : pendingCount > 0
                        ? 'Sinkron Antrean'
                        : 'Data Lokal HP'}
                </span>
              </span>
              <span className="tabular-nums">
                {pendingCount > 0
                  ? pendingCount
                  : sessionNeedsReauth
                    ? 'Reauth'
                    : isOnline && !isOfflineSession
                      ? 'Online'
                      : 'Offline'}
              </span>
            </Link>
          )}

          {mainNavItems.map((item) => {
            const isActive =
              item.to === '/app/finance'
                ? location.pathname === '/app/finance' ||
                  (location.pathname.startsWith('/app/finance/') &&
                    !location.pathname.startsWith('/app/finance/analytics-report') &&
                    !location.pathname.startsWith('/app/finance/practical'))
                : item.to === '/app/settings'
                  ? location.pathname.startsWith('/app/settings') &&
                    !location.pathname.startsWith('/app/settings/addons')
                  : item.to === '/app'
                    ? location.pathname === '/app' || location.pathname === '/app/dashboard'
                    : item.to === '/app/customers'
                      ? location.pathname === '/app/customers' ||
                        (location.pathname.startsWith('/app/customers/') &&
                          !location.pathname.startsWith('/app/customers/receivables'))
                      : item.to === '/app/customers/receivables'
                        ? location.pathname === '/app/customers/receivables' ||
                          location.pathname === '/app/receivables'
                        : location.pathname === item.to
            return (
              <Link
                key={item.to}
                to={item.to}
                aria-current={isActive ? 'page' : undefined}
                className={`anim-bounce-btn flex min-h-[44px] min-w-[60px] flex-1 shrink-0 flex-col items-center justify-center gap-0.5 px-1 text-[9.5px] leading-none lg:min-w-0 lg:flex-none lg:flex-row lg:justify-start lg:gap-2.5 lg:rounded-[12px] lg:px-3.5 lg:py-2 lg:text-[13.5px] ${
                  isActive
                    ? 'border-t-[3px] border-[var(--blue-pond)] bg-[var(--aqua-soft)] font-bold text-[var(--blue-pond)] lg:border-t-0 lg:border-l-4'
                    : item.highlighted
                      ? 'niatra-addon-cta border-t-[3px] border-[#2EC5E6] font-extrabold text-[#063A5E] ring-1 ring-[#2EC5E6]/50 hover:text-[#0A6EBD] lg:border lg:border-[#2EC5E6]/70 lg:border-l-4 lg:border-l-[#0A6EBD]'
                      : 'border-t-[3px] border-transparent font-medium text-[var(--text-muted)] hover:bg-[var(--blue-water-bg-2)] hover:text-[var(--blue-navy-text)] lg:border-t-0 lg:border-l-4 lg:border-l-transparent'
                }`}
              >
                {item.icon}
                <span className="truncate">{item.label}</span>
                {item.badgeText && (
                  <span className="ml-auto hidden rounded-full bg-[#0A6EBD] px-2 py-0.5 text-[10px] font-extrabold text-white lg:inline-block">
                    {item.badgeText}
                  </span>
                )}
              </Link>
            )
          })}

          {/* Submenu Keuangan & SAK langsung pada Sidebar PC */}
          {desktopFinanceItems.length > 0 && (
            <div className="mt-2 hidden border-t border-[var(--border-soft)] pt-2.5 lg:block">
              <p className="px-3 text-[10.5px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
                Keuangan &amp; SAK
              </p>
              <div className="mt-1 flex flex-col gap-0.5">
                {desktopFinanceItems.map((sub) => {
                  const subActive =
                    location.pathname === sub.to ||
                    location.pathname.startsWith(`${sub.to}/`)
                  return (
                    <Link
                      key={sub.to}
                      to={sub.to}
                      aria-current={subActive ? 'page' : undefined}
                      className={`anim-bounce-btn rounded-[10px] border-l-4 px-3 py-1.5 text-[12.5px] ${
                        subActive
                          ? 'border-[var(--blue-pond)] bg-[var(--aqua-soft)] font-bold text-[var(--blue-pond)]'
                          : 'border-transparent font-medium text-[var(--text-muted)] hover:bg-[var(--blue-water-bg-2)] hover:text-[var(--blue-navy-text)]'
                      }`}
                    >
                      {sub.label}
                    </Link>
                  )
                })}
              </div>
            </div>
          )}

          {/* Submenu Pengaturan Expandable pada Sidebar PC */}
          {desktopSettingsItems.length > 0 && (
            <div className="mt-2 hidden border-t border-[var(--border-soft)] pt-2.5 lg:block">
              <button
                type="button"
                aria-expanded={settingsMenuOpen}
                onClick={() => setSettingsMenuOpen((prev) => !prev)}
                className="anim-bounce-btn flex w-full items-center justify-between px-3 py-1 text-left text-[10.5px] font-bold uppercase tracking-wider text-[var(--text-muted)] hover:text-[var(--blue-navy-text)]"
              >
                <span>Pengaturan</span>
                <span className="text-[11px]">{settingsMenuOpen ? '−' : '+'}</span>
              </button>
              {settingsMenuOpen && (
                <div className="anim-panel-enter mt-1 flex flex-col gap-0.5">
                  {desktopSettingsItems.map((sub) => {
                    const subActive =
                      sub.to === '/app/settings'
                        ? location.pathname === '/app/settings'
                        : location.pathname === sub.to ||
                          location.pathname.startsWith(`${sub.to}/`)
                    return (
                      <Link
                        key={sub.to}
                        to={sub.to}
                        aria-current={subActive ? 'page' : undefined}
                        className={`anim-bounce-btn rounded-[10px] border-l-4 px-3 py-1.5 text-[12.5px] ${
                          subActive
                            ? 'border-[var(--blue-pond)] bg-[var(--aqua-soft)] font-bold text-[var(--blue-pond)]'
                            : 'border-transparent font-medium text-[var(--text-muted)] hover:bg-[var(--blue-water-bg-2)] hover:text-[var(--blue-navy-text)]'
                        }`}
                      >
                        {sub.label}
                      </Link>
                    )
                  })}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Footer Sidebar PC */}
        <div className="hidden space-y-2 border-t border-[var(--border)] p-3.5 lg:block">
          <div className="flex items-center justify-between gap-1.5">
            <Link
              to="/terms-and-conditions"
              className="anim-bounce-btn inline-flex min-h-[44px] flex-1 items-center justify-center rounded-[10px] border border-[var(--border)] bg-[#EFF8FD] px-2 text-center text-[11px] font-bold text-[#063A5E] hover:border-[#0A6EBD] hover:text-[#0A6EBD]"
            >
              T&amp;C
            </Link>
            <Link
              to="/terms-of-service"
              className="anim-bounce-btn inline-flex min-h-[44px] flex-1 items-center justify-center rounded-[10px] border border-[var(--border)] bg-[#EFF8FD] px-2 text-center text-[11px] font-bold text-[#063A5E] hover:border-[#0A6EBD] hover:text-[#0A6EBD]"
            >
              ToS
            </Link>
          </div>
          <button
            type="button"
            onClick={() => void handleLogout()}
            className="anim-bounce-btn flex min-h-[44px] w-full items-center justify-center rounded-[12px] border border-[var(--danger)]/30 bg-[var(--danger-bg)] px-4 text-[13px] font-bold text-[var(--danger)] hover:brightness-95"
          >
            Keluar Aplikasi
          </button>
        </div>
      </nav>

      {/* Konten Utama */}
      <div className="niatra-main-wrap lg:pl-[248px]">
        <main className="mx-auto w-full max-w-[1440px] px-[8px] pt-[8px] pb-[calc(96px+env(safe-area-inset-bottom,0px))] lg:px-[24px] lg:py-[24px]">
          {sessionNeedsReauth ? (
            <div
              data-testid="shell-reauth-banner"
              className="anim-panel-enter mb-3 flex flex-col gap-2 rounded-[14px] border border-[#F59E0B]/70 bg-[#FFFBEB] px-3.5 py-2.5 text-[#78350F] sm:flex-row sm:items-center sm:justify-between"
            >
              <div className="min-w-0">
                <p className="text-[13px] font-extrabold leading-snug">
                  Internet tersambung — Perlu Login Ulang untuk sinkronisasi
                </p>
                <p className="text-[11.5px] font-medium">
                  Pekerjaan &amp; antrean offline tetap aman di HP. Masuk ulang saat siap agar data terkirim ke server.
                </p>
              </div>
              <Link
                to="/login"
                className="anim-bounce-btn inline-flex min-h-[44px] shrink-0 items-center justify-center rounded-[12px] bg-[#0A6EBD] px-4 text-[13px] font-bold text-white hover:bg-[#063A5E]"
              >
                Login Ulang Sekarang
              </Link>
            </div>
          ) : (!isOnline || isOfflineSession) ? (
            <div
              data-testid="shell-offline-banner"
              className="anim-panel-enter mb-3 flex items-center justify-between gap-2 rounded-[14px] border border-[#2EC5E6]/60 bg-[#063A5E] px-3.5 py-2 text-white"
            >
              <div className="min-w-0">
                <p className="text-[12.5px] font-extrabold leading-snug">
                  Mode Offline Aktif — Data disimpan aman di perangkat
                </p>
                <p className="text-[11px] text-[#CBEAFB]">
                  Transaksi tetap berjalan &amp; otomatis dikirim saat internet kembali aktif.
                </p>
              </div>
              <Link
                to="/app/sync-queue"
                className="anim-bounce-btn inline-flex min-h-[40px] shrink-0 items-center rounded-[10px] bg-white/15 px-3 text-[11.5px] font-bold text-white hover:bg-white/25"
              >
                Antrean ({pendingCount})
              </Link>
            </div>
          ) : null}
          {!isSuperAdmin &&
            user?.tenant &&
            (user.tenant.in_grace_period ||
              user.tenant.billing_lifecycle_status === 'due_soon') &&
            user.tenant.billing_notice && (
              <div
                data-testid="shell-billing-grace-banner"
                className={`anim-panel-enter mb-3 flex flex-col gap-1 rounded-[14px] border px-3.5 py-2.5 sm:flex-row sm:items-center sm:justify-between ${
                  user.tenant.in_grace_period
                    ? 'border-[#F59E0B]/60 bg-[#FEF3C7] text-[#92400E]'
                    : 'border-[#0A6EBD]/30 bg-[#D9F0FB] text-[#063A5E]'
                }`}
              >
                <div className="min-w-0">
                  <p className="text-[12.5px] font-extrabold leading-snug">
                    {user.tenant.in_grace_period
                      ? `Masa Tenggang Aktif (Sisa ${user.tenant.grace_days_remaining ?? 1} hari)`
                      : `Pengingat Masa Sewa (${user.tenant.days_remaining} hari lagi)`}
                  </p>
                  <p className="text-[11.5px] font-medium">{user.tenant.billing_notice}</p>
                </div>
                <Link
                  to="/app/settings/addons"
                  className="anim-bounce-btn inline-flex min-h-[44px] shrink-0 items-center justify-center rounded-[10px] bg-white px-3 text-[11.5px] font-extrabold text-[#063A5E] hover:bg-[#EFF8FD]"
                >
                  Info Paket
                </Link>
              </div>
            )}
          {children}

          {/* Footer Legal Ringkas Dalam Aplikasi (Ramah HP & Non-Print) */}
          <PublicLegalFooter variant="inline" ariaLabel="Informasi Legal Niatra" />
        </main>
      </div>
    </div>
  )
}
