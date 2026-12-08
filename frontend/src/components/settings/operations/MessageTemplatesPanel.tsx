import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { ApiError, apiRequest } from '../../../services/api'
import type { MessageChannel, MessageTemplateItem } from '../../../types/niatra'
import { BottomSheetModal } from '../../BottomSheetModal'
import { CardLoadingSkeleton } from '../../CardLoadingSkeleton'
import { VoiceMicButton } from '../../VoiceMicButton'

const TEMPLATE_LABELS: Record<string, { label: string; desc: string }> = {
  receipt_paid: {
    label: 'Nota Lunas',
    desc: 'Terkirim otomatis saat pembayaran kasir atau transfer lunas.',
  },
  debt_reminder: {
    label: 'Pengingat Kasbon',
    desc: 'Pengingat tagihan jatuh tempo untuk pelanggan tempo.',
  },
  shipping_info: {
    label: 'Info Pengiriman / Resi',
    desc: 'Detail pengiriman paket via ekspedisi, kurir, atau ambil di tempat.',
  },
  order_confirm: {
    label: 'Konfirmasi Pesanan',
    desc: 'Ucapan terima kasih & ringkasan pesanan baru.',
  },
}

const QUICK_VARIABLES = [
  '{{nama_pelanggan}}',
  '{{nama_farm}}',
  '{{no_nota}}',
  '{{total}}',
  '{{tanggal}}',
  '{{info_kirim}}',
]

function renderSamplePreview(text: string, farmName?: string | null): string {
  return text
    .replace(/\{\{nama_pelanggan\}\}/g, 'Bapak Hendra')
    .replace(/\{\{nama_farm\}\}/g, farmName || 'Usaha Nusantara')
    .replace(/\{\{no_nota\}\}/g, 'NTR-202612-008')
    .replace(/\{\{total\}\}/g, 'Rp 1.850.000')
    .replace(/\{\{tanggal\}\}/g, '05 Des 2026')
    .replace(/\{\{info_kirim\}\}/g, 'Ekspedisi Terdaftar • Paket Rapi')
}

function channelLabel(ch: MessageChannel): string {
  if (ch === 'whatsapp') return 'WhatsApp'
  if (ch === 'email') return 'Email'
  return 'WA + Email'
}

interface MessageTemplatesPanelProps {
  farmName?: string | null
  onFeedback: (type: 'ok' | 'err', text: string) => void
}

