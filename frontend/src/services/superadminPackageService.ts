import { apiRequest } from './api'
import type {
  AddonCatalogItem,
  PackagesCatalogResponse,
  SubscriptionPlanItem,
} from '../types/niatra'

export interface PackageFeatureSelectionPayload {
  addon_code: string
  is_inherited_core?: boolean
  note?: string | null
}

export interface SuperAdminPackageCreatePayload {
  plan_code: string
  name: string
  badge_label: string
  description: string
  monthly_price: string
  yearly_price: string
  default_max_branches: number
  inherits_core: boolean
  is_recommended: boolean
  is_active: boolean
  sort_order: number
  features: PackageFeatureSelectionPayload[]
}

export interface SuperAdminPackageUpdatePayload {
  name?: string
  badge_label?: string
  description?: string
  monthly_price?: string
  yearly_price?: string
  default_max_branches?: number
  inherits_core?: boolean
  is_recommended?: boolean
  is_active?: boolean
  sort_order?: number
  features?: PackageFeatureSelectionPayload[]
}

export interface SuperAdminAddonCatalogCreatePayload {
  addon_code: string
  name: string
  category: string
  availability_status: 'tersedia' | 'rencana_addon'
  is_core: boolean
  runtime_addon_code: string | null
  monthly_price: string
  summary: string
  description: string
  sort_order: number
  is_active: boolean
}

export interface SuperAdminAddonCatalogUpdatePayload {
  name?: string
  category?: string
  availability_status?: 'tersedia' | 'rencana_addon'
  is_core?: boolean
  runtime_addon_code?: string | null
  clear_runtime_addon_code?: boolean
  monthly_price?: string
  summary?: string
  description?: string
  sort_order?: number
  is_active?: boolean
}

export function fetchSuperAdminPackagesCatalog(): Promise<PackagesCatalogResponse> {
  return apiRequest<PackagesCatalogResponse>('/superadmin/packages')
}

export function createSuperAdminPackage(
  payload: SuperAdminPackageCreatePayload,
): Promise<SubscriptionPlanItem> {
  return apiRequest<SubscriptionPlanItem>('/superadmin/packages', {
    method: 'POST',
    body: JSON.stringify(payload),
  })
}

export function updateSuperAdminPackage(
  planCode: string,
  payload: SuperAdminPackageUpdatePayload,
): Promise<SubscriptionPlanItem> {
  return apiRequest<SubscriptionPlanItem>(
    `/superadmin/packages/${encodeURIComponent(planCode)}`,
    {
      method: 'PUT',
      body: JSON.stringify(payload),
    },
  )
}

export function toggleSuperAdminPackageActive(
  planCode: string,
  isActive: boolean,
): Promise<SubscriptionPlanItem> {
  return apiRequest<SubscriptionPlanItem>(
    `/superadmin/packages/${encodeURIComponent(planCode)}`,
    {
      method: 'PATCH',
      body: JSON.stringify({ is_active: isActive }),
    },
  )
}

export function createSuperAdminAddonCatalog(
  payload: SuperAdminAddonCatalogCreatePayload,
): Promise<AddonCatalogItem> {
  return apiRequest<AddonCatalogItem>('/superadmin/addons-catalog', {
    method: 'POST',
    body: JSON.stringify(payload),
  })
}

export function updateSuperAdminAddonCatalog(
  addonCode: string,
  payload: SuperAdminAddonCatalogUpdatePayload,
): Promise<AddonCatalogItem> {
  return apiRequest<AddonCatalogItem>(
    `/superadmin/addons-catalog/${encodeURIComponent(addonCode)}`,
    {
      method: 'PATCH',
      body: JSON.stringify(payload),
    },
  )
}
