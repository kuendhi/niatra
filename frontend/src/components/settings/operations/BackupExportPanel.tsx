import { useState } from 'react'
import { ApiError, apiDownloadBlob } from '../../../services/api'
import type { ExportDatasetType } from '../../../types/niatra'

interface ExportCardDef {
  dataset: ExportDatasetType
  title: string
  desc: string
}

const EXPORT_ITEMS: ExportCardDef[] = [
  {
    dataset: 'koi',
    title: 'Katalog Koi (CSV)',
    desc: 'SKU, varietas, ukuran, harga modal/jual, & stok.',
  },
  {
    dataset: 'branches_ponds',
    title: 'Cabang & Kolam (CSV)',
    desc: 'Data seluruh cabang, kolam koi, & gudang pakan.',
  },
  {
    dataset: 'shipping_packing',
    title: 'Ekspedisi & Packing (CSV)',
    desc: 'Daftar tarif pengiriman & biaya box oksigen.',
  },
  {
    dataset: 'transactions',
    title: 'Riwayat Transaksi (CSV)',
    desc: 'Rekap nota penjualan kasir & status pembayaran.',
  },
]

interface BackupExportPanelProps {
  isOwner: boolean
  onFeedback: (type: 'ok' | 'err', text: string) => void
}

export function BackupExportPanel({ isOwner, onFeedback }: BackupExportPanelProps) {
  const [downloading, setDownloading] = useState<ExportDatasetType | null>(null)

  if (!isOwner) {
    return (
      <section className="pond-card border-[var(--blue-pond)]/25 bg-[var(--aqua-soft)]/50 p-4">
        <span className="pond-chip pond-meta bg-[var(--blue-pond)] px-2 py-0.5 font-bold text-white">
          Khusus Pemilik (Owner)
        </span>
        <h3 className="pond-h2 mt-2 text-[var(--blue-navy-text)]">Akses Backup Terbatas</h3>
        <p className="pond-body mt-1 text-[var(--blue-deep)]">
          Hanya Pemilik (Owner) yang dapat mengekspor dan mengunduh backup CSV data Farm.
        </p>
      </section>
    )
  }

  async function handleDownload(dataset: ExportDatasetType) {
    if (downloading) return
    setDownloading(dataset)
    try {
      const filename = await apiDownloadBlob(
        `/v1/settings/operations/export/${dataset}`,
        `niatra_${dataset}.csv`,
      )
      onFeedback('ok', `Backup "${filename}" berhasil diunduh dan siap dibuka di Excel.`)
    } catch (err) {
      onFeedback(
        'err',
        err instanceof ApiError ? err.message : 'Gagal mengunduh file backup CSV.',
      )
    } finally {
      setDownloading(null)
    }
  }

  return (
    <section className="pond-card p-3 lg:p-5">
      <div>
        <h3 className="pond-h2 text-[var(--blue-navy-text)]">Backup &amp; Ekspor Data Mandiri</h3>
        <p className="pond-meta mt-0.5 text-[var(--text-muted)]">
          Format CSV UTF-8 BOM (rapi langsung saat dibuka di Microsoft Excel) &amp; tercatat di
          Audit Log.
        </p>
      </div>

      <div className="mt-3 grid grid-cols-2 gap-[6px] lg:grid-cols-4 lg:gap-3">
        {EXPORT_ITEMS.map((item) => {
          const isBusy = downloading === item.dataset
          return (
            <article
              key={item.dataset}
              className="flex flex-col justify-between rounded-[14px] border border-[var(--border)] bg-[var(--blue-water-bg-2)] p-2.5 lg:p-3.5"
            >
              <div>
                <span className="pond-chip pond-meta bg-[var(--aqua-soft)] px-2 py-0.5 font-bold text-[var(--blue-pond)]">
                  Excel CSV
                </span>
                <h4 className="pond-h2 mt-1.5 text-[var(--blue-navy-text)]">{item.title}</h4>
                <p className="pond-meta mt-0.5 text-[var(--text-muted)]">{item.desc}</p>
              </div>

              <button
                type="button"
                disabled={Boolean(downloading)}
                onClick={() => void handleDownload(item.dataset)}
                className="pond-btn-primary mt-2.5 flex h-[38px] w-full items-center justify-center gap-1.5 px-2 text-[12.5px] disabled:opacity-60"
              >
                {isBusy ? (
                  <>
                    <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-white border-t-transparent" />
                    <span>Mengunduh...</span>
                  </>
                ) : (
                  'Unduh CSV'
                )}
              </button>
            </article>
          )
        })}
      </div>
    </section>
  )
}
