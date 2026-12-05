import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'
import { ProtectedRoute } from './components/ProtectedRoute'
import { BranchesPage } from './pages/BranchesPage'
import { DashboardPage } from './pages/DashboardPage'
import { HomePage } from './pages/HomePage'
import { InventoryPage } from './pages/InventoryPage'
import { KoiCatalogPage } from './pages/KoiCatalogPage'
import { LoginPage } from './pages/LoginPage'
import { MarketplacePage } from './pages/MarketplacePage'
import { PondsPage } from './pages/PondsPage'
import { PosCashierPage } from './pages/PosCashierPage'
import { SuperAdminPage } from './pages/SuperAdminPage'
import { TenantSettingsPage } from './pages/TenantSettingsPage'
import { BalanceSheetPage } from './pages/finance/BalanceSheetPage'
import { CashFlowPage } from './pages/finance/CashFlowPage'
import { ExpenseCreatePage } from './pages/finance/ExpenseCreatePage'
import { ExpensesPage } from './pages/finance/ExpensesPage'
import { FinanceHubPage } from './pages/finance/FinanceHubPage'
import { GeneralLedgerPage } from './pages/finance/GeneralLedgerPage'
import { ProfitLossPage } from './pages/finance/ProfitLossPage'
import { ReceivablePayPage } from './pages/finance/ReceivablePayPage'
import { ReceivablesPage } from './pages/finance/ReceivablesPage'
import { TaxReportPage } from './pages/finance/TaxReportPage'
import { AuthProvider } from './stores/authStore'

export function App() {
  return (
    <AuthProvider>
      <BrowserRouter basename={import.meta.env.BASE_URL}>
        <Routes>
          <Route path="/" element={<HomePage />} />
          <Route path="/login" element={<LoginPage />} />
          <Route path="/marketplace" element={<MarketplacePage />} />
          <Route
            path="/superadmin"
            element={
              <ProtectedRoute allowedRoles={['superadmin']}>
                <SuperAdminPage />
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
            path="/app/finance"
            element={
              <ProtectedRoute allowedRoles={['owner', 'branch_admin', 'staff']}>
                <FinanceHubPage />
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
              <ProtectedRoute allowedRoles={['owner', 'branch_admin', 'staff']}>
                <KoiCatalogPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/app/settings"
            element={
              <ProtectedRoute allowedRoles={['owner', 'branch_admin', 'staff']}>
                <TenantSettingsPage />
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
              <ProtectedRoute allowedRoles={['owner', 'branch_admin', 'staff']}>
                <PondsPage />
              </ProtectedRoute>
            }
          />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </BrowserRouter>
    </AuthProvider>
  )
}

export default App
