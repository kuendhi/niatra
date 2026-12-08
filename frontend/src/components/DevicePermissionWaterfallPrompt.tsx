import { useEffect, useState } from 'react'
import {
  auditAllDevicePermissions,
  hasShownInitialPermissionWaterfall,
  isRunningInsideNiatraApp,
  markInitialPermissionWaterfallDone,
  openAndroidAppPermissionSettings,
  runWaterfallDevicePermissions,
  type DevicePermissionAuditItem,
} from '../utils/androidBridge'

type PromptPhase = 'idle' | 'running' | 'review' | 'completed'

export function DevicePermissionWaterfallPrompt() {
  const [visible, setVisible] = useState(false)
  const [phase, setPhase] = useState<PromptPhase>('idle')
  const [items, setItems] = useState<DevicePermissionAuditItem[]>([])
  const [stepText, setStepText] = useState('')
  const isAndroidApp = isRunningInsideNiatraApp()

  useEffect(() => {
    if (typeof window === 'undefined' || hasShownInitialPermissionWaterfall()) {
      return undefined
    }

    let cancelled = false
    const timer = window.setTimeout(async () => {
      try {
        const initial = await auditAllDevicePermissions()
        if (cancelled) return

        const promptable = initial.filter((i) => i.status === 'prompt')
        const denied = initial.filter((i) => i.status === 'denied')
        if (promptable.length === 0 && denied.length === 0) {
          markInitialPermissionWaterfallDone()
          return
        }

        setItems(initial)
        setVisible(true)

        if (promptable.length > 0 || (isAndroidApp && denied.length > 0)) {
          setPhase('running')
          const outcome = await runWaterfallDevicePermissions({
            includeDenied: isAndroidApp,
            preferNativeBatch: true,
            onStepStart: (item, index, total) => {
              if (cancelled) return
              setStepText(`Meminta izin ${index + 1} dari ${total}: ${item.label}`)
            },
          })
          if (cancelled) return
          setItems(outcome.items)
          const stillNeedsAction = outcome.items.some(
            (i) => i.status === 'prompt' || i.status === 'denied',
          )
          if (!stillNeedsAction) {
            markInitialPermissionWaterfallDone()
            setPhase('completed')
            setStepText('Semua izin perangkat HP sudah aktif dan siap dipakai.')
            window.setTimeout(() => {
              if (!cancelled) setVisible(false)
            }, 2200)
          } else {
            setPhase('review')
            setStepText(
              'Beberapa izin belum aktif. Anda bisa lanjutkan sekarang atau atur nanti di Pengaturan.',
            )
          }
        } else {
          setPhase('review')
          setStepText('Ada izin perangkat yang masih nonaktif. Aplikasi tetap dapat dipakai.')
        }
      } catch {
        // Jangan pernah menghalangi akses aplikasi bila pemeriksaan awal gagal
      }
    }, 650)

    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [])

  function handleDismiss() {
    markInitialPermissionWaterfallDone()
    setVisible(false)
  }

  async function handleRunWaterfallManual() {
    if (phase === 'running') return
    setPhase('running')
    try {
      const outcome = await runWaterfallDevicePermissions({
        includeDenied: true,
        preferNativeBatch: true,
        onStepStart: (item, index, total) => {
          setStepText(`Langkah ${index + 1} dari ${total}: Meminta izin ${item.label}...`)
        },
      })
      setItems(outcome.items)
      const stillNeedsAction = outcome.items.some(
        (i) => i.status === 'prompt' || i.status === 'denied',
      )
      if (!stillNeedsAction) {
        markInitialPermissionWaterfallDone()
        setPhase('completed')
        setStepText('Semua izin perangkat berhasil diaktifkan!')
        window.setTimeout(() => setVisible(false), 1800)
      } else {
        setPhase('review')
        setStepText(
          'Izin yang tersedia sudah diperiksa. Anda dapat masuk aplikasi atau cek Pengaturan kapan saja.',
        )
      }
    } catch {
      setPhase('review')
    }
  }

  if (!visible) return null

  const activeItems = items.filter((i) => i.status !== 'unsupported')
  const grantedCount = activeItems.filter((i) => i.status === 'granted').length
  const pendingCount = activeItems.filter(
    (i) => i.status === 'prompt' || i.status === 'denied',
  ).length
  const deniedCount = activeItems.filter((i) => i.status === 'denied').length

  return (
    <aside
      data-testid="device-permission-waterfall-banner"
      aria-live="polite"
      className="pointer-events-auto fixed bottom-3 left-3 right-3 z-40 mx-auto max-w-[460px] rounded-[18px] border border-[#0A6EBD]/35 bg-white p-3.5 text-[#0B2A3F] shadow-[0_14px_34px_rgba(6,58,94,0.22)] sm:left-auto sm:right-5 print:hidden"
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="rounded-full bg-[#E6F4FB] px-2.5 py-0.5 text-[10.5px] font-extrabold text-[#0A6EBD]">
              Akses Perangkat HP
            </span>
            <span className="rounded-full bg-[#EFF8FD] px-2.5 py-0.5 text-[10.5px] font-bold text-[#063A5E]">
              {grantedCount}/{activeItems.length} Aktif
            </span>
          </div>
          <h3 className="mt-1 text-[14px] font-extrabold text-[#063A5E]">
            {phase === 'running'
              ? 'Menyiapkan Izin Fitur Niatra...'
              : phase === 'completed'
                ? 'Semua Izin Siap Dipakai'
                : 'Izin Fitur GPS, Kamera & Suara'}
          </h3>
        </div>
        <button
          type="button"
          onClick={handleDismiss}
          aria-label="Tutup panduan izin"
          className="flex h-[36px] w-[36px] shrink-0 items-center justify-center rounded-[10px] border border-[#D6EBF7] bg-[#F5FAFD] text-[15px] font-extrabold text-[#476B84] hover:bg-[#E6F4FB]"
        >
          &times;
        </button>
      </div>

      {stepText && (
        <p className="mt-1 text-[12px] font-medium leading-snug text-[#476B84]">{stepText}</p>
      )}

      {activeItems.length > 0 && (
        <div className="mt-2.5 flex flex-wrap gap-1.5">
          {activeItems.map((it) => (
            <span
              key={it.key}
              className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                it.status === 'granted'
                  ? 'border border-[#0A6EBD]/30 bg-[#E6F4FB] text-[#063A5E]'
                  : it.status === 'denied'
                    ? 'border border-[#EF4444]/35 bg-[#FEE2E2] text-[#DC2626]'
                    : 'border border-[#F59E0B]/40 bg-[#FEF3C7] text-[#92400E]'
              }`}
            >
              {it.label}:{' '}
              {it.status === 'granted' ? 'Aktif' : it.status === 'denied' ? 'Ditolak' : 'Belum'}
            </span>
          ))}
        </div>
      )}

      {phase === 'review' && (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          {pendingCount > 0 && (
            <button
              type="button"
              onClick={() => void handleRunWaterfallManual()}
              className="pond-btn-primary min-h-[44px] flex-1 px-3.5 text-[12.5px] font-extrabold"
            >
              Aktifkan Berurutan
            </button>
          )}
          {isAndroidApp && deniedCount > 0 && pendingCount === 0 && (
            <button
              type="button"
              onClick={() => {
                openAndroidAppPermissionSettings()
              }}
              className="pond-btn-secondary min-h-[44px] px-3 text-[12px] font-bold text-[#0A6EBD]"
            >
              Buka Setelan HP
            </button>
          )}
          <button
            type="button"
            onClick={handleDismiss}
            className="pond-btn-secondary min-h-[44px] px-3.5 text-[12.5px] font-bold text-[#476B84]"
          >
            Nanti Saja
          </button>
        </div>
      )}
    </aside>
  )
}
