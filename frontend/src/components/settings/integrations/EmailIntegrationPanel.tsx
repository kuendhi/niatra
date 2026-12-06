import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { ApiError, apiRequest } from '../../../services/api'
import type { EmailSettingItem, IntegrationTestResult } from '../../../types/niatra'
import { CardLoadingSkeleton } from '../../CardLoadingSkeleton'
import { SecretInput, TestMessageBox, TestStatusBadge } from './IntegrationShared'

interface EmailIntegrationPanelProps {
  onFeedback: (type: 'ok' | 'err', text: string) => void
}

export function EmailIntegrationPanel({ onFeedback }: EmailIntegrationPanelProps) {
  const [data, setData] = useState<EmailSettingItem | null>(null)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [testing, setTesting] = useState(false)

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
    setLoading(true)
    try {
      const res = await apiRequest<EmailSettingItem>('/v1/settings/integrations/email')
      setData(res)
      setSmtpHost(res.smtp_host || '')
      setSmtpPort(String(res.smtp_port || 587))
      setEncryption(res.encryption || 'tls')
      setSmtpUsername(res.smtp_username || '')
      setSmtpPassword('')
      setFromName(res.from_name || '')
      setFromEmail(res.from_email || '')
      setIsActive(res.is_active)
      if (!testRecipient && res.from_email) {
        setTestRecipient(res.from_email)
      }
    } catch (err) {
      onFeedback(
        'err',
        err instanceof ApiError ? err.message : 'Gagal memuat konfigurasi SMTP Email.',
      )
    } finally {
      setLoading(false)
    }
  }, [onFeedback, testRecipient])

  useEffect(() => {
    void loadEmail()
  }, [loadEmail])

  async function handleSave(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (saving) return
    setSaving(true)
    try {
      const updated = await apiRequest<EmailSettingItem>('/v1/settings/integrations/email', {
        method: 'PUT',
        body: JSON.stringify({
          smtp_host: smtpHost.trim(),
          smtp_port: Number(smtpPort || 587),
          encryption,
          smtp_username: smtpUsername.trim(),
          smtp_password: smtpPassword.trim() || undefined,
          from_name: fromName.trim(),
          from_email: fromEmail.trim(),
          is_active: isActive,
        }),
      })
      setData(updated)
      setSmtpPassword('')
      onFeedback('ok', 'Konfigurasi Email SMTP berhasil disimpan.')
    } catch (err) {
      onFeedback(
        'err',
        err instanceof ApiError ? err.message : 'Gagal menyimpan konfigurasi SMTP.',
      )
    } finally {
      setSaving(false)
    }
  }

  async function handleTest(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (testing || !testRecipient.trim()) return
    setTesting(true)
    try {
      const result = await apiRequest<IntegrationTestResult>(
        '/v1/settings/integrations/email/test',
        {
          method: 'POST',
          body: JSON.stringify({ test_recipient_email: testRecipient.trim() }),
        },
      )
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
      onFeedback(result.status === 'success' ? 'ok' : 'err', result.message)
    } catch (err) {
      onFeedback(
        'err',
        err instanceof ApiError ? err.message : 'Gagal mengirim email tes.',
      )
    } finally {
      setTesting(false)
    }
  }

  if (loading) {
    return (
      <div className="grid grid-cols-1 gap-[8px] lg:grid-cols-[1.15fr_0.85fr] lg:items-start lg:gap-4">
        <CardLoadingSkeleton variant="detail" label="Menyiapkan pengaturan Email SMTP..." />
        <CardLoadingSkeleton variant="detail" label="Menyiapkan status koneksi email..." />
      </div>
    )
  }

  return (
    <div className="grid grid-cols-1 gap-[8px] lg:grid-cols-[1.15fr_0.85fr] lg:items-start lg:gap-4">
      <form onSubmit={handleSave} className="pond-card space-y-2.5 p-3 lg:p-5">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h3 className="pond-h2 text-[var(--blue-navy-text)]">Konfigurasi Server SMTP</h3>
            <p className="pond-meta text-[var(--text-muted)]">
              Kirim nota transaksi &amp; pengingat pelanggan via email resmi Farm Anda.
            </p>
          </div>
          <TestStatusBadge status={data?.last_test_status ?? null} />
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
            Enkripsi Koneksi
          </span>
          <div className="grid grid-cols-3 gap-[6px]">
            {(['tls', 'ssl', 'none'] as const).map((enc) => {
              const active = encryption === enc
              return (
                <button
                  key={enc}
                  type="button"
                  onClick={() => setEncryption(enc)}
                  className={`h-[36px] rounded-[10px] border text-[12.5px] font-bold uppercase ${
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

        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
          <div>
            <label className="mb-1 block text-[12px] font-bold text-[var(--blue-navy-text)]">
              Username SMTP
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
            label="Password / App Password"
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

        <label className="flex cursor-pointer items-center justify-between rounded-[12px] border border-[var(--border)] bg-[var(--blue-water-bg-2)] px-3 py-2">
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
          className="pond-btn-primary w-full text-[13.5px] disabled:opacity-60"
        >
          {saving ? 'Menyimpan SMTP...' : 'Simpan Pengaturan Email'}
        </button>
      </form>

      {/* Panel Uji Kirim Email */}
      <form onSubmit={handleTest} className="pond-card space-y-2.5 p-3 lg:p-5">
        <h3 className="pond-h2 text-[var(--blue-navy-text)]">Uji Kirim Email</h3>
        <p className="pond-meta text-[var(--text-muted)]">
          Pastikan klik Simpan dulu sebelum mengirim email tes ke alamat tujuan.
        </p>

        <div>
          <label className="mb-1 block text-[12px] font-bold text-[var(--blue-navy-text)]">
            Email Tujuan Uji Coba
          </label>
          <input
            type="email"
            required
            value={testRecipient}
            onChange={(e) => setTestRecipient(e.target.value)}
            placeholder="pemilik@gmail.com"
            className="pond-input w-full px-3 text-[13.5px]"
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
          className="flex h-[42px] w-full items-center justify-center gap-2 rounded-[14px] border border-[var(--blue-pond)] bg-[var(--aqua-soft)] text-[13.5px] font-bold text-[var(--blue-pond)] transition hover:bg-[var(--aqua-soft)]/80 disabled:opacity-50"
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
  )
}
