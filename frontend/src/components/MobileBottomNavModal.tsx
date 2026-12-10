import { useEffect, useId, useMemo, useState, type ReactNode } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { useAuth } from '../stores/authStore'
import { useSyncStatus } from '../stores/syncStore'
import { useAccess } from '../utils/access'
import {
  getBusinessModeConfig,
  isModuleVisibleForBusinessMode,
} from '../utils/businessModeConfig'
import { ActivePackageChip } from './ActivePackageChip'

interface MobileMenuItem {
  to: string
  label: string
  shortLabel?: string
  icon: ReactNode
  highlighted?: boolean
}

function IconSvg({ children }: { children: ReactNode }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      className="h-5 w-5"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {children}
    </svg>
  )
}

function HomeSvg() {
  return (
    <IconSvg>
      <path d="M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1v-9.5Z" />
    </IconSvg>
  )
}

function PosSvg() {
  return (
    <IconSvg>
      <rect x="3" y="4" width="18" height="14" rx="2" />
      <path d="M7 9h4m-4 4h10M8 21h8m-4-3v3" />
    </IconSvg>
  )
}

function WarehouseSvg() {
  return (
    <IconSvg>
      <path d="M3 10.5 12 4l9 6.5V20H3v-9.5Z" />
      <path d="M8 20v-6h8v6M10 14v-3h4v3" />
    </IconSvg>
  )
}

function FinanceSvg() {
  return (
    <IconSvg>
      <path d="M4 19h16M7 15v-4m5 4V7m5 8v-6" />
    </IconSvg>
  )
}

function PracticalReportSvg() {
  return (
    <IconSvg>
      <rect x="4" y="3" width="16" height="18" rx="2.5" />
      <path d="M8 8h8M8 12h4m-4 4h8" />
      <circle cx="15.5" cy="12" r="1" fill="currentColor" />
    </IconSvg>
  )
}

function SettingsSvg() {
  return (
    <IconSvg>
      <circle cx="12" cy="12" r="3" />
      <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9c.26.604.852.997 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1Z" />
    </IconSvg>
  )
}

function KoiSvg() {
  return (
    <IconSvg>
      <path d="M2 12s3.5-5 9-5c3.2 0 5.5 1.5 7 3l4-2.5v9L18 14c-1.5 1.5-3.8 3-7 3-5.5 0-9-5-9-5Z" />
      <circle cx="7.5" cy="11.5" r="1" fill="currentColor" />
    </IconSvg>
  )
}

function BranchSvg() {
  return (
    <IconSvg>
      <path d="M4 20h16M5 20V8l7-4 7 4v12M9 20v-4h6v4M9 11h.01M15 11h.01" />
    </IconSvg>
  )
}

function PondSvg() {
  return (
    <IconSvg>
      <path d="M3 12c2.5-2 5-2 7.5 0s5 2 7.5 0 2-.5 3 0M3 17c2.5-2 5-2 7.5 0s5 2 7.5 0 2-.5 3 0M7 7a5 5 0 0 1 10 0" />
    </IconSvg>
  )
}

function ShieldSvg() {
  return (
    <IconSvg>
      <path d="M12 3 4 7v5c0 5 3.4 9.4 8 10.5 4.6-1.1 8-5.5 8-10.5V7l-8-4Z" />
    </IconSvg>
  )
}

function DocSvg() {
  return (
    <IconSvg>
      <path d="M7 3h7l5 5v13a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1Z" />
      <path d="M14 3v5h5M9 13h6M9 17h4" />
    </IconSvg>
  )
}

function ScaleSvg() {
  return (
    <IconSvg>
      <path d="M12 4v16M5 8h14M7 8l-3 6h6L7 8Zm10 0-3 6h6l-3-6ZM8 20h8" />
    </IconSvg>
  )
}

function WalletSvg() {
  return (
    <IconSvg>
      <rect x="3" y="6" width="18" height="13" rx="2" />
      <path d="M16 12h5v3h-5a1.5 1.5 0 0 1 0-3Z" />
    </IconSvg>
  )
}

function BookSvg() {
  return (
    <IconSvg>
      <path d="M4 5a2 2 0 0 1 2-2h13v18H6a2 2 0 0 1-2-2V5Z" />
      <path d="M8 7h7M8 11h7" />
    </IconSvg>
  )
}

