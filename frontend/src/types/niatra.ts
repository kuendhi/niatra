export type UserRole = 'superadmin' | 'owner' | 'branch_admin' | 'staff'
export type SubscriptionStatus = 'AKTIF' | 'EXPIRED' | 'SUSPENDED'
export type PondWarehouseType = 'KOLAM' | 'GUDANG'
export type PondWarehouseStatus = 'AKTIF' | 'PERBAIKAN' | 'NONAKTIF'

export interface TenantSummary {
  public_id: string
  name: string
  slug: string
  subscription_plan: string
  subscription_status: SubscriptionStatus
  subscription_expires_at: string
  days_remaining: number
  max_branches: number
  is_public_marketplace: boolean
}

export interface UserProfile {
  public_id: string
  full_name: string
  identifier: string
  role: UserRole
  tenant_id: string | null
  branch_id: string | null
  is_active: boolean
  last_login_at: string | null
  tenant: TenantSummary | null
}

export interface SuperAdminTenant {
  public_id: string
  name: string
  slug: string
  phone_wa: string | null
  city: string | null
  address: string | null
  subscription_plan: string
  subscription_status: SubscriptionStatus
  subscription_start_at: string
  subscription_expires_at: string
  days_remaining: number
  max_branches: number
  branch_count: number
  is_public_marketplace: boolean
  is_active: boolean
  notes: string | null
  owner_name: string | null
  owner_identifier: string | null
  created_at: string
}

export interface TenantSettings {
  public_id: string
  name: string
  slug: string
  phone_wa: string | null
  city: string | null
  address: string | null
  subscription_plan: string
  subscription_status: SubscriptionStatus
  subscription_expires_at: string
  days_remaining: number
  max_branches: number
  is_public_marketplace: boolean
}

export interface BranchItem {
  public_id: string
  name: string
  address: string | null
  phone: string | null
  is_main: boolean
  is_active: boolean
  created_at: string
  updated_at: string
}

export interface PondWarehouseItem {
  public_id: string
  branch_id: string
  name: string
  type: PondWarehouseType
  capacity_info: string | null
  notes: string | null
  status: PondWarehouseStatus
  created_at: string
  updated_at: string
}
