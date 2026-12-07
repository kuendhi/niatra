import { useEffect, type MouseEvent } from 'react'
import { resolveMediaUrl } from '../utils/media'

interface AttachmentThumbnailProps {
  url?: string | null
  label?: string
  onOpen: (resolvedUrl: string, title: string) => void
}

export function AttachmentThumbnail({
  url,
  label = 'Lampiran Transaksi',
  onOpen,
}: AttachmentThumbnailProps) {
  if (!url) return null
  const resolved = resolveMediaUrl(url)
  if (!resolved) return null

  function handleClick(event: MouseEvent<HTMLButtonElement>) {
    event.stopPropagation()
    onOpen(resolved, label)
  }

  return (
    <button
      type="button"
      data-testid="attachment-thumb-btn"
      title={`Lihat ${label}`}
      aria-label={`Lihat ${label}`}
      onClick={handleClick}
      className="anim-bounce-btn group relative h-[32px] w-[32px] shrink-0 overflow-hidden rounded-lg border border-[var(--border)] bg-white shadow-xs hover:border-[#0A6EBD] hover:ring-2 hover:ring-[#2EC5E6]/50"
    >
      <img
        src={resolved}
        alt={label}
        className="h-full w-full object-cover"
      />
    </button>
  )
}

interface ImagePreviewLightboxProps {
  open: boolean
  imageUrl: string
  title?: string
  onClose: () => void
}

export function ImagePreviewLightbox({
  open,
  imageUrl,
  title = 'Pratinjau Gambar',
  onClose,
}: ImagePreviewLightboxProps) {
  useEffect(() => {
    if (!open) return
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        onClose()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [open, onClose])

  if (!open || !imageUrl) return null

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={title}
      data-testid="image-preview-lightbox"
      onClick={onClose}
      className="fixed inset-0 z-[80] flex items-center justify-center bg-[#063A5E]/75 p-3"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="anim-panel-enter w-full max-w-lg overflow-hidden rounded-[18px] border border-[#D2E8F5] bg-white shadow-xl"
      >
        <div className="flex items-center justify-between gap-2 border-b border-[var(--border-soft)] bg-[#EFF8FD] px-3.5 py-2.5">
          <p className="truncate text-[13px] font-extrabold text-[#063A5E]">{title}</p>
          <button
            type="button"
            data-testid="lightbox-close-btn"
            onClick={onClose}
            className="anim-bounce-btn inline-flex min-h-[34px] items-center rounded-[10px] border border-[var(--border)] bg-white px-3 text-[12px] font-bold text-[#063A5E] hover:bg-[#D9F0FB]"
          >
            Tutup
          </button>
        </div>
        <div className="flex max-h-[75dvh] items-center justify-center bg-[#E6F4FB]/50 p-3">
          <img
            src={imageUrl}
            alt={title}
            data-testid="lightbox-full-img"
            className="max-h-[68dvh] w-auto max-w-full rounded-[12px] object-contain"
          />
        </div>
      </div>
    </div>
  )
}
