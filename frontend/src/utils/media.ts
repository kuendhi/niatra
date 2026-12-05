const MEDIA_BASE = import.meta.env.VITE_MEDIA_BASE_URL || ''

export function resolveMediaUrl(url: string | null | undefined): string {
  if (!url) return ''
  if (url.startsWith('http://') || url.startsWith('https://')) return url
  return `${MEDIA_BASE}${url}`
}
