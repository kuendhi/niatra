import { useCallback, useEffect, useRef, useState, type KeyboardEvent } from 'react'
import { useSearchParams } from 'react-router-dom'
import { AccessGuardNotice } from '../components/AccessGuardNotice'
import { AppShell } from '../components/AppShell'
import { CardLoadingSkeleton } from '../components/CardLoadingSkeleton'
import { BranchPondSettingsTab } from '../components/settings/BranchPondSettingsTab'
import { IntegrationsTab } from '../components/settings/IntegrationsTab'
import { OperationsTab } from '../components/settings/OperationsTab'
import { PaymentCashSettingsTab } from '../components/settings/PaymentCashSettingsTab'
import { PosReceiptSettingsTab } from '../components/settings/PosReceiptSettingsTab'
import { ProfileSettingsTab } from '../components/settings/ProfileSettingsTab'
import { TeamAccessSettingsTab } from '../components/settings/TeamAccessSettingsTab'
import { ApiError, apiRequest } from '../services/api'
import { useAuth } from '../stores/authStore'
import type { PaymentAccountItem, PosSettings, ProfileSettings } from '../types/niatra'
import { useAccess } from '../utils/access'

type SettingsTabId =
  | 'profile'
  | 'branches'
  | 'pos'
  | 'payments'
  | 'team'
  | 'integrations'
  | 'operations'

const SETTINGS_TABS: Array<{ id: SettingsTabId; label: string }> = [
  { id: 'profile', label: 'Profil & Marketplace' },
  { id: 'branches', label: 'Cabang & Kolam' },
  { id: 'pos', label: 'Kasir & Struk' },
  { id: 'payments', label: 'Pembayaran & Kas' },
  { id: 'team', label: 'Tim & Akses' },
  { id: 'integrations', label: 'Integrasi' },
  { id: 'operations', label: 'Operasional' },
]

