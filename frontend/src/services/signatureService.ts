import { ApiError, apiRequest, getApiBaseUrl } from './api'
import type {
  PublicSignatureVerifyResponseDto,
  SignatureOverviewResponseDto,
  SignatureQrTokenRequestDto,
  SignatureQrTokenResponseDto,
  SignerInfoDto,
} from '../types/niatra'

const APP_BASE = (import.meta.env.BASE_URL || '/').replace(/\/$/, '')

export interface DocumentQrMetadata {
  docType: string
  docNumber: string
  docPublicId?: string | null
  docDate?: string | null
  branchPublicId?: string | null
  staffUserPublicId?: string | null
}

const qrTokenMemo = new Map<string, SignatureQrTokenResponseDto>()

export function clearSignatureQrMemo(): void {
  qrTokenMemo.clear()
}

export async function getSettingsSignatureOverview(
  branchId?: string | null,
): Promise<SignatureOverviewResponseDto> {
  const qs = branchId ? `?branch_id=${encodeURIComponent(branchId)}` : ''
  return apiRequest<SignatureOverviewResponseDto>(`/v1/settings/signatures${qs}`)
}

export async function issueSignatureQrToken(
  payload: SignatureQrTokenRequestDto,
): Promise<SignatureQrTokenResponseDto> {
  return apiRequest<SignatureQrTokenResponseDto>('/v1/settings/signatures/qr-token', {
    method: 'POST',
    body: JSON.stringify(payload),
  })
}

export async function verifyPublicSignatureQr(
  token: string,
): Promise<PublicSignatureVerifyResponseDto> {
  const apiBase = getApiBaseUrl()
  const url = `${apiBase}/public/signature/verify?token=${encodeURIComponent(token.trim())}`
  const response = await fetch(url, {
    method: 'GET',
    headers: { Accept: 'application/json' },
  })
  if (!response.ok) {
    let message = 'Kode QR verifikasi tidak valid atau tidak dapat diperiksa.'
    try {
      const body = (await response.json()) as { detail?: string }
      if (body?.detail) {
        message = body.detail
      }
    } catch {
      // Abaikan jika respons gagal parse JSON
    }
    throw new ApiError(message, response.status)
  }
  return (await response.json()) as PublicSignatureVerifyResponseDto
}

function resolveOriginBase(): string {
  if (typeof window !== 'undefined' && window.location?.origin) {
    return `${window.location.origin}${APP_BASE}`
  }
  return APP_BASE
}

export function resolveSignatureQrUrl(signer?: SignerInfoDto | null): string | null {
  if (!signer) return null
  const rawUrl = (signer.qr_verify_url || '').trim()
  if (rawUrl) {
    if (/^https?:\/\//i.test(rawUrl)) {
      return rawUrl
    }
    const cleanPath = rawUrl.startsWith('/') ? rawUrl : `/${rawUrl}`
    if (APP_BASE && cleanPath.startsWith(`${APP_BASE}/`)) {
      return typeof window !== 'undefined' && window.location?.origin
        ? `${window.location.origin}${cleanPath}`
        : cleanPath
    }
    return `${resolveOriginBase()}${cleanPath}`
  }
  const rawToken = (signer.qr_token || '').trim()
  if (rawToken) {
    return `${resolveOriginBase()}/verify-signature?token=${encodeURIComponent(rawToken)}`
  }
  return null
}

export function resolveSignatureVerifyRelativePath(signer?: SignerInfoDto | null): string | null {
  if (!signer) return null
  if (signer.qr_token && signer.qr_token.trim()) {
    return `/verify-signature?token=${encodeURIComponent(signer.qr_token.trim())}`
  }
  const rawUrl = (signer.qr_verify_url || '').trim()
  if (!rawUrl) return null
  try {
    const parsed = new URL(rawUrl, 'http://localhost')
    if (parsed.pathname.endsWith('/verify-signature') && parsed.search) {
      return `/verify-signature${parsed.search}`
    }
  } catch {
    // Abaikan error URL parser
  }
  return null
}

export async function ensureSignedQrSigner(
  signer?: SignerInfoDto | null,
  docMeta?: DocumentQrMetadata | null,
): Promise<SignerInfoDto | null> {
  const baseSigner = signer ?? null
  const existingUrl = resolveSignatureQrUrl(baseSigner)
  if (existingUrl) {
    return baseSigner
  }
  if (!docMeta || !docMeta.docNumber.trim()) {
    return baseSigner
  }

  const cacheKey = [
    docMeta.docType,
    docMeta.docNumber,
    docMeta.docPublicId || '',
    docMeta.staffUserPublicId || baseSigner?.signer_user_public_id || '',
    baseSigner?.signature_url || '',
  ].join('|')

  const cached = qrTokenMemo.get(cacheKey)
  if (cached) {
    return {
      ...(baseSigner ?? cached.signer_info),
      ...cached.signer_info,
      qr_token: cached.qr_token,
      qr_verify_url: cached.qr_verify_url,
      signature_status: cached.signature_status,
      missing_signature: cached.missing_signature,
    }
  }

  try {
    const res = await issueSignatureQrToken({
      doc_type: docMeta.docType,
      doc_number: docMeta.docNumber.trim(),
      doc_public_id: docMeta.docPublicId ?? null,
      doc_date: docMeta.docDate ?? null,
      branch_public_id: docMeta.branchPublicId ?? null,
      staff_user_public_id: docMeta.staffUserPublicId ?? baseSigner?.signer_user_public_id ?? null,
    })
    qrTokenMemo.set(cacheKey, res)
    return {
      ...(baseSigner ?? res.signer_info),
      ...res.signer_info,
      qr_token: res.qr_token,
      qr_verify_url: res.qr_verify_url,
      signature_status: res.signature_status,
      missing_signature: res.missing_signature,
    }
  } catch {
    return baseSigner
  }
}
