import type { BusinessMode } from '../utils/businessModeConfig'

export type UserRole = 'superadmin' | 'owner' | 'branch_admin' | 'staff'
export type SubscriptionStatus = 'AKTIF' | 'EXPIRED' | 'SUSPENDED'
export type PondWarehouseType = 'KOLAM' | 'GUDANG'
export type PondWarehouseStatus = 'AKTIF' | 'PERBAIKAN' | 'NONAKTIF'
export type KoiGender = 'male' | 'female' | 'unknown'
export type KoiStatus = 'available' | 'reserved' | 'sold' | 'quarantine'

export interface TenantSummary {
  public_id: string
  name: string
  slug: string
  subscription_plan: string
  subscription_plan_name?: string | null
  subscription_status: SubscriptionStatus
  subscription_expires_at: string
  days_remaining: number
  grace_period_days?: number
  in_grace_period?: boolean
  grace_days_remaining?: number
  grace_expires_at?: string | null
  billing_lifecycle_status?: string
  billing_notice?: string | null
  max_branches: number
  business_mode?: BusinessMode | string
  is_public_marketplace: boolean
  biometric_login_enabled?: boolean
  logo_url?: string | null
  qris_image_url?: string | null
  bank_name?: string | null
  bank_account_number?: string | null
  bank_account_holder?: string | null
  active_payment_gateways?: ActivePaymentGatewaySummary[]
}

export interface ActivePaymentGatewaySummary {
  provider_code: string
  display_name: string
  environment: string
  merchant_code?: string | null
  is_primary: boolean
  is_active: boolean
}

export interface ModulePermissionSet {
  can_view: boolean
  can_create_edit: boolean
  can_delete: boolean
  can_view_cost: boolean
}

export type EffectivePermissionsMap = Record<string, ModulePermissionSet>

export type SignatureStatusType = 'ready' | 'fallback_owner' | 'missing_signature'

export interface SignerInfoDto {
  signature_url?: string | null
  signer_name: string
  signer_role_label: string
  signer_user_public_id?: string | null
  is_fallback_owner: boolean
  signature_status?: SignatureStatusType
  missing_signature?: boolean
  qr_token?: string | null
  qr_verify_url?: string | null
}

export interface SignatureStaffStatusItemDto {
  user_public_id: string
  full_name: string
  role: string
  role_label: string
  branch_id?: string | null
  branch_name?: string | null
  has_own_signature: boolean
  signature_url?: string | null
  effective_source: 'staff' | 'fallback_owner' | 'missing_signature'
  signature_status: SignatureStatusType
  missing_signature: boolean
  signer_name: string
  signer_role_label: string
  is_fallback_owner: boolean
}

export interface SignatureOverviewResponseDto {
  tenant_name: string
  branch_public_id?: string | null
  branch_name?: string | null
  owner_configured: boolean
  owner_signer_name: string
  owner_signature_url?: string | null
  missing_signature: boolean
  setup_notice: string
  effective_current_user: SignerInfoDto
  staff_signatures: SignatureStaffStatusItemDto[]
}

export interface SignatureQrTokenRequestDto {
  doc_type: string
  doc_number: string
  doc_public_id?: string | null
  doc_date?: string | null
  branch_public_id?: string | null
  staff_user_public_id?: string | null
}

export interface SignatureQrTokenResponseDto {
  qr_token: string
  qr_verify_url: string
  signature_status: SignatureStatusType
  missing_signature: boolean
  signer_info: SignerInfoDto
}

export interface PublicSignatureVerifyResponseDto {
  valid: boolean
  status: 'valid' | 'invalid' | 'missing_signature'
  is_official: boolean
  is_legal: boolean
  is_encrypted: boolean
  verification_badge: string
  message: string
  signer_name?: string | null
  signer_role_label?: string | null
  is_fallback_owner: boolean
  business_name?: string | null
  outlet_name?: string | null
  document_type?: string | null
  document_type_label?: string | null
  document_number?: string | null
  document_date?: string | null
  signed_at_wib?: string | null
}

