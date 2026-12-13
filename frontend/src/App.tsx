import { Component, Suspense, lazy, useEffect, type ComponentType, type ReactNode } from 'react'
import { BrowserRouter, Route, Routes } from 'react-router-dom'
import { CardLoadingSkeleton } from './components/CardLoadingSkeleton'
import { DevicePermissionWaterfallPrompt } from './components/DevicePermissionWaterfallPrompt'
import { ProtectedRoute } from './components/ProtectedRoute'
import { useAuth } from './stores/authStore'
import { DashboardPage } from './pages/DashboardPage'
import { HomePage } from './pages/HomePage'
import { LoginPage } from './pages/LoginPage'
import { NotFoundPage } from './pages/NotFoundPage'
import { AuthProvider } from './stores/authStore'
import { SyncProvider } from './stores/syncStore'

type PageModule = Record<string, ComponentType>

function lazyNamedPage<M extends PageModule>(
  factory: () => Promise<M>,
  pick: (mod: M) => ComponentType,
) {
  return lazy(() => factory().then((mod) => ({ default: pick(mod) })))
}

function CriticalChunkPrefetcher() {
  const { user } = useAuth()

  useEffect(() => {
    if (!user || user.role === 'superadmin') return
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return
    let cancelled = false
    const kick = () => {
      if (cancelled) return
      const criticalChunks: Array<() => Promise<unknown>> = [
        () => import('./pages/PosCashierPage'),
        () => import('./pages/wizard/SaleWizardPage'),
        () => import('./pages/wizard/IncomeWizardPage'),
        () => import('./pages/wizard/ExpenseWizardPage'),
        () => import('./pages/finance/CustomerInvoicesPage'),
      ]
      criticalChunks.forEach((loadChunk) => {
        void loadChunk().catch(() => undefined)
      })
    }
    const ric = (
      globalThis as {
        requestIdleCallback?: (callback: () => void, opts?: { timeout: number }) => number
        cancelIdleCallback?: (handle: number) => void
      }
    ).requestIdleCallback
    if (ric) {
      const idleId = ric(kick, { timeout: 4000 })
      return () => {
        cancelled = true
        globalThis.cancelIdleCallback?.(idleId)
      }
    }
    const timer = setTimeout(kick, 2500)
    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [user])

  return null
}

function RouteChunkFallback() {
  return (
    <div className="flex min-h-[100dvh] items-center justify-center bg-[#E6F4FB] p-3">
      <div className="w-full max-w-[420px]">
        <CardLoadingSkeleton variant="detail" label="Memuat halaman..." />
      </div>
    </div>
  )
}

class ChunkErrorBoundary extends Component<{ children: ReactNode }, { hasError: boolean }> {
  state = { hasError: false }

  static getDerivedStateFromError() {
    return { hasError: true }
  }

  render() {
    if (!this.state.hasError) return this.props.children
    return (
      <div className="flex min-h-[100dvh] items-center justify-center bg-[#E6F4FB] p-3">
        <div className="pond-card w-full max-w-[420px] p-4 text-center">
          <p className="text-[15px] font-extrabold text-[#063A5E]">Halaman belum bisa dimuat</p>
          <p className="mt-1 text-[12.5px] font-medium text-[#5B7A8C]">
            Biasanya karena aplikasi baru diperbarui. Tekan tombol di bawah untuk membuka lagi.
          </p>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="anim-bounce-btn mt-3 inline-flex min-h-[48px] w-full items-center justify-center rounded-[12px] bg-[#0A6EBD] px-4 text-[13px] font-extrabold text-white hover:bg-[#063A5E]"
          >
            Muat Ulang Halaman
          </button>
        </div>
      </div>
    )
  }
}

const AccountProfilePage = lazyNamedPage(() => import('./pages/AccountProfilePage'), (m) => m.AccountProfilePage)
const AiRecapLogPage = lazyNamedPage(() => import('./pages/AiRecapLogPage'), (m) => m.AiRecapLogPage)
const BranchesPage = lazyNamedPage(() => import('./pages/BranchesPage'), (m) => m.BranchesPage)
const CustomerDetailPage = lazyNamedPage(() => import('./pages/customers/CustomerDetailPage'), (m) => m.CustomerDetailPage)
const CustomerFormPage = lazyNamedPage(() => import('./pages/customers/CustomerFormPage'), (m) => m.CustomerFormPage)
const CustomerReceivablesPage = lazyNamedPage(() => import('./pages/customers/CustomerReceivablesPage'), (m) => m.CustomerReceivablesPage)
const CustomersPage = lazyNamedPage(() => import('./pages/customers/CustomersPage'), (m) => m.CustomersPage)
const InventoryPage = lazyNamedPage(() => import('./pages/InventoryPage'), (m) => m.InventoryPage)
const MasterItemsPage = lazyNamedPage(() => import('./pages/MasterItemsPage'), (m) => m.MasterItemsPage)
const StockOpnamePage = lazyNamedPage(() => import('./pages/inventory/StockOpnamePage'), (m) => m.StockOpnamePage)
const KoiCatalogPage = lazyNamedPage(() => import('./pages/KoiCatalogPage'), (m) => m.KoiCatalogPage)
const LegalDocumentPage = lazy(() =>
  import('./pages/LegalDocumentPage').then((m) => ({ default: m.LegalDocumentPage })),
)
const MarketplacePage = lazyNamedPage(() => import('./pages/MarketplacePage'), (m) => m.MarketplacePage)
const PondsPage = lazyNamedPage(() => import('./pages/PondsPage'), (m) => m.PondsPage)
const PosCashierPage = lazyNamedPage(() => import('./pages/PosCashierPage'), (m) => m.PosCashierPage)
const ProposalsPage = lazyNamedPage(() => import('./pages/proposals/ProposalsPage'), (m) => m.ProposalsPage)
const PublicSignatureVerifyPage = lazyNamedPage(() => import('./pages/PublicSignatureVerifyPage'), (m) => m.PublicSignatureVerifyPage)
const SuperAdminAddonOrdersPage = lazyNamedPage(() => import('./pages/SuperAdminAddonOrdersPage'), (m) => m.SuperAdminAddonOrdersPage)
const SuperAdminDueMonitoringPage = lazyNamedPage(() => import('./pages/SuperAdminDueMonitoringPage'), (m) => m.SuperAdminDueMonitoringPage)
const SuperAdminModeAddonsPage = lazyNamedPage(() => import('./pages/SuperAdminModeAddonsPage'), (m) => m.SuperAdminModeAddonsPage)
const SuperAdminPackagesPage = lazyNamedPage(() => import('./pages/SuperAdminPackagesPage'), (m) => m.SuperAdminPackagesPage)
const SuperAdminPage = lazyNamedPage(() => import('./pages/SuperAdminPage'), (m) => m.SuperAdminPage)
const SuperAdminVendorAiPage = lazyNamedPage(() => import('./pages/SuperAdminVendorAiPage'), (m) => m.SuperAdminVendorAiPage)
const SyncQueuePage = lazyNamedPage(() => import('./pages/SyncQueuePage'), (m) => m.SyncQueuePage)
const SettingsAddonsPage = lazyNamedPage(() => import('./pages/settings/SettingsAddonsPage'), (m) => m.SettingsAddonsPage)
const SettingsBackupPage = lazyNamedPage(() => import('./pages/settings/SettingsBackupPage'), (m) => m.SettingsBackupPage)
const SettingsBranchesPage = lazyNamedPage(() => import('./pages/settings/SettingsBranchesPage'), (m) => m.SettingsBranchesPage)
const SettingsHubPage = lazyNamedPage(() => import('./pages/settings/SettingsHubPage'), (m) => m.SettingsHubPage)
const SettingsPaymentPage = lazyNamedPage(() => import('./pages/settings/SettingsPaymentPage'), (m) => m.SettingsPaymentPage)
const SettingsPosTaxPage = lazyNamedPage(() => import('./pages/settings/SettingsPosTaxPage'), (m) => m.SettingsPosTaxPage)
const SettingsProfilePage = lazyNamedPage(() => import('./pages/settings/SettingsProfilePage'), (m) => m.SettingsProfilePage)
const SettingsRbacPage = lazyNamedPage(() => import('./pages/settings/SettingsRbacPage'), (m) => m.SettingsRbacPage)
const SettingsShippingPackingPage = lazyNamedPage(() => import('./pages/settings/SettingsShippingPackingPage'), (m) => m.SettingsShippingPackingPage)
const SettingsTeamPage = lazyNamedPage(() => import('./pages/settings/SettingsTeamPage'), (m) => m.SettingsTeamPage)
const SettingsTemplatesPage = lazyNamedPage(() => import('./pages/settings/SettingsTemplatesPage'), (m) => m.SettingsTemplatesPage)
const IntegrationAiPage = lazyNamedPage(() => import('./pages/settings/integrations/IntegrationAiPage'), (m) => m.IntegrationAiPage)
const IntegrationEmailPage = lazyNamedPage(() => import('./pages/settings/integrations/IntegrationEmailPage'), (m) => m.IntegrationEmailPage)
const IntegrationPaymentPage = lazyNamedPage(() => import('./pages/settings/integrations/IntegrationPaymentPage'), (m) => m.IntegrationPaymentPage)
const IntegrationWhatsappPage = lazyNamedPage(() => import('./pages/settings/integrations/IntegrationWhatsappPage'), (m) => m.IntegrationWhatsappPage)
const AnalyticsReportPage = lazyNamedPage(() => import('./pages/finance/AnalyticsReportPage'), (m) => m.AnalyticsReportPage)
const BalanceSheetPage = lazyNamedPage(() => import('./pages/finance/BalanceSheetPage'), (m) => m.BalanceSheetPage)
const CashFlowPage = lazyNamedPage(() => import('./pages/finance/CashFlowPage'), (m) => m.CashFlowPage)
const CustomerInvoicesPage = lazyNamedPage(() => import('./pages/finance/CustomerInvoicesPage'), (m) => m.CustomerInvoicesPage)
const ExpenseCreatePage = lazyNamedPage(() => import('./pages/finance/ExpenseCreatePage'), (m) => m.ExpenseCreatePage)
const ExpensesPage = lazyNamedPage(() => import('./pages/finance/ExpensesPage'), (m) => m.ExpensesPage)
const FinanceHubPage = lazyNamedPage(() => import('./pages/finance/FinanceHubPage'), (m) => m.FinanceHubPage)
const GeneralLedgerPage = lazyNamedPage(() => import('./pages/finance/GeneralLedgerPage'), (m) => m.GeneralLedgerPage)
const IncomeCreatePage = lazyNamedPage(() => import('./pages/finance/IncomeCreatePage'), (m) => m.IncomeCreatePage)
const IncomesPage = lazyNamedPage(() => import('./pages/finance/IncomesPage'), (m) => m.IncomesPage)
const InvoiceA4Page = lazyNamedPage(() => import('./pages/finance/InvoiceA4Page'), (m) => m.InvoiceA4Page)
const PracticalFinancePage = lazyNamedPage(() => import('./pages/finance/PracticalFinancePage'), (m) => m.PracticalFinancePage)
const ProfitLossPage = lazyNamedPage(() => import('./pages/finance/ProfitLossPage'), (m) => m.ProfitLossPage)
const ReceivablePayPage = lazyNamedPage(() => import('./pages/finance/ReceivablePayPage'), (m) => m.ReceivablePayPage)
const ReceivablesPage = lazyNamedPage(() => import('./pages/finance/ReceivablesPage'), (m) => m.ReceivablesPage)
const RecurringExpensesPage = lazyNamedPage(() => import('./pages/finance/RecurringExpensesPage'), (m) => m.RecurringExpensesPage)
const RecurringIncomesPage = lazyNamedPage(() => import('./pages/finance/RecurringIncomesPage'), (m) => m.RecurringIncomesPage)
const RecurringInvoicePayPage = lazyNamedPage(() => import('./pages/finance/RecurringInvoicePayPage'), (m) => m.RecurringInvoicePayPage)
const RecurringScheduleFormPage = lazy(() =>
  import('./pages/finance/RecurringScheduleFormPage').then((m) => ({
    default: m.RecurringScheduleFormPage,
  })),
)
const TaxReportPage = lazyNamedPage(() => import('./pages/finance/TaxReportPage'), (m) => m.TaxReportPage)
const ExpenseWizardPage = lazyNamedPage(() => import('./pages/wizard/ExpenseWizardPage'), (m) => m.ExpenseWizardPage)
const IncomeWizardPage = lazyNamedPage(() => import('./pages/wizard/IncomeWizardPage'), (m) => m.IncomeWizardPage)
const SaleWizardPage = lazyNamedPage(() => import('./pages/wizard/SaleWizardPage'), (m) => m.SaleWizardPage)
export function App() {
  return (
    <AuthProvider>
      <SyncProvider>
        <BrowserRouter basename={import.meta.env.BASE_URL}>
        <ChunkErrorBoundary>
        <Suspense fallback={<RouteChunkFallback />}>
        <Routes>
          <Route path="/" element={<HomePage />} />
          <Route path="/login" element={<LoginPage />} />
          <Route path="/marketplace" element={<MarketplacePage />} />
          <Route path="/verify-signature" element={<PublicSignatureVerifyPage />} />
          <Route
            path="/terms-and-conditions"
            element={<LegalDocumentPage initialDoc="terms-and-conditions" />}
          />
          <Route
            path="/terms-of-service"
            element={<LegalDocumentPage initialDoc="terms-of-service" />}
          />
          <Route
            path="/superadmin"
            element={
              <ProtectedRoute allowedRoles={['superadmin']}>
                <SuperAdminPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/superadmin/packages"
            element={
              <ProtectedRoute allowedRoles={['superadmin']}>
                <SuperAdminPackagesPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/superadmin/mode-addons"
            element={
              <ProtectedRoute allowedRoles={['superadmin']}>
                <SuperAdminModeAddonsPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/superadmin/due-monitoring"
            element={
              <ProtectedRoute allowedRoles={['superadmin']}>
                <SuperAdminDueMonitoringPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/superadmin/addon-orders"
            element={
              <ProtectedRoute allowedRoles={['superadmin']}>
                <SuperAdminAddonOrdersPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/superadmin/vendor-ai"
            element={
              <ProtectedRoute allowedRoles={['superadmin']}>
                <SuperAdminVendorAiPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/app"
            element={
              <ProtectedRoute allowedRoles={['owner', 'branch_admin', 'staff']}>
                <DashboardPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/app/dashboard"
            element={
              <ProtectedRoute allowedRoles={['owner', 'branch_admin', 'staff']}>
                <DashboardPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/app/pos"
            element={
              <ProtectedRoute allowedRoles={['owner', 'branch_admin', 'staff']}>
                <PosCashierPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/app/inventory"
            element={
              <ProtectedRoute allowedRoles={['owner', 'branch_admin', 'staff']}>
                <InventoryPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/app/master-items"
            element={
              <ProtectedRoute allowedRoles={['owner', 'branch_admin', 'staff']}>
                <MasterItemsPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/app/stock-opname"
            element={
              <ProtectedRoute allowedRoles={['owner', 'branch_admin', 'staff']}>
                <StockOpnamePage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/app/finance"
            element={
              <ProtectedRoute allowedRoles={['owner', 'branch_admin', 'staff']}>
                <FinanceHubPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/app/finance/practical"
            element={
              <ProtectedRoute allowedRoles={['owner', 'branch_admin', 'staff']}>
                <PracticalFinancePage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/app/finance/profit-loss"
            element={
              <ProtectedRoute allowedRoles={['owner', 'branch_admin', 'staff']}>
                <ProfitLossPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/app/finance/balance-sheet"
            element={
              <ProtectedRoute allowedRoles={['owner', 'branch_admin', 'staff']}>
                <BalanceSheetPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/app/finance/analytics-report"
            element={
              <ProtectedRoute allowedRoles={['owner', 'branch_admin', 'staff']}>
                <AnalyticsReportPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/app/finance/cash-flow"
            element={
              <ProtectedRoute allowedRoles={['owner', 'branch_admin', 'staff']}>
                <CashFlowPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/app/finance/general-ledger"
            element={
              <ProtectedRoute allowedRoles={['owner', 'branch_admin', 'staff']}>
                <GeneralLedgerPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/app/finance/receivables"
            element={
              <ProtectedRoute allowedRoles={['owner', 'branch_admin', 'staff']}>
                <ReceivablesPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/app/finance/receivables/:publicId/pay"
            element={
              <ProtectedRoute allowedRoles={['owner', 'branch_admin', 'staff']}>
                <ReceivablePayPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/app/finance/expenses"
            element={
              <ProtectedRoute allowedRoles={['owner', 'branch_admin', 'staff']}>
                <ExpensesPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/app/finance/expenses/new"
            element={
              <ProtectedRoute allowedRoles={['owner', 'branch_admin', 'staff']}>
                <ExpenseCreatePage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/app/finance/incomes"
            element={
              <ProtectedRoute allowedRoles={['owner', 'branch_admin', 'staff']}>
                <IncomesPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/app/finance/incomes/new"
            element={
              <ProtectedRoute allowedRoles={['owner', 'branch_admin', 'staff']}>
                <IncomeCreatePage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/app/ai-recaps"
            element={
              <ProtectedRoute
                allowedRoles={['owner', 'branch_admin', 'staff']}
                requiredAddon="ai_assistant"
                addonGuardShellTitle="Rekapitulasi AI"
                addonGuardTitle="Asisten AI Tidak Aktif di Paket Basic"
                addonGuardMessage="Fitur Asisten AI Petani & Catat Suara tidak termasuk di Paket Basic. Aktifkan Add-On Asisten AI Petani & Catat Suara untuk memakai fitur ini."
                addonFallbackTo="/app"
                addonFallbackLabel="Kembali ke Beranda"
              >
                <AiRecapLogPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/app/customers"
            element={
              <ProtectedRoute allowedRoles={['owner', 'branch_admin', 'staff']}>
                <CustomersPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/app/invoices"
            element={
              <ProtectedRoute allowedRoles={['owner', 'branch_admin', 'staff']}>
                <CustomerInvoicesPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/app/proposals"
            element={
              <ProtectedRoute allowedRoles={['owner', 'branch_admin', 'staff']}>
                <ProposalsPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/app/customers/receivables"
            element={
              <ProtectedRoute allowedRoles={['owner', 'branch_admin', 'staff']}>
                <CustomerReceivablesPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/app/receivables"
            element={
              <ProtectedRoute allowedRoles={['owner', 'branch_admin', 'staff']}>
                <CustomerReceivablesPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/app/customers/new"
            element={
              <ProtectedRoute allowedRoles={['owner', 'branch_admin', 'staff']}>
                <CustomerFormPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/app/customers/:publicId"
            element={
              <ProtectedRoute allowedRoles={['owner', 'branch_admin', 'staff']}>
                <CustomerDetailPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/app/customers/:publicId/edit"
            element={
              <ProtectedRoute allowedRoles={['owner', 'branch_admin', 'staff']}>
                <CustomerFormPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/app/finance/recurring-incomes"
            element={
              <ProtectedRoute allowedRoles={['owner', 'branch_admin', 'staff']}>
                <RecurringIncomesPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/app/finance/recurring-incomes/new"
            element={
              <ProtectedRoute allowedRoles={['owner', 'branch_admin', 'staff']}>
                <RecurringScheduleFormPage fixedType="income" />
              </ProtectedRoute>
            }
          />
          <Route
            path="/app/finance/recurring-expenses"
            element={
              <ProtectedRoute allowedRoles={['owner', 'branch_admin', 'staff']}>
                <RecurringExpensesPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/app/finance/recurring-expenses/new"
            element={
              <ProtectedRoute allowedRoles={['owner', 'branch_admin', 'staff']}>
                <RecurringScheduleFormPage fixedType="expense" />
              </ProtectedRoute>
            }
          />
          <Route
            path="/app/finance/recurring/:publicId/edit"
            element={
              <ProtectedRoute allowedRoles={['owner', 'branch_admin', 'staff']}>
                <RecurringScheduleFormPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/app/finance/recurring-invoices/:publicId/pay"
            element={
              <ProtectedRoute allowedRoles={['owner', 'branch_admin', 'staff']}>
                <RecurringInvoicePayPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/app/finance/documents/a4/:publicId"
            element={
              <ProtectedRoute allowedRoles={['owner', 'branch_admin', 'staff']}>
                <InvoiceA4Page />
              </ProtectedRoute>
            }
          />
          <Route
            path="/app/finance/tax"
            element={
              <ProtectedRoute allowedRoles={['owner', 'branch_admin', 'staff']}>
                <TaxReportPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/app/koi"
            element={
              <ProtectedRoute
                allowedRoles={['owner', 'branch_admin', 'staff']}
                requiredAddon="pond_management"
                addonGuardShellTitle="Katalog Koi"
                addonGuardTitle="Menu Koi Tidak Aktif di Paket Basic"
                addonGuardMessage="Halaman Katalog Koi termasuk dalam Add-On Manajemen Kolam & Budidaya (atau Paket Tani & Budidaya). Untuk Paket Basic, silakan kelola barang di Master Barang & Gudang."
                addonFallbackTo="/app/master-items"
                addonFallbackLabel="Buka Master Barang & Gudang"
              >
                <KoiCatalogPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/app/settings"
            element={
              <ProtectedRoute allowedRoles={['owner', 'branch_admin', 'staff']}>
                <SettingsHubPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/app/settings/profile"
            element={
              <ProtectedRoute allowedRoles={['owner', 'branch_admin', 'staff']}>
                <SettingsProfilePage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/app/settings/branches"
            element={
              <ProtectedRoute allowedRoles={['owner', 'branch_admin', 'staff']}>
                <SettingsBranchesPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/app/settings/pos-tax"
            element={
              <ProtectedRoute allowedRoles={['owner', 'branch_admin', 'staff']}>
                <SettingsPosTaxPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/app/settings/payment-methods"
            element={
              <ProtectedRoute allowedRoles={['owner', 'branch_admin', 'staff']}>
                <SettingsPaymentPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/app/account"
            element={
              <ProtectedRoute allowedRoles={['superadmin', 'owner', 'branch_admin', 'staff']}>
                <AccountProfilePage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/app/settings/team"
            element={
              <ProtectedRoute allowedRoles={['owner']}>
                <SettingsTeamPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/app/settings/rbac"
            element={
              <ProtectedRoute allowedRoles={['owner']}>
                <SettingsRbacPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/app/settings/addons"
            element={
              <ProtectedRoute allowedRoles={['owner']}>
                <SettingsAddonsPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/app/settings/templates"
            element={
              <ProtectedRoute allowedRoles={['owner', 'branch_admin', 'staff']}>
                <SettingsTemplatesPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/app/settings/shipping-packing"
            element={
              <ProtectedRoute allowedRoles={['owner', 'branch_admin', 'staff']}>
                <SettingsShippingPackingPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/app/settings/backup"
            element={
              <ProtectedRoute allowedRoles={['owner']}>
                <SettingsBackupPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/app/settings/integrations/ai"
            element={
              <ProtectedRoute allowedRoles={['owner', 'branch_admin', 'staff']}>
                <IntegrationAiPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/app/settings/integrations/email"
            element={
              <ProtectedRoute allowedRoles={['owner', 'branch_admin', 'staff']}>
                <IntegrationEmailPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/app/settings/integrations/payment"
            element={
              <ProtectedRoute allowedRoles={['owner', 'branch_admin', 'staff']}>
                <IntegrationPaymentPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/app/settings/integrations/whatsapp"
            element={
              <ProtectedRoute allowedRoles={['owner', 'branch_admin', 'staff']}>
                <IntegrationWhatsappPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/app/branches"
            element={
              <ProtectedRoute allowedRoles={['owner', 'branch_admin', 'staff']}>
                <BranchesPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/app/ponds"
            element={
              <ProtectedRoute
                allowedRoles={['owner', 'branch_admin', 'staff']}
                requiredAddon="pond_management"
                addonGuardShellTitle="Kolam & Gudang"
                addonGuardTitle="Add-On Manajemen Kolam Belum Aktif"
                addonGuardMessage="Modul Manajemen Kolam & Budidaya merupakan Add-On berbayar (atau Paket Tani & Budidaya). Pengelolaan gudang POS tetap tersedia di Master Barang & Pengaturan."
                addonFallbackTo="/app/settings/branches"
                addonFallbackLabel="Buka Gudang & Cabang"
              >
                <PondsPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/app/wizard/sale"
            element={
              <ProtectedRoute allowedRoles={['owner', 'branch_admin', 'staff']}>
                <SaleWizardPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/app/wizard/income"
            element={
              <ProtectedRoute allowedRoles={['owner', 'branch_admin', 'staff']}>
                <IncomeWizardPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/app/wizard/expense"
            element={
              <ProtectedRoute allowedRoles={['owner', 'branch_admin', 'staff']}>
                <ExpenseWizardPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/app/sync-queue"
            element={
              <ProtectedRoute allowedRoles={['owner', 'branch_admin', 'staff']}>
                <SyncQueuePage />
              </ProtectedRoute>
            }
          />
          <Route path="*" element={<NotFoundPage />} />
        </Routes>
        </Suspense>
        </ChunkErrorBoundary>
        <CriticalChunkPrefetcher />
        <DevicePermissionWaterfallPrompt />
      </BrowserRouter>
      </SyncProvider>
    </AuthProvider>
  )
}

export default App
