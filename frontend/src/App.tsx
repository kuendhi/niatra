import { BrowserRouter, Route, Routes } from 'react-router-dom'
import { DevicePermissionWaterfallPrompt } from './components/DevicePermissionWaterfallPrompt'
import { ProtectedRoute } from './components/ProtectedRoute'
import { AccountProfilePage } from './pages/AccountProfilePage'
import { AiRecapLogPage } from './pages/AiRecapLogPage'
import { BranchesPage } from './pages/BranchesPage'
import { CustomerDetailPage } from './pages/customers/CustomerDetailPage'
import { CustomerFormPage } from './pages/customers/CustomerFormPage'
import { CustomerReceivablesPage } from './pages/customers/CustomerReceivablesPage'
import { CustomersPage } from './pages/customers/CustomersPage'
import { DashboardPage } from './pages/DashboardPage'
import { HomePage } from './pages/HomePage'
import { InventoryPage } from './pages/InventoryPage'
import { MasterItemsPage } from './pages/MasterItemsPage'
import { StockOpnamePage } from './pages/inventory/StockOpnamePage'
import { KoiCatalogPage } from './pages/KoiCatalogPage'
import { LegalDocumentPage } from './pages/LegalDocumentPage'
import { LoginPage } from './pages/LoginPage'
import { MarketplacePage } from './pages/MarketplacePage'
import { NotFoundPage } from './pages/NotFoundPage'
import { PondsPage } from './pages/PondsPage'
import { PosCashierPage } from './pages/PosCashierPage'
import { ProposalsPage } from './pages/proposals/ProposalsPage'
import { PublicSignatureVerifyPage } from './pages/PublicSignatureVerifyPage'
import { SuperAdminAddonOrdersPage } from './pages/SuperAdminAddonOrdersPage'
import { SuperAdminDueMonitoringPage } from './pages/SuperAdminDueMonitoringPage'
import { SuperAdminModeAddonsPage } from './pages/SuperAdminModeAddonsPage'
import { SuperAdminPackagesPage } from './pages/SuperAdminPackagesPage'
import { SuperAdminPage } from './pages/SuperAdminPage'
import { SuperAdminVendorAiPage } from './pages/SuperAdminVendorAiPage'
import { SyncQueuePage } from './pages/SyncQueuePage'
import { SettingsAddonsPage } from './pages/settings/SettingsAddonsPage'
import { SettingsBackupPage } from './pages/settings/SettingsBackupPage'
import { SettingsBranchesPage } from './pages/settings/SettingsBranchesPage'
import { SettingsHubPage } from './pages/settings/SettingsHubPage'
import { SettingsPaymentPage } from './pages/settings/SettingsPaymentPage'
import { SettingsPosTaxPage } from './pages/settings/SettingsPosTaxPage'
import { SettingsProfilePage } from './pages/settings/SettingsProfilePage'
import { SettingsRbacPage } from './pages/settings/SettingsRbacPage'
import { SettingsShippingPackingPage } from './pages/settings/SettingsShippingPackingPage'
import { SettingsTeamPage } from './pages/settings/SettingsTeamPage'
import { SettingsTemplatesPage } from './pages/settings/SettingsTemplatesPage'
import { IntegrationAiPage } from './pages/settings/integrations/IntegrationAiPage'
import { IntegrationEmailPage } from './pages/settings/integrations/IntegrationEmailPage'
import { IntegrationPaymentPage } from './pages/settings/integrations/IntegrationPaymentPage'
import { IntegrationWhatsappPage } from './pages/settings/integrations/IntegrationWhatsappPage'
import { AnalyticsReportPage } from './pages/finance/AnalyticsReportPage'
import { BalanceSheetPage } from './pages/finance/BalanceSheetPage'
import { CashFlowPage } from './pages/finance/CashFlowPage'
import { CustomerInvoicesPage } from './pages/finance/CustomerInvoicesPage'
import { ExpenseCreatePage } from './pages/finance/ExpenseCreatePage'
import { ExpensesPage } from './pages/finance/ExpensesPage'
import { FinanceHubPage } from './pages/finance/FinanceHubPage'
import { GeneralLedgerPage } from './pages/finance/GeneralLedgerPage'
import { IncomeCreatePage } from './pages/finance/IncomeCreatePage'
import { IncomesPage } from './pages/finance/IncomesPage'
import { InvoiceA4Page } from './pages/finance/InvoiceA4Page'
import { PracticalFinancePage } from './pages/finance/PracticalFinancePage'
import { ProfitLossPage } from './pages/finance/ProfitLossPage'
import { ReceivablePayPage } from './pages/finance/ReceivablePayPage'
import { ReceivablesPage } from './pages/finance/ReceivablesPage'
import { RecurringExpensesPage } from './pages/finance/RecurringExpensesPage'
import { RecurringIncomesPage } from './pages/finance/RecurringIncomesPage'
import { RecurringInvoicePayPage } from './pages/finance/RecurringInvoicePayPage'
import { RecurringScheduleFormPage } from './pages/finance/RecurringScheduleFormPage'
import { TaxReportPage } from './pages/finance/TaxReportPage'
import { ExpenseWizardPage } from './pages/wizard/ExpenseWizardPage'
import { IncomeWizardPage } from './pages/wizard/IncomeWizardPage'
import { SaleWizardPage } from './pages/wizard/SaleWizardPage'
import { AuthProvider } from './stores/authStore'
import { SyncProvider } from './stores/syncStore'

export function App() {
  return (
    <AuthProvider>
      <SyncProvider>
        <BrowserRouter basename={import.meta.env.BASE_URL}>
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
        <DevicePermissionWaterfallPrompt />
      </BrowserRouter>
      </SyncProvider>
    </AuthProvider>
  )
}

export default App
