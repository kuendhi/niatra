import { useEffect, useRef, useState, type ChangeEvent } from 'react'
import { ApiError } from '../services/api'
import { uploadTransactionImage } from '../services/mediaService'
import { isDeviceOffline, isNetworkDisconnectError } from '../utils/androidBridge'
import { resolveMediaUrl } from '../utils/media'

const MAX_CLIENT_BYTES = 200 * 1024 // 204800 bytes
const MAX_SIDE_PX = 1280

interface TransactionImagePickerProps {
  attachmentUrl: string | null
  onChange: (url: string | null) => void
  onProcessingChange?: (busy: boolean) => void
  label?: string
  compact?: boolean
  allowOfflineDataUrl?: boolean
  testId?: string
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result || ''))
    reader.onerror = () => reject(new Error('Gagal membaca data gambar offline.'))
    reader.readAsDataURL(blob)
  })
}

async function decodeImageSource(
  file: File,
): Promise<{ width: number; height: number; draw: (ctx: CanvasRenderingContext2D, sx: number, sy: number, sw: number, sh: number, dw: number, dh: number) => void; cleanup: () => void }> {
  if (typeof createImageBitmap === 'function') {
    const bitmap = await createImageBitmap(file)
    return {
      width: bitmap.width,
      height: bitmap.height,
      draw: (ctx, sx, sy, sw, sh, dw, dh) => ctx.drawImage(bitmap, sx, sy, sw, sh, 0, 0, dw, dh),
      cleanup: () => bitmap.close(),
    }
  }

  const objectUrl = URL.createObjectURL(file)
  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image()
    el.onload = () => resolve(el)
    el.onerror = () => reject(new Error('Gagal membaca file gambar.'))
    el.src = objectUrl
  })
  return {
    width: img.naturalWidth || img.width,
    height: img.naturalHeight || img.height,
    draw: (ctx, sx, sy, sw, sh, dw, dh) => ctx.drawImage(img, sx, sy, sw, sh, 0, 0, dw, dh),
    cleanup: () => URL.revokeObjectURL(objectUrl),
  }
}

function canvasToBlob(
  canvas: HTMLCanvasElement,
  mimeType: string,
  quality: number,
): Promise<Blob | null> {
  return new Promise((resolve) => {
    canvas.toBlob((blob) => resolve(blob), mimeType, quality)
  })
}

async function compressImageUnder200KB(
  file: File,
  cropSquare: boolean,
): Promise<{ blob: Blob; previewUrl: string; sizeBytes: number }> {
  const source = await decodeImageSource(file)
  try {
    let sx = 0
    let sy = 0
    let sw = source.width
    let sh = source.height

    if (cropSquare && sw !== sh) {
      const side = Math.min(sw, sh)
      sx = Math.floor((sw - side) / 2)
      sy = Math.floor((sh - side) / 2)
      sw = side
      sh = side
    }

    const baseScale = Math.min(1, MAX_SIDE_PX / Math.max(sw, sh))
    let targetW = Math.max(1, Math.round(sw * baseScale))
    let targetH = Math.max(1, Math.round(sh * baseScale))

    const canvas = document.createElement('canvas')
    const ctx = canvas.getContext('2d')
    if (!ctx) {
      throw new Error('Perangkat tidak mendukung pemrosesan kanvas gambar.')
    }

    const mimes = ['image/webp', 'image/jpeg']
    const qualities = [0.82, 0.72, 0.62, 0.5, 0.38, 0.28]

    for (let scaleStep = 0; scaleStep < 6; scaleStep += 1) {
      canvas.width = targetW
      canvas.height = targetH
      ctx.clearRect(0, 0, targetW, targetH)
      source.draw(ctx, sx, sy, sw, sh, targetW, targetH)

      for (const mime of mimes) {
        for (const q of qualities) {
          const blob = await canvasToBlob(canvas, mime, q)
          if (blob && blob.size <= MAX_CLIENT_BYTES) {
            const previewUrl = URL.createObjectURL(blob)
            return { blob, previewUrl, sizeBytes: blob.size }
          }
        }
      }

      targetW = Math.max(240, Math.round(targetW * 0.76))
      targetH = Math.max(240, Math.round(targetH * 0.76))
    }

    throw new Error('Gambar terlalu besar dan tidak dapat dikompres <= 200 KB.')
  } finally {
    source.cleanup()
  }
}

