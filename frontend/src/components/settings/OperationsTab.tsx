import { useState } from 'react'
import { BackupExportPanel } from './operations/BackupExportPanel'
import { MessageTemplatesPanel } from './operations/MessageTemplatesPanel'
import { ShippingPackingPanel } from './operations/ShippingPackingPanel'

type OperationsSubTab = 'templates' | 'shipping' | 'backup'

const SUB_PILLS: Array<{ id: OperationsSubTab; label: string }> = [
  { id: 'templates', label: 'Template Pesan' },
  { id: 'shipping', label: 'Ekspedisi & Packing' },
  { id: 'backup', label: 'Backup Data' },
]

interface OperationsTabProps {
  isOwner: boolean
  canEditOperations: boolean
  farmName?: string | null
  onFeedback: (type: 'ok' | 'err', text: string) => void
}

export function OperationsTab({
  isOwner,
  canEditOperations,
  farmName,
  onFeedback,
}: OperationsTabProps) {
  const [activeSubTab, setActiveSubTab] = useState<OperationsSubTab>('templates')

  if (!canEditOperations) {
    return (
      <section className="pond-card border-[var(--blue-pond)]/25 bg-[var(--aqua-soft)]/50 p-4">
        <span className="pond-chip pond-meta bg-[var(--blue-pond)] px-2 py-0.5 font-bold text-white">
          Akses Terbatas
        </span>
        <h2 className="pond-h2 mt-2 text-[var(--blue-navy-text)]">
          Pengaturan Operasional Terkunci
        </h2>
        <p className="pond-body mt-1 text-[var(--blue-deep)]">
          Hanya Pemilik atau Admin Cabang yang dapat mengelola template pesan, ekspedisi koi, dan
          packing.
        </p>
      </section>
    )
  }

  return (
    <div className="flex flex-col gap-[8px] lg:gap-4">
      <div
        role="tablist"
        aria-label="Menu Operasional Pengaturan"
        className="no-scrollbar flex items-center gap-[6px] overflow-x-auto pb-0.5"
      >
        {SUB_PILLS.map((pill) => {
          const active = activeSubTab === pill.id
          return (
            <button
              key={pill.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setActiveSubTab(pill.id)}
              className={`relative flex h-[30px] shrink-0 items-center gap-1.5 rounded-full border px-3 text-[12px] font-bold whitespace-nowrap transition ${
                active
                  ? 'border-[var(--blue-pond)] bg-[var(--blue-pond)] text-white shadow-sm'
                  : 'border-[var(--border)] bg-white text-[var(--blue-navy-text)] hover:border-[var(--blue-pond)]/40'
              }`}
            >
              {active && <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-white" />}
              {pill.label}
            </button>
          )
        })}
      </div>

      {activeSubTab === 'templates' && (
        <MessageTemplatesPanel farmName={farmName} onFeedback={onFeedback} />
      )}
      {activeSubTab === 'shipping' && <ShippingPackingPanel onFeedback={onFeedback} />}
      {activeSubTab === 'backup' && (
        <BackupExportPanel isOwner={isOwner} onFeedback={onFeedback} />
      )}
    </div>
  )
}
