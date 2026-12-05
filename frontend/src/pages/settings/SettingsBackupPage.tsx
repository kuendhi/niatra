import { useCallback, useState } from 'react'
import { AppShell } from '../../components/AppShell'
import { BackupExportPanel } from '../../components/settings/operations/BackupExportPanel'
import {
  SettingsFeedbackBanner,
  SettingsPageHeader,
} from '../../components/settings/SettingsPageHeader'
import { useAuth } from '../../stores/authStore'

export function SettingsBackupPage() {
  const { user } = useAuth()
  const isOwner = user?.role === 'owner'
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null)

  const handleFeedback = useCallback((type: 'ok' | 'err', text: string) => {
    setFeedback({ type, text })
  }, [])

  return (
    <AppShell title="Backup Data" subtitle="Ekspor CSV Mandiri">
      <div className="flex flex-col gap-[8px] lg:gap-4">
        <SettingsPageHeader
          title="Backup & Ekspor Data (CSV)"
          subtitle="Unduh data Farm dalam format CSV UTF-8 BOM aman anti-Formula Injection."
        />
        <SettingsFeedbackBanner feedback={feedback} />
        <BackupExportPanel isOwner={isOwner} onFeedback={handleFeedback} />
      </div>
    </AppShell>
  )
}