export function TenantSettingsPage() {
  const { user, refreshUser } = useAuth()
  const { canAccess, maxBranches: effectiveMaxBranches } = useAccess()
  const [searchParams, setSearchParams] = useSearchParams()
  const isOwner = user?.role === 'owner'
  const canViewSettings = canAccess('settings', 'view')
  const canEditPos = canAccess('settings', 'create_edit') || user?.role === 'branch_admin'
  const maxBranches = effectiveMaxBranches || user?.tenant?.max_branches || 1

  const initialParam = searchParams.get('tab') as SettingsTabId | null
  const validInitial =
    initialParam && SETTINGS_TABS.some((t) => t.id === initialParam) ? initialParam : 'profile'

  const [activeTab, setActiveTab] = useState<SettingsTabId>(validInitial)
  const [loading, setLoading] = useState(true)
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null)

  const [profile, setProfile] = useState<ProfileSettings | null>(null)
  const [posSettings, setPosSettings] = useState<PosSettings | null>(null)
  const [bankAccounts, setBankAccounts] = useState<PaymentAccountItem[]>([])

  const tabRefs = useRef<Record<SettingsTabId, HTMLButtonElement | null>>({
    profile: null,
    branches: null,
    pos: null,
    payments: null,
    team: null,
    integrations: null,
    operations: null,
  })

  const showFeedback = useCallback((type: 'ok' | 'err', text: string) => {
    setFeedback({ type, text })
  }, [])

  const loadBanks = useCallback(async () => {
    try {
      const banks = await apiRequest<PaymentAccountItem[]>('/v1/settings/bank-accounts')
      setBankAccounts(banks)
    } catch (err) {
      showFeedback(
        'err',
        err instanceof ApiError ? err.message : 'Gagal memuat rekening bank.',
      )
    }
  }, [showFeedback])

  const loadSettingsBundle = useCallback(async () => {
    setLoading(true)
    try {
      const [profileRes, posRes, bankRes] = await Promise.all([
        apiRequest<ProfileSettings>('/v1/settings/profile'),
        apiRequest<PosSettings>('/v1/settings/pos'),
        apiRequest<PaymentAccountItem[]>('/v1/settings/bank-accounts'),
      ])
      setProfile(profileRes)
      setPosSettings(posRes)
      setBankAccounts(bankRes)
    } catch (err) {
      showFeedback(
        'err',
        err instanceof ApiError ? err.message : 'Gagal memuat pengaturan farm.',
      )
    } finally {
      setLoading(false)
    }
  }, [showFeedback])

  useEffect(() => {
    void loadSettingsBundle()
  }, [loadSettingsBundle])

  function selectTab(nextTab: SettingsTabId) {
    setActiveTab(nextTab)
    setFeedback(null)
    setSearchParams({ tab: nextTab }, { replace: true })
    tabRefs.current[nextTab]?.scrollIntoView({
      block: 'nearest',
      inline: 'nearest',
      behavior: 'smooth',
    })
  }

  function handleTabKeyDown(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    let targetIndex = index
    if (event.key === 'ArrowRight') {
      targetIndex = (index + 1) % SETTINGS_TABS.length
    } else if (event.key === 'ArrowLeft') {
      targetIndex = (index - 1 + SETTINGS_TABS.length) % SETTINGS_TABS.length
    } else if (event.key === 'Home') {
      targetIndex = 0
    } else if (event.key === 'End') {
      targetIndex = SETTINGS_TABS.length - 1
    } else {
      return
    }
    event.preventDefault()
    const nextTab = SETTINGS_TABS[targetIndex].id
    selectTab(nextTab)
    tabRefs.current[nextTab]?.focus()
  }

  if (!canViewSettings) {
    return (
      <AppShell title="Pengaturan Farm">
        <AccessGuardNotice
          badgeText="Akses Terbatas"
          title="Pengaturan Farm Terkunci"
          message="Peran Anda belum memiliki izin untuk membuka halaman Pengaturan Farm."
        />
      </AppShell>
    )
  }

  return (
    <AppShell
      title="Pengaturan Farm"
      subtitle={profile?.name || user?.tenant?.name || 'Profil, cabang, kasir, bayar, & tim'}
    >
      <div className="flex flex-col gap-[8px] lg:gap-4">
        {/* 5 Tab Horizontal Sticky */}
        <div className="sticky top-[46px] z-20 -mx-[8px] bg-[var(--blue-water-bg)]/95 px-[8px] py-1.5 backdrop-blur-sm lg:top-0 lg:mx-0 lg:px-0">
          <div
            role="tablist"
            aria-label="Menu Pengaturan Farm"
            className="no-scrollbar flex items-center gap-[6px] overflow-x-auto"
          >
            {SETTINGS_TABS.map((tab, idx) => {
              const selected = activeTab === tab.id
              return (
                <button
                  key={tab.id}
                  ref={(el) => {
                    tabRefs.current[tab.id] = el
                  }}
                  type="button"
                  role="tab"
                  id={`settings-tab-${tab.id}`}
                  aria-selected={selected}
                  tabIndex={selected ? 0 : -1}
                  onClick={() => selectTab(tab.id)}
                  onKeyDown={(e) => handleTabKeyDown(e, idx)}
                  className={`anim-bounce-btn relative h-[34px] shrink-0 rounded-[10px] border px-3 text-[12.5px] font-bold whitespace-nowrap lg:px-4 lg:text-[13px] ${
                    selected
                      ? 'border-[var(--blue-pond)] bg-[var(--blue-pond)] text-white shadow-sm'
                      : 'border-[var(--border)] bg-white text-[var(--blue-navy-text)] hover:border-[var(--blue-pond)]/40'
                  }`}
                >
                  {tab.label}
                  {selected && (
                    <span
                      aria-hidden="true"
                      className="pointer-events-none absolute right-2.5 bottom-0 left-2.5 border-b-[2.5px] border-white/85"
                    />
                  )}
                </button>
              )
            })}
          </div>
        </div>

        {feedback && (
          <div
            role="status"
            aria-live="polite"
            className={`pond-body rounded-[14px] border p-2.5 font-semibold ${
              feedback.type === 'ok'
                ? 'border-[var(--blue-pond)]/30 bg-[var(--aqua-soft)] text-[var(--blue-deep)]'
                : 'border-[var(--danger)]/35 bg-[var(--danger-bg)] text-[var(--danger)]'
            }`}
          >
            {feedback.text}
          </div>
        )}

        {loading ? (
          <CardLoadingSkeleton variant="detail" label="Menyiapkan pengaturan Farm / Usaha..." />
        ) : (
          <div role="tabpanel" aria-labelledby={`settings-tab-${activeTab}`} className="anim-panel-enter">
            {activeTab === 'profile' && (
              <ProfileSettingsTab
                profile={profile}
                isOwner={isOwner}
                onProfileUpdated={setProfile}
                onFeedback={showFeedback}
                onRefreshUser={refreshUser}
              />
            )}

            {activeTab === 'branches' && (
              <BranchPondSettingsTab
                isOwner={isOwner}
                canEditPonds={canEditPos}
                maxBranches={maxBranches}
                onFeedback={showFeedback}
              />
            )}

            {activeTab === 'pos' && (
              <PosReceiptSettingsTab
                posSettings={posSettings}
                profile={profile}
                canEdit={canEditPos}
                onPosUpdated={setPosSettings}
                onFeedback={showFeedback}
              />
            )}

            {activeTab === 'payments' && (
              <PaymentCashSettingsTab
                posSettings={posSettings}
                bankAccounts={bankAccounts}
                isOwner={isOwner}
                canEditPos={canEditPos}
                onPosUpdated={setPosSettings}
                onReloadBanks={loadBanks}
                onFeedback={showFeedback}
              />
            )}

            {activeTab === 'team' && (
              <TeamAccessSettingsTab isOwner={isOwner} onFeedback={showFeedback} />
            )}

            {activeTab === 'integrations' && (
              <IntegrationsTab isOwner={isOwner} onFeedback={showFeedback} />
            )}

            {activeTab === 'operations' && (
              <OperationsTab
                isOwner={isOwner}
                canEditOperations={canEditPos}
                farmName={profile?.name || user?.tenant?.name}
                onFeedback={showFeedback}
              />
            )}
          </div>
        )}
      </div>
    </AppShell>
  )
}
