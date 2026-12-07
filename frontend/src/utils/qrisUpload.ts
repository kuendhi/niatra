import { ApiError, apiRequest } from '../services/api'
import type { PosSettings } from '../types/niatra'

const MAX_RAW_QRIS_BYTES = 20 * 1024 * 1024 // 20 MB
const MAX_TARGET_CLIENT_BYTES = 190 * 1024 // <= 190 KB agar lolos < 200 KB & tetap tajam
const MAX_QRIS_SIDE_PX = 1080
const MAX_FALLBACK_DATA_URL_CHARS = 1_900_000

interface MaterializeResult {
  blob: Blob | null
  zeroByte: boolean
  readDenied: boolean
}

function inferImageMimeFromBytes(bytes: Uint8Array, fallbackType: string): string {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return 'image/jpeg'
  }
  if (
    bytes.length >= 4 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47
  ) {
    return 'image/png'
  }
  if (
    bytes.length >= 12 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return 'image/webp'
  }
  if (bytes.length >= 2 && bytes[0] === 0x42 && bytes[1] === 0x4d) {
    return 'image/bmp'
  }
  if (bytes.length >= 3 && bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46) {
    return 'image/gif'
  }
  return fallbackType && fallbackType.startsWith('image/') ? fallbackType : 'image/jpeg'
}

function wrapBufferAsImageBlob(buf: ArrayBuffer, fallbackType: string): Blob {
  const head = new Uint8Array(buf.slice(0, 16))
  const mime = inferImageMimeFromBytes(head, fallbackType)
  return new Blob([buf], { type: mime })
}

async function readViaFileReaderArrayBuffer(target: Blob): Promise<ArrayBuffer> {
  return await new Promise<ArrayBuffer>((resolve, reject) => {
    try {
      const reader = new FileReader()
      reader.onload = () => {
        if (reader.result instanceof ArrayBuffer) {
          resolve(reader.result)
          return
        }
        reject(new Error('FileReader tidak mengembalikan ArrayBuffer'))
      }
      reader.onerror = () => reject(reader.error || new Error('FileReader error'))
      reader.readAsArrayBuffer(target)
    } catch (err) {
      reject(err)
    }
  })
}

async function tryMaterializeBlob(file: File): Promise<MaterializeResult> {
  let sawEmptyBuffer = false
  const candidates: Array<() => Promise<ArrayBuffer>> = []

  if (typeof file.arrayBuffer === 'function') {
    candidates.push(() => file.arrayBuffer())
  }
  candidates.push(() => readViaFileReaderArrayBuffer(file))
  if (typeof file.slice === 'function') {
    candidates.push(async () => {
      const sliced = file.slice(0, file.size > 0 ? file.size : MAX_RAW_QRIS_BYTES, file.type)
      if (typeof sliced.arrayBuffer === 'function') {
        return await sliced.arrayBuffer()
      }
      return await readViaFileReaderArrayBuffer(sliced)
    })
  }
  if (typeof Response === 'function') {
    candidates.push(() => new Response(file).arrayBuffer())
  }

  for (const readAttempt of candidates) {
    try {
      const buf = await readAttempt()
      if (buf.byteLength > 0) {
        return {
          blob: wrapBufferAsImageBlob(buf, file.type || ''),
          zeroByte: false,
          readDenied: false,
        }
      }
      sawEmptyBuffer = true
    } catch {
      // Lanjut metode pembacaan berikutnya agar akses content:// Android tetap punya fallback
    }
  }

  return {
    blob: null,
    zeroByte: sawEmptyBuffer && file.size === 0,
    readDenied: !sawEmptyBuffer,
  }
}

function readBlobAsDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    try {
      const reader = new FileReader()
      reader.onload = () => {
        const result = String(reader.result || '')
        if (!result) {
          reject(new Error('Data gambar kosong'))
          return
        }
        resolve(result)
      }
      reader.onerror = () => reject(reader.error || new Error('Gagal membaca data gambar QRIS.'))
      reader.readAsDataURL(blob)
    } catch (err) {
      reject(err)
    }
  })
}

