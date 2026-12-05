import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'
import { ProtectedRoute } from './components/ProtectedRoute'
import { BranchesPage } from './pages/BranchesPage'
import { DashboardPage } from './pages/DashboardPage'
import { HomePage } from './pages/HomePage'
import { KoiCatalogPage } from './pages/KoiCatalogPage'
import { LoginPage } from './pages/LoginPage'
import { MarketplacePage } from './pages/MarketplacePage'
import { PondsPage } from './pages/PondsPage'
import { SuperAdminPage } from './pages/SuperAdminPage'
import { TenantSettingsPage } from './pages/TenantSettingsPage'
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