function ReceiptSvg() {
  return (
    <IconSvg>
      <path d="M6 3h12v18l-3-2-3 2-3-2-3 2V3Z" />
      <path d="M9 8h6M9 12h6M9 16h4" />
    </IconSvg>
  )
}

function TaxSvg() {
  return (
    <IconSvg>
      <circle cx="9" cy="9" r="1.5" />
      <circle cx="15" cy="15" r="1.5" />
      <path d="M16 8 8 16" />
      <rect x="3" y="4" width="18" height="16" rx="2" />
    </IconSvg>
  )
}

function UsersSvg() {
  return (
    <IconSvg>
      <circle cx="9" cy="8" r="3" />
      <path d="M3 19a6 6 0 0 1 12 0" />
      <circle cx="17" cy="9" r="2.2" />
      <path d="M17.5 14a4.5 4.5 0 0 1 3.5 4.4" />
    </IconSvg>
  )
}

function StoreSvg() {
  return (
    <IconSvg>
      <path d="M4 9V5h16v4l-1.5 3.5a2 2 0 0 1-3.5 0 2 2 0 0 1-3 0 2 2 0 0 1-3 0 2 2 0 0 1-3.5 0L4 9Z" />
      <path d="M5 13v7h14v-7" />
    </IconSvg>
  )
}

function CloudSvg() {
  return (
    <IconSvg>
      <path d="M7 17h9.5a3.5 3.5 0 0 0 .5-6.96A5.5 5.5 0 0 0 6.12 9.1 4 4 0 0 0 7 17Z" />
    </IconSvg>
  )
}

function SparkSvg() {
  return (
    <IconSvg>
      <path d="m12 3 1.8 4.6L18.5 9l-4.7 1.4L12 15l-1.8-4.6L5.5 9l4.7-1.4L12 3Z" />
    </IconSvg>
  )
}

function AnalyticsSvg() {
  return (
    <IconSvg>
      <path d="M21.21 15.89A10 10 0 1 1 8 2.83" />
      <path d="M22 12A10 10 0 0 0 12 2v10z" />
    </IconSvg>
  )
}

function IncomeSvg() {
  return (
    <IconSvg>
      <path d="M12 19V6M7 11l5-5 5 5" />
      <path d="M5 20h14" />
    </IconSvg>
  )
}

function CalendarSvg() {
  return (
    <IconSvg>
      <rect x="3" y="5" width="18" height="16" rx="2" />
      <path d="M8 3v4M16 3v4M3 10h18M8 14h4M8 17h6" />
    </IconSvg>
  )
}

function StockOpnameSvg() {
  return (
    <IconSvg>
      <rect x="4" y="4" width="16" height="17" rx="2" />
      <path d="M9 3h6v3H9zM8 12l2 2 5-5M8 17h8" />
    </IconSvg>
  )
}

function ReceivableSvg() {
  return (
    <IconSvg>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7v5l3 2" />
    </IconSvg>
  )
}

function ExpenseSvg() {
  return (
    <IconSvg>
      <path d="M12 5v13M7 13l5 5 5-5" />
      <path d="M5 4h14" />
    </IconSvg>
  )
}

function AccountSvg() {
  return (
    <IconSvg>
      <circle cx="12" cy="8.5" r="3.5" />
      <path d="M5 20a7 7 0 0 1 14 0" />
    </IconSvg>
  )
}

function isRouteActive(pathname: string, target: string): boolean {
  if (target === '/app') {
    return pathname === '/app' || pathname === '/app/dashboard'
  }
  if (target === '/app/finance') {
    return pathname === '/app/finance'
  }
  if (target === '/app/settings') {
    return pathname === '/app/settings'
  }
  if (target === '/app/customers') {
    return (
      pathname === '/app/customers' ||
      (pathname.startsWith('/app/customers/') &&
        !pathname.startsWith('/app/customers/receivables'))
    )
  }
  if (target === '/app/customers/receivables') {
    return pathname === '/app/customers/receivables' || pathname === '/app/receivables'
  }
  return pathname === target || pathname.startsWith(`${target}/`)
}

