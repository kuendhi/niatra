import { useCallback, useEffect, useId, useRef, useState, type FormEvent } from 'react'
import {
  ensureDevicePermissionBeforeFeature,
  hasAndroidBarcodeScanner,
  isRunningInsideNiatraApp,
  openAndroidAppPermissionSettings,
  requestAndroidBarcodeScan,
} from '../utils/androidBridge'
import {
  detectBarcodeFormatClient,
  formatBarcodeLabel,
  normalizeBarcodeInput,
} from '../utils/barcodeFormat'

interface BarcodeDetectorResultLike {
  rawValue?: string
  format?: string
}

interface BarcodeDetectorLike {
  detect: (source: HTMLVideoElement) => Promise<BarcodeDetectorResultLike[]>
}

type BarcodeDetectorCtor = new (opts?: { formats?: string[] }) => BarcodeDetectorLike

interface BarcodeCameraScannerModalProps {
  open: boolean
  title?: string
  subtitle?: string
  initialCode?: string
  onDetected: (code: string, format: string) => void
  onClose: () => void
}

const SUPPORTED_DETECTOR_FORMATS = [
  'ean_13',
  'ean_8',
  'upc_a',
  'upc_e',
  'code_128',
  'code_39',
  'qr_code',
]

export function BarcodeCameraScannerModal({
  open,
  title = 'Scan Barcode / QR Code',
  subtitle = 'Arahkan kamera ke barcode (EAN-13, Code 128) atau QR Code produk.',
  initialCode = '',
  onDetected,
  onClose,
}: BarcodeCameraScannerModalProps) {
  const titleId = useId()
  const dialogRef = useRef<HTMLDialogElement | null>(null)
  const videoRef = useRef<HTMLVideoElement | null>(null)
  const streamRef = useRef<MediaStream | null>(null)
  const zxingStopRef = useRef<(() => void) | null>(null)
  const rafRef = useRef<number | null>(null)
  const lockedRef = useRef(false)
  const pressedOutsideRef = useRef(false)

  const [manualCode, setManualCode] = useState(initialCode)
  const [cameraState, setCameraState] = useState<
    'idle' | 'starting' | 'scanning' | 'android' | 'error'
  >('idle')
  const [statusMessage, setStatusMessage] = useState('')
  const [torchSupported, setTorchSupported] = useState(false)
  const [torchOn, setTorchOn] = useState(false)

  const isAndroidNative = hasAndroidBarcodeScanner()

  const stopCameraResources = useCallback(() => {
    if (rafRef.current !== null) {
      window.cancelAnimationFrame(rafRef.current)
      rafRef.current = null
    }
    if (zxingStopRef.current) {
      try {
        zxingStopRef.current()
      } catch {
        // Abaikan error saat menghentikan ZXing
      }
      zxingStopRef.current = null
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => {
        try {
          track.stop()
        } catch {
          // Abaikan error track stop
        }
      })
      streamRef.current = null
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null
    }
    setTorchSupported(false)
    setTorchOn(false)
  }, [])

  const deliverSuccess = useCallback(
    (rawValue: string, rawFormat?: string) => {
      if (lockedRef.current) return
      const clean = normalizeBarcodeInput(rawValue)
      if (!clean) return
      lockedRef.current = true
      const resolvedFmt = detectBarcodeFormatClient(clean, rawFormat)
      stopCameraResources()
      onDetected(clean, resolvedFmt)
    },
    [onDetected, stopCameraResources],
  )

  const launchAndroidScanner = useCallback(async () => {
    setCameraState('android')
    setStatusMessage('Membuka pemindai kamera cepat Android...')
    const res = await requestAndroidBarcodeScan(60000)
    if (res.success && res.code) {
      deliverSuccess(res.code, res.format)
      return
    }
    if (res.cancelled) {
      setCameraState('idle')
      setStatusMessage(res.message || 'Scan kamera dibatalkan. Anda dapat coba lagi atau ketik kode.')
      return
    }
    setCameraState('error')
    setStatusMessage(
      res.message || 'Kamera Android tidak dapat diakses. Periksa izin kamera atau ketik kode manual.',
    )
  }, [deliverSuccess])

  const startWebCameraScanner = useCallback(async () => {
    stopCameraResources()
    lockedRef.current = false

    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices ||
      typeof navigator.mediaDevices.getUserMedia !== 'function'
    ) {
      setCameraState('error')
      setStatusMessage(
        'Browser ini tidak menyediakan akses kamera webcam (atau butuh HTTPS). Silakan ketik/scan alat barcode manual di bawah.',
      )
      return
    }

    setCameraState('starting')
    setStatusMessage('Menyiapkan kamera...')

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: {
          facingMode: { ideal: 'environment' },
          width: { ideal: 640 },
          height: { ideal: 360 },
        },
      })
      streamRef.current = stream
      const videoEl = videoRef.current
      if (!videoEl) {
        stopCameraResources()
        return
      }
      videoEl.srcObject = stream
      await videoEl.play().catch(() => undefined)

      const videoTrack = stream.getVideoTracks()[0]
      const caps = videoTrack?.getCapabilities?.() as { torch?: boolean } | undefined
      setTorchSupported(Boolean(caps?.torch))
      setCameraState('scanning')
      setStatusMessage('Kamera aktif — arahkan kode ke bingkai tengah.')

      const winWithDetector = window as unknown as { BarcodeDetector?: BarcodeDetectorCtor }
      if (typeof winWithDetector.BarcodeDetector === 'function') {
        const detector = new winWithDetector.BarcodeDetector({
          formats: SUPPORTED_DETECTOR_FORMATS,
        })
        let lastRunAt = 0
        const scanLoop = (ts: number) => {
          if (lockedRef.current || !streamRef.current || !videoRef.current) return
          if (ts - lastRunAt >= 180 && videoRef.current.readyState >= 2) {
            lastRunAt = ts
            detector
              .detect(videoRef.current)
              .then((codes) => {
                if (lockedRef.current) return
                const first = codes.find((item) => item?.rawValue && item.rawValue.trim())
                if (first?.rawValue) {
                  deliverSuccess(first.rawValue, first.format)
                }
              })
              .catch(() => undefined)
          }
          if (!lockedRef.current && streamRef.current) {
            rafRef.current = window.requestAnimationFrame(scanLoop)
          }
        }
        rafRef.current = window.requestAnimationFrame(scanLoop)
        return
      }

      // Fallback otomatis via lazy-load @zxing/browser bila browser tidak punya BarcodeDetector (Firefox/Safari)
      const { BrowserMultiFormatReader } = await import('@zxing/browser')
      if (lockedRef.current || !videoRef.current || !streamRef.current) return
      const reader = new BrowserMultiFormatReader()
      const controls = await reader.decodeFromVideoElement(videoRef.current, (result) => {
        if (lockedRef.current || !result) return
        const text = result.getText()?.trim()
        if (text) {
          deliverSuccess(text, String(result.getBarcodeFormat?.() ?? ''))
        }
      })
      zxingStopRef.current = () => controls.stop()
    } catch (err) {
      stopCameraResources()
      const msg =
        err instanceof DOMException && err.name === 'NotAllowedError'
          ? 'Izin kamera ditolak oleh browser. Izinkan kamera di setelan situs atau ketik kode di bawah.'
          : err instanceof DOMException && err.name === 'NotFoundError'
            ? 'Kamera/webcam tidak ditemukan pada perangkat ini. Ketik kode manual di bawah.'
            : 'Kamera gagal dibuka. Anda tetap dapat mengetik atau menempel kode barcode di bawah.'
      setCameraState('error')
      setStatusMessage(msg)
    }
  }, [deliverSuccess, stopCameraResources])

  // Kelola native <dialog>.showModal() + fallback backdrop light dismiss
  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return

    if (open) {
      lockedRef.current = false
      setManualCode(initialCode)
      if (!dialog.open) {
        dialog.showModal()
      }
      if (isAndroidNative) {
        void launchAndroidScanner()
      } else {
        void startWebCameraScanner()
      }
    } else {
      stopCameraResources()
      if (dialog.open) {
        dialog.close()
      }
    }
  }, [
    initialCode,
    isAndroidNative,
    launchAndroidScanner,
    open,
    startWebCameraScanner,
    stopCameraResources,
  ])

  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return
    const onCancel = (ev: Event) => {
      ev.preventDefault()
      stopCameraResources()
      onClose()
    }
    const isOutside = (e: PointerEvent) => {
      const r = dialog.getBoundingClientRect()
      return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom
    }
    const onPointerDown = (e: PointerEvent) => {
      pressedOutsideRef.current = isOutside(e)
    }
    const onPointerUp = (e: PointerEvent) => {
      if (pressedOutsideRef.current && isOutside(e)) {
        stopCameraResources()
        onClose()
      }
    }
    dialog.addEventListener('cancel', onCancel)
    dialog.addEventListener('pointerdown', onPointerDown)
    dialog.addEventListener('pointerup', onPointerUp)
    return () => {
      dialog.removeEventListener('cancel', onCancel)
      dialog.removeEventListener('pointerdown', onPointerDown)
      dialog.removeEventListener('pointerup', onPointerUp)
    }
  }, [onClose, stopCameraResources])

  useEffect(() => stopCameraResources, [stopCameraResources])

  async function handleToggleTorch() {
    const track = streamRef.current?.getVideoTracks()[0]
    if (!track) return
    const nextVal = !torchOn
    try {
      await track.applyConstraints({
        advanced: [{ torch: nextVal } as MediaTrackConstraintSet],
      })
      setTorchOn(nextVal)
    } catch {
      setTorchSupported(false)
    }
  }

  function handleManualSubmit(e: FormEvent) {
    e.preventDefault()
    const clean = normalizeBarcodeInput(manualCode)
    if (!clean) return
    deliverSuccess(clean)
  }

  const previewFormat = manualCode.trim()
    ? formatBarcodeLabel(detectBarcodeFormatClient(manualCode))
    : null

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      className="niatra-native-dialog m-auto w-[min(94vw,420px)] rounded-[20px] border border-[#D6EBF7] bg-white p-0 text-[#0B2A3F] shadow-[0_14px_40px_rgba(6,58,94,0.22)]"
    >
      <div className="anim-panel-enter flex flex-col gap-2.5 p-3.5 sm:p-4">
        <div className="flex items-start justify-between gap-2 border-b border-[#EAF4FA] pb-2">
          <div className="min-w-0">
            <h1 id={titleId} className="text-[15px] font-extrabold text-[#063A5E]">
              {title}
            </h1>
            <p className="mt-0.5 text-[11.5px] text-[#5B7A8C]">{subtitle}</p>
          </div>
          <button
            type="button"
            onClick={() => {
              stopCameraResources()
              onClose()
            }}
            className="anim-bounce-btn inline-flex min-h-[40px] shrink-0 items-center justify-center rounded-[10px] border border-[#D6EBF7] bg-[#EFF8FD] px-3 text-[12px] font-bold text-[#063A5E] hover:bg-[#D9F0FB]"
          >
            Tutup
          </button>
        </div>

        {/* Area Kamera Ringkas (Kecil, Tidak Memenuhi Layar) */}
        {isAndroidNative ? (
          <div className="flex flex-col gap-2 rounded-[14px] border border-[#2EC5E6]/45 bg-[#EFF8FD] p-3 text-center">
            <p className="text-[12px] font-bold text-[#063A5E]">
              {cameraState === 'android'
                ? 'Pemindai kamera Android sedang dibuka...'
                : statusMessage || 'Gunakan kamera cepat aplikasi Android untuk scan 1D & QR.'}
            </p>
            <button
              type="button"
              onClick={() => void launchAndroidScanner()}
              className="pond-btn-primary min-h-[44px] w-full text-[13px]"
            >
              Scan Lagi Pakai Kamera HP
            </button>
          </div>
        ) : (
          <div className="relative overflow-hidden rounded-[14px] border border-[#D6EBF7] bg-[#063A5E]">
            <video
              ref={videoRef}
              muted
              playsInline
              className="block aspect-video max-h-[210px] w-full object-cover"
            />
            {cameraState === 'scanning' && (
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 flex items-center justify-center p-4"
              >
                <div className="relative h-[66%] w-[84%] rounded-[10px] border-2 border-[#2EC5E6]/90 shadow-[0_0_0_999px_rgba(6,58,94,0.34)]">
                  <div className="absolute left-2 right-2 top-1/2 h-[2px] -translate-y-1/2 bg-[#2EC5E6] shadow-[0_0_8px_#2EC5E6]" />
                </div>
              </div>
            )}
            {torchSupported && cameraState === 'scanning' && (
              <button
                type="button"
                onClick={() => void handleToggleTorch()}
                className="absolute right-2 top-2 min-h-[36px] rounded-[999px] bg-[#063A5E]/80 px-2.5 text-[11px] font-bold text-white backdrop-blur"
              >
                {torchOn ? 'Matikan Lampu' : 'Lampu'}
              </button>
            )}
          </div>
        )}

        {statusMessage && !isAndroidNative && (
          <p
            role={cameraState === 'error' ? 'alert' : 'status'}
            className={`rounded-[10px] px-2.5 py-1.5 text-[11.5px] font-semibold ${
              cameraState === 'error'
                ? 'border border-[#EF4444]/35 bg-[#FEE2E2] text-[#DC2626]'
                : 'bg-[#EFF8FD] text-[#063A5E]'
            }`}
          >
            {statusMessage}
          </p>
        )}

        {!isAndroidNative && cameraState === 'error' && (
          <div className="space-y-2">
            <button
              type="button"
              onClick={async () => {
                await ensureDevicePermissionBeforeFeature('camera')
                await startWebCameraScanner()
              }}
              className="pond-btn-secondary min-h-[44px] w-full text-[12.5px]"
            >
              Coba Nyalakan Kamera Lagi
            </button>
            {isRunningInsideNiatraApp() && (
              <button
                type="button"
                onClick={() => openAndroidAppPermissionSettings()}
                className="inline-flex min-h-[44px] w-full items-center justify-center rounded-xl border border-[#B91C1C]/30 bg-[#FEF2F2] px-3 py-2 text-[12.5px] font-semibold text-[#991B1B] hover:bg-[#FEE2E2]"
              >
                Buka Pengaturan Izin Kamera HP
              </button>
            )}
          </div>
        )}

        {/* Fallback Manual Kode Barcode / QR */}
        <form onSubmit={handleManualSubmit} className="flex flex-col gap-1.5 border-t border-[#EAF4FA] pt-2">
          <div className="flex items-center justify-between gap-2">
            <label htmlFor="manual-scan-code-input" className="text-[11px] font-bold text-[#063A5E]">
              Atau Ketik / Scan Alat Barcode:
            </label>
            {previewFormat && (
              <span className="pond-chip bg-[#D9F0FB] px-2 py-0.5 text-[10px] font-bold text-[#0A6EBD]">
                Format: {previewFormat}
              </span>
            )}
          </div>
          <div className="flex gap-1.5">
            <input
              id="manual-scan-code-input"
              type="text"
              autoFocus
              value={manualCode}
              onChange={(e) => setManualCode(e.target.value)}
              placeholder="Contoh: 8991234567892 / SKU"
              className="pond-input min-h-[44px] flex-1 px-2.5 text-[13px]"
            />
            <button
              type="submit"
              disabled={!manualCode.trim()}
              className="pond-btn-primary min-h-[44px] shrink-0 px-4 text-[12.5px] disabled:opacity-50"
            >
              Pakai
            </button>
          </div>
        </form>
      </div>
    </dialog>
  )
}
