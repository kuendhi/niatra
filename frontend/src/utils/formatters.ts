export function formatRupiah(value: string | number | null | undefined): string {
  if (value === null || value === undefined || value === '') return 'Rp 0'
  const num = Number(value)
  if (!Number.isFinite(num)) return 'Rp 0'
  return new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'IDR',
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  }).format(num)
}

export function normalizeWhatsappNumber(rawPhone: string | null | undefined): string {
  if (!rawPhone) return ''
  const digits = rawPhone.replace(/\D/g, '')
  if (!digits) return ''
  let normalized = digits
  if (normalized.startsWith('620')) {
    normalized = `62${normalized.slice(3)}`
  } else if (normalized.startsWith('0')) {
    normalized = `62${normalized.slice(1)}`
  } else if (normalized.startsWith('8') && normalized.length >= 8 && normalized.length <= 13) {
    normalized = `62${normalized}`
  }
  return normalized.length >= 8 ? normalized : ''
}

export function buildWhatsappOrderUrl(params: {
  phone: string | null | undefined
  koiName: string
  sizeCm: string
  priceText: string
  publicId: string
}): string | null {
  const waNumber = normalizeWhatsappNumber(params.phone)
  if (!waNumber) return null
  const link = `${window.location.origin}${import.meta.env.BASE_URL}marketplace?item=${encodeURIComponent(params.publicId)}`
  const message = `Halo, saya tertarik dengan ikan koi *${params.koiName}* (${params.sizeCm} cm) harga *${params.priceText}*.\nLink: ${link}`
  return `https://wa.me/${waNumber}?text=${encodeURIComponent(message)}`
}

export function extractYouTubeEmbedUrl(rawUrl: string | null | undefined): string | null {
  if (!rawUrl) return null
  try {
    const parsed = new URL(rawUrl)
    const host = parsed.hostname.toLowerCase()
    if (host === 'youtu.be' || host === 'www.youtu.be') {
      const id = parsed.pathname.replace(/^\/+/, '').split('/')[0]
      return id ? `https://www.youtube.com/embed/${encodeURIComponent(id)}?autoplay=1` : null
    }
    if (host.endsWith('youtube.com')) {
      const v = parsed.searchParams.get('v')
      if (v) return `https://www.youtube.com/embed/${encodeURIComponent(v)}?autoplay=1`
      const parts = parsed.pathname.split('/').filter(Boolean)
      if ((parts[0] === 'shorts' || parts[0] === 'embed') && parts[1]) {
        return `https://www.youtube.com/embed/${encodeURIComponent(parts[1])}?autoplay=1`
      }
    }
  } catch {
    return null
  }
  return null
}

export function detectVideoPlatformLabel(rawUrl: string | null | undefined): string {
  if (!rawUrl) return 'Video'
  const lower = rawUrl.toLowerCase()
  if (lower.includes('youtube.com') || lower.includes('youtu.be')) return 'YouTube'
  if (lower.includes('tiktok.com')) return 'TikTok'
  if (lower.includes('instagram.com')) return 'Instagram'
  return 'Video'
}

export function formatCompactItemsSummary(
  names: Array<string | null | undefined>,
  maxLen = 46,
): string | null {
  const uniqueNames: string[] = []
  const seen = new Set<string>()
  for (const raw of names) {
    const cleaned = String(raw || '')
      .replace(/\s+/g, ' ')
      .trim()
    if (!cleaned) continue
    const key = cleaned.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    uniqueNames.push(cleaned)
  }
  if (uniqueNames.length === 0) return null
  if (uniqueNames.length === 1) {
    const single = uniqueNames[0]
    if (single.length <= maxLen) return single
    const cut = Math.max(5, maxLen - 3)
    return `${single.slice(0, cut).trimEnd()}...`
  }
  if (uniqueNames.length === 2) {
    const combined = `${uniqueNames[0]}, ${uniqueNames[1]}`
    if (combined.length <= maxLen) return combined
  }
  const suffix = ` (+${uniqueNames.length - 1} item)`
  const avail = Math.max(8, maxLen - suffix.length)
  let first = uniqueNames[0]
  if (first.length > avail) {
    const cut = Math.max(5, avail - 3)
    first = `${first.slice(0, cut).trimEnd()}...`
  }
  return `${first}${suffix}`
}

export function stripItemsSummaryFromDescription(
  description: string,
  itemsSummary?: string | null,
): string {
  const base = (description || '').trim()
  if (itemsSummary) {
    const marker = ` | ${itemsSummary}`
    if (base.endsWith(marker)) {
      return base.slice(0, -marker.length).trim()
    }
  }
  return base
}