export function TransactionImagePicker({
  attachmentUrl,
  onChange,
  onProcessingChange,
  label = 'Tambah Gambar (Opsional)',
  compact = false,
  allowOfflineDataUrl = false,
  testId = 'tx-image-picker',
}: TransactionImagePickerProps) {
  const inputRef = useRef<HTMLInputElement | null>(null)
  const [cropSquare, setCropSquare] = useState(false)
  const [processing, setProcessing] = useState(false)
  const [localPreview, setLocalPreview] = useState<string | null>(null)
  const [compressedBytes, setCompressedBytes] = useState<number | null>(null)
  const [statusNotice, setStatusNotice] = useState('')
  const [errorMsg, setErrorMsg] = useState('')

  useEffect(() => {
    return () => {
      if (localPreview) {
        URL.revokeObjectURL(localPreview)
      }
    }
  }, [localPreview])

  useEffect(() => {
    if (!attachmentUrl && !processing) {
      setCompressedBytes(null)
      setLocalPreview((prev) => {
        if (prev) URL.revokeObjectURL(prev)
        return null
      })
      setStatusNotice('')
    }
  }, [attachmentUrl, processing])

  function setBusy(busy: boolean) {
    setProcessing(busy)
    onProcessingChange?.(busy)
  }

  async function handleFileSelect(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return

    setErrorMsg('')
    setStatusNotice('')
    setBusy(true)

    try {
      const result = await compressImageUnder200KB(file, cropSquare)
      setLocalPreview((prev) => {
        if (prev) URL.revokeObjectURL(prev)
        return result.previewUrl
      })
      setCompressedBytes(result.sizeBytes)

      if (isDeviceOffline()) {
        if (allowOfflineDataUrl) {
          const dataUrl = await blobToDataUrl(result.blob)
          setStatusNotice(
            `Dikompres ${Math.max(1, Math.round(result.sizeBytes / 1024))} KB (tersimpan offline, akan diunggah saat online).`,
          )
          onChange(dataUrl)
          return
        }
        setStatusNotice(
          `Dikompres ${Math.max(1, Math.round(result.sizeBytes / 1024))} KB (mode offline: transaksi tetap bisa disimpan).`,
        )
        onChange(null)
        return
      }

      const ext = result.blob.type === 'image/webp' ? 'webp' : 'jpg'
      const uploadFile = new File([result.blob], `lampiran.${ext}`, {
        type: result.blob.type || 'image/webp',
      })
      try {
        const uploaded = await uploadTransactionImage(uploadFile)
        setCompressedBytes(uploaded.size_bytes)
        onChange(uploaded.attachment_url)
      } catch (uploadErr) {
        if (allowOfflineDataUrl && isNetworkDisconnectError(uploadErr)) {
          const dataUrl = await blobToDataUrl(result.blob)
          setStatusNotice(
            `Dikompres ${Math.max(1, Math.round(result.sizeBytes / 1024))} KB (tersimpan offline, akan diunggah saat online).`,
          )
          onChange(dataUrl)
          return
        }
        throw uploadErr
      }
    } catch (err) {
      setErrorMsg(
        err instanceof ApiError || err instanceof Error
          ? err.message
          : 'Gagal memproses atau mengunggah gambar.',
      )
    } finally {
      setBusy(false)
    }
  }

  function handleRemove() {
    if (processing) return
    setErrorMsg('')
    setStatusNotice('')
    setCompressedBytes(null)
    setLocalPreview((prev) => {
      if (prev) URL.revokeObjectURL(prev)
      return null
    })
    onChange(null)
  }

  const resolvedRemote = attachmentUrl
    ? attachmentUrl.startsWith('data:image/')
      ? attachmentUrl
      : resolveMediaUrl(attachmentUrl)
    : ''
  const previewSrc = localPreview || resolvedRemote

  return (
    <div className="flex flex-col gap-1.5" data-testid={testId}>
      <input
        ref={inputRef}
        type="file"
        accept="image/*"
        data-testid={`${testId}-input`}
        onChange={(e) => void handleFileSelect(e)}
        className="hidden"
      />

      {!previewSrc && !processing ? (
        <div className="flex flex-col gap-1.5">
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              data-testid={`${testId}-btn`}
              onClick={() => inputRef.current?.click()}
              className={`flex flex-1 items-center justify-center gap-2 rounded-[12px] border border-dashed border-[#2EC5E6] bg-[#F4FAFE] px-3 font-bold text-[#063A5E] transition hover:border-[#0A6EBD] hover:bg-[#E6F4FB] ${
                compact ? 'min-h-[40px] text-[12px]' : 'min-h-[42px] text-[12.5px]'
              }`}
            >
              <svg
                aria-hidden="true"
                viewBox="0 0 24 24"
                className="h-4 w-4 shrink-0 text-[#0A6EBD]"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.1"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M4 7h3l2-2h6l2 2h3a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2Z" />
                <circle cx="12" cy="13" r="3.5" />
              </svg>
              <span>{label}</span>
            </button>

            <button
              type="button"
              onClick={() => setCropSquare((prev) => !prev)}
              aria-pressed={cropSquare}
              className={`min-h-[40px] shrink-0 rounded-[12px] border px-2.5 text-[11px] font-bold transition ${
                cropSquare
                  ? 'border-[#0A6EBD] bg-[#0A6EBD] text-white'
                  : 'border-[var(--border)] bg-white text-[#5B7A8C] hover:bg-[#EFF8FD]'
              }`}
            >
              {cropSquare ? 'Potong 1:1 ✓' : 'Potong 1:1'}
            </button>
          </div>
          <p className="text-[10.5px] text-[var(--text-muted)]">
            Bebas ukuran dari kamera HP — otomatis dikecilkan &le; 200 KB sebelum dikirim.
          </p>
        </div>
      ) : processing ? (
        <div
          data-testid={`${testId}-loading`}
          className="flex min-h-[46px] items-center gap-2 rounded-[12px] border border-[#2EC5E6] bg-[#EFF8FD] px-3 py-2 text-[12px] font-bold text-[#063A5E]"
        >
          <span
            aria-hidden="true"
            className="inline-block h-4 w-4 shrink-0 animate-spin rounded-full border-2 border-[#0A6EBD]/30 border-t-[#0A6EBD]"
          />
          <span>Memproses &amp; mengecilkan gambar...</span>
        </div>
      ) : (
        <div
          data-testid={`${testId}-preview-card`}
          className="flex items-center gap-2.5 rounded-[12px] border border-[var(--border)] bg-[#F4FAFE] p-2"
        >
          <img
            src={previewSrc}
            alt="Pratinjau lampiran gambar"
            data-testid={`${testId}-img`}
            className="h-14 w-14 shrink-0 rounded-[10px] border border-[var(--border)] bg-white object-cover"
          />
          <div className="min-w-0 flex-1">
            {compressedBytes !== null && (
              <span
                data-testid={`${testId}-size-badge`}
                className="inline-block rounded-full bg-[#0A6EBD] px-2 py-0.5 text-[10.5px] font-extrabold text-white"
              >
                Siap kirim &bull; {Math.max(1, Math.round(compressedBytes / 1024))} KB
              </span>
            )}
            {statusNotice && (
              <p className="mt-1 text-[10.5px] font-semibold text-[#063A5E]">{statusNotice}</p>
            )}
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              <button
                type="button"
                onClick={() => inputRef.current?.click()}
                className="inline-flex min-h-[30px] items-center rounded-[8px] border border-[var(--border)] bg-white px-2.5 text-[11px] font-bold text-[#063A5E] hover:bg-[#D9F0FB]"
              >
                Ganti
              </button>
              <button
                type="button"
                data-testid={`${testId}-remove-btn`}
                onClick={handleRemove}
                className="inline-flex min-h-[30px] items-center rounded-[8px] border border-[var(--danger)]/30 bg-[var(--danger-bg)] px-2.5 text-[11px] font-bold text-[var(--danger)]"
              >
                Hapus
              </button>
            </div>
          </div>
        </div>
      )}

      {errorMsg && (
        <p className="text-[11px] font-semibold text-[var(--danger)]">{errorMsg}</p>
      )}
    </div>
  )
}
