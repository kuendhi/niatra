import { isAndroidHybridApp, syncAndroidBiometricPolicy } from './androidBridge'

const FINGERPRINT_PREF_STORAGE_KEY = 'niatra_fingerprint_login_pref_v1'
export const FINGERPRINT_PREF_EVENT = 'niatra-fingerprint-pref-changed'

interface FingerprintPrefStore {
  default_enabled?: boolean
  by_identifier: Record<string, boolean>
}

function normalizeIdentifierKeys(
  rawIdentifiers?: Array<string | null | undefined> | string | null,
): string[] {
  const list = Array.isArray(rawIdentifiers)
    ? rawIdentifiers
    : rawIdentifiers
      ? [rawIdentifiers]
      : []
  const keys = new Set<string>()
  for (const item of list) {
    const clean = (item || '').trim().toLowerCase()
    if (clean.length < 3) continue
    keys.add(clean)
    if (!clean.includes('@')) {
      const digits = clean.replace(/[^0-9]/g, '')
      if (digits.length >= 9) {
        if (digits.startsWith('62')) {
          keys.add(`0${digits.slice(2)}`)
        } else if (digits.startsWith('0')) {
          keys.add(`62${digits.slice(1)}`)
        }
        keys.add(digits)
      }
    }
  }
  return Array.from(keys)
}

function readStore(): FingerprintPrefStore {
  try {
    const raw = localStorage.getItem(FINGERPRINT_PREF_STORAGE_KEY)
    if (!raw) return { by_identifier: {} }
    const parsed = JSON.parse(raw) as Partial<FingerprintPrefStore>
    return {
      default_enabled:
        typeof parsed.default_enabled === 'boolean' ? parsed.default_enabled : undefined,
      by_identifier:
        parsed.by_identifier && typeof parsed.by_identifier === 'object'
          ? parsed.by_identifier
          : {},
    }
  } catch {
    return { by_identifier: {} }
  }
}

function writeStore(store: FingerprintPrefStore): void {
  try {
    localStorage.setItem(FINGERPRINT_PREF_STORAGE_KEY, JSON.stringify(store))
  } catch {
    // Abaikan batasan storage
  }
}

/**
 * Baca status aktif/nonaktif login fingerprint dari preferensi Akun & Keamanan Login.
 * Hanya menyimpan flag boolean non-sensitif (tidak pernah menyimpan PIN atau token).
 */
export function readFingerprintLoginEnabled(
  identifiers?: Array<string | null | undefined> | string | null,
  serverBiometricEnabled?: boolean | null,
): boolean {
  const store = readStore()
  const keys = normalizeIdentifierKeys(identifiers)
  for (const key of keys) {
    if (typeof store.by_identifier[key] === 'boolean') {
      return store.by_identifier[key]
    }
  }
  if (typeof serverBiometricEnabled === 'boolean') {
    return serverBiometricEnabled
  }
  if (keys.length === 0 && typeof store.default_enabled === 'boolean') {
    return store.default_enabled
  }
  return Boolean(store.default_enabled)
}

/** Simpan preferensi aktif/nonaktif login fingerprint & sinkronkan ke bridge Android jika ada. */
export function writeFingerprintLoginEnabled(
  enabled: boolean,
  identifiers?: Array<string | null | undefined> | string | null,
): void {
  const store = readStore()
  const keys = normalizeIdentifierKeys(identifiers)
  store.default_enabled = Boolean(enabled)
  for (const key of keys) {
    store.by_identifier[key] = Boolean(enabled)
  }
  writeStore(store)

  if (isAndroidHybridApp()) {
    const rawList = Array.isArray(identifiers)
      ? identifiers
      : identifiers
        ? [identifiers]
        : []
    const synced = new Set<string>()
    for (const raw of rawList) {
      const clean = (raw || '').trim()
      if (clean.length >= 3 && !synced.has(clean.toLowerCase())) {
        synced.add(clean.toLowerCase())
        syncAndroidBiometricPolicy(clean, Boolean(enabled))
      }
    }
  }

  if (typeof window !== 'undefined') {
    window.dispatchEvent(
      new CustomEvent(FINGERPRINT_PREF_EVENT, {
        detail: { enabled: Boolean(enabled), keys },
      }),
    )
  }
}
