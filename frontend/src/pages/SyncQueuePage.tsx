import { useState } from 'react'
import { Link } from 'react-router-dom'
import { AppShell } from '../components/AppShell'
import { useSyncStatus } from '../stores/syncStore'
import {
  retryAndroidFailedSyncItem,
  triggerAndroidManualSync,
} from '../utils/androidBridge'

function actionTypeLabel(actionType: string): string {
  switch (actionType) {
    case 'pos_sale':
      return 'POS Kasir'
    case 'receivable_payment':
      return 'Bayar Piutang'
    case 'operational_expense':
      return 'Biaya Harian'
    case 'operational_income':
      return 'Pemasukan'
    default:
      return actionType
  }
}

function statusBadgeMeta(status: string): { label: string; className: string } {
  switch (status) {
    case 'SYNCING':
      return { label: 'Menyinkronkan', className: 'bg-[#0A6EBD] text-white' }
    case 'AUTH_REQUIRED':
      return { label: 'Perlu Login', className: 'bg-[#F59E0B] text-[#0B2A3F]' }
    case 'FAILED':
      return { label: 'Gagal', className: 'bg-[var(--danger-bg)] text-[var(--danger)]' }
    default:
      return { label: 'Menunggu', className: 'bg-[#063A5E] text-white' }
  }
}

function formatEpochMillis(epochMs: number): string {
  if (!epochMs) return '-'
  try {
    return new Date(epochMs).toLocaleString('id-ID', {
      day: '2-digit',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
    })
  } catch {
    return '-'
  }
}

