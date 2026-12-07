import { useCallback, useEffect, useRef, useState } from 'react'
import type { ChangeEvent, PointerEvent as ReactPointerEvent } from 'react'
import { resolveMediaUrl } from '../utils/media'

interface WetSignaturePadCardProps {
  title: string
  subtitle?: string
  signatureUrl?: string | null
  signerName?: string | null
  signerRoleLabel?: string | null
  fallbackNote?: string | null
  canEdit?: boolean
  onSaveDrawn: (dataUrl: string) => Promise<void>
  onUploadFile?: (file: File) => Promise<void>
  onDelete?: () => Promise<void>
  dataTestId?: string
}

export function WetSignaturePadCard({
  title,
  subtitle,
  signatureUrl,
  signerName,
  signerRoleLabel,
  fallbackNote,
  canEdit = true,
  onSaveDrawn,
  onUploadFile,
  onDelete,
  dataTestId = 'wet-signature-pad-card',
}: WetSignaturePadCardProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const fileInputRef = useRef<HTMLInputElement | null>(null)
  const isDrawingRef = useRef(false)
  const activePointerIdRef = useRef<number | null>(null)
  const lastPointRef = useRef<{ x: number; y: number } | null>(null)

  const [hasStroke, setHasStroke] = useState(false)
  const [busy, setBusy] = useState(false)
  const [localError, setLocalError] = useState<string | null>(null)
  const [localSuccess, setLocalSuccess] = useState<string | null>(null)

  const resolvedImg = resolveMediaUrl(signatureUrl)

  const setupCanvasResolution = useCallback(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const rect = canvas.getBoundingClientRect()
    const cssW = Math.max(260, Math.round(rect.width || 360))
    const cssH = 152
    const dpr = Math.min(window.devicePixelRatio || 1, 2)
    if (canvas.width !== cssW * dpr || canvas.height !== cssH * dpr) {
      canvas.width = cssW * dpr
      canvas.height = cssH * dpr
      const ctx = canvas.getContext('2d')
      if (ctx) {
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
        ctx.lineCap = 'round'
        ctx.lineJoin = 'round'
        ctx.lineWidth = 2.6
        ctx.strokeStyle = '#063A5E'
      }
      setHasStroke(false)
    }
  }, [])

  useEffect(() => {
    setupCanvasResolution()
    const onResize = () => setupCanvasResolution()
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [setupCanvasResolution])

  function clearCanvas() {
    const canvas = canvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    if (ctx) {
      ctx.save()
      ctx.setTransform(1, 0, 0, 1, 0, 0)
      ctx.clearRect(0, 0, canvas.width, canvas.height)
      ctx.restore()
    }
    isDrawingRef.current = false
    activePointerIdRef.current = null
    lastPointRef.current = null
    setHasStroke(false)
    setLocalError(null)
  }

  function getPoint(e: ReactPointerEvent<HTMLCanvasElement>): { x: number; y: number } {
    const canvas = canvasRef.current!
    const rect = canvas.getBoundingClientRect()
    return {
      x: e.clientX - rect.left,
      y: e.clientY - rect.top,
    }
  }

  function handlePointerDown(e: ReactPointerEvent<HTMLCanvasElement>) {
    if (!canEdit || busy) return
    e.preventDefault()
    setupCanvasResolution()
    const canvas = canvasRef.current
    if (!canvas) return
    try {
      canvas.setPointerCapture(e.pointerId)
    } catch {
      // Abaikan bila pointer capture tidak didukung
    }
    activePointerIdRef.current = e.pointerId
    isDrawingRef.current = true
    const pt = getPoint(e)
    lastPointRef.current = pt

    const ctx = canvas.getContext('2d')
    if (ctx) {
      ctx.beginPath()
      ctx.arc(pt.x, pt.y, 1.3, 0, Math.PI * 2)
      ctx.fillStyle = '#063A5E'
      ctx.fill()
      ctx.beginPath()
      ctx.moveTo(pt.x, pt.y)
    }
    setHasStroke(true)
    setLocalError(null)
    setLocalSuccess(null)
  }

  function handlePointerMove(e: ReactPointerEvent<HTMLCanvasElement>) {
    if (!isDrawingRef.current || activePointerIdRef.current !== e.pointerId) return
    e.preventDefault()
    const canvas = canvasRef.current
    const ctx = canvas?.getContext('2d')
    if (!canvas || !ctx) return

    const pt = getPoint(e)
    const prev = lastPointRef.current ?? pt
    ctx.beginPath()
    ctx.lineCap = 'round'
    ctx.lineJoin = 'round'
    ctx.lineWidth = e.pointerType === 'pen' ? Math.max(1.8, (e.pressure || 0.5) * 3.8) : 2.6
    ctx.strokeStyle = '#063A5E'
    ctx.moveTo(prev.x, prev.y)
    ctx.lineTo(pt.x, pt.y)
    ctx.stroke()
    lastPointRef.current = pt
  }

  function handlePointerUp(e: ReactPointerEvent<HTMLCanvasElement>) {
    if (activePointerIdRef.current !== e.pointerId) return
    isDrawingRef.current = false
    activePointerIdRef.current = null
    lastPointRef.current = null
    try {
      canvasRef.current?.releasePointerCapture(e.pointerId)
    } catch {
      // Abaikan
    }
  }

  async function handleSaveDrawnClick() {
    if (!canEdit || busy) return
    if (!hasStroke || !canvasRef.current) {
      setLocalError('Silakan goreskan tanda tangan terlebih dahulu pada kotak putih.')
      return
    }
    setBusy(true)
    setLocalError(null)
    setLocalSuccess(null)
    try {
      const dataUrl = canvasRef.current.toDataURL('image/png')
      await onSaveDrawn(dataUrl)
      clearCanvas()
      setLocalSuccess('Tanda tangan basah berhasil disimpan.')
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : 'Gagal menyimpan tanda tangan basah.')
    } finally {
      setBusy(false)
    }
  }

  async function handleFileChange(e: ChangeEvent<HTMLInputElement>) {
    const input = e.currentTarget
    const file = input.files?.[0]
    if (!file || !onUploadFile || busy || !canEdit) return
    setBusy(true)
    setLocalError(null)
    setLocalSuccess(null)
    try {
      await onUploadFile(file)
      setLocalSuccess('Gambar tanda tangan berhasil diunggah.')
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : 'Gagal mengunggah gambar tanda tangan.')
    } finally {
      try {
        input.value = ''
      } catch {
        // Abaikan
      }
      setBusy(false)
    }
  }

  async function handleDeleteClick() {
    if (!onDelete || busy || !canEdit) return
    setBusy(true)
    setLocalError(null)
    setLocalSuccess(null)
    try {
      await onDelete()
      setLocalSuccess('Tanda tangan tersimpan telah dihapus.')
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : 'Gagal menghapus tanda tangan.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div
      data-testid={dataTestId}
      className="pond-card border border-[#0A6EBD]/25 bg-white p-3 lg:p-4"
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="text-[14px] font-extrabold text-[#063A5E]">{title}</h3>
          {subtitle && <p className="pond-meta mt-0.5 text-[#5B7A8C]">{subtitle}</p>}
        </div>
        <span
          className={`rounded-full px-2.5 py-0.5 text-[10.5px] font-extrabold ${
            resolvedImg
              ? 'bg-[#E6F4FB] text-[#0A6EBD]'
              : 'bg-[#FEF3C7] text-[#B45309]'
          }`}
        >
          {resolvedImg ? 'TTD Aktif Tersimpan' : 'Belum Ada TTD Sendiri'}
        </span>
      </div>

      {/* Preview TTD Tersimpan atau Info Fallback Owner */}
      <div className="mt-2.5 rounded-[12px] border border-[var(--border)] bg-[#F5FAFD] p-2.5">
        {resolvedImg ? (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="flex h-[68px] w-[164px] items-center justify-center rounded-[10px] border border-[#0A6EBD]/25 bg-white p-1.5">
                <img
                  src={resolvedImg}
                  alt={`Tanda tangan ${signerName || 'Penandatangan'}`}
                  className="max-h-full max-w-full object-contain"
                />
              </div>
              <div className="min-w-0">
                <p className="text-[12px] font-extrabold text-[#063A5E]">
                  {signerName || 'Penandatangan Aktif'}
                </p>
                {signerRoleLabel && (
                  <p className="text-[11px] font-semibold text-[#0A6EBD]">{signerRoleLabel}</p>
                )}
              </div>
            </div>
            {canEdit && onDelete && (
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleDeleteClick()}
                data-testid={`${dataTestId}-delete-btn`}
                className="min-h-[44px] rounded-[10px] border border-[#DC2626]/35 bg-white px-3 text-[12px] font-bold text-[#DC2626] hover:bg-[#FEE2E2] disabled:opacity-60"
              >
                Hapus TTD Tersimpan
              </button>
            )}
          </div>
        ) : (
          <p className="text-[12px] font-semibold text-[#47677A]">
            {fallbackNote ||
              'Belum ada tanda tangan basah tersimpan. Goreskan langsung di bawah ini atau unggah gambar TTD.'}
          </p>
        )}
      </div>

      {localError && (
        <div className="mt-2 rounded-[10px] border border-[#DC2626]/35 bg-[#FEE2E2] px-3 py-2 text-[12px] font-semibold text-[#DC2626]">
          {localError}
        </div>
      )}
      {localSuccess && (
        <div className="mt-2 rounded-[10px] border border-[#0A6EBD]/30 bg-[#E6F4FB] px-3 py-2 text-[12px] font-semibold text-[#063A5E]">
          {localSuccess}
        </div>
      )}

      {canEdit && (
        <div className="mt-3 space-y-2.5">
          <div className="relative overflow-hidden rounded-[12px] border-2 border-dashed border-[#0A6EBD]/45 bg-white">
            <canvas
              ref={canvasRef}
              data-testid={`${dataTestId}-canvas`}
              onPointerDown={handlePointerDown}
              onPointerMove={handlePointerMove}
              onPointerUp={handlePointerUp}
              onPointerCancel={handlePointerUp}
              style={{ touchAction: 'none' }}
              className="block h-[152px] w-full cursor-crosshair select-none"
            />
            <div className="pointer-events-none absolute inset-x-6 bottom-5 border-b border-dashed border-[#0A6EBD]/35" />
            {!hasStroke && (
              <div className="pointer-events-none absolute inset-0 flex items-center justify-center px-4 text-center">
                <span className="rounded-full bg-[#E6F4FB]/90 px-3 py-1 text-[11.5px] font-bold text-[#0A6EBD]">
                  Tulis tanda tangan di sini pakai jari / mouse
                </span>
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={clearCanvas}
              data-testid={`${dataTestId}-clear-btn`}
              className="pond-btn-secondary min-h-[44px] px-3.5 text-[12.5px] font-bold"
            >
              Hapus / Ulangi
            </button>
            <button
              type="button"
              disabled={busy || !hasStroke}
              onClick={() => void handleSaveDrawnClick()}
              data-testid={`${dataTestId}-save-btn`}
              className="pond-btn-primary min-h-[44px] flex-1 px-4 text-[12.5px] font-extrabold disabled:opacity-55 sm:flex-initial"
            >
              {busy ? 'Menyimpan...' : 'Simpan Tanda Tangan'}
            </button>
            {onUploadFile && (
              <>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  onChange={(e) => void handleFileChange(e)}
                  className="hidden"
                />
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => fileInputRef.current?.click()}
                  data-testid={`${dataTestId}-upload-btn`}
                  className="pond-btn-secondary min-h-[44px] px-3 text-[12px] font-bold text-[#0A6EBD]"
                >
                  Unggah Foto TTD
                </button>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  )
}
