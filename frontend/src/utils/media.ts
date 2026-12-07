import { getApiBaseUrl } from '../services/api'
import type { SignerInfoDto, UserProfile } from '../types/niatra'

const MEDIA_BASE = (import.meta.env.VITE_MEDIA_BASE_URL || '').replace(/\/+$/, '')

export function resolveMediaUrl(path?: string | null): string {
  if (!path) return ''
  const trimmed = path.trim()
  if (!trimmed) return ''
  if (trimmed.startsWith('http://') || trimmed.startsWith('https://')) {
    return trimmed
  }

  const cleanPath = trimmed.replace(/^\/+/, '')
  const pathWithoutDupApi = cleanPath.startsWith('api/') ? cleanPath.slice(4) : cleanPath

  if (MEDIA_BASE) {
    return `${MEDIA_BASE}/${pathWithoutDupApi}`
  }

  const apiBase = getApiBaseUrl().replace(/\/+$/, '')
  return `${apiBase}/${pathWithoutDupApi}`
}

export function resolveOutletOrVendorLogoUrl(sources: {
  branchLogoUrl?: string | null
  userBranchLogoUrl?: string | null
  tenantLogoUrl?: string | null
  fallbackLogoUrl?: string | null
}): string {
  const candidates = [
    sources.branchLogoUrl,
    sources.userBranchLogoUrl,
    sources.tenantLogoUrl,
    sources.fallbackLogoUrl,
  ]
  for (const raw of candidates) {
    const resolved = resolveMediaUrl(raw)
    if (resolved) return resolved
  }
  return ''
}

export function getBrandInitials(name?: string | null): string {
  const words = (name || 'NF')
    .trim()
    .split(/\s+/)
    .filter(Boolean)
  if (words.length >= 2) {
    return `${words[0][0]}${words[1][0]}`.toUpperCase()
  }
  if (words[0] && words[0].length >= 2) {
    return words[0].slice(0, 2).toUpperCase()
  }
  return (words[0]?.[0] || 'N').toUpperCase()
}

export function resolveEffectiveSigner(sources: {
  docSigner?: SignerInfoDto | null
  user?: UserProfile | null
  fallbackName?: string | null
}): SignerInfoDto {
  const doc = sources.docSigner
  if (doc && (doc.signature_url || doc.signer_name)) {
    return {
      signature_url: doc.signature_url || sources.user?.owner_signature_url || null,
      signer_name:
        doc.signer_name ||
        sources.user?.owner_signer_name ||
        sources.fallbackName ||
        'Pemilik / Owner',
      signer_role_label: doc.signer_role_label || 'Pemilik / Owner',
      signer_user_public_id: doc.signer_user_public_id || null,
      is_fallback_owner: Boolean(doc.is_fallback_owner),
    }
  }

  const u = sources.user
  if (u?.signature_url) {
    const roleLbl =
      u.role === 'owner'
        ? 'Pemilik / Owner'
        : u.role === 'branch_admin'
          ? 'Admin Cabang'
          : u.role === 'staff'
            ? 'Petugas / Staf'
            : 'Pengelola'
    return {
      signature_url: u.signature_url,
      signer_name: u.full_name || sources.fallbackName || 'Pemilik / Owner',
      signer_role_label: roleLbl,
      signer_user_public_id: u.public_id,
      is_fallback_owner: u.role === 'owner',
    }
  }

  return {
    signature_url: u?.owner_signature_url || null,
    signer_name:
      u?.owner_signer_name ||
      u?.tenant?.name ||
      sources.fallbackName ||
      'Pemilik / Owner',
    signer_role_label: 'Pemilik / Owner',
    signer_user_public_id: null,
    is_fallback_owner: true,
  }
}
