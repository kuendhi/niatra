const APP_BASE = (import.meta.env.BASE_URL || '/').replace(/\/$/, '')
const MEDIA_BASE = import.meta.env.VITE_MEDIA_BASE_URL || ''

export function resolveMediaUrl(url: string | null | undefined): string {
  if (!url) return ''
  if (url.startsWith('http://') || url.startsWith('https://')) return url
  if (MEDIA_BASE) return `${MEDIA_BASE}${url}`
  if (url.startsWith('/') && APP_BASE && !url.startsWith(`${APP_BASE}/`)) {
    return `${APP_BASE}${url}`
  }
  return url
}
