export const MAX_RAW_PROOF_BYTES = 20 * 1024 * 1024 // 20 MB mentah
export const MAX_CLIENT_PROOF_BYTES = 195 * 1024 // 199.680 bytes (< 200.000 bytes)
const MAX_PROOF_SIDE_PX = 1280

export interface CropRect {
  sx: number
  sy: number
  sw: number
  sh: number
  autoCropped: boolean
}

export interface CompressedProofResult {
  blob: Blob
  fallbackDataUrl: string
  previewUrl: string
  sizeBytes: number
  autoCropped: boolean
}

function inferMimeFromHead(bytes: Uint8Array, fallbackType: string): string {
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

async function readViaFileReaderBuffer(target: Blob): Promise<ArrayBuffer> {
  return await new Promise<ArrayBuffer>((resolve, reject) => {
    try {
      const reader = new FileReader()
      reader.onload = () => {
        if (reader.result instanceof ArrayBuffer) {
          resolve(reader.result)
          return
        }
        reject(new Error('Buffer kosong'))
      }
      reader.onerror = () => reject(reader.error || new Error('FileReader error'))
      reader.readAsArrayBuffer(target)
    } catch (err) {
      reject(err)
    }
  })
}

export async function tryMaterializeImageFile(
  file: File,
): Promise<{ blob: Blob | null; zeroByte: boolean; readDenied: boolean }> {
  let sawEmpty = false
  const attempts: Array<() => Promise<ArrayBuffer>> = []

  if (typeof file.arrayBuffer === 'function') {
    attempts.push(() => file.arrayBuffer())
  }
  attempts.push(() => readViaFileReaderBuffer(file))
  if (typeof file.slice === 'function') {
    attempts.push(async () => {
      const sliced = file.slice(0, file.size > 0 ? file.size : MAX_RAW_PROOF_BYTES, file.type)
      if (typeof sliced.arrayBuffer === 'function') {
        return await sliced.arrayBuffer()
      }
      return await readViaFileReaderBuffer(sliced)
    })
  }
  if (typeof Response === 'function') {
    attempts.push(() => new Response(file).arrayBuffer())
  }

  for (const run of attempts) {
    try {
      const buf = await run()
      if (buf.byteLength > 0) {
        const mime = inferMimeFromHead(new Uint8Array(buf.slice(0, 16)), file.type || '')
        return {
          blob: new Blob([buf], { type: mime }),
          zeroByte: false,
          readDenied: false,
        }
      }
      sawEmpty = true
    } catch {
      // Coba jalur pembacaan berikutnya (aman untuk Android WebView content:// URI)
    }
  }

  return {
    blob: null,
    zeroByte: sawEmpty && file.size === 0,
    readDenied: !sawEmpty,
  }
}

export function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    try {
      const reader = new FileReader()
      reader.onload = () => {
        const result = String(reader.result || '')
        if (!result) {
          reject(new Error('Gagal membaca data gambar.'))
          return
        }
        resolve(result)
      }
      reader.onerror = () => reject(reader.error || new Error('Gagal membaca data gambar.'))
      reader.readAsDataURL(blob)
    } catch (err) {
      reject(err)
    }
  })
}

interface DecodedImageSource {
  width: number
  height: number
  draw: (
    ctx: CanvasRenderingContext2D,
    sx: number,
    sy: number,
    sw: number,
    sh: number,
    dw: number,
    dh: number,
  ) => void
  cleanup: () => void
}

async function decodeImageSource(blob: Blob): Promise<DecodedImageSource> {
  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(blob)
      return {
        width: bitmap.width,
        height: bitmap.height,
        draw: (ctx, sx, sy, sw, sh, dw, dh) =>
          ctx.drawImage(bitmap, sx, sy, sw, sh, 0, 0, dw, dh),
        cleanup: () => bitmap.close(),
      }
    } catch {
      // Fallback HTMLImageElement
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
      draw: (ctx, sx, sy, sw, sh, dw, dh) => ctx.drawImage(img, sx, sy, sw, sh, 0, 0, dw, dh),
      cleanup: () => URL.revokeObjectURL(objectUrl),
    }
  } catch {
    URL.revokeObjectURL(objectUrl)
    const dataUrl = await blobToDataUrl(blob)
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image()
      el.onload = () => resolve(el)
      el.onerror = () => reject(new Error('Gambar tidak dapat dibuka oleh perangkat.'))
      el.src = dataUrl
    })
    return {
      width: img.naturalWidth || img.width,
      height: img.naturalHeight || img.height,
      draw: (ctx, sx, sy, sw, sh, dw, dh) => ctx.drawImage(img, sx, sy, sw, sh, 0, 0, dw, dh),
      cleanup: () => {},
    }
  }
}