export function MessageTemplatesPanel({ farmName, onFeedback }: MessageTemplatesPanelProps) {
  const [templates, setTemplates] = useState<MessageTemplateItem[]>([])
  const [loading, setLoading] = useState(true)

  const [editing, setEditing] = useState<MessageTemplateItem | null>(null)
  const [channel, setChannel] = useState<MessageChannel>('whatsapp')
  const [subject, setSubject] = useState('')
  const [bodyText, setBodyText] = useState('')
  const [isActive, setIsActive] = useState(true)
  const [saving, setSaving] = useState(false)

  const textareaRef = useRef<HTMLTextAreaElement | null>(null)

  const loadTemplates = useCallback(async () => {
    setLoading(true)
    try {
      const rows = await apiRequest<MessageTemplateItem[]>('/v1/settings/operations/templates')
      setTemplates(rows)
    } catch (err) {
      onFeedback(
        'err',
        err instanceof ApiError ? err.message : 'Gagal memuat template pesan.',
      )
    } finally {
      setLoading(false)
    }
  }, [onFeedback])

  useEffect(() => {
    void loadTemplates()
  }, [loadTemplates])

  function openEdit(tpl: MessageTemplateItem) {
    setEditing(tpl)
    setChannel(tpl.channel)
    setSubject(tpl.subject || '')
    setBodyText(tpl.body_text)
    setIsActive(tpl.is_active)
  }

  function insertVariable(token: string) {
    const el = textareaRef.current
    if (!el) {
      setBodyText((prev) => `${prev}${prev.endsWith(' ') || !prev ? '' : ' '}${token}`)
      return
    }
    const start = el.selectionStart ?? bodyText.length
    const end = el.selectionEnd ?? bodyText.length
    const next = `${bodyText.slice(0, start)}${token}${bodyText.slice(end)}`
    setBodyText(next)
    requestAnimationFrame(() => {
      el.focus()
      const caret = start + token.length
      el.setSelectionRange(caret, caret)
    })
  }

  async function handleSave(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!editing || saving) return
    setSaving(true)
    try {
      const updated = await apiRequest<MessageTemplateItem>(
        `/v1/settings/operations/templates/${editing.template_code}`,
        {
          method: 'PUT',
          body: JSON.stringify({
            channel,
            subject: channel === 'whatsapp' ? null : subject.trim() || null,
            body_text: bodyText.trim(),
            is_active: isActive,
          }),
        },
      )
      setTemplates((prev) =>
        prev.map((row) => (row.template_code === updated.template_code ? updated : row)),
      )
      setEditing(null)
      onFeedback(
        'ok',
        `Template "${TEMPLATE_LABELS[updated.template_code]?.label || updated.title}" berhasil disimpan.`,
      )
    } catch (err) {
      onFeedback(
        'err',
        err instanceof ApiError ? err.message : 'Gagal menyimpan template pesan.',
      )
    } finally {
      setSaving(false)
    }
  }

  if (loading) {
    return (
      <div className="grid grid-cols-1 gap-[6px] sm:grid-cols-2 lg:gap-3">
        <CardLoadingSkeleton variant="list" rows={2} label="Menyiapkan template pesan otomatis..." />
        <CardLoadingSkeleton variant="list" rows={2} label="Menyiapkan parameter pesan..." />
      </div>
    )
  }

  return (
    <>
      <div className="grid grid-cols-1 gap-[6px] sm:grid-cols-2 lg:gap-3">
        {templates.map((tpl) => {
          const meta = TEMPLATE_LABELS[tpl.template_code] || {
            label: tpl.title,
            desc: '',
          }
          return (
            <article
              key={tpl.public_id}
              className="pond-card flex flex-col justify-between p-3 lg:p-4"
            >
              <div>
                <div className="flex flex-wrap items-center justify-between gap-1.5">
                  <h3 className="pond-h2 text-[var(--blue-navy-text)]">{meta.label}</h3>
                  <div className="flex items-center gap-1">
                    <span className="pond-chip pond-meta bg-[var(--aqua-soft)] px-2 py-0.5 font-bold text-[var(--blue-pond)]">
                      {channelLabel(tpl.channel)}
                    </span>
                    <span
                      className={`pond-chip pond-meta px-2 py-0.5 font-bold ${
                        tpl.is_active
                          ? 'bg-[var(--blue-pond)] text-white'
                          : 'bg-[var(--blue-water-bg)] text-[var(--text-muted)]'
                      }`}
                    >
                      {tpl.is_active ? 'Aktif' : 'Nonaktif'}
                    </span>
                  </div>
                </div>
                {meta.desc && (
                  <p className="pond-meta mt-0.5 text-[var(--text-muted)]">{meta.desc}</p>
                )}
                <p className="pond-meta mt-2 line-clamp-2 rounded-[10px] border border-[var(--border-soft)] bg-[var(--blue-water-bg-2)] p-2 text-[var(--blue-deep)]">
                  {tpl.body_text}
                </p>
              </div>

              <button
                type="button"
                onClick={() => openEdit(tpl)}
                className="mt-2.5 h-[36px] w-full rounded-[10px] border border-[var(--blue-pond)]/35 bg-white text-[12.5px] font-bold text-[var(--blue-pond)] hover:bg-[var(--aqua-soft)]"
              >
                Edit Template
              </button>
            </article>
          )
        })}
      </div>

      <BottomSheetModal
        open={Boolean(editing)}
        onClose={() => setEditing(null)}
        title={`Edit Template: ${
          editing ? TEMPLATE_LABELS[editing.template_code]?.label || editing.title : ''
        }`}
      >
        <form onSubmit={handleSave} className="space-y-3">
          <div>
            <span className="mb-1 block text-[12px] font-bold text-[var(--blue-navy-text)]">
              Saluran Pengiriman
            </span>
            <div className="grid grid-cols-3 gap-[6px]">
              {(
                [
                  { id: 'whatsapp', label: 'WA' },
                  { id: 'email', label: 'Email' },
                  { id: 'both', label: 'Keduanya' },
                ] as const
              ).map((opt) => {
                const active = channel === opt.id
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setChannel(opt.id)}
                    className={`h-[36px] rounded-[10px] border text-[12.5px] font-bold ${
                      active
                        ? 'border-[var(--blue-pond)] bg-[var(--blue-pond)] text-white'
                        : 'border-[var(--border)] bg-[var(--blue-water-bg-2)] text-[var(--blue-navy-text)]'
                    }`}
                  >
                    {opt.label}
                  </button>
                )
              })}
            </div>
          </div>

          {(channel === 'email' || channel === 'both') && (
            <div>
              <label className="mb-1 block text-[12px] font-bold text-[var(--blue-navy-text)]">
                Subjek Email
              </label>
              <input
                type="text"
                maxLength={150}
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
                placeholder="Nota Pembayaran {{no_nota}}"
                className="pond-input w-full px-3 text-[13.5px]"
              />
            </div>
          )}

          <div className="flex flex-col gap-1.5">
            <label className="block text-[12px] font-bold text-[var(--blue-navy-text)]">
              Isi Pesan
            </label>
            <textarea
              ref={textareaRef}
              rows={4}
              required
              minLength={5}
              maxLength={3000}
              value={bodyText}
              onChange={(e) => setBodyText(e.target.value.slice(0, 3000))}
              className="w-full rounded-[12px] border-[1.5px] border-[var(--border)] bg-white px-3 py-2 text-[13.5px] text-[var(--blue-navy-text)] outline-none focus:border-[var(--blue-pond)]"
            />
            <VoiceMicButton
              value={bodyText}
              onChange={(nextVal) => setBodyText(nextVal.slice(0, 3000))}
              label="Dikte Isi Pesan"
            />
            <p className="mt-0.5 text-[11px] font-bold text-[var(--text-muted)]">
              Chip Variabel Cepat (klik untuk sisipkan):
            </p>
            <div className="mt-1 flex flex-wrap gap-1.5">
              {QUICK_VARIABLES.map((token) => (
                <button
                  key={token}
                  type="button"
                  onClick={() => insertVariable(token)}
                  className="rounded-full border border-[var(--blue-pond)]/30 bg-[var(--aqua-soft)] px-2 py-0.5 text-[11px] font-bold text-[var(--blue-pond)] hover:bg-[var(--blue-pond)] hover:text-white"
                >
                  {token}
                </button>
              ))}
            </div>
          </div>

          {/* Pratinjau Pesan Contoh */}
          <div className="rounded-[12px] border border-[var(--border)] bg-[var(--blue-water-bg-2)] p-2.5">
            <p className="text-[11px] font-extrabold uppercase tracking-wide text-[var(--blue-pond)]">
              Pratinjau Pesan Contoh
            </p>
            {(channel === 'email' || channel === 'both') && subject.trim() && (
              <p className="mt-1 text-[12px] font-bold text-[var(--blue-navy-text)]">
                Subjek: {renderSamplePreview(subject, farmName)}
              </p>
            )}
            <p className="mt-1 text-[12.5px] whitespace-pre-line text-[var(--blue-deep)]">
              {renderSamplePreview(bodyText, farmName)}
            </p>
          </div>

          <label className="flex cursor-pointer items-center justify-between rounded-[12px] border border-[var(--border)] bg-[var(--blue-water-bg-2)] px-3 py-2">
            <span className="text-[13px] font-bold text-[var(--blue-navy-text)]">
              Aktifkan Template Ini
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
            className="pond-btn-primary w-full text-[14px] disabled:opacity-60"
          >
            {saving ? 'Menyimpan Template...' : 'Simpan Template'}
          </button>
        </form>
      </BottomSheetModal>
    </>
  )
}
