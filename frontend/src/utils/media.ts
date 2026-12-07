import { getApiBaseUrl } from '../services/api'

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
