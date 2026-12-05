import { useState } from 'react'
import { AiIntegrationsPanel } from './integrations/AiIntegrationsPanel'
import { EmailIntegrationPanel } from './integrations/EmailIntegrationPanel'
import { PaymentGatewaysPanel } from './integrations/PaymentGatewaysPanel'
import { WhatsappGatewaysPanel } from './integrations/WhatsappGatewaysPanel'

type IntegrationSubTab = 'ai' | 'email' | 'payment' | 'whatsapp'

const SUB_PILLS: Array<{ id: IntegrationSubTab; label: string }> = [
  { id: 'ai', label: 'AI (LLM)' },
  { id: 'email', label: 'Email (SMTP)' },
  { id: 'payment', label: 'Payment Gateway' },
  { id: 'whatsapp', label: 'WhatsApp' },
]

interface IntegrationsTabProps {
  isOwner: boolean
  onFeedback: (type: 'ok' | 'err', text: string) => void
}

export function IntegrationsTab({ isOwner, onFeedback }: IntegrationsTabProps) {
  const [activeSubTab, setActiveSubTab] = useState<IntegrationSubTab>('ai')

  if (!isOwner) {
    return (
      <section className="pond-card border-[var(--blue-pond)]/25 bg-[var(--aqua-soft)]/50 p-4">
        <span className="pond-chip pond-meta bg-[var(--blue-pond)] px-2 py-0.5 font-bold text-white">
          Khusus Pemilik (Owner)
        </span>
        <h2 className="pond-h2 mt-2 text-[var(--blue-navy-text)]">Akses Integrasi Terbatas</h2>
        <p className="pond-body mt-1 text-[var(--blue-deep)]">
          Hanya Pemilik (Owner) yang dapat mengatur kunci API AI, SMTP Email, Payment Gateway, dan
          WhatsApp Gateway Farm.
        </p>
      </section>
    )
  }

  return (
    <div className="flex flex-col gap-[8px] lg:gap-4">
      {/* 4 Sub-Pill Horizontal Compact (tinggi 30px, gap 6px) */}
      <div
        role="tablist"
        aria-label="Kategori Integrasi Vendor"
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

      {activeSubTab === 'ai' && <AiIntegrationsPanel onFeedback={onFeedback} />}
      {activeSubTab === 'email' && <EmailIntegrationPanel onFeedback={onFeedback} />}
      {activeSubTab === 'payment' && <PaymentGatewaysPanel onFeedback={onFeedback} />}
      {activeSubTab === 'whatsapp' && <WhatsappGatewaysPanel onFeedback={onFeedback} />}
    </div>
  )
}
