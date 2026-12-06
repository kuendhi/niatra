import { useEffect, useState, type ReactNode } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { useAuth } from '../stores/authStore'
import { useSyncStatus } from '../stores/syncStore'
import { checkCanAccess, checkHasAddon } from '../utils/access'
import { resolveMediaUrl } from '../utils/media'
import { MobileBottomNavModal } from './MobileBottomNavModal'
import { NIATRA_BRAND_LOGO, NiatraBrandMark, NiatraLogoLoader } from './NiatraLogoLoader'

interface NavItem {
  to: string
  label: string
  icon: ReactNode
  moduleCode?: string
  addonCode?: string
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

function ShieldIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2">
      <path strokeLinecap="round" strokeLinejoin="round" d="M12 3 4 7v5c0 5 3.4 9.4 8 10.5 4.6-1.1 8-5.5 8-10.5V7l-8-4Z" />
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
      ? 'bg-[#F59E0B] text-[#0B2A3F]'
      : !isOnline || isOfflineSession
        ? 'bg-[#063A5E] text-white'
        : pendingCount > 0
          ? 'bg-[#0A6EBD] text-white'
          : 'bg-[#D9F0FB] text-[#063A5E] border border-[#2EC5E6]/60'

  const isSuperAdmin = user?.role === 'superadmin'
  const logoSrc = resolveMediaUrl(user?.tenant?.logo_url)
  const effectiveLogoSrc = logoSrc || NIATRA_BRAND_LOGO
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
  const [floatingMenuOpen, setFloatingMenuOpen] = useState(false)

  useEffect(() => {
    setFloatingMenuOpen(false)
  }, [location.pathname])

  useEffect(() => {
    if (isSettingsRoute) {
      setSettingsMenuOpen(true)
    }
  }, [isSettingsRoute])