async function decodeImageFromBlob(blob: Blob): Promise<{
  width: number
  height: number
  draw: (ctx: CanvasRenderingContext2D, dw: number, dh: number) => void
  cleanup: () => void
}> {
  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(blob)
      return {
        width: bitmap.width,
        height: bitmap.height,
        draw: (ctx, dw, dh) => ctx.drawImage(bitmap, 0, 0, dw, dh),
        cleanup: () => bitmap.close(),
      }
    } catch {
      // Lanjut fallback HTMLImageElement via objectURL / dataURL
    }
  }

  const objectUrl = URL.createObjectURL(blob)
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image()
      el.onload = () => resolve(el)
      el.onerror = () => reject(new Error('objectURL decode gagal'))
      el.src = objectUrl
    })
    return {
      width: img.naturalWidth || img.width,
      height: img.naturalHeight || img.height,
      draw: (ctx, dw, dh) => ctx.drawImage(img, 0, 0, dw, dh),
      cleanup: () => URL.revokeObjectURL(objectUrl),
    }
  } catch {
    URL.revokeObjectURL(objectUrl)
    const dataUrl = await readBlobAsDataUrl(blob)
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image()
      el.onload = () => resolve(el)
      el.onerror = () => reject(new Error('Gambar QRIS tidak dapat dibuka oleh perangkat.'))
      el.src = dataUrl
    })
    return {
      width: img.naturalWidth || img.width,
      height: img.naturalHeight || img.height,
      draw: (ctx, dw, dh) => ctx.drawImage(img, 0, 0, dw, dh),
      cleanup: () => {},
    }
  }
}

function canvasToBlob(
  canvas: HTMLCanvasElement,
  mimeType: string,
  quality: number,
): Promise<Blob | null> {
  return new Promise((resolve) => {
    try {
      canvas.toBlob((b) => resolve(b), mimeType, quality)
    } catch {
      resolve(null)
    }
  })
}

async function compressQrisInMemory(
  rawBlob: Blob,
): Promise<{ uploadFile: File; fallbackDataUrl: string } | null> {
  let source: Awaited<ReturnType<typeof decodeImageFromBlob>> | null = null
  try {
    source = await decodeImageFromBlob(rawBlob)
    const maxDim = Math.max(source.width, source.height, 1)
    const baseScale = Math.min(1, MAX_QRIS_SIDE_PX / maxDim)
    let targetW = Math.max(1, Math.round(source.width * baseScale))
    let targetH = Math.max(1, Math.round(source.height * baseScale))

    const canvas = document.createElement('canvas')
    const ctx = canvas.getContext('2d')
    if (!ctx) return null

    const mimes: Array<{ mime: string; ext: string }> = [
      { mime: 'image/webp', ext: 'webp' },
      { mime: 'image/jpeg', ext: 'jpg' },
      { mime: 'image/png', ext: 'png' },
    ]
    const qualities = [0.9, 0.82, 0.72, 0.62, 0.5]

    for (let step = 0; step < 5; step += 1) {
      canvas.width = targetW
      canvas.height = targetH
      // Latar putih memastikan QR transparan tetap tajam terbaca scanner
      ctx.fillStyle = '#FFFFFF'
      ctx.fillRect(0, 0, targetW, targetH)
      source.draw(ctx, targetW, targetH)

      for (const fmt of mimes) {
        const qList = fmt.mime === 'image/png' ? [1] : qualities
        for (const q of qList) {
          const outBlob = await canvasToBlob(canvas, fmt.mime, q)
          if (outBlob && outBlob.size > 0 && outBlob.size <= MAX_TARGET_CLIENT_BYTES) {
            const normalizedFile = new File([outBlob], `qris-outlet.${fmt.ext}`, {
              type: fmt.mime,
            })
            let fallbackDataUrl = ''
            try {
              fallbackDataUrl = await readBlobAsDataUrl(outBlob)
            } catch {
              fallbackDataUrl = canvas.toDataURL(fmt.mime === 'image/webp' ? 'image/jpeg' : fmt.mime, q)
            }
            return { uploadFile: normalizedFile, fallbackDataUrl }
          }
        }
      }

      targetW = Math.max(320, Math.round(targetW * 0.78))
      targetH = Math.max(320, Math.round(targetH * 0.78))
    }

    return null
  } catch {
    return null
  } finally {
    source?.cleanup()
  }
}