export interface UserProfile {
  public_id: string
  full_name: string
  identifier: string
  email?: string | null
  phone?: string | null
  avatar_url?: string | null
  signature_url?: string | null
  owner_signature_url?: string | null
  owner_signer_name?: string | null
  role: UserRole
  tenant_id: string | null
  branch_id: string | null
  branch_name?: string | null
  branch_logo_url?: string | null
  vendor_business_mode?: BusinessMode | string | null
  branch_business_mode?: BusinessMode | string | null
  is_active: boolean
  last_login_at: string | null
  tenant: TenantSummary | null
  active_addons?: string[]
  effective_max_branches?: number
  custom_role_id?: number | null
  custom_role_name?: string | null
  effective_permissions?: EffectivePermissionsMap
  biometric_login_enabled?: boolean
  tenant_biometric_enabled?: boolean
  branch_biometric_enabled?: boolean | null
}

export interface SuperAdminBranchItem {
  public_id: string
  tenant_id: string
  name: string
  is_main: boolean
  is_active: boolean
  business_mode: BusinessMode | string | null
  effective_business_mode: BusinessMode | string
  uses_vendor_default: boolean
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
  grace_period_days?: number
  in_grace_period?: boolean
  grace_days_remaining?: number
  grace_expires_at?: string | null
  billing_lifecycle_status?: string
  billing_notice?: string | null
  max_branches: number
  branch_count: number
  business_mode?: BusinessMode | string
  is_public_marketplace: boolean
  is_active: boolean
  notes: string | null
  owner_name: string | null
  owner_identifier: string | null
  branches?: SuperAdminBranchItem[]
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
  grace_period_days?: number
  in_grace_period?: boolean
  grace_days_remaining?: number
  grace_expires_at?: string | null
  billing_lifecycle_status?: string
  billing_notice?: string | null
  max_branches: number
  business_mode?: BusinessMode | string
  is_public_marketplace: boolean
  biometric_login_enabled?: boolean
  logo_url?: string | null
  qris_image_url?: string | null
  bank_name?: string | null
  bank_account_number?: string | null
  bank_account_holder?: string | null
  active_payment_gateways?: ActivePaymentGatewaySummary[]
}

export interface ActivePaymentGatewaySummary {
  provider_code: string
  display_name: string
  environment: string
  merchant_code?: string | null
  is_primary: boolean
  is_active: boolean
}

