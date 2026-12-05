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
