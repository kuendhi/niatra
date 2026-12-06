import { useCallback, useEffect, useState } from 'react'
import { AccessGuardNotice } from '../../components/AccessGuardNotice'
import { AppShell } from '../../components/AppShell'
import { CardLoadingSkeleton } from '../../components/CardLoadingSkeleton'
import { PosReceiptSettingsTab } from '../../components/settings/PosReceiptSettingsTab'
import {
  SettingsFeedbackBanner,
  SettingsPageHeader,
} from '../../components/settings/SettingsPageHeader'
import { ApiError, apiRequest } from '../../services/api'
import { useAuth } from '../../stores/authStore'
import type { PosSettings, ProfileSettings } from '../../types/niatra'
import { useAccess } from '../../utils/access'

export function SettingsPosTaxPage() {
  const { user } = useAuth()
  const { canAccess } = useAccess()
  const canViewSettings = canAccess('settings', 'view')
  const canEdit = canAccess('settings', 'create_edit') || user?.role === 'branch_admin'

  const [posSettings, setPosSettings] = useState<PosSettings | null>(null)
  const [profile, setProfile] = useState<ProfileSettings | null>(null)
  const [loading, setLoading] = useState(true)
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null)

  const showFeedback = useCallback((type: 'ok' | 'err', text: string) => {
    setFeedback({ type, text })
  }, [])

  useEffect(() => {
    if (!canViewSettings) {
      setLoading(false)
      return
    }
    let active = true
    setLoading(true)
    Promise.all([
      apiRequest<PosSettings>('/v1/settings/pos'),
      apiRequest<ProfileSettings>('/v1/settings/profile'),
    ])
      .then(([posRes, profRes]) => {
        if (!active) return
        setPosSettings(posRes)
        setProfile(profRes)
      })
      .catch((err) => {
        if (!active) return
        showFeedback('err', err instanceof ApiError ? err.message : 'Gagal memuat kasir & pajak.')
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [canViewSettings, showFeedback])

  return (
    <AppShell title="Kasir, Pajak & Struk" subtitle="Switch PKP/UMKM & Thermal">
      {!canViewSettings ? (
        <AccessGuardNotice
          badgeText="Akses Terbatas"
          title="Pengaturan Kasir & Pajak Terkunci"
          message="Peran Anda belum memiliki izin untuk membuka Pengaturan Farm."
        />
      ) : (
        <div className="flex flex-col gap-[8px] lg:gap-4">
          <SettingsPageHeader
            title="Kasir, Pajak (PKP/UMKM) & Struk"
            subtitle="Atur status PKP/Non-PKP, tarif PPN/PPh Final, lebar kertas thermal, dan live preview struk."
          />
          <SettingsFeedbackBanner feedback={feedback} />
          {loading ? (
            <CardLoadingSkeleton variant="detail" label="Menyiapkan pengaturan kasir, pajak & struk..." />
          ) : (
            <PosReceiptSettingsTab
              posSettings={posSettings}
              profile={profile}
              canEdit={canEdit}
              onPosUpdated={setPosSettings}
              onFeedback={showFeedback}
            />
          )}
        </div>
      )}
    </AppShell>
  )
}
