import { readAndroidSavedLoginProfiles, writeAndroidSavedLoginProfiles } from './androidBridge'

/**
 * Riwayat profil akun yang pernah berhasil masuk di perangkat ini (web & Android).
 * Hanya menyimpan data tampilan (nama, kontak, foto). TIDAK PERNAH menyimpan PIN / token.
 */
export interface SavedLoginProfile {
  identifier: string
  full_name: string
  contact: string
  avatar_url: string | null
  role: string
  last_login_at: string
}

export const SAVED_LOGIN_PROFILES_STORAGE_KEY = 'niatra_saved_login_profiles'
export const MAX_SAVED_LOGIN_PROFILES = 5

function normalizeIdentifier(value: string): string {
  return value.trim().toLowerCase()
}

function sanitizeProfile(raw: unknown): SavedLoginProfile | null {
  if (!raw || typeof raw !== 'object') return null
  const item = raw as Record<string, unknown>
  const identifier = typeof item.identifier === 'string' ? item.identifier.trim() : ''
  if (identifier.length < 3) return null
  const fullName = typeof item.full_name === 'string' ? item.full_name.trim() : ''
  const contact = typeof item.contact === 'string' ? item.contact.trim() : ''
  const avatar =
    typeof item.avatar_url === 'string' && item.avatar_url.trim() ? item.avatar_url.trim() : null
  return {
    identifier: identifier.slice(0, 160),
    full_name: (fullName || identifier).slice(0, 120),
    contact: (contact || identifier).slice(0, 160),
    avatar_url: avatar ? avatar.slice(0, 500) : null,
    role: typeof item.role === 'string' ? item.role.slice(0, 40) : '',
    last_login_at:
      typeof item.last_login_at === 'string' && item.last_login_at
        ? item.last_login_at
        : new Date(0).toISOString(),
  }
}

function parseProfiles(rawJson: string | null | undefined): SavedLoginProfile[] {
  if (!rawJson) return []
  try {
    const parsed: unknown = JSON.parse(rawJson)
    if (!Array.isArray(parsed)) return []
    const list: SavedLoginProfile[] = []
    for (const entry of parsed) {
      const clean = sanitizeProfile(entry)
      if (clean) list.push(clean)
    }
    return list
  } catch {
    return []
  }
}

function sortAndLimit(list: SavedLoginProfile[]): SavedLoginProfile[] {
  const seen = new Set<string>()
  const unique: SavedLoginProfile[] = []
  const sorted = [...list].sort((a, b) => b.last_login_at.localeCompare(a.last_login_at))
  for (const item of sorted) {
    const key = normalizeIdentifier(item.identifier)
    if (seen.has(key)) continue
    seen.add(key)
    unique.push(item)
  }
  return unique.slice(0, MAX_SAVED_LOGIN_PROFILES)
}

function persist(list: SavedLoginProfile[]): void {
  const json = JSON.stringify(list)
  try {
    localStorage.setItem(SAVED_LOGIN_PROFILES_STORAGE_KEY, json)
  } catch {
    // Abaikan batasan storage
  }
  writeAndroidSavedLoginProfiles(json)
}

/** Baca profil tersimpan dari web (localStorage) digabung penyimpanan lokal Android (jika ada). */
export function readSavedLoginProfiles(): SavedLoginProfile[] {
  let webList: SavedLoginProfile[] = []
  try {
    webList = parseProfiles(localStorage.getItem(SAVED_LOGIN_PROFILES_STORAGE_KEY))
  } catch {
    webList = []
  }
  const androidList = parseProfiles(readAndroidSavedLoginProfiles())
  return sortAndLimit([...webList, ...androidList])
}

export interface SaveLoginProfileInput {
  identifier: string
  full_name?: string | null
  email?: string | null
  phone?: string | null
  avatar_url?: string | null
  role?: string | null
}

/** Simpan / perbarui profil akun setelah berhasil masuk (tanpa PIN). */
export function saveLoginProfile(input: SaveLoginProfileInput): SavedLoginProfile[] {
  const identifier = input.identifier.trim()
  if (identifier.length < 3) return readSavedLoginProfiles()
  const contact = (input.phone || input.email || identifier).trim()
  const entry = sanitizeProfile({
    identifier,
    full_name: input.full_name || identifier,
    contact,
    avatar_url: input.avatar_url || null,
    role: input.role || '',
    last_login_at: new Date().toISOString(),
  })
  if (!entry) return readSavedLoginProfiles()
  const key = normalizeIdentifier(identifier)
  const others = readSavedLoginProfiles().filter((p) => normalizeIdentifier(p.identifier) !== key)
  const next = sortAndLimit([entry, ...others])
  persist(next)
  return next
}

/** Hapus satu profil dari perangkat ini. */
export function removeSavedLoginProfile(identifier: string): SavedLoginProfile[] {
  const key = normalizeIdentifier(identifier)
  const next = readSavedLoginProfiles().filter((p) => normalizeIdentifier(p.identifier) !== key)
  persist(next)
  return next
}

/** Hapus seluruh riwayat profil di perangkat ini. */
export function clearSavedLoginProfiles(): void {
  persist([])
}