function isShortcutActive(pathname: string, target: string): boolean {
  if (target === '/app') {
    return pathname === '/app' || pathname === '/app/dashboard'
  }
  if (target === '/app/finance') {
    return (
      pathname === '/app/finance' ||
      (pathname.startsWith('/app/finance/') &&
        !pathname.startsWith('/app/finance/analytics-report') &&
        !pathname.startsWith('/app/finance/practical'))
    )
  }
  if (target === '/app/settings') {
    return pathname.startsWith('/app/settings')
  }
  return pathname === target || pathname.startsWith(`${target}/`)
}

export function MobileBottomNavModal() {
  const { user } = useAuth()
  const { isHybrid, pendingCount } = useSyncStatus()
  const { canAccess, hasAddon } = useAccess()
  const location = useLocation()
  const drawerId = useId()
  const titleId = useId()

  const [menuOpen, setMenuOpen] = useState(false)

  const isSuperAdmin = user?.role === 'superadmin'
  const businessMode = user?.tenant?.business_mode
  const modeLabels = getBusinessModeConfig(businessMode).menuLabels
  const canViewFinance = canAccess('finance_sak', 'view')
  const canViewTax = canAccess('tax_report', 'view')
  const canViewSettings = canAccess('settings', 'view')

  useEffect(() => {
    setMenuOpen(false)
  }, [location.pathname])

  useEffect(() => {
    if (!menuOpen) return
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setMenuOpen(false)
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [menuOpen])

  const quickShortcuts = useMemo<MobileMenuItem[]>(() => {
    if (isSuperAdmin) {
      return [
        { to: '/superadmin', label: 'Vendor', icon: <ShieldSvg /> },
        { to: '/superadmin/addon-orders', label: 'ACC Add-On', icon: <ReceiptSvg /> },
        { to: '/superadmin/due-monitoring', label: 'Jatuh Tempo', icon: <ReceivableSvg /> },
        { to: '/superadmin/mode-addons', label: 'Mode & Add-On', icon: <BranchSvg /> },
        { to: '/superadmin/vendor-ai', label: 'API AI', icon: <SparkSvg /> },
        { to: '/superadmin/packages', label: 'Paket', icon: <SettingsSvg /> },
      ]
    }
    const items: MobileMenuItem[] = []
    if (canAccess('dashboard', 'view')) {
      items.push({ to: '/app', label: 'Beranda', shortLabel: 'Beranda', icon: <HomeSvg /> })
    }
    if (canAccess('pos', 'view')) {
      items.push({
        to: '/app/pos',
        label: modeLabels.posMenu,
        shortLabel: 'Kasir',
        icon: <PosSvg />,
      })
    }
    if (canViewFinance) {
      items.push({
        to: '/app/finance/practical',
        label: 'Laporan Praktis',
        shortLabel: 'Praktis',
        icon: <PracticalReportSvg />,
      })
      items.push({
        to: '/app/finance',
        label: 'Laporan Keuangan',
        shortLabel: 'Keuangan',
        icon: <FinanceSvg />,
      })
      if (hasAddon('ai_assistant')) {
        items.push({
          to: '/app/ai-recaps',
          label: 'Rekap AI',
          shortLabel: 'Rekap AI',
          icon: <SparkSvg />,
        })
      }
      items.push({
        to: '/app/finance/analytics-report',
        label: 'Analitik Item & Pelanggan',
        shortLabel: 'Analitik',
        icon: <AnalyticsSvg />,
      })
    } else if (canViewTax) {
      items.push({
        to: '/app/finance',
        label: 'Laporan Keuangan',
        shortLabel: 'Keuangan',
        icon: <FinanceSvg />,
      })
    }
    if (canAccess('inventory', 'view')) {
      items.push({
        to: '/app/inventory',
        label: modeLabels.warehouseMenu,
        shortLabel: 'Gudang',
        icon: <WarehouseSvg />,
      })
    }
    if (canViewSettings) {
      items.push({
        to: '/app/settings',
        label: 'Pengaturan',
        shortLabel: 'Atur',
        icon: <SettingsSvg />,
      })
    }
    return items.slice(0, 6)
  }, [canAccess, canViewFinance, canViewSettings, canViewTax, isSuperAdmin, modeLabels])

  const allMenuItems = useMemo<MobileMenuItem[]>(() => {
    if (isSuperAdmin) {
      return [
        { to: '/superadmin', label: 'Vendor', icon: <ShieldSvg /> },
        { to: '/superadmin/addon-orders', label: 'ACC Add-On', icon: <ReceiptSvg /> },
        { to: '/superadmin/due-monitoring', label: 'Jatuh Tempo', icon: <ReceivableSvg /> },
        { to: '/superadmin/mode-addons', label: 'Mode & Add-On', icon: <BranchSvg /> },
        { to: '/superadmin/vendor-ai', label: 'API AI Vendor', icon: <SparkSvg /> },
        { to: '/superadmin/packages', label: 'Paket & Katalog', icon: <SettingsSvg /> },
        { to: '/app/account', label: 'Akun Saya', icon: <UsersSvg /> },
        { to: '/', label: 'Status', icon: <HomeSvg /> },
        { to: '/marketplace', label: 'Etalase Publik', icon: <StoreSvg /> },
      ]
    }

    const items: MobileMenuItem[] = []

    if (canAccess('dashboard', 'view')) {
      items.push({ to: '/app', label: 'Beranda', icon: <HomeSvg /> })
    }
    if (canAccess('pos', 'view')) {
      items.push({ to: '/app/pos', label: modeLabels.posMenu, icon: <PosSvg /> })
    }
    if (canAccess('pos', 'view') || canViewFinance) {
      items.push({ to: '/app/invoices', label: 'Buat Kuitansi', icon: <ReceiptSvg /> })
      if (hasAddon('proposal')) {
        items.push({ to: '/app/proposals', label: 'Proposal / Penawaran', icon: <DocSvg /> })
      }
      items.push({ to: '/app/customers', label: modeLabels.customerMenu, icon: <UsersSvg /> })
      items.push({ to: '/app/customers/receivables', label: 'Detail Piutang', icon: <ReceivableSvg /> })
    }
    if (canAccess('inventory', 'view')) {
      items.push({ to: '/app/inventory', label: modeLabels.warehouseMenu, icon: <WarehouseSvg /> })
      items.push({ to: '/app/master-items', label: modeLabels.masterItemsMenu, icon: <WarehouseSvg /> })
      items.push({ to: '/app/stock-opname', label: 'Stock Opname', icon: <StockOpnameSvg /> })
      if (
        hasAddon('pond_management') &&
        isModuleVisibleForBusinessMode(businessMode, 'koi_catalog')
      ) {
        items.push({ to: '/app/koi', label: modeLabels.catalogMenu, icon: <KoiSvg /> })
      }
    }

    if (canViewFinance || canViewTax) {
      items.push({ to: '/app/finance', label: 'Laporan Keuangan', icon: <FinanceSvg /> })
    }
    if (canViewFinance) {
      items.push({ to: '/app/finance/practical', label: 'Laporan Praktis', icon: <PracticalReportSvg /> })
      items.push({ to: '/app/finance/cash-flow', label: 'Arus Kas', icon: <WalletSvg /> })
      if (hasAddon('ai_assistant')) {
        items.push({ to: '/app/ai-recaps', label: 'Rekap AI', icon: <SparkSvg /> })
      }
      items.push({
        to: '/app/finance/analytics-report',
        label: 'Analitik Usaha',
        icon: <AnalyticsSvg />,
      })
      items.push({ to: '/app/finance/profit-loss', label: 'Laba Rugi', icon: <DocSvg /> })
      items.push({ to: '/app/finance/balance-sheet', label: 'Neraca', icon: <ScaleSvg /> })
      items.push({ to: '/app/finance/general-ledger', label: 'Buku Besar', icon: <BookSvg /> })
      items.push({ to: '/app/finance/incomes', label: 'Pemasukan', icon: <IncomeSvg /> })
      items.push({ to: '/app/finance/expenses', label: 'Biaya Harian', icon: <ExpenseSvg /> })
      items.push({ to: '/app/finance/recurring-incomes', label: 'Masuk Rutin', icon: <CalendarSvg /> })
      items.push({ to: '/app/finance/recurring-expenses', label: 'Biaya Rutin', icon: <CalendarSvg /> })
    }
    if (canViewTax) {
      items.push({ to: '/app/finance/tax', label: 'Pajak', icon: <TaxSvg /> })
    }

    if (
      canAccess('branches', 'view') &&
      hasAddon('multi_branch') &&
      isModuleVisibleForBusinessMode(businessMode, 'branches')
    ) {
      items.push({ to: '/app/branches', label: 'Cabang', icon: <BranchSvg /> })
    }
    if (
      canAccess('ponds', 'view') &&
      hasAddon('pond_management') &&
      isModuleVisibleForBusinessMode(businessMode, 'ponds')
    ) {
      items.push({ to: '/app/ponds', label: modeLabels.pondMenu, icon: <PondSvg /> })
    }
    if (
      hasAddon('public_marketplace') &&
      isModuleVisibleForBusinessMode(businessMode, 'marketplace')
    ) {
      items.push({ to: '/marketplace', label: modeLabels.marketplaceMenu, icon: <StoreSvg /> })
    }

    if (canViewSettings) {
      items.push({ to: '/app/settings', label: 'Pengaturan', icon: <SettingsSvg /> })
    }
    if (user?.role === 'owner') {
      items.push({
        to: '/app/settings/addons',
        label: 'Belanja Add-On',
        icon: <StoreSvg />,
        highlighted: true,
      })
    }

    if (isHybrid || pendingCount > 0) {
      items.push({ to: '/app/sync-queue', label: 'Sinkron HP', icon: <CloudSvg /> })
    }

    items.push({ to: '/app/account', label: 'Akun Saya', icon: <AccountSvg /> })

    return items
  }, [
    businessMode,
    canAccess,
    canViewFinance,
    canViewSettings,
    canViewTax,
    hasAddon,
    isHybrid,
    isSuperAdmin,
    modeLabels,
    pendingCount,
    user?.role,
  ])

  return (
    <div className="no-print lg:hidden">
      {/* Backdrop Gelap Drawer Semua Menu */}
      <div
        aria-hidden="true"
        onClick={() => setMenuOpen(false)}
        className={`fixed inset-x-0 top-0 bottom-[52px] z-[45] bg-[#063A5E]/35 overscroll-contain transition-opacity duration-[180ms] ease-out ${
          menuOpen ? 'pointer-events-auto opacity-100' : 'pointer-events-none opacity-0'
        }`}
      />

      {/* Modal / Drawer Semua Menu Grid 5 Kolom */}
      <section
        id={drawerId}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-hidden={!menuOpen}
        className={`anim-drawer-sheet fixed inset-x-0 bottom-[52px] z-50 max-h-[68vh] overflow-y-auto overscroll-contain rounded-t-[16px] border-t border-[#D2E8F5] bg-white px-[8px] pt-[8px] pb-[10px] shadow-[0_-8px_24px_rgba(6,58,94,0.16)] ${
          menuOpen
            ? 'pointer-events-auto translate-y-0 opacity-100'
            : 'pointer-events-none translate-y-4 opacity-0'
        }`}
      >
        <div className="mx-auto mb-1.5 h-1 w-9 rounded-full bg-[#D2E8F5]" />

        <div className="mb-2 flex items-center justify-between gap-1.5 px-0.5">
          <div className="flex min-w-0 items-center gap-2">
            <h2 id={titleId} className="shrink-0 text-[13.5px] font-extrabold text-[#063A5E]">
              Semua Menu
            </h2>
            <ActivePackageChip
              variant="drawer"
              showAddonCount
              onNavigate={() => setMenuOpen(false)}
              dataTestId="active-package-chip-drawer"
            />
          </div>
          <button
            type="button"
            onClick={() => setMenuOpen(false)}
            className="anim-bounce-btn inline-flex h-[44px] min-h-[44px] shrink-0 items-center justify-center rounded-[12px] bg-[#E6F4FB] px-3 text-[12px] font-extrabold text-[#0A6EBD]"
          >
            Tutup
          </button>
        </div>

        <div className="grid grid-cols-5 gap-[6px]">
          {allMenuItems.map((item) => {
            const active = isRouteActive(location.pathname, item.to)
            return (
              <Link
                key={item.to}
                to={item.to}
                tabIndex={menuOpen ? 0 : -1}
                onClick={() => setMenuOpen(false)}
                className={`anim-bounce-card flex min-h-[68px] flex-col items-center justify-start rounded-[12px] py-1.5 ${
                  item.highlighted
                    ? 'niatra-addon-cta border border-[#2EC5E6]/80 ring-1 ring-[#0A6EBD]/20'
                    : 'hover:bg-[#EFF8FD]'
                }`}
              >
                <span
                  className={`mx-auto flex h-[40px] w-[40px] shrink-0 items-center justify-center rounded-xl transition ${
                    active
                      ? 'bg-[#0A6EBD] text-white'
                      : item.highlighted
                        ? 'bg-[#0A6EBD] text-white shadow-xs'
                        : 'bg-[#E6F4FB] text-[#0A6EBD]'
                  }`}
                >
                  {item.icon}
                </span>
                <span className="mt-1 line-clamp-2 text-center text-[10px] font-semibold leading-[1.15] text-[#0B2A3F]">
                  {item.label}
                </span>
              </Link>
            )
          })}
        </div>
      </section>

      {/* Bottom Nav Mobile Icon-Only + Tombol Buka/Tutup Menyolok */}
      <nav
        aria-label="Navigasi Cepat Bawah"
        style={{ paddingBottom: 'env(safe-area-inset-bottom, 0px)' }}
        className="fixed inset-x-0 bottom-0 z-[60] flex min-h-[52px] items-center justify-between border-t border-[#D2E8F5] bg-white px-[6px] shadow-[var(--shadow-sticky)]"
      >
        <div className="flex flex-1 items-center justify-around gap-[1px]">
          {quickShortcuts.map((item) => {
            const active = isShortcutActive(location.pathname, item.to)
            return (
              <Link
                key={item.to}
                to={item.to}
                aria-label={item.label}
                title={item.label}
                aria-current={active ? 'page' : undefined}
                onClick={() => setMenuOpen(false)}
                className={`anim-bounce-btn relative flex min-h-[46px] min-w-[44px] flex-1 flex-col items-center justify-center gap-0.5 rounded-[11px] px-0.5 ${
                  active
                    ? 'bg-[#E6F4FB] text-[#0A6EBD]'
                    : 'text-[#5B7A90] hover:bg-[#EFF8FD]'
                }`}
              >
                {active && (
                  <span
                    aria-hidden="true"
                    className="absolute top-0.5 h-[2px] w-5 rounded-full bg-[#0A6EBD]"
                  />
                )}
                {item.icon}
                <span className="max-w-full truncate text-[9px] font-bold leading-none">
                  {item.shortLabel || item.label}
                </span>
              </Link>
            )
          })}
        </div>

        <button
          type="button"
          aria-expanded={menuOpen}
          aria-controls={drawerId}
          aria-label={menuOpen ? 'Tutup semua menu' : 'Buka semua menu'}
          title={menuOpen ? 'Tutup Menu' : 'Semua Menu'}
          onClick={() => setMenuOpen((prev) => !prev)}
          style={
            menuOpen
              ? { backgroundColor: '#063A5E' }
              : { background: 'linear-gradient(135deg, #063A5E, #0A6EBD)' }
          }
          className="anim-bounce-btn -mt-3 ml-1 flex h-[46px] w-[46px] shrink-0 flex-col items-center justify-center rounded-full border-2 border-white text-white shadow-[0_4px_12px_rgba(6,58,94,0.28)]"
        >
          {menuOpen ? (
            <svg
              aria-hidden="true"
              viewBox="0 0 24 24"
              className="h-5 w-5"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.4"
              strokeLinecap="round"
            >
              <path d="M6 6l12 12M18 6 6 18" />
            </svg>
          ) : (
            <div className="flex flex-col items-center leading-none">
              <svg
                aria-hidden="true"
                viewBox="0 0 24 24"
                className="h-2.5 w-2.5"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.6"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="m18 15-6-6-6 6" />
              </svg>
              <svg
                aria-hidden="true"
                viewBox="0 0 24 24"
                className="h-4 w-4"
                fill="currentColor"
              >
                <rect x="3" y="3" width="8" height="8" rx="2" />
                <rect x="13" y="3" width="8" height="8" rx="2" />
                <rect x="3" y="13" width="8" height="8" rx="2" />
                <rect x="13" y="13" width="8" height="8" rx="2" />
              </svg>
            </div>
          )}
        </button>
      </nav>
    </div>
  )
}