function appendCacheBuster(url: string | null | undefined): string | null {
  if (!url) return null
  return `${url}${url.includes('?') ? '&' : '?'}t=${Date.now()}`
}

async function uploadQrisViaMultipart(fileToSend: Blob, filename: string): Promise<PosSettings> {
  const formData = new FormData()
  formData.append('file', fileToSend, filename)
  const updated = await apiRequest<PosSettings>('/v1/settings/qris', {
    method: 'POST',
    body: formData,
  })
  return {
    ...updated,
    qris_image_url: appendCacheBuster(updated.qris_image_url),
  }
}

export async function uploadQrisImageWithMitigation(file: File): Promise<PosSettings> {
  if (!file) {
    throw new Error('Pilih file gambar QRIS terlebih dahulu.')
  }
  if (file.size > MAX_RAW_QRIS_BYTES) {
    throw new Error(
      'Ukuran gambar QRIS terlalu besar (maksimal 20 MB). Gunakan screenshot QRIS yang lebih ringkas.',
    )
  }

  // 1. Coba baca file ke memori secara non-blocking (bila Android WebView menolak JS FileReader, tetap lanjut fallback lain)
  const materialized = await tryMaterializeBlob(file)
  if (materialized.zeroByte) {
    throw new Error(
      'File gambar QRIS kosong (0 byte). Pastikan gambar tersimpan di memori/galeri HP lalu pilih ulang.',
    )
  }

  const workingBlob: Blob = materialized.blob ?? file

  // 2. Normalisasi & kompresi tajam di sisi klien via <canvas>
  const prepared = await compressQrisInMemory(workingBlob)
  const safeFilename = (file.name || '').trim() || 'qris-outlet.jpg'

  // 3. Coba unggah multipart (utamakan hasil kompresi in-memory; jika gagal baca JS tetap kirim File asli ke stack native WebView)
  try {
    if (prepared) {
      return await uploadQrisViaMultipart(prepared.uploadFile, prepared.uploadFile.name)
    }
    if (materialized.blob) {
      return await uploadQrisViaMultipart(materialized.blob, safeFilename)
    }
    return await uploadQrisViaMultipart(file, safeFilename)
  } catch (err) {
    if (err instanceof ApiError && (err.status === 401 || err.status === 403 || err.status === 413)) {
      throw err
    }

    // Jika multipart terkompresi gagal bukan karena server menolak format (mis. jaringan/stream), coba fallback Base64 JSON
    let fallbackDataUrl = prepared?.fallbackDataUrl || ''
    if (!fallbackDataUrl && (materialized.blob?.size ?? file.size) <= 1_400_000) {
      try {
        fallbackDataUrl = await readBlobAsDataUrl(workingBlob)
      } catch {
        fallbackDataUrl = ''
      }
    }

    if (
      fallbackDataUrl &&
      /^data:(?:image\/|application\/octet-stream;base64,)/i.test(fallbackDataUrl) &&
      fallbackDataUrl.length <= MAX_FALLBACK_DATA_URL_CHARS
    ) {
      try {
        const updatedFallback = await apiRequest<PosSettings>('/v1/settings/qris/fallback', {
          method: 'POST',
          body: JSON.stringify({ image_data_url: fallbackDataUrl }),
        })
        return {
          ...updatedFallback,
          qris_image_url: appendCacheBuster(updatedFallback.qris_image_url),
        }
      } catch (fallbackErr) {
        if (fallbackErr instanceof ApiError) {
          throw fallbackErr
        }
      }
    }

    if (err instanceof ApiError) {
      throw err
    }

    if (materialized.readDenied) {
      throw new Error(
        'Perangkat menolak akses gambar. Pastikan gambar sudah ada di memori/galeri HP dan izin foto/penyimpanan aplikasi aktif, lalu pilih ulang gambar.',
      )
    }

    throw new Error(
      'Gagal mengunggah gambar QRIS dari HP. Pastikan gambar tersimpan di memori/galeri HP lalu pilih ulang.',
    )
  }
}
