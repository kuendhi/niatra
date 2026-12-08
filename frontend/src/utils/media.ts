import niatraFallbackLogoAsset from '../assets/icon-kecil.png'
import { getApiBaseUrl } from '../services/api'
import type { SignerInfoDto, UserProfile } from '../types/niatra'

const APP_BASE = (import.meta.env.BASE_URL || '/').replace(/\/+$/, '')
const MEDIA_BASE = (import.meta.env.VITE_MEDIA_BASE_URL || '').replace(/\/+$/, '')

export const NIATRA_FALLBACK_LOGO_SRC: string = niatraFallbackLogoAsset

export function resolveMediaUrl(path?: string | null): string {
  if (!path) return ''
  const trimmed = path.trim()
  if (!trimmed) return ''
  if (
    trimmed.startsWith('http://') ||
    trimmed.startsWith('https://') ||
    trimmed.startsWith('data:') ||
    trimmed.startsWith('blob:') ||
    trimmed.startsWith('/assets/') ||
    trimmed.startsWith('/api/') ||
    (APP_BASE && (trimmed.startsWith(`${APP_BASE}/`) || trimmed === APP_BASE))
  ) {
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

function buildUploadFallbackCandidates(url: string): string[] {
  const out = [url]
  if (url.includes('/api/uploads/')) {
    out.push(url.replace('/api/uploads/', '/uploads/'))
  } else if (url.includes('/uploads/')) {
    out.push(url.replace('/uploads/', '/api/uploads/'))
  }
  return Array.from(new Set(out.filter(Boolean)))
}

function readBlobAsDataUrl(blob: Blob): Promise<string | null> {
  return new Promise((resolve) => {
    const reader = new FileReader()
    reader.onloadend = () => {
      resolve(typeof reader.result === 'string' ? reader.result : null)
    }
    reader.onerror = () => resolve(null)
    reader.readAsDataURL(blob)
  })
}

async function fetchMediaBlob(url: string): Promise<Blob | null> {
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null
  const timer =
    typeof window !== 'undefined' && controller
      ? window.setTimeout(() => controller.abort(), 8000)
      : null
  try {
    const candidates = buildUploadFallbackCandidates(url)
    for (const candidateUrl of candidates) {
      try {
        const resCred = await fetch(candidateUrl, {
          mode: 'cors',
          credentials: 'include',
          signal: controller?.signal,
        })
        if (resCred.ok) {
          return await resCred.blob()
        }
      } catch {
        // Coba ulang tanpa credentials jika server membalas Access-Control-Allow-Origin: *
      }
      try {
        const resAnon = await fetch(candidateUrl, {
          mode: 'cors',
          credentials: 'omit',
          signal: controller?.signal,
        })
        if (resAnon.ok) {
          return await resAnon.blob()
        }
      } catch {
        // Lanjut ke kandidat URL berikutnya
      }
    }
    return null
  } catch {
    return null
  } finally {
    if (timer !== null && typeof window !== 'undefined') {
      window.clearTimeout(timer)
    }
  }
}

export async function preloadImageAsDataUrl(imageUrl?: string | null): Promise<string | null> {
  const cleanUrl = resolveMediaUrl(imageUrl)
  if (!cleanUrl || typeof window === 'undefined' || typeof document === 'undefined') {
    return null
  }
  if (cleanUrl.startsWith('data:')) {
    return cleanUrl
  }

  let objectUrl: string | null = null
  try {
    let sourceForCanvas = cleanUrl
    const blob = await fetchMediaBlob(cleanUrl)
    if (blob) {
      if (typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
        objectUrl = URL.createObjectURL(blob)
        sourceForCanvas = objectUrl
      } else {
        const directData = await readBlobAsDataUrl(blob)
        if (directData) return directData
      }
    }

    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image()
      if (!sourceForCanvas.startsWith('blob:') && !sourceForCanvas.startsWith('data:')) {
        el.crossOrigin = 'anonymous'
      }
      const timer = window.setTimeout(() => reject(new Error('timeout')), 8000)
      el.onload = () => {
        window.clearTimeout(timer)
        resolve(el)
      }
      el.onerror = () => {
        window.clearTimeout(timer)
        reject(new Error('load error'))
      }
      el.src = sourceForCanvas
    })

    if (typeof img.decode === 'function') {
      await img.decode().catch(() => undefined)
    }

    const w = Math.max(1, img.naturalWidth || img.width || 96)
    const h = Math.max(1, img.naturalHeight || img.height || 96)
    const canvas = document.createElement('canvas')
    canvas.width = w
    canvas.height = h
    const ctx = canvas.getContext('2d')
    if (!ctx) {
      return blob ? readBlobAsDataUrl(blob) : null
    }
    ctx.drawImage(img, 0, 0, w, h)
    return canvas.toDataURL('image/png')
  } catch {
    return null
  } finally {
    if (objectUrl && typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') {
      URL.revokeObjectURL(objectUrl)
    }
  }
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

export const DEFAULT_UNIVERSAL_RECEIPT_FOOTER = 'Terima kasih atas kepercayaan Anda.'

const LEGACY_FISH_DOA_REGEXES = [
  /garansi\s+ikan\s*(?:\(\s*doa\s*\))?\s*berlaku\s+sesuai\s+kesepakatan(?:\s+saat\s+pengiriman)?[.!]?/gi,
  /garansi\s*(?:\(\s*doa\s*\))?\s*berlaku\s+sesuai\s+kesepakatan(?:\s+saat\s+pengiriman)?[.!]?/gi,
  /garansi\s+ikan\b[^.\n]*[.!]?/gi,
  /semoga\s+(?:ikan\s+)?koi\s+(?:selalu\s+)?sehat\s*(?:&|dan)\s*membawa\s+berkah[.!]?/gi,
]

export function sanitizeUniversalFooterNote(
  note?: string | null,
  fallback = DEFAULT_UNIVERSAL_RECEIPT_FOOTER,
): string {
  let clean = (note || '').trim()
  if (!clean) return fallback
  for (const pat of LEGACY_FISH_DOA_REGEXES) {
    clean = clean.replace(pat, ' ')
  }
  clean = clean.replace(/\s+/g, ' ').trim()
  if (!clean || /^terima\s+kasih[.!]?$/i.test(clean)) {
    return fallback
  }
  return clean
}

export function resolveEffectiveSigner(sources: {
  docSigner?: SignerInfoDto | null
  user?: UserProfile | null
  fallbackName?: string | null
}): SignerInfoDto {
  const doc = sources.docSigner
  if (doc && (doc.signature_url || doc.signer_name || doc.qr_verify_url || doc.qr_token)) {
    const resolvedSigUrl = doc.signature_url || sources.user?.owner_signature_url || null
    const inferredMissing =
      typeof doc.missing_signature === 'boolean' ? doc.missing_signature : !resolvedSigUrl
    const inferredStatus =
      doc.signature_status ??
      (inferredMissing ? 'missing_signature' : doc.is_fallback_owner ? 'fallback_owner' : 'ready')
    return {
      signature_url: resolvedSigUrl,
      signer_name:
        doc.signer_name ||
        sources.user?.owner_signer_name ||
        sources.fallbackName ||
        'Pemilik / Owner',
      signer_role_label: doc.signer_role_label || 'Pemilik / Owner',
      signer_user_public_id: doc.signer_user_public_id || null,
      is_fallback_owner: Boolean(doc.is_fallback_owner),
      signature_status: inferredStatus,
      missing_signature: inferredMissing,
      qr_token: doc.qr_token ?? null,
      qr_verify_url: doc.qr_verify_url ?? null,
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
      signature_status: 'ready',
      missing_signature: false,
      qr_token: null,
      qr_verify_url: null,
    }
  }

  const ownerSigUrl = u?.owner_signature_url || null
  const missingSig = !ownerSigUrl
  return {
    signature_url: ownerSigUrl,
    signer_name:
      u?.owner_signer_name ||
      u?.tenant?.name ||
      sources.fallbackName ||
      'Pemilik / Owner',
    signer_role_label: 'Pemilik / Owner',
    signer_user_public_id: null,
    is_fallback_owner: true,
    signature_status: missingSig ? 'missing_signature' : 'fallback_owner',
    missing_signature: missingSig,
    qr_token: null,
    qr_verify_url: null,
  }
}