/**
 * Auto-crop aman untuk bukti bayar / screenshot: hanya memangkas tepi seragam (status bar / margin polos)
 * dengan bantalan pengaman minimal 4% di setiap sisi sehingga informasi penting tidak terpotong.
 */
function detectSafeDocumentCropRect(source: DecodedImageSource): CropRect {
  const full: CropRect = {
    sx: 0,
    sy: 0,
    sw: source.width,
    sh: source.height,
    autoCropped: false,
  }
  if (source.width < 120 || source.height < 120) {
    return full
  }

  try {
    const maxSample = 240
    const scale = Math.min(1, maxSample / Math.max(source.width, source.height))
    const pw = Math.max(24, Math.round(source.width * scale))
    const ph = Math.max(24, Math.round(source.height * scale))
    const probeCanvas = document.createElement('canvas')
    probeCanvas.width = pw
    probeCanvas.height = ph
    const pctx = probeCanvas.getContext('2d')
    if (!pctx) return full

    pctx.fillStyle = '#FFFFFF'
    pctx.fillRect(0, 0, pw, ph)
    source.draw(pctx, 0, 0, source.width, source.height, pw, ph)
    const pixels = pctx.getImageData(0, 0, pw, ph).data

    const isUniformRow = (y: number): boolean => {
      const baseIdx = y * pw * 4
      const r0 = pixels[baseIdx]
      const g0 = pixels[baseIdx + 1]
      const b0 = pixels[baseIdx + 2]
      let diffCount = 0
      for (let x = 0; x < pw; x += 2) {
        const idx = (y * pw + x) * 4
        const delta =
          Math.abs(pixels[idx] - r0) +
          Math.abs(pixels[idx + 1] - g0) +
          Math.abs(pixels[idx + 2] - b0)
        if (delta > 28) {
          diffCount += 1
          if (diffCount > Math.max(2, Math.floor(pw * 0.03))) {
            return false
          }
        }
      }
      return true
    }

    const isUniformCol = (x: number, yStart: number, yEnd: number): boolean => {
      const baseIdx = (yStart * pw + x) * 4
      const r0 = pixels[baseIdx]
      const g0 = pixels[baseIdx + 1]
      const b0 = pixels[baseIdx + 2]
      let diffCount = 0
      const span = Math.max(1, yEnd - yStart)
      for (let y = yStart; y < yEnd; y += 2) {
        const idx = (y * pw + x) * 4
        const delta =
          Math.abs(pixels[idx] - r0) +
          Math.abs(pixels[idx + 1] - g0) +
          Math.abs(pixels[idx + 2] - b0)
        if (delta > 28) {
          diffCount += 1
          if (diffCount > Math.max(2, Math.floor(span * 0.03))) {
            return false
          }
        }
      }
      return true
    }

    const maxTopTrim = Math.floor(ph * 0.28)
    const maxSideTrim = Math.floor(pw * 0.22)

    let top = 0
    while (top < maxTopTrim && isUniformRow(top)) top += 1

    let bottom = ph - 1
    while (bottom > ph - 1 - maxTopTrim && bottom > top + 20 && isUniformRow(bottom)) {
      bottom -= 1
    }

    let left = 0
    while (left < maxSideTrim && isUniformCol(left, top, bottom + 1)) left += 1

    let right = pw - 1
    while (right > pw - 1 - maxSideTrim && right > left + 20 && isUniformCol(right, top, bottom + 1)) {
      right -= 1
    }

    // Jika hampir tidak ada margin seragam yang perlu dipotong, biarkan utuh
    if (top <= 2 && bottom >= ph - 3 && left <= 2 && right >= pw - 3) {
      return full
    }

    // Tambah bantalan aman 4% agar tepi teks/QR/nominal tetap terjaga penuh
    const padX = Math.max(2, Math.round(pw * 0.04))
    const padY = Math.max(2, Math.round(ph * 0.04))
    const safeLeft = Math.max(0, left - padX)
    const safeTop = Math.max(0, top - padY)
    const safeRight = Math.min(pw - 1, right + padX)
    const safeBottom = Math.min(ph - 1, bottom + padY)

    const sx = Math.max(0, Math.floor((safeLeft / pw) * source.width))
    const sy = Math.max(0, Math.floor((safeTop / ph) * source.height))
    const ex = Math.min(source.width, Math.ceil(((safeRight + 1) / pw) * source.width))
    const ey = Math.min(source.height, Math.ceil(((safeBottom + 1) / ph) * source.height))
    const sw = ex - sx
    const sh = ey - sy

    // Penjaga keras: pastikan minimal 50% area asli tetap dipertahankan
    const areaRatio = (sw * sh) / Math.max(1, source.width * source.height)
    const trimmedSignificant = sw < source.width * 0.96 || sh < source.height * 0.96
    if (!trimmedSignificant || sw < 100 || sh < 100 || areaRatio < 0.5) {
      return full
    }

    return { sx, sy, sw, sh, autoCropped: true }
  } catch {
    return full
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

export async function processAndCompressProofImage(
  file: File,
  options: {
    cropSquare?: boolean
    autoCropMode?: 'smart' | 'none'
  } = {},
): Promise<{
  compressed: CompressedProofResult | null
  zeroByte: boolean
  readDenied: boolean
  workingBlob: Blob
}> {
  const materialized = await tryMaterializeImageFile(file)
  if (materialized.zeroByte) {
    return {
      compressed: null,
      zeroByte: true,
      readDenied: false,
      workingBlob: file,
    }
  }

  const workingBlob: Blob = materialized.blob ?? file
  let source: DecodedImageSource | null = null

  try {
    source = await decodeImageSource(workingBlob)
    let sx = 0
    let sy = 0
    let sw = source.width
    let sh = source.height
    let autoCropped = false

    if (options.cropSquare && sw !== sh) {
      const side = Math.min(sw, sh)
      sx = Math.floor((sw - side) / 2)
      sy = Math.floor((sh - side) / 2)
      sw = side
      sh = side
      autoCropped = true
    } else if ((options.autoCropMode ?? 'smart') === 'smart') {
      const smartRect = detectSafeDocumentCropRect(source)
      sx = smartRect.sx
      sy = smartRect.sy
      sw = smartRect.sw
      sh = smartRect.sh
      autoCropped = smartRect.autoCropped
    }

    const baseScale = Math.min(1, MAX_PROOF_SIDE_PX / Math.max(sw, sh, 1))
    let targetW = Math.max(1, Math.round(sw * baseScale))
    let targetH = Math.max(1, Math.round(sh * baseScale))

    const canvas = document.createElement('canvas')
    const ctx = canvas.getContext('2d')
    if (!ctx) {
      return {
        compressed: null,
        zeroByte: false,
        readDenied: materialized.readDenied,
        workingBlob,
      }
    }

    const mimes = ['image/webp', 'image/jpeg']
    const qualities = [0.84, 0.74, 0.64, 0.54, 0.44, 0.34]

    for (let scaleStep = 0; scaleStep < 6; scaleStep += 1) {
      canvas.width = targetW
      canvas.height = targetH
      ctx.fillStyle = '#FFFFFF'
      ctx.fillRect(0, 0, targetW, targetH)
      source.draw(ctx, sx, sy, sw, sh, targetW, targetH)

      for (const mime of mimes) {
        for (const q of qualities) {
          const outBlob = await canvasToBlob(canvas, mime, q)
          if (outBlob && outBlob.size > 0 && outBlob.size <= MAX_CLIENT_PROOF_BYTES) {
            let fallbackDataUrl = ''
            try {
              fallbackDataUrl = await blobToDataUrl(outBlob)
            } catch {
              fallbackDataUrl = canvas.toDataURL('image/jpeg', q)
            }
            const previewUrl = URL.createObjectURL(outBlob)
            return {
              compressed: {
                blob: outBlob,
                fallbackDataUrl,
                previewUrl,
                sizeBytes: outBlob.size,
                autoCropped,
              },
              zeroByte: false,
              readDenied: false,
              workingBlob,
            }
          }
        }
      }

      targetW = Math.max(240, Math.round(targetW * 0.78))
      targetH = Math.max(240, Math.round(targetH * 0.78))
    }

    return {
      compressed: null,
      zeroByte: false,
      readDenied: false,
      workingBlob,
    }
  } catch {
    return {
      compressed: null,
      zeroByte: false,
      readDenied: materialized.readDenied,
      workingBlob,
    }
  } finally {
    source?.cleanup()
  }
}
