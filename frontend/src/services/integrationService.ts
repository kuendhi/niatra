import { apiRequest } from './api'
import type {
  AiProviderItem,
  EmailSettingItem,
  IntegrationTestResult,
  PaymentGatewayItem,
  WhatsappGatewayItem,
} from '../types/niatra'

export interface AiProviderSavePayload {
  display_name?: string
  model_name: string
  api_key?: string
  base_url?: string | null
  is_active: boolean
  is_primary: boolean
  priority_order: number
}

export interface EmailSettingSavePayload {
  smtp_host: string
  smtp_port: number
  encryption: 'tls' | 'ssl' | 'none'
  smtp_username: string
  smtp_password?: string
  from_name: string
  from_email: string
  is_active: boolean
}

export interface PaymentGatewaySavePayload {
  environment: 'sandbox' | 'production'
  merchant_code?: string | null
  api_key?: string
  client_key?: string
  webhook_secret?: string
  is_active: boolean
  is_primary: boolean
}

export interface WhatsappGatewaySavePayload {
  api_token?: string
  secret_key?: string
  sender_number?: string | null
  base_url?: string | null
  is_active: boolean
  is_primary: boolean
}

export function getAiProviders(): Promise<AiProviderItem[]> {
  return apiRequest<AiProviderItem[]>('/v1/settings/integrations/ai')
}

export function saveAiProvider(
  code: string,
  payload: AiProviderSavePayload,
): Promise<AiProviderItem> {
  return apiRequest<AiProviderItem>(
    `/v1/settings/integrations/ai/${encodeURIComponent(code)}`,
    {
      method: 'PUT',
      body: JSON.stringify(payload),
    },
  )
}

export function testAiProvider(code: string): Promise<IntegrationTestResult> {
  return apiRequest<IntegrationTestResult>(
    `/v1/settings/integrations/ai/${encodeURIComponent(code)}/test`,
    {
      method: 'POST',
    },
  )
}

export function getEmailSettings(): Promise<EmailSettingItem> {
  return apiRequest<EmailSettingItem>('/v1/settings/integrations/email')
}

export function saveEmailSettings(
  payload: EmailSettingSavePayload,
): Promise<EmailSettingItem> {
  return apiRequest<EmailSettingItem>('/v1/settings/integrations/email', {
    method: 'PUT',
    body: JSON.stringify(payload),
  })
}

export function testEmailSettings(
  testRecipientEmail: string,
): Promise<IntegrationTestResult> {
  return apiRequest<IntegrationTestResult>('/v1/settings/integrations/email/test', {
    method: 'POST',
    body: JSON.stringify({ test_recipient_email: testRecipientEmail }),
  })
}

export function getPaymentGateways(): Promise<PaymentGatewayItem[]> {
  return apiRequest<PaymentGatewayItem[]>('/v1/settings/integrations/payment')
}

export function savePaymentGateway(
  code: string,
  payload: PaymentGatewaySavePayload,
): Promise<PaymentGatewayItem> {
  return apiRequest<PaymentGatewayItem>(
    `/v1/settings/integrations/payment/${encodeURIComponent(code)}`,
    {
      method: 'PUT',
      body: JSON.stringify(payload),
    },
  )
}

export function testPaymentGateway(code: string): Promise<IntegrationTestResult> {
  return apiRequest<IntegrationTestResult>(
    `/v1/settings/integrations/payment/${encodeURIComponent(code)}/test`,
    {
      method: 'POST',
    },
  )
}

export function getWhatsappGateways(): Promise<WhatsappGatewayItem[]> {
  return apiRequest<WhatsappGatewayItem[]>('/v1/settings/integrations/whatsapp')
}

export function saveWhatsappGateway(
  code: string,
  payload: WhatsappGatewaySavePayload,
): Promise<WhatsappGatewayItem> {
  return apiRequest<WhatsappGatewayItem>(
    `/v1/settings/integrations/whatsapp/${encodeURIComponent(code)}`,
    {
      method: 'PUT',
      body: JSON.stringify(payload),
    },
  )
}

export function testWhatsappGateway(
  code: string,
  testPhone: string,
): Promise<IntegrationTestResult> {
  return apiRequest<IntegrationTestResult>(
    `/v1/settings/integrations/whatsapp/${encodeURIComponent(code)}/test`,
    {
      method: 'POST',
      body: JSON.stringify({ test_phone: testPhone }),
    },
  )
}