export function SyncQueuePage() {
  const {
    isHybrid,
    isOnline,
    pendingCount,
    authRequiredCount,
    syncing,
    lastError,
    queueItems,
    refreshSyncState,
  } = useSyncStatus()

  const [notice, setNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null)

  function handleManualSync() {
    if (!isOnline) {
      setNotice({
        type: 'err',
        text: 'Perangkat masih offline. Nyalakan data/WiFi untuk sinkronisasi.',
      })
      return
    }
    const triggered = triggerAndroidManualSync()
    refreshSyncState()
    if (triggered) {
      setNotice({
        type: 'ok',
        text: 'Sinkronisasi antrean dijalankan di latar belakang...',
      })
    } else {
      setNotice({
        type: 'err',
        text: 'Sinkronisasi manual hanya aktif pada Aplikasi Android Niatra.',
      })
    }
  }

  function handleRetryItem(clientRequestId: string) {
    const ok = retryAndroidFailedSyncItem(clientRequestId)
    refreshSyncState()
    if (ok) {
      setNotice({
        type: 'ok',
        text: 'Item antrean dijadwalkan ulang untuk dikirim ke server.',
      })
    } else {
      setNotice({
        type: 'err',
        text: 'Gagal menjadwalkan ulang item antrean.',
      })
    }
  }

  return (
    <AppShell title="Antrean Sinkronisasi" subtitle="Data Offline Android">
      <div className="mx-auto flex w-full max-w-3xl flex-col gap-[8px] lg:gap-4">
        {/* Header Halaman Penuh */}
        <section className="pond-card flex flex-wrap items-center justify-between gap-2 p-[8px] lg:p-4">
          <div className="flex min-w-0 items-center gap-2">
            <Link
              to="/app"
              className="inline-flex min-h-[38px] shrink-0 items-center rounded-[10px] border border-[var(--border)] bg-[var(--blue-water-bg-2)] px-2.5 text-[11.5px] font-bold text-[var(--blue-deep)] hover:bg-[var(--aqua-soft)]"
            >
              &larr; Kembali
            </Link>
            <div className="min-w-0">
              <h1 className="pond-h1 text-[var(--blue-navy-text)]">Antrean Sinkronisasi</h1>
              <p className="pond-meta text-[var(--text-muted)]">
                Transaksi offline disimpan aman di HP dan dikirim berurutan saat online.
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={!isHybrid || !isOnline || syncing}
            onClick={handleManualSync}
            className="pond-btn-primary min-h-[42px] px-3.5 text-[12.5px] disabled:opacity-55"
          >
            {syncing ? 'Menyinkronkan...' : 'Sinkronkan Sekarang'}
          </button>
        </section>

        {notice && (
          <div
            role="status"
            className={`pond-body rounded-[14px] border p-2.5 font-semibold ${
              notice.type === 'ok'
                ? 'border-[var(--blue-pond)]/30 bg-[var(--aqua-soft)] text-[var(--blue-deep)]'
                : 'border-[var(--danger)]/35 bg-[var(--danger-bg)] text-[var(--danger)]'
            }`}
          >
            {notice.text}
          </div>
        )}

        {/* Kartu Ringkasan Koneksi & Antrean */}
        <section className="pond-card grid grid-cols-2 gap-[6px] p-[8px] lg:p-4">
          <div className="rounded-[12px] border border-[var(--border)] bg-[var(--blue-water-bg-2)] p-2.5">
            <p className="pond-meta text-[var(--text-muted)]">Status Koneksi</p>
            <div className="mt-1 flex items-center gap-1.5">
              <span
                className={`pond-chip pond-meta px-2.5 py-0.5 font-bold ${
                  isOnline ? 'bg-[#0A6EBD] text-white' : 'bg-[#063A5E] text-white'
                }`}
              >
                {isOnline ? 'Online' : 'Offline'}
              </span>
              {syncing && (
                <span className="pond-meta font-bold text-[#0A6EBD]">Menyinkronkan...</span>
              )}
            </div>
          </div>

          <div className="rounded-[12px] border border-[var(--border)] bg-[var(--blue-water-bg-2)] p-2.5">
            <p className="pond-meta text-[var(--text-muted)]">Antrean Aktif</p>
            <p className="mt-0.5 text-[18px] font-extrabold text-[var(--blue-deep)] tabular-nums">
              {pendingCount}
            </p>
          </div>
        </section>

        {authRequiredCount > 0 && (
          <div
            role="alert"
            className="flex flex-wrap items-center justify-between gap-2 rounded-[14px] bg-[#F59E0B] p-2.5 text-[#0B2A3F]"
          >
            <p className="pond-body font-bold">
              Sesi login habis. Silakan login ulang agar antrean tersinkronisasi otomatis.
            </p>
            <Link
              to="/login"
              className="inline-flex min-h-[36px] items-center rounded-[10px] bg-[#063A5E] px-3 text-[11.5px] font-bold text-white"
            >
              Login Ulang
            </Link>
          </div>
        )}

        {lastError && authRequiredCount === 0 && (
          <div className="rounded-[12px] border border-[var(--danger)]/35 bg-[var(--danger-bg)] px-3 py-2 text-[12px] font-semibold text-[var(--danger)]">
            Info sinkronisasi terakhir: {lastError}
          </div>
        )}

        {!isHybrid ? (
          <div className="pond-card p-4 text-center">
            <p className="pond-h2 text-[var(--blue-navy-text)]">Mode Browser Web</p>
            <p className="pond-body mt-1 text-[var(--text-muted)]">
              Antrean penyimpanan offline SQLite aktif saat menggunakan Aplikasi Android Niatra.
            </p>
          </div>
        ) : queueItems.length === 0 ? (
          <div className="pond-card flex flex-col items-center justify-center p-6 text-center">
            <span className="pond-chip pond-meta bg-[var(--aqua-soft)] px-3 py-1 font-bold text-[#0A6EBD]">
              Sinkron 100%
            </span>
            <p className="pond-h2 mt-2 text-[var(--blue-navy-text)]">
              Semua transaksi sudah tersinkronisasi ke server.
            </p>
          </div>
        ) : (
          <div className="flex flex-col gap-[6px]">
            {queueItems.map((item) => {
              const badge = statusBadgeMeta(item.status)
              return (
                <article
                  key={item.client_request_id}
                  className="pond-card flex flex-col gap-1.5 p-[8px] lg:p-3.5"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="pond-chip pond-meta bg-[var(--aqua-soft)] px-2 py-0.5 font-bold text-[var(--blue-deep)]">
                          {actionTypeLabel(item.action_type)}
                        </span>
                        <span className="pond-meta text-[var(--text-muted)]">
                          {formatEpochMillis(item.created_at)}
                        </span>
                      </div>
                      <p className="mt-1 text-[13px] font-extrabold text-[var(--blue-navy-text)]">
                        {item.summary_label}
                      </p>
                    </div>

                    <span
                      className={`pond-chip pond-meta shrink-0 px-2.5 py-0.5 font-bold ${badge.className}`}
                    >
                      {badge.label}
                    </span>
                  </div>

                  {item.last_error && (
                    <p className="rounded-[10px] bg-[var(--danger-bg)] px-2.5 py-1.5 text-[11px] font-semibold text-[var(--danger)]">
                      {item.last_error}
                    </p>
                  )}

                  {item.status === 'FAILED' && (
                    <div className="flex justify-end pt-0.5">
                      <button
                        type="button"
                        onClick={() => handleRetryItem(item.client_request_id)}
                        className="pond-btn-primary min-h-[42px] px-4 text-[12px]"
                      >
                        Coba Lagi
                      </button>
                    </div>
                  )}
                </article>
              )
            })}
          </div>
        )}
      </div>
    </AppShell>
  )
}
