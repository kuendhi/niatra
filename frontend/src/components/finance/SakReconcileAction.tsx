import { useState } from 'react'
import {
  reconcileSakJournals,
  type SakJournalReconcileResponseDto,
} from '../../services/financeService'
import { useAccess } from '../../utils/access'
import { showNiatraToast } from '../../utils/androidBridge'
import { formatRupiah } from '../../utils/formatters'
import { BottomSheetModal } from '../BottomSheetModal'

interface SakReconcileActionProps {
  onReconciled?: () => void
  compact?: boolean
}

const DETAIL_LABELS: Record<string, string> = {
  duplicates_removed: 'Jurnal ganda dibersihkan',
  orphans_removed: 'Jurnal yatim dibersihkan',
  fallback_3102_cleaned: 'Baris 3102 Gudang Fallback dibersihkan',
  manual_3102_reclassified: 'Stok 3102 dipindah ke 2101 Utang Usaha',
  missing_journals_added: 'Jurnal transaksi/tagihan dilengkapi',
  entry_numbers_fixed: 'Nomor jurnal diseragamkan (JRN-...)',
  header_totals_fixed: 'Total header Debit/Kredit disesuaikan',
  tax_records_reconciled: 'Catatan pajak dirapikan',
}

export function SakReconcileAction({ onReconciled, compact = false }: SakReconcileActionProps) {
  const { canAccess } = useAccess()
  const canReconcile = canAccess('finance_sak', 'create_edit')

  const [modalOpen, setModalOpen] = useState(false)
  const [busyMode, setBusyMode] = useState<'idle' | 'preview' | 'apply'>('idle')
  const [errorMsg, setErrorMsg] = useState('')
  const [lastResult, setLastResult] = useState<SakJournalReconcileResponseDto | null>(null)

  if (!canReconcile) return null

  async function runReconcile(dryRun: boolean) {
    if (busyMode !== 'idle') return
    setBusyMode(dryRun ? 'preview' : 'apply')
    setErrorMsg('')
    try {
      const res = await reconcileSakJournals({ dryRun })
      setLastResult(res)
      if (!dryRun) {
        showNiatraToast(res.message, 'info')
        onReconciled?.()
      }
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Gagal menyinkronkan jurnal SAK. Coba lagi.',
      )
    } finally {
      setBusyMode('idle')
    }
  }

  return (
    <>
      <button
        type="button"
        data-testid="sak-reconcile-trigger-btn"
        onClick={() => {
          setErrorMsg('')
          setModalOpen(true)
        }}
        className={
          compact
            ? 'anim-bounce-btn inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-[12px] border border-[#0A6EBD]/40 bg-[#E6F4FB] px-3.5 text-[12px] font-extrabold text-[#063A5E] hover:bg-[#D5ECF8]'
            : 'anim-bounce-btn inline-flex min-h-[44px] items-center justify-center gap-2 rounded-[12px] bg-[#0A6EBD] px-4 text-[13px] font-extrabold text-white shadow-sm hover:bg-[#063A5E]'
        }
      >
        <svg
          aria-hidden="true"
          viewBox="0 0 24 24"
          className="h-4 w-4 shrink-0"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.2"
        >
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15"
          />
        </svg>
        <span>Sinkronkan &amp; Rapikan Jurnal</span>
      </button>

      <BottomSheetModal
        open={modalOpen}
        title="Sinkronkan & Rapikan Jurnal SAK"
        onClose={() => {
          if (busyMode === 'idle') setModalOpen(false)
        }}
      >
        <div className="flex flex-col gap-3 text-[#0B2A3F]">
          <div className="rounded-[12px] border border-[#2EC5E6]/50 bg-[#E6F4FB] p-3 text-[12.5px] leading-relaxed text-[#063A5E]">
            <p className="font-bold">Apa yang dilakukan tombol ini?</p>
            <p className="mt-1">
              Sistem akan memeriksa catatan pembukuan farm Anda secara aman, membersihkan entri ganda
              bila ada, melengkapi jurnal transaksi yang belum masuk, dan memastikan Debit = Kredit
              seimbang.
            </p>
          </div>

          {errorMsg && (
            <div className="rounded-[12px] border border-[var(--danger)]/35 bg-[var(--danger-bg)] px-3 py-2 text-[12px] font-semibold text-[var(--danger)]">
              {errorMsg}
            </div>
          )}

          {lastResult && (
            <div
              data-testid="sak-reconcile-result-card"
              className="rounded-[14px] border border-[#0A6EBD]/30 bg-white p-3 shadow-sm"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="rounded-full bg-[#E6F4FB] px-2.5 py-0.5 text-[11px] font-extrabold text-[#0A6EBD]">
                  {lastResult.dry_run ? 'Hasil Pratinjau (Belum Diubah)' : 'Hasil Sinkronisasi'}
                </span>
                <span className="text-[11.5px] font-extrabold text-[#063A5E]">
                  {lastResult.is_balanced ? 'Saldo Debit = Kredit Seimbang' : 'Perlu Pemeriksaan'}
                </span>
              </div>

              <p className="mt-2 text-[13px] font-bold text-[#063A5E]">{lastResult.message}</p>

              <div className="mt-2.5 grid grid-cols-3 gap-1.5 text-center">
                <div className="rounded-[10px] bg-[#E6F4FB]/70 p-2">
                  <p className="text-[10.5px] font-semibold text-[#355E78]">Diperiksa</p>
                  <p className="text-[15px] font-extrabold text-[#063A5E]">
                    {lastResult.checked_count}
                  </p>
                </div>
                <div className="rounded-[10px] bg-[#E6F4FB]/70 p-2">
                  <p className="text-[10.5px] font-semibold text-[#355E78]">Dirapikan</p>
                  <p className="text-[15px] font-extrabold text-[#0A6EBD]">
                    {lastResult.fixed_or_added_count}
                  </p>
                </div>
                <div className="rounded-[10px] bg-[#E6F4FB]/70 p-2">
                  <p className="text-[10.5px] font-semibold text-[#355E78]">Ganda Dihapus</p>
                  <p className="text-[15px] font-extrabold text-[#063A5E]">
                    {lastResult.removed_duplicates_count}
                  </p>
                </div>
              </div>

              <div className="mt-2 flex flex-wrap justify-between gap-1 rounded-[10px] bg-[#F5FBFE] px-2.5 py-2 text-[11.5px] font-bold text-[#063A5E]">
                <span>Total Debit: {formatRupiah(lastResult.balanced_debit)}</span>
                <span>Total Kredit: {formatRupiah(lastResult.balanced_credit)}</span>
              </div>

              {lastResult.details && (
                <details className="mt-2 rounded-[10px] border border-[var(--border-soft)] px-2.5 py-1.5 text-[11.5px]">
                  <summary className="cursor-pointer font-bold text-[#0A6EBD]">
                    Lihat rincian teknis
                  </summary>
                  <ul className="mt-1.5 space-y-1 text-[#355E78]">
                    {Object.entries(lastResult.details).map(([key, val]) => (
                      <li key={key} className="flex justify-between gap-2">
                        <span>{DETAIL_LABELS[key] || key}</span>
                        <strong className="text-[#063A5E]">{val}</strong>
                      </li>
                    ))}
                  </ul>
                </details>
              )}
            </div>
          )}

          <div className="flex flex-col gap-2 pt-1 sm:flex-row">
            <button
              type="button"
              data-testid="sak-reconcile-confirm-btn"
              disabled={busyMode !== 'idle'}
              onClick={() => void runReconcile(false)}
              className="anim-bounce-btn inline-flex min-h-[44px] flex-1 items-center justify-center rounded-[12px] bg-[#0A6EBD] px-4 text-[13px] font-extrabold text-white hover:bg-[#063A5E] disabled:opacity-60"
            >
              {busyMode === 'apply' ? 'Sedang Menyinkronkan...' : 'Ya, Sinkronkan Sekarang'}
            </button>
            <button
              type="button"
              data-testid="sak-reconcile-preview-btn"
              disabled={busyMode !== 'idle'}
              onClick={() => void runReconcile(true)}
              className="anim-bounce-btn inline-flex min-h-[44px] items-center justify-center rounded-[12px] border border-[#0A6EBD]/40 bg-[#E6F4FB] px-3.5 text-[12.5px] font-bold text-[#063A5E] hover:bg-[#D5ECF8] disabled:opacity-60"
            >
              {busyMode === 'preview' ? 'Memeriksa...' : 'Cek Dulu (Pratinjau)'}
            </button>
            <button
              type="button"
              disabled={busyMode !== 'idle'}
              onClick={() => setModalOpen(false)}
              className="anim-bounce-btn inline-flex min-h-[44px] items-center justify-center rounded-[12px] border border-[var(--border)] bg-white px-3.5 text-[12.5px] font-bold text-[#0B2A3F] hover:bg-[#E6F4FB]/50 disabled:opacity-60"
            >
              Batal
            </button>
          </div>
        </div>
      </BottomSheetModal>
    </>
  )
}
