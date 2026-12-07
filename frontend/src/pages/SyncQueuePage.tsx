import { useState } from 'react'
import { Link } from 'react-router-dom'
import { AppShell } from '../components/AppShell'
import { NiatraLogoLoader } from '../components/NiatraLogoLoader'
import { useAuth } from '../stores/authStore'
import { useSyncStatus } from '../stores/syncStore'
import {
  retryAndroidFailedSyncItem,
} from '../utils/androidBridge'
import { warmTenantOfflineCache } from '../utils/localOfflineStore'
import { formatTanggalJamId } from '../utils/dateId'
import { getStaggerStyle } from '../utils/staggerAnimation'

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
    case 'SYNCED':
      return { label: 'Sudah Terkirim', className: 'bg-[#D9F0FB] text-[#063A5E]' }
    case 'CONFLICT':
      return { label: 'Bentrok Data', className: 'bg-[#FEF3C7] text-[#0B2A3F]' }
    case 'AUTH_REQUIRED':
      return { label: 'Perlu Login', className: 'bg-[#F59E0B] text-[#0B2A3F]' }
    case 'FAILED':
      return { label: 'Gagal', className: 'bg-[var(--danger-bg)] text-[var(--danger)]' }
    default:
      return { label: 'Menunggu', className: 'bg-[#063A5E] text-white' }
  }
}

function formatEpochMillis(epochMs: number): string {
  return formatTanggalJamId(epochMs)
}

