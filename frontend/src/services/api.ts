const APP_BASE = (import.meta.env.BASE_URL || '/').replace(/\/$/, '')
const API_BASE = (import.meta.env.VITE_API_BASE_URL || `${APP_BASE}/api`).replace(/\/+$/, '')

export function getApiBaseUrl(): string {
  return API_BASE
}
const MUTATING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE'])

let refreshPromise: Promise<boolean> | null = null

export class ApiError extends Error {
  status: number

  constructor(message: string, status: number) {
    super(message)
    this.status = status
  }
}

function getCookie(name: string): string | null {
  const prefix = `${name}=`
  const parts = document.cookie.split(';')
  for (const part of parts) {
    const trimmed = part.trim()
    if (trimmed.startsWith(prefix)) {
      return decodeURIComponent(trimmed.slice(prefix.length))
    }
  }
  return null
}

async function tryRefreshSession(): Promise<boolean> {
  if (refreshPromise) {
    return refreshPromise
  }

  refreshPromise = (async () => {
    try {
      const csrfToken = getCookie('XSRF-TOKEN')
      const headers: Record<string, string> = { Accept: 'application/json' }
      if (csrfToken) {
        headers['X-CSRF-Token'] = csrfToken
      }
      const res = await fetch(`${API_BASE}/auth/refresh`, {
        method: 'POST',
        credentials: 'include',
        headers,
      })
      return res.ok
    } catch {
      return false
    } finally {
      refreshPromise = null
    }
  })()

  return refreshPromise
}

export async function apiRequest<T>(
  path: string,
  options: RequestInit = {},
  allowRefresh = true,
): Promise<T> {
  const method = (options.method || 'GET').toUpperCase()
  const headers = new Headers(options.headers)
  headers.set('Accept', 'application/json')

  if (options.body && !(options.body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json')
  }

  if (MUTATING_METHODS.has(method) && path !== '/auth/login') {
    const csrfToken = getCookie('XSRF-TOKEN')
    if (csrfToken) {
      headers.set('X-CSRF-Token', csrfToken)
    }
  }

  const response = await fetch(`${API_BASE}${path}`, {
    ...options,
    method,
    headers,
    credentials: 'include',
  })

  if (
    response.status === 401 &&
    allowRefresh &&
    path !== '/auth/login' &&
    path !== '/auth/refresh'
  ) {
    const refreshed = await tryRefreshSession()
    if (refreshed) {
      return apiRequest<T>(path, options, false)
    }
  }

  if (!response.ok) {
    let message = `Terjadi kesalahan (${response.status})`
    try {
      const body = (await response.json()) as { detail?: string }
      if (body?.detail) {
        message = body.detail
      }
    } catch {
      // Abaikan jika respons bukan JSON
    }
    throw new ApiError(message, response.status)
  }

  return (await response.json()) as T
}

export async function apiFetchBinaryBlob(
  path: string,
  fallbackFilename: string,
  allowRefresh = true,
): Promise<{ blob: Blob; filename: string; absoluteUrl: string }> {
  const targetUrl = `${API_BASE}${path}`
  const response = await fetch(targetUrl, {
    method: 'GET',
    credentials: 'include',
  })

  if (response.status === 401 && allowRefresh) {
    const refreshed = await tryRefreshSession()
    if (refreshed) {
      return apiFetchBinaryBlob(path, fallbackFilename, false)
    }
  }

  if (!response.ok) {
    let message = `Gagal mengunduh data (${response.status})`
    try {
      const body = (await response.json()) as { detail?: string }
      if (body?.detail) {
        message = body.detail
      }
    } catch {
      // Abaikan jika bukan JSON
    }
    throw new ApiError(message, response.status)
  }

  const disposition = response.headers.get('Content-Disposition') || ''
  const match = disposition.match(/filename="?([^"]+)"?/i)
  const filename = match?.[1] || fallbackFilename
  const blob = await response.blob()
  const absoluteUrl =
    targetUrl.startsWith('http://') || targetUrl.startsWith('https://')
      ? targetUrl
      : `${window.location.origin}${targetUrl.startsWith('/') ? '' : '/'}${targetUrl}`
  return { blob, filename, absoluteUrl }
}

export async function apiDownloadBlob(
  path: string,
  fallbackFilename: string,
  allowRefresh = true,
): Promise<string> {
  const { blob, filename } = await apiFetchBinaryBlob(path, fallbackFilename, allowRefresh)
  const objectUrl = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = objectUrl
  anchor.download = filename
  document.body.appendChild(anchor)
  anchor.click()
  anchor.remove()
  setTimeout(() => URL.revokeObjectURL(objectUrl), 1500)
  return filename
}