export interface BranchItem {
  public_id: string
  name: string
  address: string | null
  phone: string | null
  logo_url?: string | null
  is_main: boolean
  is_active: boolean
  biometric_login_enabled?: boolean | null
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

export interface KoiMediaItem {
  id: number
  file_path: string
  url: string
  sort_order: number
  is_primary: boolean
  created_at: string
}

export interface KoiPrivateItem {
  public_id: string
  branch_id: string
  pond_id: string | null
  sku: string
  name: string
  variety: string
  size_cm: string
  gender: KoiGender
  age_months: number | null
  breeder: string | null
  certificate_info: string | null
  cost_price: string
  sell_price: string
  promo_price: string | null
  stock_qty: number
  status: KoiStatus
  is_listed_online: boolean
  video_url: string | null
  description: string | null
  media: KoiMediaItem[]
  created_at: string
  updated_at: string
}

export interface MarketplaceSettings {
  is_public_marketplace: boolean
  biometric_login_enabled?: boolean
  store_slug: string | null
  store_city: string | null
  store_whatsapp: string | null
  business_mode?: BusinessMode | string
  owner_signature_url?: string | null
  owner_signer_name?: string | null
}

export interface PublicStoreInfo {
  name: string
  store_slug: string | null
  store_city: string | null
  store_whatsapp: string | null
}

export interface PublicMediaItem {
  url: string
  sort_order: number
  is_primary: boolean
}

export interface PublicMarketplaceKoiItem {
  public_id: string
  sku: string
  name: string
  variety: string
  size_cm: string
  gender: KoiGender
  age_months: number | null
  breeder: string | null
  certificate_info: string | null
  sell_price: string
  promo_price: string | null
  stock_qty: number
  video_url: string | null
  description: string | null
  primary_photo_url: string | null
  media: PublicMediaItem[]
  store: PublicStoreInfo
  item_source?: string
  unit_label?: string | null
}

export interface PublicMarketplaceListResponse {
  items: PublicMarketplaceKoiItem[]
  total: number
  page: number
  page_size: number
  total_pages: number
}

export interface ProfileSettings {
  public_id: string
  name: string
  farm_address: string | null
  logo_path: string | null
  logo_url: string | null
  qris_image_path?: string | null
  qris_image_url?: string | null
  bank_name?: string | null
  bank_account_number?: string | null
  bank_account_holder?: string | null
  active_payment_gateways?: ActivePaymentGatewaySummary[]
  is_public_marketplace: boolean
  biometric_login_enabled?: boolean
  store_slug: string | null
  store_city: string | null
  store_whatsapp: string | null
  business_mode?: BusinessMode | string
  owner_signature_url?: string | null
  owner_signer_name?: string | null
}

export interface PosSettings {
  tax_enabled: boolean
  tax_percent: string
  is_pkp: boolean
  npwp_number: string | null
  umkm_final_tax_enabled: boolean
  umkm_final_tax_percent: string
  receipt_paper_size: '58mm' | '80mm'
  receipt_show_logo: boolean
  receipt_show_whatsapp: boolean
  receipt_header_note: string | null
  receipt_footer_note: string | null
  pay_cash_enabled: boolean
  pay_transfer_enabled: boolean
  pay_qris_enabled: boolean
  pay_tempo_enabled: boolean
  qris_image_path: string | null
  qris_image_url: string | null
  updated_at: string
}

export interface PaymentAccountItem {
  public_id: string
  bank_name: string
  account_number: string
  account_holder: string
  is_active: boolean
  sort_order: number
  created_at: string
  updated_at: string
}

export type TeamRole = 'branch_admin' | 'staff'

export interface TeamMemberItem {
  public_id: string
  full_name: string
  identifier: string
  role: TeamRole
  branch_id: string | null
  branch_name: string | null
  custom_role_id?: number | null
  custom_role_name?: string | null
  signature_url?: string | null
  is_active: boolean
  last_login_at: string | null
  created_at: string
}

export interface RoleModuleMeta {
  module_code: string
  label: string
  addon_code: string | null
  addon_active: boolean
}

export interface RolePermissionItem {
  module_code: string
  can_view: boolean
  can_create_edit: boolean
  can_delete: boolean
  can_view_cost: boolean
}

export interface RbacRoleItem {
  public_id: string
  id: number
  name: string
  slug: string
  is_system_owner: boolean
  is_active: boolean
  permissions: RolePermissionItem[]
  created_at: string
  updated_at: string
  saved_at?: string | null
}

export interface RbacMatrixResponse {
  roles: RbacRoleItem[]
  modules: RoleModuleMeta[]
}

export interface TenantAddonItem {
  addon_code: string
  name: string
  description: string
  is_core: boolean
  is_enabled: boolean
  max_branches: number
  started_at?: string | null
  expires_at: string | null
  days_remaining?: number | null
  total_duration_days?: number | null
  countdown_status?: string
  is_expired?: boolean
  is_effectively_active: boolean
  is_relevant_for_mode?: boolean
  updated_at: string | null
}

export interface AddonCatalogItem {
  addon_code: string
  name: string
  category: string
  availability_status: 'tersedia' | 'rencana_addon'
  is_core: boolean
  runtime_addon_code: string | null
  monthly_price: string | number
  summary: string
  description: string
  sort_order: number
  is_active?: boolean
  is_relevant_for_mode?: boolean
}

export interface SubscriptionPlanFeature {
  addon_code: string
  feature_name: string
  availability_status: 'tersedia' | 'rencana_addon'
  is_inherited_core: boolean
  note: string | null
}

export interface SubscriptionPlanItem {
  plan_code: string
  name: string
  badge_label: string
  description: string
  monthly_price: string | number
  yearly_price: string | number
  default_max_branches: number
  inherits_core: boolean
  is_recommended: boolean
  is_active?: boolean
  sort_order?: number
  features: SubscriptionPlanFeature[]
}

export interface PackagesCatalogResponse {
  plans: SubscriptionPlanItem[]
  catalog_addons: AddonCatalogItem[]
}

export interface TenantAddonsSummary {
  tenant_public_id: string
  business_mode?: BusinessMode | string
  current_plan_code?: string
  effective_max_branches: number
  active_branch_count: number
  addons: TenantAddonItem[]
  available_plans?: SubscriptionPlanItem[]
  catalog_addons?: AddonCatalogItem[]
}

export interface AddonDurationOption {
  duration_code: RentalDurationCode | string
  label: string
  duration_days: number
  unit_monthly_price: string | number
  effective_monthly_price?: string | number
  list_price: string | number
  discount_amount: string | number
  final_price: string | number
  terms_note: string
  product_ref: string
}

export interface AddonStoreItem {
  addon_code: string
  runtime_addon_code: string | null
  name: string
  category: string
  availability_status: 'tersedia' | 'rencana_addon'
  is_core: boolean
  is_relevant_for_mode: boolean
  purchasable: boolean
  monthly_price: string | number
  lowest_monthly_price?: string | number
  lowest_monthly_duration_label?: string
  max_discount_amount?: string | number
  summary: string
  description: string
  is_enabled: boolean
  is_effectively_active: boolean
  started_at: string | null
  expires_at: string | null
  days_remaining: number | null
  total_duration_days: number | null
  countdown_status: 'inactive' | 'active' | 'expiring_soon' | 'expired' | 'included_no_expiry' | string
  is_expired: boolean
  duration_options: AddonDurationOption[]
}

export type AddonPurchaseStatus =
  | 'pending'
  | 'waiting_verification'
  | 'verified'
  | 'paid'
  | 'active'
  | 'rejected'
  | 'cancelled'
  | 'expired'
  | string

export interface AddonPurchaseOrder {
  public_id: string
  tenant_id: string
  tenant_name?: string | null
  branch_public_id: string | null
  branch_name?: string | null
  addon_code: string
  runtime_addon_code: string | null
  addon_name: string
  business_mode: string
  duration_code: string
  duration_days: number
  unit_monthly_price: string | number
  total_price: string | number
  paid_amount: string | number
  payment_status: AddonPurchaseStatus
  payment_method: string
  billing_channel: string | null
  product_ref: string | null
  external_tx_ref: string | null
  payment_notes: string
  requested_start_date?: string | null
  verified_at?: string | null
  verified_by_user_id?: number | null
  verification_notes?: string | null
  activated_at: string | null
  period_start_at: string | null
  period_end_at: string | null
  days_remaining: number | null
  countdown_status: string | null
  created_at: string
}

export interface SuperAdminAddonOrderListResponse {
  items: AddonPurchaseOrder[]
  waiting_verification_count: number
  verified_count: number
  pending_count: number
  paid_count: number
  rejected_count: number
}

export interface AddonStoreCatalogResponse {
  tenant_public_id: string
  branch_public_id: string | null
  branch_name: string
  business_mode: BusinessMode | string
  effective_max_branches: number
  items: AddonStoreItem[]
  recent_orders: AddonPurchaseOrder[]
}

export interface AddonPurchaseCreatePayload {
  addon_code: string
  duration_code: RentalDurationCode | string
  duration_days?: number | null
  branch_public_id?: string | null
  requested_start_date?: string | null
  payment_status: 'pending' | 'waiting_verification' | 'paid' | 'active'
  payment_method: string
  paid_amount?: string | null
  billing_channel?: string | null
  product_ref?: string | null
  external_tx_ref?: string | null
  payment_notes?: string
  client_request_id?: string | null
}

export interface AddonPurchaseConfirmPayload {
  payment_status: 'waiting_verification' | 'paid' | 'active'
  paid_amount?: string | null
  billing_channel?: string | null
  external_tx_ref?: string | null
  payment_notes?: string | null
}

export interface AddonPurchaseActionResponse {
  order: AddonPurchaseOrder
  days_remaining: number | null
  countdown_status: string
  started_at: string | null
  expires_at: string | null
  idempotent_reused: boolean
  already_confirmed: boolean
}

export type RentalScopeType = 'mode' | 'addon' | 'outlet' | 'vendor'
export type RentalDurationCode = '1_month' | '3_months' | '6_months' | '1_year' | 'custom'

export interface RentalDurationPreset {
  duration_code: RentalDurationCode
  label: string
  days: number
  months: number
}

export interface RentalPricingRule {
  public_id: string
  scope_type: RentalScopeType
  scope_target: string
  tenant_id: string | null
  rule_name: string
  duration_code: RentalDurationCode
  duration_days: number
  price_amount: string | number
  terms_note: string
  is_active: boolean
  updated_at: string | null
}

export interface RentalPricingCatalogResponse {
  durations: RentalDurationPreset[]
  rules: RentalPricingRule[]
}

export interface RentalQuote {
  tenant_public_id: string
  branch_public_id: string | null
  plan_code: string
  plan_name: string
  business_mode: string
  addon_codes: string[]
  duration_code: RentalDurationCode
  duration_days: number
  start_at: string
  end_at: string
  base_plan_price: string | number
  mode_adjustment_price: string | number
  addons_total_price: string | number
  outlet_adjustment_price: string | number
  vendor_adjustment_price: string | number
  final_total_price: string | number
  terms_notes: string
  applied_rules: string[]
}

export interface VendorRentalContract {
  public_id: string
  tenant_id: string
  branch_public_id: string | null
  plan_code: string
  business_mode: string
  addon_codes: string[]
  duration_code: RentalDurationCode
  duration_days: number
  start_at: string
  end_at: string
  base_plan_price: string | number
  mode_adjustment_price: string | number
  addons_total_price: string | number
  outlet_adjustment_price: string | number
  vendor_adjustment_price: string | number
  final_total_price: string | number
  terms_notes: string
  status: string
  created_at: string | null
}

export type BillingLifecycleStatus =
  | 'active'
  | 'due_soon'
  | 'grace_period'
  | 'expired_disabled'

export interface TenantBillingPayment {
  public_id: string
  tenant_id: string
  branch_public_id: string | null
  plan_code: string
  duration_code: string
  duration_days: number
  amount_paid: string | number
  payment_method: string
  payment_notes: string
  period_start_at: string
  period_end_at: string
  created_at: string | null
}

export interface BillingDueMonitoringItem {
  tenant_public_id: string
  tenant_name: string
  city: string | null
  phone_wa: string | null
  business_mode: BusinessMode | string
  subscription_plan: string
  subscription_status: SubscriptionStatus | string
  is_active: boolean
  subscription_expires_at: string
  grace_period_days: number
  grace_expires_at: string | null
  lifecycle_status: BillingLifecycleStatus
  login_allowed: boolean
  in_grace_period: boolean
  days_remaining: number
  days_overdue: number
  grace_days_remaining: number
  due_amount: string | number
  notice: string | null
  branch_count: number
  branch_names: string[]
  recent_payments: TenantBillingPayment[]
}

export interface BillingDueMonitoringResponse {
  generated_at: string
  soon_days: number
  counts: {
    due_soon: number
    grace_period: number
    expired_disabled: number
    active: number
  }
  totals: {
    due_soon_amount: string | number
    grace_period_amount: string | number
    expired_disabled_amount: string | number
  }
  items: BillingDueMonitoringItem[]
}

export interface AiProviderItem {
  public_id: string | null
  provider_code: string
  display_name: string
  model_name: string
  api_key_masked: string
  has_api_key: boolean
  base_url: string | null
  is_active: boolean
  is_primary: boolean
  priority_order: number
  last_test_status: string | null
  last_test_message: string | null
  last_tested_at: string | null
  updated_at: string | null
}

export interface EmailSettingItem {
  smtp_host: string
  smtp_port: number
  encryption: 'tls' | 'ssl' | 'none'
  smtp_username: string
  smtp_password_masked: string
  has_password: boolean
  from_name: string
  from_email: string
  is_active: boolean
  last_test_status: string | null
  last_test_message: string | null
  last_tested_at: string | null
  updated_at: string | null
}

export interface PaymentGatewayItem {
  public_id: string | null
  provider_code: string
  display_name: string
  environment: 'sandbox' | 'production'
  merchant_code: string | null
  api_key_masked: string
  has_api_key: boolean
  client_key_masked: string
  has_client_key: boolean
  webhook_secret_masked: string
  has_webhook_secret: boolean
  callback_url: string
  is_active: boolean
  is_primary: boolean
  last_test_status: string | null
  last_test_message: string | null
  last_tested_at: string | null
  updated_at: string | null
}

export interface WhatsappGatewayItem {
  public_id: string | null
  provider_code: string
  display_name: string
  api_token_masked: string
  has_api_token: boolean
  secret_key_masked: string
  has_secret_key: boolean
  sender_number: string | null
  base_url: string | null
  is_active: boolean
  is_primary: boolean
  last_test_status: string | null
  last_test_message: string | null
  last_tested_at: string | null
  updated_at: string | null
}

export interface IntegrationTestResult {
  provider_code: string
  status: 'success' | 'failed'
  message: string
  latency_ms: number
  tested_at: string
}

export type MessageChannel = 'whatsapp' | 'email' | 'both'

export interface MessageTemplateItem {
  public_id: string
  template_code: 'receipt_paid' | 'debt_reminder' | 'shipping_info' | 'order_confirm' | string
  channel: MessageChannel
  title: string
  subject: string | null
  body_text: string
  is_active: boolean
  updated_at: string
}

export type ShippingMethodType = 'bus' | 'kereta' | 'kargo_udara' | 'kurir_lokal' | 'ambil_farm'

export interface ShippingRateItem {
  public_id: string
  method_type: ShippingMethodType
  provider_name: string
  region_note: string | null
  base_fee: string
  is_active: boolean
  sort_order: number
  created_at: string
  updated_at: string
}

export interface PackingFeeItem {
  public_id: string
  pack_name: string
  capacity_note: string | null
  fee_amount: string
  is_active: boolean
  sort_order: number
  created_at: string
  updated_at: string
}

export type ExportDatasetType = 'koi' | 'branches_ponds' | 'shipping_packing' | 'transactions'

export type SuperAdminAiProviderCode =
  | 'gemini'
  | 'openai'
  | 'anthropic'
  | 'groq'
  | 'deepseek'
  | 'openrouter'
  | 'custom_compatible'

export interface SuperAdminTenantAiConfigUpdatePayload {
  provider_code: SuperAdminAiProviderCode
  model_name?: string | null
  api_key?: string | null
  base_url?: string | null
  is_active: boolean
  is_primary: boolean
  clear_api_key?: boolean
}

export interface SuperAdminTenantAiOverview {
  tenant_public_id: string
  tenant_name: string
  subscription_plan: string
  business_mode: string
  ai_addon_active: boolean
  ai_order_pending: boolean
  ai_addon_status_label: string
  raw_ai_api_enabled: boolean
  raw_has_api_key: boolean
  raw_api_key_masked: string
  ai_config: {
    ai_api_enabled: boolean
    ai_provider: string | null
    ai_model: string | null
    has_api_key: boolean
    api_key_masked: string
    is_connected: boolean
    connection_label: string
  }
  providers: AiProviderItem[]
}
