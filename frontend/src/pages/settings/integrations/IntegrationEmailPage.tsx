import { useCallback, useEffect, useState, type FormEvent } from 'react'
import {
  IntegrationOwnerShell,
  SecretInput,
  TestMessageBox,
  TestStatusBadge,
} from '../../../components/settings/integrations/IntegrationShared'
import { ApiError } from '../../../services/api'
import {
  getEmailSettings,
  saveEmailSettings,
  testEmailSettings,
} from '../../../services/integrationService'
import { useAuth } from '../../../stores/authStore'
import type { EmailSettingItem } from '../../../types/niatra'

export function IntegrationEmailPage() {
  const { user } = useAuth()
  const isOwner = user?.role === 'owner'

  const [data, setData] = useState<EmailSettingItem | null>(null)
  const [loading, setLoading] = useState(isOwner)
  const [saving, setSaving] = useState(false)
  const [testing, setTesting] = useState(false)
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null)

  const [smtpHost, setSmtpHost] = useState('')
  const [smtpPort, setSmtpPort] = useState('587')
  const [encryption, setEncryption] = useState<'tls' | 'ssl' | 'none'>('tls')
  const [smtpUsername, setSmtpUsername] = useState('')
  const [smtpPassword, setSmtpPassword] = useState('')
  const [fromName, setFromName] = useState('')
  const [fromEmail, setFromEmail] = useState('')
  const [isActive, setIsActive] = useState(false)

  const [testRecipient, setTestRecipient] = useState('')
  const [lastLatency, setLastLatency] = useState<number | null>(null)

  const loadEmail = useCallback(async () => {
    if (!isOwner) {
      setLoading(false)
      return
    }
    setLoading(true)
    try {
      const res = await getEmailSettings()
      setData(res)
      setSmtpHost(res.smtp_host || '')
      setSmtpPort(String(res.smtp_port || 587))
      setEncryption(res.encryption || 'tls')
      setSmtpUsername(res.smtp_username || '')
      setSmtpPassword('')
      setFromName(res.from_name || '')
      setFromEmail(res.from_email || '')
      setIsActive(res.is_active)
      setTestRecipient((prev) => prev || res.from_email || '')
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof ApiError ? err.message : 'Gagal memuat konfigurasi SMTP Email.',
      })
    } finally {
      setLoading(false)
    }
  }, [isOwner])

  useEffect(() => {
    void loadEmail()
  }, [loadEmail])

  async function handleSave(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (saving) return
    setSaving(true)
    setFeedback(null)
    try {
      const updated = await saveEmailSettings({
        smtp_host: smtpHost.trim(),
        smtp_port: Number(smtpPort || 587),
        encryption,
        smtp_username: smtpUsername.trim(),
        smtp_password: smtpPassword.trim() || undefined,
        from_name: fromName.trim(),
        from_email: fromEmail.trim(),
        is_active: isActive,
      })
      setData(updated)
      setSmtpPassword('')
      setFeedback({ type: 'ok', text: 'Konfigurasi Email SMTP berhasil disimpan.' })
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof ApiError ? err.message : 'Gagal menyimpan konfigurasi SMTP.',
      })
    } finally {
      setSaving(false)
    }
  }

  async function handleTest(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (testing || !testRecipient.trim()) return
    setTesting(true)
    setFeedback(null)
    try {
      const result = await testEmailSettings(testRecipient.trim())
      setLastLatency(result.latency_ms)
      setData((prev) =>
        prev
          ? {
              ...prev,
              last_test_status: result.status,
              last_test_message: result.message,
              last_tested_at: result.tested_at,
            }
          : prev,
      )
      setFeedback({
        type: result.status === 'success' ? 'ok' : 'err',
        text: result.message,
      })
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof ApiError ? err.message : 'Gagal mengirim email tes.',
      })
    } finally {
      setTesting(false)
    }
  }

  return (
    <IntegrationOwnerShell
      appTitle="Integrasi Email (SMTP)"
      appSubtitle="Server SMTP & Uji Kirim Email"
      headerTitle="Integrasi Email (SMTP)"
      headerSubtitle="Atur server SMTP untuk mengirim nota dan notifikasi resmi Farm via email."
      feedback={feedback}
      loading={loading}
      loadingText="Menyiapkan konfigurasi SMTP Email..."
    >
      <div className="flex flex-col gap-[8px] lg:gap-4">
        <form onSubmit={handleSave} className="pond-card space-y-2.5 p-2.5 lg:p-5">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="pond-h2 text-[var(--blue-navy-text)]">Konfigurasi Server SMTP</h2>
              <p className="pond-meta text-[var(--text-muted)]">
                Password dienkripsi di server dan otomatis ter-masking setelah disimpan.
              </p>
            </div>
            <div className="flex items-center gap-1">
              <span
                className={`pond-chip pond-meta px-2 py-0.5 font-bold ${
                  data?.is_active
                    ? 'bg-[var(--blue-pond)] text-white'
                    : 'bg-[var(--blue-water-bg)] text-[var(--text-muted)]'
                }`}
              >
                {data?.is_active ? 'Aktif' : 'Nonaktif'}
              </span>
              <TestStatusBadge status={data?.last_test_status ?? null} latencyMs={lastLatency} />
            </div>
          </div>

          <div className="grid grid-cols-[1fr_92px] gap-[6px]">
            <div>
              <label className="mb-1 block text-[12px] font-bold text-[var(--blue-navy-text)]">
                Host SMTP
              </label>
              <input
                type="text"
                value={smtpHost}
                onChange={(e) => setSmtpHost(e.target.value)}
                placeholder="smtp.gmail.com"
                className="pond-input w-full px-3 text-[13px]"
              />
            </div>
            <div>
              <label className="mb-1 block text-[12px] font-bold text-[var(--blue-navy-text)]">
                Port
              </label>
              <input
                type="number"
                min={1}
                max={65535}
                value={smtpPort}
                onChange={(e) => setSmtpPort(e.target.value)}
                className="pond-input w-full px-2.5 text-[13px] font-bold tabular-nums"
              />
            </div>
          </div>

          <div>
            <span className="mb-1 block text-[12px] font-bold text-[var(--blue-navy-text)]">
              Enkripsi
            </span>
            <div className="grid grid-cols-3 gap-[6px]">
              {(['tls', 'ssl', 'none'] as const).map((enc) => {
                const active = encryption === enc
                return (
                  <button
                    key={enc}
                    type="button"
                    onClick={() => setEncryption(enc)}
                    className={`min-h-[38px] rounded-[10px] border text-[12.5px] font-bold uppercase ${
                      active
                        ? 'border-[var(--blue-pond)] bg-[var(--blue-pond)] text-white'
                        : 'border-[var(--border)] bg-[var(--blue-water-bg-2)] text-[var(--blue-navy-text)]'
                    }`}
                  >
                    {enc === 'none' ? 'None' : enc.toUpperCase()}
                  </button>
                )
              })}
            </div>
          </div>

          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:gap-3">
            <div>
              <label className="mb-1 block text-[12px] font-bold text-[var(--blue-navy-text)]">
                Username
              </label>
              <input
                type="text"
                value={smtpUsername}
                onChange={(e) => setSmtpUsername(e.target.value)}
                placeholder="admin@farmkoi.id"
                className="pond-input w-full px-3 text-[13px]"
              />
            </div>

            <SecretInput
              label="Password"
              value={smtpPassword}
              onChange={setSmtpPassword}
              hasStored={Boolean(data?.has_password)}
              maskedValue={data?.smtp_password_masked || ''}
              placeholder="App Password SMTP"
            />

            <div>
              <label className="mb-1 block text-[12px] font-bold text-[var(--blue-navy-text)]">
                Nama Pengirim
              </label>
              <input
                type="text"
                value={fromName}
                onChange={(e) => setFromName(e.target.value)}
                placeholder="Farm Koi Blitar"
                className="pond-input w-full px-3 text-[13px]"
              />
            </div>

            <div>
              <label className="mb-1 block text-[12px] font-bold text-[var(--blue-navy-text)]">
                Email Pengirim
              </label>
              <input
                type="email"
                value={fromEmail}
                onChange={(e) => setFromEmail(e.target.value)}
                placeholder="halo@farmkoi.id"
                className="pond-input w-full px-3 text-[13px]"
              />
            </div>
          </div>

          <label className="flex min-h-[40px] cursor-pointer items-center justify-between rounded-[12px] border border-[var(--border)] bg-[var(--blue-water-bg-2)] px-3 py-1.5">
            <span className="text-[13px] font-bold text-[var(--blue-navy-text)]">
              Aktifkan Pengiriman Email SMTP
            </span>
            <input
              type="checkbox"
              checked={isActive}
              onChange={(e) => setIsActive(e.target.checked)}
              className="h-4 w-4 accent-[var(--blue-pond)]"
            />
          </label>

          <button
            type="submit"
            disabled={saving}
            className="pond-btn-primary min-h-[42px] w-full text-[13.5px] disabled:opacity-60"
          >
            {saving ? 'Menyimpan SMTP...' : 'Simpan Pengaturan Email'}
          </button>
        </form>

        <form onSubmit={handleTest} className="pond-card space-y-2.5 p-2.5 lg:p-5">
          <div>
            <h2 className="pond-h2 text-[var(--blue-navy-text)]">Uji Kirim Email</h2>
            <p className="pond-meta text-[var(--text-muted)]">
              Kirim email uji coba untuk memastikan kredensial SMTP terhubung.
            </p>
          </div>

          <div>
            <label className="mb-1 block text-[12px] font-bold text-[var(--blue-navy-text)]">
              Alamat Email Tujuan
            </label>
            <input
              type="email"
              required
              value={testRecipient}
              onChange={(e) => setTestRecipient(e.target.value)}
              placeholder="pemilik@gmail.com"
              className="pond-input w-full px-3 text-[13px]"
            />
          </div>

          <TestMessageBox
            status={data?.last_test_status ?? null}
            message={data?.last_test_message ?? null}
            latencyMs={lastLatency}
          />

          <button
            type="submit"
            disabled={testing || !smtpHost.trim() || !testRecipient.trim()}
            className="flex min-h-[42px] w-full items-center justify-center gap-2 rounded-[14px] border border-[var(--blue-pond)] bg-[var(--aqua-soft)] text-[13.5px] font-bold text-[var(--blue-pond)] transition hover:bg-[var(--aqua-soft)]/80 disabled:opacity-50"
          >
            {testing ? (
              <>
                <span className="h-4 w-4 animate-spin rounded-full border-2 border-[var(--blue-pond)] border-t-transparent" />
                <span>Mengirim Email Tes...</span>
              </>
            ) : (
              'Kirim Email Tes'
            )}
          </button>
        </form>
      </div>
    </IntegrationOwnerShell>
  )
}