export function SyncQueuePage() {
  const { user, isOfflineSession, sessionNeedsReauth } = useAuth()
  const {
    isHybrid,
    isOnline,
    pendingCount,
    authRequiredCount,
    conflictCount,
    syncedCount,
    syncing,
    lastError,
    queueItems,
    storageSummary,
    autoSyncEnabled,
    lastSyncedAt,
    setAutoSyncEnabled,
    syncNow,
    refreshSyncState,
  } = useSyncStatus()

  const [notice, setNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null)
  const [warmingCache, setWarmingCache] = useState(false)

  async function handleManualSync() {
    const result = await syncNow({ refreshCache: true })
    setNotice({
      type: result.ok ? 'ok' : 'err',
      text: result.message,
    })
  }

  function handleToggleAutoSync() {
    const nextEnabled = !autoSyncEnabled
    setAutoSyncEnabled(nextEnabled)
    setNotice({
      type: 'ok',
      text: nextEnabled
        ? 'Auto Sinkronisasi Selalu ON diaktifkan. Transaksi otomatis dikirim saat sinyal aktif.'
        : 'Auto Sinkronisasi dimatikan (Mode Manual). Anda tetap bisa menekan Sinkronisasi Sekarang kapan saja.',
    })
  }

  const syncStatusSummary = (() => {
    if (syncing) {
      return {
        label: 'Sedang Menyinkronkan...',
        badgeClass: 'bg-[#0A6EBD] text-white',
        hint: 'Sedang mengirim antrean transaksi dan memperbarui data lokal dengan server.',
      }
    }
    if (sessionNeedsReauth || authRequiredCount > 0) {
      return {
        label: 'Perlu Masuk Ulang',
        badgeClass: 'bg-[#FEF3C7] text-[#B45309]',
        hint: 'Data tetap aman tersimpan di perangkat. Silakan masuk ulang agar sinkronisasi berjalan.',
      }
    }
    if (!isOnline) {
      return {
        label: 'Menunggu Koneksi / Tersimpan Lokal',
        badgeClass: 'bg-[#063A5E] text-white',
        hint: autoSyncEnabled
          ? 'Sinyal internet sedang putus. Begitu online kembali, transaksi dikirim otomatis.'
          : 'Sinyal internet sedang putus. Data tetap aman tersimpan lokal di perangkat.',
      }
    }
    if (lastError && pendingCount > 0) {
      return {
        label: 'Kendala Sinkronisasi',
        badgeClass: 'bg-[#FEE2E2] text-[#DC2626]',
        hint: lastError,
      }
    }
    if (!autoSyncEnabled) {
      return {
        label: 'Mode Manual (Auto Sinkron OFF)',
        badgeClass: 'bg-[#EFF8FD] text-[#5B7A8C]',
        hint: 'Tekan tombol Sinkronisasi Sekarang kapan saja untuk mengirim antrean data.',
      }
    }
    if (pendingCount > 0) {
      return {
        label: 'Auto Sinkronisasi Aktif',
        badgeClass: 'bg-[#D9F0FB] text-[#063A5E]',
        hint: `Ada ${pendingCount} data menunggu antrean aman. Otomatis dikirim tanpa duplikasi.`,
      }
    }
    return {
      label: 'Tersinkronisasi',
      badgeClass: 'bg-[#D9F0FB] text-[#0A6EBD]',
      hint: 'Auto Sinkronisasi aktif. Semua data di HP sudah selaras dengan server.',
    }
  })()

  async function handleRefreshLocalCache() {
    if (!isOnline || !user) {
      setNotice({
        type: 'err',
        text: 'Nyalakan internet dulu untuk memperbarui simpanan data lokal HP.',
      })
      return
    }
    setWarmingCache(true)
    try {
      await warmTenantOfflineCache(user)
      refreshSyncState()
      setNotice({
        type: 'ok',
        text: 'Data lokal HP (barang, pelanggan, pengaturan, & kas) berhasil diperbarui.',
      })
    } finally {
      setWarmingCache(false)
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

  const cacheRows = [
    {
      label: 'Item Smart Search',
      count: storageSummary.cache_counts.smart_search_items || 0,
    },
    {
      label: 'Stok & Gudang',
      count: storageSummary.cache_counts.inventory_stock || 0,
    },
    {
      label: 'Pelanggan & Piutang',
      count: storageSummary.cache_counts.customers_kol || 0,
    },
    {
      label: 'Pengaturan Usaha',
      count: storageSummary.cache_counts.vendor_settings || 0,
    },
    {
      label: 'Ringkasan Kas',
      count: storageSummary.cache_counts.cash_summary || 0,
    },
    {
      label: 'Akun Offline Tersimpan',
      count: storageSummary.vault_accounts_count || 0,
    },
  ]

  return (
    <AppShell title="Data Lokal & Antrean" subtitle="Penyimpanan Offline">
      <div className="mx-auto flex w-full max-w-3xl flex-col gap-[8px] lg:gap-4">
        {/* Header Halaman Penuh */}
        <section className="pond-card anim-panel-enter flex flex-wrap items-center justify-between gap-2 p-[8px] lg:p-4">
          <div className="flex min-w-0 items-center gap-2">
            <Link
              to="/app"
              className="anim-bounce-btn inline-flex min-h-[44px] shrink-0 items-center rounded-[12px] border border-[var(--border)] bg-[var(--blue-water-bg-2)] px-3 text-[12px] font-bold text-[var(--blue-deep)] hover:bg-[var(--aqua-soft)]"
            >
              &larr; Kembali
            </Link>
            <div className="min-w-0">
              <h1 className="pond-h1 text-[var(--blue-navy-text)]">Data Lokal &amp; Sinkron</h1>
              <p className="pond-meta text-[var(--text-muted)]">
                Simpanan data per usaha &amp; antrean transaksi otomatis saat sinyal kembali.
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={syncing}
            data-testid="sync-now-manual-btn"
            onClick={() => void handleManualSync()}
            className="pond-btn-primary anim-bounce-btn inline-flex min-h-[46px] w-full items-center justify-center gap-2 px-4 text-[13px] font-extrabold disabled:opacity-55 sm:w-auto"
          >
            {syncing && <NiatraLogoLoader size="xs" showLabel={false} label="Sedang menyinkronkan..." />}
            <span>{syncing ? 'Menyinkronkan...' : 'Sinkronisasi Sekarang'}</span>
          </button>
        </section>

        {/* Pengaturan Auto Sinkronisasi Selalu ON + Status Ramah Petani */}
        <section
          aria-label="Pengaturan Auto Sinkronisasi"
          data-testid="auto-sync-control-card"
          className="pond-card anim-panel-enter flex flex-col gap-2.5 border-[#0A6EBD]/25 bg-white p-3 lg:p-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="pond-h2 text-[#063A5E]">Auto Sinkronisasi Selalu ON</h2>
                <span
                  data-testid="auto-sync-status-badge"
                  className={`pond-chip px-2.5 py-0.5 text-[11px] font-extrabold ${syncStatusSummary.badgeClass}`}
                >
                  {syncStatusSummary.label}
                </span>
              </div>
              <p className="pond-meta mt-1 text-[#355E78]">{syncStatusSummary.hint}</p>
              {lastSyncedAt && (
                <p className="pond-meta mt-0.5 font-semibold text-[#5B7A8C]">
                  Terakhir sinkron: {formatEpochMillis(lastSyncedAt)}
                </p>
              )}
            </div>

            <button
              type="button"
              role="switch"
              aria-checked={autoSyncEnabled}
              data-testid="toggle-auto-sync-always-on"
              onClick={handleToggleAutoSync}
              className={`inline-flex min-h-[44px] min-w-[132px] shrink-0 items-center justify-center gap-2 rounded-[14px] border px-3.5 text-[12.5px] font-extrabold transition ${
                autoSyncEnabled
                  ? 'border-[#0A6EBD] bg-[#0A6EBD] text-white hover:bg-[#0E7CC7]'
                  : 'border-[#D6EBF7] bg-[#EFF8FD] text-[#063A5E] hover:bg-[#D9F0FB]'
              }`}
            >
              <span
                aria-hidden="true"
                className={`h-2.5 w-2.5 rounded-full ${
                  autoSyncEnabled ? 'bg-[#2EC5E6]' : 'bg-[#5B7A8C]/50'
                }`}
              />
              <span>{autoSyncEnabled ? 'ON • Aktif' : 'OFF • Manual'}</span>
            </button>
          </div>
        </section>

        {notice && (
          <div
            role="status"
            className={`pond-body rounded-[14px] border p-3 font-semibold ${
              notice.type === 'ok'
                ? 'border-[var(--blue-pond)]/30 bg-[var(--aqua-soft)] text-[var(--blue-deep)]'
                : 'border-[var(--danger)]/35 bg-[var(--danger-bg)] text-[var(--danger)]'
            }`}
          >
            {notice.text}
          </div>
        )}

        {/* Kartu Ringkasan Koneksi & Antrean */}
        <section className="pond-card grid grid-cols-2 gap-[6px] p-[8px] lg:grid-cols-4 lg:p-4">
          <div className="rounded-[12px] border border-[var(--border)] bg-[var(--blue-water-bg-2)] p-2.5">
            <p className="pond-meta text-[var(--text-muted)]">Status Sinyal</p>
            <div className="mt-1 flex flex-wrap items-center gap-1.5">
              <span
                className={`pond-chip pond-meta px-2.5 py-0.5 font-bold ${
                  isOnline ? 'bg-[#0A6EBD] text-white' : 'bg-[#063A5E] text-white'
                }`}
              >
                {isOnline ? 'Online' : 'Offline'}
              </span>
              {isOfflineSession && (
                <span className="pond-meta font-bold text-[#063A5E]">Sesi Offline</span>
              )}
            </div>
          </div>

          <div className="rounded-[12px] border border-[var(--border)] bg-[var(--blue-water-bg-2)] p-2.5">
            <p className="pond-meta text-[var(--text-muted)]">Menunggu Kirim</p>
            <p className="mt-0.5 text-[18px] font-extrabold text-[var(--blue-deep)] tabular-nums">
              {pendingCount}
            </p>
          </div>

          <div className="rounded-[12px] border border-[var(--border)] bg-[var(--blue-water-bg-2)] p-2.5">
            <p className="pond-meta text-[var(--text-muted)]">Sudah Terkirim</p>
            <p className="mt-0.5 text-[18px] font-extrabold text-[#0A6EBD] tabular-nums">
              {syncedCount}
            </p>
          </div>

          <div className="rounded-[12px] border border-[var(--border)] bg-[var(--blue-water-bg-2)] p-2.5">
            <p className="pond-meta text-[var(--text-muted)]">Bentrok Data</p>
            <p className="mt-0.5 text-[18px] font-extrabold text-[var(--blue-navy-text)] tabular-nums">
              {conflictCount}
            </p>
          </div>
        </section>

        {/* Penyimpanan Internal Lokal (Per Tenant) */}
        <section className="pond-card flex flex-col gap-2 p-[8px] lg:p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="pond-h2 text-[var(--blue-navy-text)]">
                Penyimpanan Lokal HP ({isHybrid ? 'SQLite Android' : 'Browser Lokal'})
              </h2>
              <p className="pond-meta text-[var(--text-muted)]">
                Terisolasi aman untuk usaha ini agar kasir tetap jalan walau sinyal putus.
              </p>
            </div>
            <button
              type="button"
              disabled={!isOnline || warmingCache}
              onClick={() => void handleRefreshLocalCache()}
              className="inline-flex min-h-[44px] items-center rounded-[12px] border border-[var(--border)] bg-[var(--blue-water-bg-2)] px-3.5 text-[12px] font-bold text-[#063A5E] hover:bg-[var(--aqua-soft)] disabled:opacity-55"
            >
              {warmingCache ? 'Menyimpan...' : 'Perbarui Cache Lokal'}
            </button>
          </div>

          <div className="anim-stagger-group grid grid-cols-2 gap-[6px] lg:grid-cols-3">
            {cacheRows.map((row) => (
              <div
                key={row.label}
                className="anim-stagger-item flex items-center justify-between rounded-[12px] border border-[var(--border)] bg-[var(--blue-water-bg-2)] px-3 py-2"
              >
                <span className="text-[11.5px] font-semibold text-[var(--blue-navy-text)]">
                  {row.label}
                </span>
                <span className="pond-chip bg-[#D9F0FB] px-2 py-0.5 text-[11px] font-extrabold text-[#063A5E] tabular-nums">
                  {row.count}
                </span>
              </div>
            ))}
          </div>
        </section>

        {authRequiredCount > 0 && (
          <div
            role="alert"
            className="flex flex-wrap items-center justify-between gap-2 rounded-[14px] bg-[#F59E0B] p-3 text-[#0B2A3F]"
          >
            <p className="pond-body font-bold">
              Sesi login habis. Masuk ulang agar antrean terkirim otomatis.
            </p>
            <Link
              to="/login"
              className="inline-flex min-h-[44px] items-center rounded-[12px] bg-[#063A5E] px-4 text-[12px] font-bold text-white"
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

        {queueItems.length === 0 ? (
          <div className="pond-card flex flex-col items-center justify-center p-6 text-center">
            <span className="pond-chip pond-meta bg-[var(--aqua-soft)] px-3 py-1 font-bold text-[#0A6EBD]">
              Sinkron 100%
            </span>
            <p className="pond-h2 mt-2 text-[var(--blue-navy-text)]">
              Belum ada antrean tertunda. Semua transaksi aman terkirim.
            </p>
          </div>
        ) : (
          <div className="flex flex-col gap-[6px]">
            {queueItems.map((item, idx) => {
              const badge = statusBadgeMeta(item.status)
              const canRetry = item.status === 'FAILED' || item.status === 'CONFLICT'
              return (
                <article
                  key={item.client_request_id}
                  style={getStaggerStyle(idx)}
                  className="pond-card anim-stagger-card flex flex-col gap-1.5 p-[8px] lg:p-3.5"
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

                  {canRetry && (
                    <div className="flex justify-end pt-0.5">
                      <button
                        type="button"
                        onClick={() => handleRetryItem(item.client_request_id)}
                        className="pond-btn-primary min-h-[44px] px-4 text-[12.5px]"
                      >
                        Kirim Ulang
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
