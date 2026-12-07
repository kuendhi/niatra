const IDB_NAME = 'niatra_local_proofs'
const IDB_VERSION = 1
const IDB_STORE = 'proofs'
const LS_FALLBACK_KEY = 'niatra_local_proof_drafts_v1'
const MAX_LOCAL_PROOFS = 10
const MAX_LOCAL_AGE_MS = 7 * 24 * 60 * 60 * 1000 // 7 hari

export interface LocalProofRecord {
  id: string
  filename: string
  sizeBytes: number
  dataUrl: string
  createdAt: number
}

export interface SaveLocalProofResult {
  draftId: string
  storedLocally: boolean
  storeKind: 'indexeddb' | 'localstorage' | 'memory'
}

const memoryProofStore = new Map<string, LocalProofRecord>()

function buildDraftId(): string {
  return `proof-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
}

function isFreshRecord(rec: LocalProofRecord, now: number): boolean {
  return Boolean(
    rec &&
      typeof rec.id === 'string' &&
      typeof rec.dataUrl === 'string' &&
      now - (rec.createdAt || 0) <= MAX_LOCAL_AGE_MS,
  )
}

function readLsDrafts(): LocalProofRecord[] {
  try {
    const raw = window.localStorage.getItem(LS_FALLBACK_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed) ? (parsed as LocalProofRecord[]) : []
  } catch {
    return []
  }
}

function writeLsDrafts(records: LocalProofRecord[]): boolean {
  try {
    window.localStorage.setItem(LS_FALLBACK_KEY, JSON.stringify(records))
    return true
  } catch {
    return false
  }
}

function openProofDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof window === 'undefined' || !('indexedDB' in window)) {
      reject(new Error('IndexedDB tidak tersedia'))
      return
    }
    try {
      const req = window.indexedDB.open(IDB_NAME, IDB_VERSION)
      req.onupgradeneeded = () => {
        const db = req.result
        if (!db.objectStoreNames.contains(IDB_STORE)) {
          db.createObjectStore(IDB_STORE, { keyPath: 'id' })
        }
      }
      req.onsuccess = () => resolve(req.result)
      req.onerror = () => reject(req.error || new Error('Gagal membuka penyimpanan lokal'))
    } catch (err) {
      reject(err)
    }
  })
}

async function saveAndPruneIndexedDb(record: LocalProofRecord): Promise<void> {
  const db = await openProofDb()
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, 'readwrite')
      const store = tx.objectStore(IDB_STORE)
      const getAllReq = store.getAll()
      getAllReq.onsuccess = () => {
        const now = Date.now()
        const existing = Array.isArray(getAllReq.result)
          ? (getAllReq.result as LocalProofRecord[])
          : []
        const merged = [
          record,
          ...existing.filter((item) => item.id !== record.id && isFreshRecord(item, now)),
        ].sort((a, b) => b.createdAt - a.createdAt)

        const keepIds = new Set(merged.slice(0, MAX_LOCAL_PROOFS).map((item) => item.id))
        for (const item of existing) {
          if (!keepIds.has(item.id)) {
            store.delete(item.id)
          }
        }
        store.put(record)
      }
      tx.oncomplete = () => resolve()
      tx.onerror = () => reject(tx.error || new Error('Gagal menyimpan salinan bukti ke perangkat'))
    })
  } finally {
    db.close()
  }
}

async function deleteFromIndexedDb(draftId: string): Promise<void> {
  const db = await openProofDb()
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, 'readwrite')
      tx.objectStore(IDB_STORE).delete(draftId)
      tx.oncomplete = () => resolve()
      tx.onerror = () => reject(tx.error || new Error('Gagal menghapus salinan bukti lokal'))
    })
  } finally {
    db.close()
  }
}

export async function saveLocalProofCopy(params: {
  dataUrl: string
  sizeBytes: number
  filename: string
}): Promise<SaveLocalProofResult> {
  const draftId = buildDraftId()
  const record: LocalProofRecord = {
    id: draftId,
    filename: params.filename || 'bukti-bayar.webp',
    sizeBytes: params.sizeBytes,
    dataUrl: params.dataUrl,
    createdAt: Date.now(),
  }

  try {
    await saveAndPruneIndexedDb(record)
    return { draftId, storedLocally: true, storeKind: 'indexeddb' }
  } catch {
    // Fallback localStorage (batasi maks 5 item agar aman terhadap kuota WebView ~5 MB)
    const now = Date.now()
    const existing = readLsDrafts().filter((item) => isFreshRecord(item, now))
    for (let keepCount = Math.min(4, existing.length); keepCount >= 0; keepCount -= 1) {
      const candidateList = [record, ...existing.slice(0, keepCount)]
      if (writeLsDrafts(candidateList)) {
        return { draftId, storedLocally: true, storeKind: 'localstorage' }
      }
    }

    memoryProofStore.set(draftId, record)
    if (memoryProofStore.size > MAX_LOCAL_PROOFS) {
      const oldestKey = memoryProofStore.keys().next().value
      if (oldestKey) memoryProofStore.delete(oldestKey)
    }
    return { draftId, storedLocally: true, storeKind: 'memory' }
  }
}

export async function removeLocalProofCopy(draftId: string | null | undefined): Promise<void> {
  if (!draftId) return
  memoryProofStore.delete(draftId)
  try {
    const existing = readLsDrafts()
    if (existing.some((item) => item.id === draftId)) {
      writeLsDrafts(existing.filter((item) => item.id !== draftId))
    }
  } catch {
    // Abaikan kegagalan localStorage
  }
  try {
    await deleteFromIndexedDb(draftId)
  } catch {
    // Abaikan kegagalan IndexedDB
  }
}
