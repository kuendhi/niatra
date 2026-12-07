import { useCallback, useEffect, useState } from 'react'
import {
  auditAllDevicePermissions,
  isRunningInsideNiatraApp,
  openAndroidAppPermissionSettings,
  requestDevicePermission,
  type DevicePermissionAuditItem,
  type DevicePermissionKey,
  type DevicePermissionState,
} from '../utils/androidBridge'

function statusBadgeMeta(status: DevicePermissionState): {
  label: string
  className: string
} {
  if (status === 'granted') {
    return {
      label: 'Sudah Aktif',
      className: 'bg-[#D9F0FB] text-[#063A5E] border border-[#0A6EBD]/30',
    }
  }
  if (status === 'denied') {
    return {
      label: 'Ditolak / Terkunci',
      className: 'bg-[#FEE2E2] text-[#DC2626] border border-[#EF4444]/35',
    }
  }
  if (status === 'unsupported') {
    return {
      label: 'Tidak Tersedia',
      className: 'bg-[#F1F5F9] text-[#5B7A8C] border border-[#CBD5E1]',
    }
  }
  return {
    label: 'Perlu Izin',
    className: 'bg-[#FEF3C7] text-[#92400E] border border-[#F59E0B]/40',
  }
}

export function DevicePermissionsCard() {
  const [items, setItems] = useState<DevicePermissionAuditItem[]>([])
  const [loading, setLoading] = useState(true)
  const [busyKey, setBusyKey] = useState<DevicePermissionKey | 'all' | null>(null)
  const [notice, setNotice] = useState('')
  const isAndroidApp = isRunningInsideNiatraApp()

  const refreshStatus = useCallback(async () => {
    setLoading(true)
    try {
      const list = await auditAllDevicePermissions()
      setItems(list)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void refreshStatus()
  }, [refreshStatus])

  async function handleRequestSingle(item: DevicePermissionAuditItem) {
    if (busyKey) return
    setBusyKey(item.key)
    setNotice('')
    try {
      const nextStatus = await requestDevicePermission(item.key)
      await refreshStatus()
      if (nextStatus === 'granted') {
        setNotice(`Izin ${item.label} aktif dan siap dipakai.`)
      } else if (nextStatus === 'denied') {
        setNotice(item.guidance)
      } else {
        setNotice(`Status izin ${item.label} diperbarui (${statusBadgeMeta(nextStatus).label}).`)
      }
    } finally {
      setBusyKey(null)
    }
  }

  async function handleRequestAll() {
    if (busyKey) return
    setBusyKey('all')
    setNotice('')
    try {
      const deniedGuides: string[] = []
      for (const item of items) {
        if (item.status === 'granted' || item.status === 'unsupported') continue
        const res = await requestDevicePermission(item.key)
        if (res === 'denied') {
          deniedGuides.push(`${item.label}: ${item.guidance}`)
        }
      }
      await refreshStatus()
      if (deniedGuides.length > 0) {
        setNotice(deniedGuides[0])
      } else {
        setNotice('Semua izin perangkat yang tersedia telah diperiksa dan siap dipakai.')
      }
    } finally {
      setBusyKey(null)
    }
  }

  const hasNeedAttention = items.some((i) => i.status === 'prompt' || i.status === 'denied')

  return (
    <section
      data-testid="account-device-permissions-card"
      className="pond-card anim-bounce-card border-[#0A6EBD]/25 p-3 lg:p-5"
    >
      <div className="flex flex-wrap items-start justify-between gap-2.5">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="pond-chip pond-meta bg-[var(--aqua-soft)] px-2.5 py-0.5 font-bold text-[var(--blue-pond)]">
              Izin Akses Perangkat HP
            </span>
            <span className="pond-chip pond-meta bg-[#EFF8FD] px-2.5 py-0.5 font-bold text-[#063A5E]">
              {isAndroidApp ? 'Aplikasi Android' : 'Browser Perangkat'}
            </span>
          </div>
          <h2 className="pond-h2 mt-1.5 text-[var(--blue-navy-text)]">
            GPS, Kamera, Mikrofon &amp; Galeri / Penyimpanan PDF
          </h2>
          <p className="pond-meta mt-0.5 text-[var(--text-muted)]">
            Pastikan izin perangkat aktif agar ambil alamat GPS, scan barcode, dikte suara, foto galeri QRIS/bukti, dan simpan PDF A4 berjalan lancar.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {hasNeedAttention && (
            <button
              type="button"
              disabled={busyKey !== null || loading}
              onClick={() => void handleRequestAll()}
              data-testid="permissions-request-all-btn"
              className="pond-btn-primary anim-bounce-btn min-h-[44px] px-4 text-[12.5px] disabled:opacity-60"
            >
              {busyKey === 'all' ? 'Meminta Izin...' : 'Aktifkan Semua Izin'}
            </button>
          )}
          <button
            type="button"
            disabled={busyKey !== null || loading}
            onClick={() => void refreshStatus()}
            className="pond-btn-secondary anim-bounce-btn min-h-[44px] px-3.5 text-[12px] disabled:opacity-60"
          >
            {loading ? 'Memeriksa...' : 'Cek Ulang'}
          </button>
        </div>
      </div>

      {notice && (
        <div
          role="status"
          aria-live="polite"
          className="anim-panel-enter mt-2.5 rounded-[12px] border border-[#0A6EBD]/30 bg-[#EFF8FD] px-3 py-2 text-[12px] font-semibold text-[#063A5E]"
        >
          {notice}
        </div>
      )}

      <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
        {items.map((item) => {
          const badge = statusBadgeMeta(item.status)
          return (
            <div
              key={item.key}
              className="flex flex-col justify-between gap-2 rounded-[12px] border border-[var(--border)] bg-[var(--blue-water-bg-2)] p-3"
            >
              <div>
                <div className="flex flex-wrap items-center justify-between gap-1.5">
                  <p className="text-[13px] font-extrabold text-[#063A5E]">{item.label}</p>
                  <span
                    className={`rounded-full px-2.5 py-0.5 text-[10.5px] font-extrabold ${badge.className}`}
                  >
                    {badge.label}
                  </span>
                </div>
                <p className="pond-meta mt-1 text-[var(--text-muted)]">{item.purpose}</p>
                {item.status === 'denied' && (
                  <p className="mt-1.5 rounded-[8px] bg-white px-2.5 py-1.5 text-[11px] font-semibold text-[#B91C1C]">
                    {item.guidance}
                  </p>
                )}
              </div>

              {item.status !== 'granted' && item.status !== 'unsupported' && (
                <div className="flex flex-wrap items-center gap-1.5 pt-1">
                  <button
                    type="button"
                    disabled={busyKey !== null}
                    onClick={() => void handleRequestSingle(item)}
                    className="anim-bounce-btn inline-flex min-h-[44px] flex-1 items-center justify-center rounded-[10px] bg-[#0A6EBD] px-3 text-[12px] font-extrabold text-white hover:bg-[#063A5E] disabled:opacity-60"
                  >
                    {busyKey === item.key ? 'Meminta Izin...' : 'Minta / Izinkan'}
                  </button>
                  {isAndroidApp && item.status === 'denied' && (
                    <button
                      type="button"
                      onClick={() => {
                        if (!openAndroidAppPermissionSettings()) {
                          setNotice(item.guidance)
                        }
                      }}
                      className="pond-btn-secondary min-h-[44px] px-3 text-[11.5px]"
                    >
                      Buka Setelan
                    </button>
                  )}
                </div>
              )}
            </div>
          )
        })}
      </div>
    </section>
  )
}
