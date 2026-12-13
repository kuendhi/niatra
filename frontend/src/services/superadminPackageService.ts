import { apiRequest } from './api'
import type {
  AddonCatalogItem,
  AddonPurchaseActionResponse,
  AddonPurchaseOrder,
  BillingDueMonitoringResponse,
  IntegrationTestResult,
  PackagesCatalogResponse,
  RentalDurationCode,
  RentalPricingCatalogResponse,
  RentalPricingRule,
  RentalQuote,
  RentalScopeType,
  SubscriptionPlanItem,
  SuperAdminAddonOrderListResponse,
  SuperAdminTenant,
  SuperAdminTenantAiConfigUpdatePayload,
  SuperAdminTenantAiOverview,
  TenantBillingPayment,
  VendorRentalContract,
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

export function fetchRentalPricingCatalog(
  tenantId?: string,
): Promise<RentalPricingCatalogResponse> {
  const qs = tenantId ? `?tenant_id=${encodeURIComponent(tenantId)}` : ''
  return apiRequest<RentalPricingCatalogResponse>(`/superadmin/rental-pricing${qs}`)
}

export function upsertRentalPricingRule(payload: {
  scope_type: RentalScopeType
  scope_target: string
  tenant_id?: string | null
  rule_name: string
  duration_code: RentalDurationCode
  duration_days?: number
  price_amount: string
  terms_note: string
  is_active?: boolean
}): Promise<RentalPricingRule> {
  return apiRequest<RentalPricingRule>('/superadmin/rental-pricing', {
    method: 'POST',
    body: JSON.stringify(payload),
  })
}

export function deleteRentalPricingRule(publicId: string): Promise<{ status: string }> {
  return apiRequest<{ status: string }>(
    `/superadmin/rental-pricing/${encodeURIComponent(publicId)}`,
    { method: 'DELETE' },
  )
}

export interface RentalContractPayload {
  plan_code: string
  duration_code: RentalDurationCode
  duration_days?: number
  business_mode?: string
  branch_public_id?: string | null
  addon_codes?: string[]
  custom_override_total?: string | null
  extra_adjustment?: string
  custom_terms_notes?: string
  override_max_branches?: number
}

export function previewVendorRentalQuote(
  tenantPublicId: string,
  payload: RentalContractPayload,
): Promise<RentalQuote> {
  return apiRequest<RentalQuote>(
    `/superadmin/tenants/${encodeURIComponent(tenantPublicId)}/rental-quote`,
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
  )
}

export function fetchVendorRentalContracts(
  tenantPublicId: string,
): Promise<VendorRentalContract[]> {
  return apiRequest<VendorRentalContract[]>(
    `/superadmin/tenants/${encodeURIComponent(tenantPublicId)}/rental-contracts`,
  )
}

export function assignVendorRentalContract(
  tenantPublicId: string,
  payload: RentalContractPayload,
): Promise<VendorRentalContract> {
  return apiRequest<VendorRentalContract>(
    `/superadmin/tenants/${encodeURIComponent(tenantPublicId)}/rental-contracts`,
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
  )
}

export function fetchBillingDueMonitoring(soonDays = 7): Promise<BillingDueMonitoringResponse> {
  return apiRequest<BillingDueMonitoringResponse>(
    `/superadmin/billing-due-monitoring?soon_days=${encodeURIComponent(String(soonDays))}`,
  )
}

export function updateTenantGracePeriod(
  tenantPublicId: string,
  gracePeriodDays: number,
): Promise<SuperAdminTenant> {
  return apiRequest<SuperAdminTenant>(
    `/superadmin/tenants/${encodeURIComponent(tenantPublicId)}/grace-period`,
    {
      method: 'PATCH',
      body: JSON.stringify({ grace_period_days: gracePeriodDays }),
    },
  )
}

export function confirmTenantBillingPayment(
  tenantPublicId: string,
  payload: {
    amount_paid: string
    duration_code: RentalDurationCode
    duration_days?: number
    plan_code?: string
    payment_method: string
    payment_notes?: string
    grace_period_days?: number
  },
): Promise<{
  tenant: SuperAdminTenant
  payment: TenantBillingPayment
  contract: VendorRentalContract
}> {
  return apiRequest<{
    tenant: SuperAdminTenant
    payment: TenantBillingPayment
    contract: VendorRentalContract
  }>(`/superadmin/tenants/${encodeURIComponent(tenantPublicId)}/confirm-payment`, {
    method: 'POST',
    body: JSON.stringify(payload),
  })
}

export function fetchSuperAdminAddonOrders(params?: {
  status_filter?: string
  tenant_id?: string
  q?: string
}): Promise<SuperAdminAddonOrderListResponse> {
  const qs = new URLSearchParams()
  if (params?.status_filter) qs.set('status_filter', params.status_filter)
  if (params?.tenant_id) qs.set('tenant_id', params.tenant_id)
  if (params?.q) qs.set('q', params.q)
  const suffix = qs.toString() ? `?${qs.toString()}` : ''
  return apiRequest<SuperAdminAddonOrderListResponse>(`/superadmin/addon-orders${suffix}`)
}

export function verifySuperAdminAddonOrder(
  orderPublicId: string,
  payload: {
    verified_amount?: string | null
    external_tx_ref?: string | null
    verification_notes?: string
    activate_now?: boolean
  },
): Promise<AddonPurchaseActionResponse> {
  return apiRequest<AddonPurchaseActionResponse>(
    `/superadmin/addon-orders/${encodeURIComponent(orderPublicId)}/verify`,
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
  )
}

export function approveSuperAdminAddonOrder(
  orderPublicId: string,
  payload: {
    paid_amount?: string | null
    external_tx_ref?: string | null
    verification_notes?: string
    start_date?: string | null
  },
): Promise<AddonPurchaseActionResponse> {
  return apiRequest<AddonPurchaseActionResponse>(
    `/superadmin/addon-orders/${encodeURIComponent(orderPublicId)}/approve`,
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
  )
}

export function rejectSuperAdminAddonOrder(
  orderPublicId: string,
  payload: { verification_notes: string },
): Promise<AddonPurchaseOrder> {
  return apiRequest<AddonPurchaseOrder>(
    `/superadmin/addon-orders/${encodeURIComponent(orderPublicId)}/reject`,
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
  )
}

export function fetchSuperAdminTenantAiConfig(
  tenantPublicId: string,
): Promise<SuperAdminTenantAiOverview> {
  return apiRequest<SuperAdminTenantAiOverview>(
    `/superadmin/tenants/${encodeURIComponent(tenantPublicId)}/ai-config`,
  )
}

export function updateSuperAdminTenantAiConfig(
  tenantPublicId: string,
  payload: SuperAdminTenantAiConfigUpdatePayload,
): Promise<SuperAdminTenantAiOverview> {
  return apiRequest<SuperAdminTenantAiOverview>(
    `/superadmin/tenants/${encodeURIComponent(tenantPublicId)}/ai-config`,
    {
      method: 'PUT',
      body: JSON.stringify(payload),
    },
  )
}

export function testSuperAdminTenantAiConfig(
  tenantPublicId: string,
  providerCode?: string,
): Promise<IntegrationTestResult> {
  const qs = providerCode ? `?provider_code=${encodeURIComponent(providerCode)}` : ''
  return apiRequest<IntegrationTestResult>(
    `/superadmin/tenants/${encodeURIComponent(tenantPublicId)}/ai-config/test${qs}`,
    {
      method: 'POST',
    },
  )
}

export type SuperAdminActivityPeriod = 'day' | 'month' | 'quarter'

export interface SuperAdminActivityLogItem {
  id: number
  tenant_public_id?: string | null
  tenant_name?: string | null
  owner_name?: string | null
  owner_identifier?: string | null
  actor_name?: string | null
  actor_role?: string | null
  is_owner_actor: boolean
  action: string
  summary: string
  entity_type: string
  entity_public_id?: string | null
  before_data?: Record<string, unknown> | null
  after_data?: Record<string, unknown> | null
  ip_address?: string | null
  created_at: string
}

export interface SuperAdminActivityLogResponse {
  period: SuperAdminActivityPeriod
  period_start: string
  tenant_public_id?: string | null
  total: number
  page: number
  page_size: number
  items: SuperAdminActivityLogItem[]
}

export function fetchSuperAdminActivityLog(params?: {
  period?: SuperAdminActivityPeriod
  tenantPublicId?: string
  page?: number
  pageSize?: number
}): Promise<SuperAdminActivityLogResponse> {
  const qs = new URLSearchParams()
  qs.set('period', params?.period || 'month')
  if (params?.tenantPublicId) qs.set('tenant_public_id', params.tenantPublicId)
  qs.set('page', String(params?.page || 1))
  qs.set('page_size', String(params?.pageSize || 50))
  return apiRequest<SuperAdminActivityLogResponse>(`/superadmin/activity-log?${qs.toString()}`)
}
