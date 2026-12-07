import { ApiError, apiRequest } from '../services/api'
import type { PosSettings } from '../types/niatra'

const MAX_RAW_QRIS_BYTES = 20 * 1024 * 1024 // 20 MB
const MAX_TARGET_CLIENT_BYTES = 190 * 1024 // <= 190 KB agar lolos < 200 KB & tetap tajam
const MAX_QRIS_SIDE_PX = 1080
const MAX_FALLBACK_DATA_URL_CHARS = 1_900_000

async function materializeFileBlob(file: File): Promise<Blob> {
  if (typeof file.arrayBuffer === 'function') {
    try {
      const buf = await file.arrayBuffer()
      if (buf.byteLength > 0) {
        return new Blob([buf], { type: file.type || 'image/png' })
      }
    } catch {
      // Lanjut fallback FileReader (sering terjadi pada content:// URI Android tertentu)
    }
  }

  return await new Promise<Blob>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => {
      const res = reader.result
      if (res instanceof ArrayBuffer && res.byteLength > 0) {
        resolve(new Blob([res], { type: file.type || 'image/png' }))
        return
      }
      reject(
        new Error(
          'File gambar gagal dibaca dari galeri HP. Coba unduh/simpan ulang gambar QRIS lalu unggah lagi.',
        ),
      )
    }
    reader.onerror = () =>
      reject(
        new Error(
          'Perangkat menolak akses baca file gambar. Pastikan foto QRIS sudah tersimpan di memori HP.',
        ),
      )
    reader.readAsArrayBuffer(file)
  })
}

function readBlobAsDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result || ''))
    reader.onerror = () => reject(new Error('Gagal membaca data gambar QRIS.'))
    reader.readAsDataURL(blob)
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
      // Fallback ke HTMLImageElement via objectURL / dataURL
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
    canvas.toBlob((b) => resolve(b), mimeType, quality)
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
    ]
    const qualities = [0.9, 0.82, 0.72, 0.62, 0.5]

    for (let step = 0; step < 5; step += 1) {
      canvas.width = targetW
      canvas.height = targetH
      // Latar putih memastikan QR transparan tidak menjadi hitam saat scan
      ctx.fillStyle = '#FFFFFF'
      ctx.fillRect(0, 0, targetW, targetH)
      source.draw(ctx, targetW, targetH)

      for (const fmt of mimes) {
        for (const q of qualities) {
          const outBlob = await canvasToBlob(canvas, fmt.mime, q)
          if (outBlob && outBlob.size > 0 && outBlob.size <= MAX_TARGET_CLIENT_BYTES) {
            const normalizedFile = new File([outBlob], `qris-outlet.${fmt.ext}`, {
              type: fmt.mime,
            })
            const fallbackDataUrl = await readBlobAsDataUrl(outBlob)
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

export async function uploadQrisImageWithMitigation(file: File): Promise<PosSettings> {
  if (!file) {
    throw new Error('Pilih file gambar QRIS terlebih dahulu.')
  }
  if (file.size > MAX_RAW_QRIS_BYTES) {
    throw new Error('Ukuran gambar QRIS terlalu besar (maksimal 20 MB). Gunakan screenshot QRIS yang lebih ringkas.')
  }

  // 1. Materialisasi penuh file dari content:// URI / Galeri HP ke memori agar stream multipart tidak putus di Android WebView
  const safeBlob = await materializeFileBlob(file)
  if (safeBlob.size <= 0) {
    throw new Error('File gambar QRIS kosong (0 byte). Pastikan foto tersimpan di memori HP lalu pilih ulang.')
  }

  // 2. Normalisasi & kompresi tajam di sisi klien
  const prepared = await compressQrisInMemory(safeBlob)
  const fileToSend =
    prepared?.uploadFile ??
    new File([safeBlob], file.name || 'qris-outlet.jpg', {
      type: safeBlob.type || 'image/jpeg',
    })

  // 3. Coba unggah multipart utama
  try {
    const formData = new FormData()
    formData.append('file', fileToSend)
    const updated = await apiRequest<PosSettings>('/v1/settings/qris', {
      method: 'POST',
      body: formData,
    })
    return {
      ...updated,
      qris_image_url: appendCacheBuster(updated.qris_image_url),
    }
  } catch (err) {
    // Jika error auth/izin jelas (401/403), jangan sembunyikan pesan akses
    if (err instanceof ApiError && (err.status === 401 || err.status === 403)) {
      throw err
    }

    // 4. Mitigasi otomatis via endpoint base64 JSON saat WebView Android gagal membaca stream multipart/FormData
    let fallbackDataUrl = prepared?.fallbackDataUrl || ''
    if (!fallbackDataUrl && safeBlob.size <= 1_400_000) {
      try {
        fallbackDataUrl = await readBlobAsDataUrl(safeBlob)
      } catch {
        fallbackDataUrl = ''
      }
    }

    if (
      fallbackDataUrl &&
      fallbackDataUrl.startsWith('data:image/') &&
      fallbackDataUrl.length <= MAX_FALLBACK_DATA_URL_CHARS
    ) {
      const updatedFallback = await apiRequest<PosSettings>('/v1/settings/qris/fallback', {
        method: 'POST',
        body: JSON.stringify({ image_data_url: fallbackDataUrl }),
      })
      return {
        ...updatedFallback,
        qris_image_url: appendCacheBuster(updatedFallback.qris_image_url),
      }
    }

    if (err instanceof ApiError) {
      throw err
    }
    throw new Error(
      'Gagal mengunggah gambar QRIS dari HP. Coba ambil ulang screenshot QRIS dari galeri lalu unggah kembali.',
    )
  }
}
