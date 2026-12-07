import { useEffect, useRef, useState, type ChangeEvent } from 'react'
import { ApiError } from '../services/api'
import { uploadTransactionImageWithMitigation } from '../services/mediaService'
import { isDeviceOffline, isNetworkDisconnectError } from '../utils/androidBridge'
import { removeLocalProofCopy, saveLocalProofCopy } from '../utils/localProofStorage'
import { resolveMediaUrl } from '../utils/media'
import {
  blobToDataUrl,
  MAX_RAW_PROOF_BYTES,
  processAndCompressProofImage,
} from '../utils/transactionImageUpload'
import NiatraLogoLoader from './NiatraLogoLoader'

interface TransactionImagePickerProps {
  attachmentUrl: string | null
  onChange: (url: string | null) => void
  onProcessingChange?: (busy: boolean) => void
  label?: string
  compact?: boolean
  allowOfflineDataUrl?: boolean
  showSquareCropToggle?: boolean
  autoCropMode?: 'smart' | 'none'
  testId?: string
}

export function TransactionImagePicker({
  attachmentUrl,
  onChange,
  onProcessingChange,
  label = 'Tambah Gambar (Opsional)',
  compact = false,
  allowOfflineDataUrl = false,
  showSquareCropToggle = true,
  autoCropMode = 'smart',
  testId = 'tx-image-picker',
}: TransactionImagePickerProps) {
  const galleryInputRef = useRef<HTMLInputElement | null>(null)
  const cameraInputRef = useRef<HTMLInputElement | null>(null)
  const localDraftIdRef = useRef<string | null>(null)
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
    const inputEl = event.currentTarget
    const file = inputEl.files?.[0]
    if (!file) {
      try {
        inputEl.value = ''
      } catch {
        // Abaikan reset di WebView lama
      }
      return
    }

    if (file.size > MAX_RAW_PROOF_BYTES) {
      setErrorMsg('Ukuran gambar terlalu besar (maksimal 20 MB). Gunakan foto/screenshot lebih ringkas.')
      try {
        inputEl.value = ''
      } catch {
        // Abaikan
      }
      return
    }

    setErrorMsg('')
    setStatusNotice('')
    setBusy(true)

    try {
      const processed = await processAndCompressProofImage(file, {
        cropSquare,
        autoCropMode,
      })

      if (processed.zeroByte) {
        throw new Error(
          'File gambar kosong (0 byte). Pastikan foto sudah tersimpan di memori/galeri HP lalu pilih ulang.',
        )
      }

      const compressed = processed.compressed
      let fallbackDataUrl = compressed?.fallbackDataUrl || ''
      if (!fallbackDataUrl && processed.workingBlob.size > 0 && processed.workingBlob.size <= 1_400_000) {
        try {
          fallbackDataUrl = await blobToDataUrl(processed.workingBlob)
        } catch {
          fallbackDataUrl = ''
        }
      }

      if (compressed) {
        setLocalPreview((prev) => {
          if (prev) URL.revokeObjectURL(prev)
          return compressed.previewUrl
        })
        setCompressedBytes(compressed.sizeBytes)

        // Simpan salinan lokal di perangkat sebelum upload (auto-pruning maks 10 item)
        if (compressed.fallbackDataUrl) {
          if (localDraftIdRef.current) {
            void removeLocalProofCopy(localDraftIdRef.current)
          }
          const savedDraft = await saveLocalProofCopy({
            dataUrl: compressed.fallbackDataUrl,
            sizeBytes: compressed.sizeBytes,
            filename: file.name || 'bukti-pembayaran.webp',
          })
          localDraftIdRef.current = savedDraft.draftId
        }
      }

      if (isDeviceOffline()) {
        const kb = compressed ? Math.max(1, Math.round(compressed.sizeBytes / 1024)) : 1
        if (allowOfflineDataUrl && compressed?.fallbackDataUrl) {
          setStatusNotice(
            `${compressed.autoCropped ? 'Auto-crop & kompres ' : 'Dikompres '}${kb} KB (< 200 KB), tersimpan di HP (diunggah saat online).`,
          )
          onChange(compressed.fallbackDataUrl)
          return
        }
        setStatusNotice(
          `${compressed?.autoCropped ? 'Auto-crop & kompres ' : 'Dikompres '}${kb} KB & tersimpan di HP. Mode offline: transaksi tetap dapat disimpan.`,
        )
        onChange(null)
        return
      }

      const uploadBlob = compressed?.blob ?? processed.workingBlob
      const uploadName = compressed
        ? `bukti-bayar.${compressed.blob.type === 'image/webp' ? 'webp' : 'jpg'}`
        : (file.name || '').trim() || 'bukti-bayar.jpg'

      try {
        const uploaded = await uploadTransactionImageWithMitigation(
          uploadBlob,
          uploadName,
          fallbackDataUrl,
        )
        setCompressedBytes(uploaded.size_bytes)
        const kb = Math.max(1, Math.round(uploaded.size_bytes / 1024))
        setStatusNotice(
          compressed?.autoCropped
            ? `Auto-crop aman & tersimpan (${kb} KB < 200 KB)`
            : `Tersimpan lokal & server (${kb} KB < 200 KB)`,
        )
        onChange(uploaded.attachment_url)
      } catch (uploadErr) {
        if (allowOfflineDataUrl && compressed?.fallbackDataUrl && isNetworkDisconnectError(uploadErr)) {
          const kb = Math.max(1, Math.round(compressed.sizeBytes / 1024))
          setStatusNotice(
            `Dikompres ${kb} KB (< 200 KB) & tersimpan di HP (akan diunggah saat online).`,
          )
          onChange(compressed.fallbackDataUrl)
          return
        }
        if (uploadErr instanceof ApiError) {
          throw uploadErr
        }
        if (processed.readDenied) {
          throw new Error(
            'Perangkat menolak akses kamera/galeri. Pastikan gambar sudah ada di memori HP dan izin foto/kamera aktif, lalu coba lagi.',
          )
        }
        throw uploadErr
      }
    } catch (err) {
      setErrorMsg(
        err instanceof ApiError || err instanceof Error
          ? err.message
          : 'Gagal memproses atau mengunggah gambar. Pastikan izin foto/kamera aktif lalu coba lagi.',
      )
    } finally {
      try {
        inputEl.value = ''
      } catch {
        // Abaikan jika WebView me-reset input
      }
      setBusy(false)
    }
  }

  function handleRemove() {
    if (processing) return
    setErrorMsg('')
    setStatusNotice('')
    setCompressedBytes(null)
    if (localDraftIdRef.current) {
      void removeLocalProofCopy(localDraftIdRef.current)
      localDraftIdRef.current = null
    }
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
      {/* Input Kamera langsung ramah Android WebView (capture="environment") */}
      <input
        ref={cameraInputRef}
        type="file"
        accept="image/*"
        capture="environment"
        data-testid={`${testId}-camera-input`}
        onChange={(e) => void handleFileSelect(e)}
        className="hidden"
      />
      {/* Input Galeri / Memori Lokal tanpa capture agar pemilih file/galeri Android terbuka penuh */}
      <input
        ref={galleryInputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp,image/*"
        data-testid={`${testId}-input`}
        onChange={(e) => void handleFileSelect(e)}
        className="hidden"
      />

      {!previewSrc && !processing ? (
        <div className="flex flex-col gap-1.5">
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              data-testid={`${testId}-camera-btn`}
              onClick={() => cameraInputRef.current?.click()}
              className={`anim-bounce-btn flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-[12px] border border-[#0A6EBD]/35 bg-[#E6F4FB] px-3 font-bold text-[#063A5E] hover:bg-[#D9F0FB] ${
                compact ? 'text-[12px]' : 'text-[12.5px]'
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
              <span>Ambil Foto</span>
            </button>

            <button
              type="button"
              data-testid={`${testId}-btn`}
              onClick={() => galleryInputRef.current?.click()}
              className={`anim-bounce-btn flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-[12px] border border-dashed border-[#2EC5E6] bg-white px-3 font-bold text-[#063A5E] hover:border-[#0A6EBD] hover:bg-[#EFF8FD] ${
                compact ? 'text-[12px]' : 'text-[12.5px]'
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
                <rect x="3" y="5" width="18" height="14" rx="2" />
                <circle cx="8.5" cy="10" r="1.5" />
                <path d="m21 15-4.5-4.5L7 19" />
              </svg>
              <span>Pilih Galeri</span>
            </button>

            {showSquareCropToggle && (
              <button
                type="button"
                onClick={() => setCropSquare((prev) => !prev)}
                aria-pressed={cropSquare}
                className={`anim-bounce-btn min-h-[44px] shrink-0 rounded-[12px] border px-2.5 text-[11px] font-bold ${
                  cropSquare
                    ? 'border-[#0A6EBD] bg-[#0A6EBD] text-white'
                    : 'border-[var(--border)] bg-white text-[#5B7A8C] hover:bg-[#EFF8FD]'
                }`}
              >
                {cropSquare ? 'Potong 1:1 ✓' : 'Potong 1:1'}
              </button>
            )}
          </div>
          <p className="text-[10.5px] text-[var(--text-muted)]">
            {label} — simpan salinan lokal, auto-crop rapi, &amp; kompres &lt; 200 KB otomatis.
          </p>
        </div>
      ) : processing ? (
        <div
          data-testid={`${testId}-loading`}
          className="flex min-h-[46px] items-center rounded-[12px] border border-[#2EC5E6] bg-[#EFF8FD] px-3 py-2"
        >
          <NiatraLogoLoader size="xs" label="Menyimpan lokal, auto-crop & kompres < 200 KB..." />
        </div>
      ) : (
        <div
          data-testid={`${testId}-preview-card`}
          className="anim-panel-enter flex items-center gap-2.5 rounded-[12px] border border-[var(--border)] bg-[#F4FAFE] p-2"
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
                onClick={() => cameraInputRef.current?.click()}
                className="anim-bounce-btn inline-flex min-h-[34px] items-center rounded-[8px] border border-[var(--border)] bg-white px-2.5 text-[11px] font-bold text-[#063A5E] hover:bg-[#D9F0FB]"
              >
                Foto Ulang
              </button>
              <button
                type="button"
                onClick={() => galleryInputRef.current?.click()}
                className="anim-bounce-btn inline-flex min-h-[34px] items-center rounded-[8px] border border-[var(--border)] bg-white px-2.5 text-[11px] font-bold text-[#063A5E] hover:bg-[#D9F0FB]"
              >
                Pilih Galeri
              </button>
              <button
                type="button"
                data-testid={`${testId}-remove-btn`}
                onClick={handleRemove}
                className="anim-bounce-btn inline-flex min-h-[34px] items-center rounded-[8px] border border-[var(--danger)]/30 bg-[var(--danger-bg)] px-2.5 text-[11px] font-bold text-[var(--danger)]"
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