  const mainNavItems: NavItem[] = isSuperAdmin
    ? [
        { to: '/superadmin', label: 'Vendor', icon: <ShieldIcon /> },
        { to: '/app/account', label: 'Akun Saya', icon: <AccountIcon /> },
        { to: '/', label: 'Status', icon: <HomeIcon /> },
      ]
    : [
        { to: '/app', label: 'Beranda', icon: <HomeIcon />, moduleCode: 'dashboard' },
        { to: '/app/pos', label: 'Kasir POS', icon: <PosIcon />, moduleCode: 'pos' },
        ...(checkCanAccess(user, 'pos', 'view') || canViewFinance
          ? [
              { to: '/app/invoices', label: 'Tagihan', icon: <InvoiceReceiptIcon /> },
              { to: '/app/customers', label: 'Data Pelanggan', icon: <UsersIcon /> },
              { to: '/app/customers/receivables', label: 'Detail Piutang', icon: <FinanceIcon /> },
            ]
          : []),
        ...(canViewFinance || canViewTax
          ? [{ to: '/app/finance', label: 'Keuangan', icon: <FinanceIcon /> }]
          : []),
        ...(canViewFinance
          ? [
              { to: '/app/ai-recaps', label: 'Rekap AI', icon: <AiSparkIcon /> },
              {
                to: '/app/finance/analytics-report',
                label: 'Analitik Item & Pelanggan',
                icon: <AnalyticsPieIcon />,
              },
            ]
          : []),
        { to: '/app/inventory', label: 'Gudang', icon: <WarehouseIcon />, moduleCode: 'inventory' },
        { to: '/app/stock-opname', label: 'Stock Opname', icon: <StockOpnameIcon />, moduleCode: 'inventory' },
        { to: '/app/koi', label: 'Koi', icon: <KoiIcon />, moduleCode: 'inventory' },
        {
          to: '/app/branches',
          label: 'Cabang',
          icon: <BranchIcon />,
          moduleCode: 'branches',
          addonCode: 'multi_branch',
        },
        {
          to: '/app/ponds',
          label: 'Kolam',
          icon: <PondIcon />,
          moduleCode: 'ponds',
          addonCode: 'pond_management',
        },
        { to: '/app/settings', label: 'Pengaturan', icon: <SettingsIcon />, moduleCode: 'settings' },
        { to: '/app/account', label: 'Akun Saya', icon: <AccountIcon /> },
      ].filter(
        (item) =>
          (!item.moduleCode || checkCanAccess(user, item.moduleCode, 'view')) &&
          (!item.addonCode || checkHasAddon(user, item.addonCode)),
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
          { to: '/app/settings/profile', label: 'Profil Farm & Toko' },
          { to: '/app/settings/branches', label: 'Cabang & Kolam' },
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
      {/* Header Sticky HP (< 1024px), tinggi 46px 1 baris rapat */}
      <header className="no-print sticky top-0 z-30 flex h-[46px] items-center justify-between gap-2 border-b border-[var(--border)] bg-[var(--white)] px-[8px] lg:hidden">
        <div className="flex min-w-0 items-center gap-1.5">
          <img
            src={effectiveLogoSrc}
            alt={logoSrc ? 'Logo Farm' : 'Logo Niatra'}
            className="h-[28px] w-[28px] shrink-0 rounded-[8px] border border-[var(--border)] bg-white object-contain p-0.5"
          />
          <div className="flex min-w-0 items-baseline gap-1.5">
            <p className="truncate text-[14px] font-extrabold leading-none text-[var(--blue-navy-text)]">
              {title}
            </p>
            {subtitle && (
              <p className="hidden truncate text-[10.5px] font-medium text-[var(--text-muted)] sm:block">
                {subtitle}
              </p>
            )}
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          {showSyncBadge && (
            <Link
              to="/app/sync-queue"
              aria-label={`Antrean Sinkronisasi (${pendingCount})`}
              className={`inline-flex h-[28px] shrink-0 items-center gap-1 rounded-full px-2.5 text-[11px] font-bold ${syncBadgeClass}`}
            >
              {syncing ? (
                <NiatraLogoLoader size="xs" showLabel={false} label="Menyinkronkan data..." />
              ) : (
                <svg aria-hidden="true" viewBox="0 0 24 24" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="2.2">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M7 16a4 4 0 0 1-.88-7.9A5.5 5.5 0 0 1 17 9h.5a3.5 3.5 0 0 1 0 7H7Z" />
                </svg>
              )}
              <span className="tabular-nums">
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
          <Link
            to="/app/account"
            data-testid="header-account-avatar-mobile"
            aria-label="Profil Akun Saya"
            className="inline-flex h-[32px] items-center gap-1 rounded-full border border-[var(--border)] bg-[var(--blue-water-bg-2)] pl-0.5 pr-2 hover:bg-[var(--aqua-soft)]"
          >
            {avatarSrc && !avatarBroken ? (
              <img
                src={avatarSrc}
                alt={user?.full_name || 'Akun'}
                onError={() => setAvatarBroken(true)}
                className="h-[26px] w-[26px] shrink-0 rounded-full object-cover"
              />
            ) : (
              <span className="flex h-[26px] w-[26px] shrink-0 items-center justify-center rounded-full bg-[#0A6EBD] text-[10px] font-extrabold text-white">
                {getAccountInitials(user?.full_name)}
              </span>
            )}
            <span className="max-w-[68px] truncate text-[10.5px] font-bold text-[var(--blue-deep)]">
              Akun
            </span>
          </Link>
          <button
            type="button"
            onClick={() => void handleLogout()}
            className="inline-flex h-[32px] shrink-0 items-center rounded-[10px] border border-[var(--border)] bg-[var(--blue-water-bg-2)] px-2.5 text-[11px] font-bold text-[var(--blue-deep)] hover:bg-[var(--aqua-soft)]"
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
          <div className="mb-3 hidden rounded-[14px] p-3.5 text-white lg:flex lg:flex-col lg:gap-2.5 pond-hero">
            <div className="flex items-center gap-2.5">
              <img
                src={effectiveLogoSrc}
                alt={logoSrc ? 'Logo Farm' : 'Logo Niatra'}
                className="h-[40px] w-[40px] shrink-0 rounded-[10px] border border-white/25 bg-white object-contain p-0.5"
              />
              <div className="min-w-0 flex-1">
                <p className="flex items-center gap-1.5 text-[10.5px] font-bold uppercase tracking-wider text-[var(--aqua-soft)]">
                  {logoSrc && <NiatraBrandMark sizeClass="h-4 w-4" framed={false} alt="" />}
                  <span>Niatra Koi ERP</span>
                </p>
                <p className="mt-0.5 truncate text-[16px] font-extrabold">
                  {isSuperAdmin ? 'Panel Super Admin' : user?.tenant?.name || 'Farm Koi'}
                </p>
              </div>
            </div>

            <Link
              to="/app/account"
              data-testid="header-account-avatar-desktop"
              className="flex items-center gap-2 rounded-[10px] bg-white/12 px-2.5 py-1.5 transition hover:bg-white/20"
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
          </div>

          {showSyncBadge && (
            <Link
              to="/app/sync-queue"
              className={`mb-2 hidden h-[28px] items-center justify-between rounded-full px-3 text-[11.5px] font-bold lg:flex ${syncBadgeClass}`}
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
                    !location.pathname.startsWith('/app/finance/analytics-report'))
                : item.to === '/app/settings'
                  ? location.pathname.startsWith('/app/settings')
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
                className={`flex min-w-[60px] flex-1 shrink-0 flex-col items-center justify-center gap-0.5 px-1 text-[9.5px] leading-none transition lg:min-w-0 lg:flex-none lg:flex-row lg:justify-start lg:gap-2.5 lg:rounded-[12px] lg:px-3.5 lg:py-2 lg:text-[13.5px] ${
                  isActive
                    ? 'border-t-[3px] border-[var(--blue-pond)] bg-[var(--aqua-soft)] font-bold text-[var(--blue-pond)] lg:border-t-0 lg:border-l-4'
                    : 'border-t-[3px] border-transparent font-medium text-[var(--text-muted)] hover:bg-[var(--blue-water-bg-2)] hover:text-[var(--blue-navy-text)] lg:border-t-0 lg:border-l-4 lg:border-l-transparent'
                }`}
              >
                {item.icon}
                <span className="truncate">{item.label}</span>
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
                      className={`rounded-[10px] border-l-4 px-3 py-1.5 text-[12.5px] transition ${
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
                className="flex w-full items-center justify-between px-3 py-1 text-left text-[10.5px] font-bold uppercase tracking-wider text-[var(--text-muted)] hover:text-[var(--blue-navy-text)]"
              >
                <span>Pengaturan</span>
                <span className="text-[11px]">{settingsMenuOpen ? '−' : '+'}</span>
              </button>
              {settingsMenuOpen && (
                <div className="mt-1 flex flex-col gap-0.5">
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
                        className={`rounded-[10px] border-l-4 px-3 py-1.5 text-[12.5px] transition ${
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
              className="inline-flex min-h-[44px] flex-1 items-center justify-center rounded-[10px] border border-[var(--border)] bg-[#EFF8FD] px-2 text-center text-[11px] font-bold text-[#063A5E] hover:border-[#0A6EBD] hover:text-[#0A6EBD]"
            >
              T&amp;C
            </Link>
            <Link
              to="/terms-of-service"
              className="inline-flex min-h-[44px] flex-1 items-center justify-center rounded-[10px] border border-[var(--border)] bg-[#EFF8FD] px-2 text-center text-[11px] font-bold text-[#063A5E] hover:border-[#0A6EBD] hover:text-[#0A6EBD]"
            >
              ToS
            </Link>
          </div>
          <button
            type="button"
            onClick={() => void handleLogout()}
            className="flex min-h-[44px] w-full items-center justify-center rounded-[12px] border border-[var(--danger)]/30 bg-[var(--danger-bg)] px-4 text-[13px] font-bold text-[var(--danger)] hover:brightness-95"
          >
            Keluar Aplikasi
          </button>
        </div>
      </nav>

      {/* Konten Utama */}
      <div className="niatra-main-wrap lg:pl-[248px]">
        <main className="mx-auto w-full max-w-[1440px] px-[8px] pt-[8px] pb-[68px] lg:px-[24px] lg:py-[24px]">
          {sessionNeedsReauth ? (
            <div
              data-testid="shell-reauth-banner"
              className="mb-3 flex flex-col gap-2 rounded-[14px] border border-[#F59E0B]/70 bg-[#FFFBEB] px-3.5 py-2.5 text-[#78350F] sm:flex-row sm:items-center sm:justify-between"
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
                className="inline-flex min-h-[44px] shrink-0 items-center justify-center rounded-[12px] bg-[#0A6EBD] px-4 text-[13px] font-bold text-white hover:bg-[#063A5E]"
              >
                Login Ulang Sekarang
              </Link>
            </div>
          ) : (!isOnline || isOfflineSession) ? (
            <div
              data-testid="shell-offline-banner"
              className="mb-3 flex items-center justify-between gap-2 rounded-[14px] border border-[#2EC5E6]/60 bg-[#063A5E] px-3.5 py-2 text-white"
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
                className="inline-flex min-h-[40px] shrink-0 items-center rounded-[10px] bg-white/15 px-3 text-[11.5px] font-bold text-white hover:bg-white/25"
              >
                Antrean ({pendingCount})
              </Link>
            </div>
          ) : null}
          {children}

          {/* Footer Legal Ringkas Dalam Aplikasi (Ramah HP & Non-Print) */}
          <footer className="no-print mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border)] pt-3">
            <span className="text-[11px] font-semibold text-[var(--text-muted)]">
              Niatra &bull; AI Lab Blitar
            </span>
            <div className="flex flex-wrap items-center gap-2">
              <Link
                to="/terms-and-conditions"
                className="inline-flex min-h-[44px] items-center rounded-[10px] border border-[#0A6EBD]/25 bg-white px-3 text-[11.5px] font-bold text-[#063A5E] hover:bg-[#E6F4FB]"
              >
                Terms &amp; Conditions
              </Link>
              <Link
                to="/terms-of-service"
                className="inline-flex min-h-[44px] items-center rounded-[10px] border border-[#0A6EBD]/25 bg-white px-3 text-[11.5px] font-bold text-[#063A5E] hover:bg-[#E6F4FB]"
              >
                Terms of Service
              </Link>
            </div>
          </footer>
        </main>
      </div>

      {/* Menu Melayang Cepat (Floating Quick Menu — Mobile Kiri Atas Nav & PC Kanan Bawah, Non-Print) */}
      {!isSuperAdmin && (
        <div className="no-print fixed bottom-[64px] left-2 z-40 lg:right-5 lg:bottom-5 lg:left-auto">
          {floatingMenuOpen && (
            <div
              role="menu"
              aria-label="Menu Cepat Melayang"
              className="mb-2 flex w-[210px] flex-col gap-1 rounded-[16px] border border-[#2EC5E6]/70 bg-white p-2 shadow-[0_10px_28px_rgba(6,58,94,0.18)]"
            >
              <p className="px-2 py-1 text-[10.5px] font-extrabold uppercase tracking-wider text-[#5B7A8C]">
                Menu Cepat
              </p>
              {(checkCanAccess(user, 'pos', 'view') || canViewFinance) && (
                <Link
                  to="/app/invoices"
                  onClick={() => setFloatingMenuOpen(false)}
                  className="flex min-h-[44px] items-center gap-2 rounded-[12px] bg-[#E6F4FB] px-3 text-[12.5px] font-extrabold text-[#063A5E] hover:bg-[#D5ECFA]"
                >
                  <InvoiceReceiptIcon />
                  <span>Tagihan Pelanggan</span>
                </Link>
              )}
              {checkCanAccess(user, 'pos', 'view') && (
                <Link
                  to="/app/pos"
                  onClick={() => setFloatingMenuOpen(false)}
                  className="flex min-h-[44px] items-center gap-2 rounded-[12px] px-3 text-[12.5px] font-bold text-[#0B2A3F] hover:bg-[#EFF8FD]"
                >
                  <PosIcon />
                  <span>Kasir POS</span>
                </Link>
              )}
              {(checkCanAccess(user, 'pos', 'view') || canViewFinance) && (
                <Link
                  to="/app/customers"
                  onClick={() => setFloatingMenuOpen(false)}
                  className="flex min-h-[44px] items-center gap-2 rounded-[12px] px-3 text-[12.5px] font-bold text-[#0B2A3F] hover:bg-[#EFF8FD]"
                >
                  <UsersIcon />
                  <span>Data Pelanggan</span>
                </Link>
              )}
              {canViewFinance && (
                <Link
                  to="/app/finance/cash-flow"
                  onClick={() => setFloatingMenuOpen(false)}
                  className="flex min-h-[44px] items-center gap-2 rounded-[12px] px-3 text-[12.5px] font-bold text-[#0B2A3F] hover:bg-[#EFF8FD]"
                >
                  <FinanceIcon />
                  <span>Arus Kas SAK</span>
                </Link>
              )}
            </div>
          )}

          <button
            type="button"
            aria-expanded={floatingMenuOpen}
            aria-label="Menu Cepat Melayang"
            data-testid="floating-quick-menu-btn"
            onClick={() => setFloatingMenuOpen((prev) => !prev)}
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full border-2 border-white bg-gradient-to-r from-[#063A5E] to-[#0A6EBD] px-3.5 text-[12px] font-extrabold text-white shadow-[0_6px_18px_rgba(6,58,94,0.25)] transition active:scale-95"
          >
            <InvoiceReceiptIcon />
            <span>{floatingMenuOpen ? 'Tutup' : 'Tagihan & Cepat'}</span>
          </button>
        </div>
      )}
    </div>
  )
}
